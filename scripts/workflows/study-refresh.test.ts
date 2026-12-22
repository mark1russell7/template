// The tests of reusable-study-refresh.yml (CI.md, "The study refresh"). They read the workflow, and they start its run
// blocks with bash in a git repository of their own, with a fake gh that keeps its pull requests and issues in a folder.
// Start them with "pnpm test:workflows". The steps need bash and jq, so these tests do not start on Windows.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { after, before, describe, it } from "node:test";
import { parse } from "yaml";
import { runBlock } from "./run-block.ts";

const text = readFileSync(join(import.meta.dirname, "..", "..", ".github", "workflows", "reusable-study-refresh.yml"), "utf8");

interface Job {
  readonly needs?: string | readonly string[];
  readonly if?: string;
  readonly permissions: Record<string, string>;
  readonly steps: readonly { readonly name?: string; readonly uses?: string; readonly run?: string }[];
}
const workflow = parse(text) as { readonly permissions: object; readonly jobs: Record<string, Job> };
const steps = Object.values(workflow.jobs).flatMap((job) => job.steps);

describe("reusable-study-refresh.yml", () => {
  it("gives the job that runs the code of the repository only read permissions, and each other job no code of it", () => {
    assert.deepEqual(workflow.permissions, {});
    assert.deepEqual(workflow.jobs["refresh"]?.permissions, { contents: "read", actions: "read" });
    for (const [name, job] of Object.entries(workflow.jobs)) {
      if (name === "refresh") continue;
      const own = job.steps.filter((step) => step.uses?.includes("pnpm") === true || /\b(?:node|npx|pnpm)\b/u.test(step.run ?? ""));
      assert.deepEqual(own, [], `The job ${name} runs no code of the repository.`);
    }
    assert.deepEqual(workflow.jobs["branch"]?.permissions, { contents: "write" });
    assert.deepEqual(workflow.jobs["ci"]?.permissions, { actions: "write" });
    assert.deepEqual(workflow.jobs["report"]?.permissions, { issues: "write" });
  });

  it("puts no expression into the text of a script, because an input there is a script injection", () => {
    for (const step of steps) assert.doesNotMatch(step.run ?? "", /\$\{\{/u, step.name);
  });

  it("checks the paths of the patch with the same function in the two jobs", () => {
    const bodies = [...text.matchAll(/^ {10}allowed\(\) \{\n([\s\S]*?)^ {10}\}\n/gmu)].map((match) => match[1]);
    assert.equal(bodies.length, 2);
    assert.equal(bodies[0], bodies[1]);
  });

  it("reports a failure of each job", () => {
    assert.equal(workflow.jobs["report"]?.if, "failure()");
    assert.deepEqual(workflow.jobs["report"]?.needs, Object.keys(workflow.jobs).filter((name) => name !== "report"));
  });
});

/** A fake gh. Its state is in the folder $FAKE: one folder for each pull request and each issue, and the log of its calls. */
const FAKE_GH = `#!/usr/bin/env bash
set -euo pipefail
printf '%s\\n' "$*" >> "$FAKE/gh.log"
kind=$1 verb=$2
shift 2
number="" title="" file="" label=""
while [ "$#" -gt 0 ]; do
  case "$1" in
    --title) title=$2; shift 2 ;;
    --body-file) file=$2; shift 2 ;;
    --label) label=$2; shift 2 ;;
    -R | --head | --base | --state | --json | --jq | --limit | --color | --description) shift 2 ;;
    --force) shift ;;
    *) number=$1; shift ;;
  esac
done
case "$kind $verb" in
  "label create") ;;
  "pr list") if [ -d "$FAKE/pr" ]; then echo 7; fi ;;
  "pr create")
    if [ -s "$FAKE/refuse.txt" ]; then cat "$FAKE/refuse.txt" >&2; exit 1; fi
    mkdir "$FAKE/pr"; echo "$title" > "$FAKE/pr/title"; cp "$file" "$FAKE/pr/body"; echo "https://github.com/o/r/pull/7" ;;
  "pr edit") cp "$file" "$FAKE/pr/body"; echo "$title" > "$FAKE/pr/title" ;;
  "issue list")
    list='[]'
    for dir in "$FAKE"/issue-*; do
      if [ ! -d "$dir" ] || [ "$(cat "$dir/label")" != "$label" ]; then continue; fi
      list=$(jq --argjson n "\${dir##*-}" --rawfile body "$dir/body" '. + [{number: $n, body: $body}]' <<< "$list")
    done
    echo "$list" ;;
  "issue create")
    n=1; while [ -d "$FAKE/issue-$n" ]; do n=$((n + 1)); done
    mkdir "$FAKE/issue-$n"; echo "$title" > "$FAKE/issue-$n/title"; echo "$label" > "$FAKE/issue-$n/label"; cp "$file" "$FAKE/issue-$n/body"
    echo "https://github.com/o/r/issues/$n" ;;
  "issue edit") cp "$file" "$FAKE/issue-$number/body"; if [ -n "$title" ]; then echo "$title" > "$FAKE/issue-$number/title"; fi ;;
  *) echo "no such call: $kind $verb" >&2; exit 1 ;;
esac
`;

const REFUSED = "pull request create failed: GraphQL: GitHub Actions is not permitted to create or approve pull requests (createPullRequest)\n";

describe("the steps of reusable-study-refresh.yml", { skip: process.platform === "win32" ? "the steps need bash" : false }, () => {
  let folder = "";
  let count = 0;
  before(() => {
    folder = mkdtempSync(join(tmpdir(), "study-refresh-"));
    mkdirSync(join(folder, "bin"));
    writeFileSync(join(folder, "bin", "gh"), FAKE_GH);
    chmodSync(join(folder, "bin", "gh"), 0o755);
  });
  after(() => rmSync(folder, { recursive: true, force: true }));

  interface Lab {
    /** The work folder: a git repository with one commit. */
    readonly work: string;
    /** The state of the fake gh. */
    readonly fake: string;
    readonly temp: string;
    /** This function starts the run block of the step `name` with bash. */
    run(name: string, env?: Record<string, string>): { readonly status: number | null; readonly out: string };
    write(path: string, content: string): void;
    git(...args: string[]): string;
  }

  /** This function makes a repository with a bare origin, and an empty state of the fake gh. */
  function lab(): Lab {
    const base = join(folder, String(++count));
    const [work, fake, temp] = [join(base, "work"), join(base, "fake"), join(base, "temp")];
    for (const dir of [work, fake, temp]) mkdirSync(dir, { recursive: true });
    const git = (...args: string[]): string => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-C", work, ...args], { encoding: "utf8" });
    const write = (path: string, content: string): void => {
      mkdirSync(dirname(join(work, path)), { recursive: true });
      writeFileSync(join(work, path), content);
    };
    execFileSync("git", ["init", "-q", "--bare", join(base, "origin.git")]);
    git("init", "-q", "-b", "main");
    write("site/data/a.json", '{"n":1}\n');
    write("src/index.ts", "export {};\n");
    git("add", "-A");
    git("commit", "-q", "-m", "first");
    git("remote", "add", "origin", join(base, "origin.git"));
    return {
      work,
      fake,
      temp,
      write,
      git,
      run(name, env = {}) {
        const result = spawnSync("bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", runBlock(text, `      - name: ${name}\n`)], {
          cwd: work,
          encoding: "utf8",
          env: {
            PATH: `${join(folder, "bin")}${delimiter}${process.env["PATH"] ?? ""}`,
            HOME: temp,
            FAKE: fake,
            RUNNER_TEMP: temp,
            GITHUB_OUTPUT: join(temp, "output"),
            GITHUB_STEP_SUMMARY: join(temp, "summary.md"),
            PATHS: "  site/data/\nsite/card.png\n",
            OUT: join(temp, "study-data"),
            PATCH: join(temp, "study-data", "study.patch"),
            BODY: join(temp, "study-data", "body.md"),
            STUDY_BODY: join(temp, "study-body.md"),
            STUDY_COMMIT: "a".repeat(40),
            CHECK: "",
            RUN_URL: "https://github.com/o/r/actions/runs/1",
            SERVER: "https://github.com",
            REPO: "o/r",
            BASE: "main",
            HEAD: "study/2026-01",
            PREFIX: "study",
            DAY: "2026-01-02",
            DELIVER: "auto",
            ...env,
          },
        });
        return { status: result.status, out: `${result.stdout}${result.stderr}` };
      },
    };
  }

  /** This function makes the change of a refresh, so the later steps have their input. */
  const changed = (): Lab => {
    const made = lab();
    made.write("site/data/a.json", '{"n":2}\n');
    writeFileSync(join(made.temp, "study-body.md"), "- The new number is 2.\n");
    const { status, out } = made.run("Make the change");
    assert.equal(status, 0, out);
    return made;
  };
  const calls = (made: Lab, start: string): number => readFileSync(join(made.fake, "gh.log"), "utf8").split("\n").filter((line) => line.startsWith(start)).length;

  it("The tree is clean: a changed file and a new file before the refresh fail the run", () => {
    const made = lab();
    assert.equal(made.run("The tree is clean").status, 0);
    made.write("new.txt", "x\n");
    const { status, out } = made.run("The tree is clean");
    assert.equal(status, 1);
    assert.match(out, /::error::The tree has changes before the refresh[\s\S]*new\.txt/u);
  });

  it("Make the change: the patch has the data files, and the text has the lines of the refresh", () => {
    const made = lab();
    made.write("site/data/a.json", '{"n":2,"dirty":false}\n');
    made.write("site/data/deep/b c.json", "[1]\n");
    made.write("site/card.png", "\u0000png\n");
    writeFileSync(join(made.temp, "study-body.md"), "- The new number is 2.\n");
    const { status, out } = made.run("Make the change", { CHECK: "pnpm test" });
    assert.equal(status, 0, out);
    const patch = readFileSync(join(made.temp, "study-data", "study.patch"), "utf8");
    for (const path of ["site/data/a.json", "site/data/deep/b c.json", "site/card.png"]) assert.ok(patch.includes(path), path);
    assert.match(readFileSync(join(made.temp, "study-data", "body.md"), "utf8"), /The run checked the new data\.\n\n- The new number is 2\./u);
  });

  it("Make the change: no change, a file outside paths and a report of a dirty tree fail the run", () => {
    assert.match(lab().run("Make the change").out, /::error::The refresh changed no file/u);

    const outside = lab();
    outside.write("site/data/a.json", '{"n":2}\n');
    outside.write("src/index.ts", "export const a = 1;\n");
    outside.write("site/database.json", "{}\n");
    const refused = outside.run("Make the change");
    assert.equal(refused.status, 1);
    assert.match(refused.out, /outside paths: src\/index\.ts/u);
    assert.match(refused.out, /outside paths: site\/database\.json/u);
    assert.equal(existsSync(join(outside.temp, "study-data")), false);

    for (const dirty of ["true", "null"]) {
      const made = lab();
      made.write("site/data/a.json", `{"n":2,"dirty":${dirty}}\n`);
      const { status, out } = made.run("Make the change");
      assert.equal(status, 1, dirty);
      assert.match(out, /::error::The report site\/data\/a\.json is of a tree with changes/u);
    }
  });

  it("Make the change: a moved file outside paths is a change of its old path too", () => {
    const made = lab();
    made.git("mv", "src/index.ts", "site/data/index.ts");
    const { status, out } = made.run("Make the change");
    assert.equal(status, 1);
    assert.match(out, /outside paths: src\/index\.ts/u);
  });

  it("Commit the data and push the branch: the branch of the month has the data, and a second run replaces it", () => {
    const made = changed();
    made.git("reset", "-q", "--hard");
    for (const day of ["2026-01-02", "2026-01-09"]) {
      const { status, out } = made.run("Commit the data and push the branch", { DAY: day });
      assert.equal(status, 0, out);
      assert.equal(made.git("ls-remote", "--heads", "origin").trim().split("\t")[1], "refs/heads/study/2026-01");
      assert.equal(made.git("log", "-1", "--format=%s", "study/2026-01").trim(), `study: the data of ${day}`);
      assert.equal(made.git("rev-list", "--count", "main..study/2026-01").trim(), "1");
      made.git("switch", "-q", "main");
      made.git("branch", "-q", "-D", "study/2026-01");
    }
    assert.match(readFileSync(join(made.temp, "output"), "utf8"), /^branch=study\/2026-01$/mu);
  });

  it("Commit the data and push the branch: a patch with a file outside paths, and a wrong day, push nothing", () => {
    const made = changed();
    made.git("reset", "-q", "--hard");
    assert.match(made.run("Commit the data and push the branch", { PATHS: "docs/" }).out, /::error::The patch changes a file outside paths: site\/data\/a\.json/u);
    assert.match(made.run("Commit the data and push the branch", { DAY: "today" }).out, /::error::The day is not a day/u);
    assert.equal(made.git("ls-remote", "--heads", "origin"), "");
  });

  it("Open or update: the first run opens the pull request, and the second run edits it", () => {
    const made = changed();
    assert.equal(made.run("Open or update").status, 0);
    assert.equal(made.run("Open or update", { DAY: "2026-01-09" }).status, 0);
    assert.equal(readFileSync(join(made.fake, "pr", "title"), "utf8"), "study: the data of 2026-01-09\n");
    assert.deepEqual([calls(made, "pr create"), calls(made, "pr edit"), calls(made, "issue")], [1, 1, 0]);
  });

  it("Open or update: a repository that refuses the pull request ends green with one issue, and the next month edits that issue", () => {
    const made = changed();
    writeFileSync(join(made.fake, "refuse.txt"), REFUSED);
    const first = made.run("Open or update");
    assert.equal(first.status, 0, first.out);
    const body = readFileSync(join(made.fake, "issue-1", "body"), "utf8");
    assert.match(body, /https:\/\/github\.com\/o\/r\/compare\/main\.\.\.study\/2026-01\?expand=1/u);
    assert.match(body, /The new number is 2/u);

    const second = made.run("Open or update", { DAY: "2026-02-02", HEAD: "study/2026-02" });
    assert.equal(second.status, 0, second.out);
    assert.equal(existsSync(join(made.fake, "issue-2")), false);
    assert.equal(readFileSync(join(made.fake, "issue-1", "title"), "utf8"), "study: the data of 2026-02-02 is on study/2026-02\n");
    assert.deepEqual([calls(made, "issue create"), calls(made, "issue edit")], [1, 1]);

    // A different study of the same repository has its own issue
    assert.equal(made.run("Open or update", { PREFIX: "bench", HEAD: "bench/2026-02" }).status, 0);
    assert.equal(existsSync(join(made.fake, "issue-2")), true);
  });

  it("Open or update: a different error of GitHub, a refusal with pull-request and a wrong value fail, with no issue", () => {
    const made = changed();
    writeFileSync(join(made.fake, "refuse.txt"), "HTTP 502: Bad Gateway\n");
    assert.equal(made.run("Open or update").status, 1);
    writeFileSync(join(made.fake, "refuse.txt"), REFUSED);
    assert.match(made.run("Open or update", { DELIVER: "pull-request" }).out, /::error::GitHub refused the pull request/u);
    assert.match(made.run("Open or update", { DELIVER: "email" }).out, /::error::The input deliver/u);
    assert.equal(calls(made, "issue"), 0);
  });

  it("Open or update: issue asks for no pull request", () => {
    const made = changed();
    assert.equal(made.run("Open or update", { DELIVER: "issue" }).status, 0);
    assert.deepEqual([calls(made, "pr"), calls(made, "issue create")], [0, 1]);
  });

  it("Open or update the issue of the failure: two failed runs give one issue, and the issue of the data stays", () => {
    const made = changed();
    assert.equal(made.run("Open or update", { DELIVER: "issue" }).status, 0);
    for (const run of ["1", "2"]) {
      const { status, out } = made.run("Open or update the issue of the failure", { RUN_URL: `https://github.com/o/r/actions/runs/${run}` });
      assert.equal(status, 0, out);
    }
    assert.match(readFileSync(join(made.fake, "issue-2", "body"), "utf8"), /runs\/2 failed/u);
    assert.equal(existsSync(join(made.fake, "issue-3")), false);
    assert.match(readFileSync(join(made.fake, "issue-1", "title"), "utf8"), /^study: the data/u);
  });
});
