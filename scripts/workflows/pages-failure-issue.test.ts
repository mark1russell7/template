// The tests of the job failure-issue of reusable-pages.yml: the runs that start it, its permissions, and its step with a
// fake gh. Start them with "pnpm test:workflows". The step needs bash and jq, so its tests do not start on Windows.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { Evaluator, Lexer, Parser, data } from "@actions/expressions";
import { runBlock } from "./run-block.ts";

const root = resolve(import.meta.dirname, "..", "..");
const read = (path: string): string => readFileSync(join(root, path), "utf8");
const workflow = read(".github/workflows/reusable-pages.yml");
const JOB = workflow.slice(workflow.indexOf("\n  failure-issue:\n    needs:"));
const STEP = runBlock(workflow, "      - name: Open or update the issue\n");
const TITLE = "The Pages build of main fails";

/** This function tells if the job starts, for the values of the github context, the result of the run and the input. */
function starts(github: Record<string, unknown>, run: { readonly failed?: boolean; readonly input?: boolean } = {}): boolean {
  const condition = /\n {4}if: (.+)\n/.exec(JOB)?.[1];
  assert.ok(condition !== undefined, "The job failure-issue has an if key.");
  const contexts = { github: { event: { repository: { default_branch: "main" } }, ...github }, inputs: { "failure-issue": run.input ?? true } };
  const failure = { name: "failure", minArgs: 0, maxArgs: 0, call: () => new data.BooleanData(run.failed ?? true) };
  const tree = new Parser(new Lexer(condition).lex().tokens, Object.keys(contexts), [failure]).parse();
  const result = new Evaluator(tree, JSON.parse(JSON.stringify(contexts), data.reviver), new Map([["failure", failure]])).evaluate();
  return JSON.parse(JSON.stringify(result, data.replacer)) === true;
}

describe("the runs that start the job failure-issue", () => {
  it("starts after a failed run on the default branch, for each event of a caller", () => {
    for (const event_name of ["push", "schedule", "workflow_run", "workflow_dispatch", "repository_dispatch"]) {
      assert.equal(starts({ event_name, ref_name: "main" }), true, event_name);
    }
  });

  it("starts after a failed schedule whose event has no repository", () => {
    assert.equal(starts({ event_name: "schedule", ref_name: "main", event: {} }), true);
  });

  it("does not start for a pull request or for a push to a different branch", () => {
    assert.equal(starts({ event_name: "pull_request", ref_name: "12/merge" }), false);
    assert.equal(starts({ event_name: "push", ref_name: "feature" }), false);
    assert.equal(starts({ event_name: "workflow_dispatch", ref_name: "feature" }), false);
  });

  it("does not start when no job failed, or when the caller turns it off", () => {
    assert.equal(starts({ event_name: "push", ref_name: "main" }, { failed: false }), false);
    assert.equal(starts({ event_name: "push", ref_name: "main" }, { input: false }), false);
  });

  it("needs each job whose failure keeps the old site", () => {
    assert.match(JOB, /\n {4}needs: \[ref, build, deploy\]\n/);
  });
});

describe("the permissions of the job failure-issue", () => {
  it("has no permissions key, because GitHub stops a caller that grants less at its start", () => {
    assert.doesNotMatch(JOB, /\n {4}permissions:/);
  });

  it("starts no code of the repository", () => {
    assert.doesNotMatch(JOB, /uses:/);
  });

  it("gets issues: write from the caller of the template and from the caller of the preset", () => {
    for (const path of [".github/workflows/pages.yml", "packages/cli/src/presets/site-repo/pages.yml"]) {
      assert.match(read(path), /\n {6}issues: write\n/, path);
    }
  });
});

/** An open issue of the fake GitHub. */
interface Issue {
  readonly number: number;
  readonly title: string;
  readonly author: { readonly login: string };
}

/** The result of one start of the step: its status, its output, the calls of gh, and the title and the text of the issue. */
interface Run {
  readonly status: number | null;
  readonly log: string;
  readonly calls: readonly string[];
  readonly title: string;
  readonly body: string;
}

// The fake gh: "issue list" gives issues.json through the filter of --jq, as gh does. "issue edit" and "issue create" keep
// the body file. A command in refused.txt fails with the error that GitHub gives to a token with no permission.
const FAKE_GH = [
  "#!/usr/bin/env bash",
  'echo "$1 $2 $3" >> "$FAKE/calls.log"',
  'if grep -qxF -- "$2" "$FAKE/refused.txt"; then echo "GraphQL: Resource not accessible by integration" >&2; exit 1; fi',
  'command="$2"; filter=.; body=""',
  'while [ $# -gt 0 ]; do case "$1" in --jq) filter="$2" ;; --body-file) body="$2" ;; --title) echo "$2" > "$FAKE/title.txt" ;; esac; shift; done',
  'if [ "$command" = list ]; then exec jq -r "$filter" "$FAKE/issues.json"; fi',
  'cp "$body" "$FAKE/body.md"',
  "",
].join("\n");

/** This function starts the step on the open issues. The gh commands in `refused` fail. */
function run(issues: readonly Issue[], refused: readonly string[] = []): Run {
  const fake = mkdtempSync(join(tmpdir(), "pages-failure-issue-"));
  try {
    const bin = join(fake, "bin");
    mkdirSync(bin);
    writeFileSync(join(bin, "gh"), FAKE_GH);
    chmodSync(join(bin, "gh"), 0o755);
    writeFileSync(join(fake, "issues.json"), JSON.stringify(issues));
    writeFileSync(join(fake, "refused.txt"), refused.map((command) => `${command}\n`).join(""));
    writeFileSync(join(fake, "calls.log"), "");
    const env = {
      PATH: `${bin}${delimiter}${process.env["PATH"] ?? ""}`,
      FAKE: fake,
      RUNNER_TEMP: fake,
      GH_TOKEN: "none",
      GITHUB_REPOSITORY: "owner/repo",
      GITHUB_SHA: "1".repeat(40),
      GITHUB_EVENT_NAME: "schedule",
      BRANCH: "main",
      RUN_URL: "https://github.com/owner/repo/actions/runs/7",
      REF_RESULT: "success",
      BUILD_RESULT: "failure",
      DEPLOY_RESULT: "skipped",
    };
    // GitHub starts a step with "shell: bash" with these options.
    const result = spawnSync("bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", STEP], { env, encoding: "utf8" });
    const text = (name: string): string => (existsSync(join(fake, name)) ? readFileSync(join(fake, name), "utf8") : "");
    return { status: result.status, log: `${result.stdout}${result.stderr}`, calls: text("calls.log").trim().split("\n"), title: text("title.txt").trim(), body: text("body.md") };
  } finally {
    rmSync(fake, { recursive: true, force: true });
  }
}

const own = (number: number, title = TITLE): Issue => ({ number, title, author: { login: "app/github-actions" } });

describe("the step of the job failure-issue", { skip: process.platform === "win32" }, () => {
  it("opens an issue with the run, the commit, the event and the results of the jobs", () => {
    const got = run([own(3, "A different issue")]);
    assert.equal(got.status, 0, got.log);
    assert.deepEqual(got.calls, ["issue list --repo", "issue create --repo"]);
    assert.equal(got.title, TITLE);
    assert.match(got.body, /^The last failed run: https:\/\/github\.com\/owner\/repo\/actions\/runs\/7\n/);
    assert.match(got.body, /\n- Commit: 1{40}\n- Event: schedule\n- Time: \d{4}-\d\d-\d\dT[\d:]+Z\n- Jobs: ref success, build failure, deploy skipped\n/);
  });

  it("updates the open issue, so that one fault has one issue", () => {
    const got = run([own(3, "A different issue"), own(9)]);
    assert.equal(got.status, 0, got.log);
    assert.deepEqual(got.calls, ["issue list --repo", "issue edit 9"]);
    assert.match(got.body, /actions\/runs\/7/);
  });

  it("does not write into the issue of a person with the same title", () => {
    const got = run([{ number: 4, title: TITLE, author: { login: "somebody" } }]);
    assert.deepEqual(got.calls, ["issue list --repo", "issue create --repo"]);
  });

  it("fails and names the permission when the token cannot write an issue", () => {
    const cases: readonly (readonly [readonly Issue[], string])[] = [[[], "create"], [[own(9)], "edit"], [[], "list"]];
    for (const [issues, refused] of cases) {
      const got = run(issues, [refused]);
      assert.equal(got.status, 1, refused);
      assert.match(got.log, /::error title=[^:]+::.*issues: write/, refused);
    }
  });
});
