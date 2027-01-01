// Tests the shared actions on an own runner: a computer with no gh and no Node on the PATH (CI.md, "Own runners"). The
// PATH of each step holds only the tools of the list "own" of scripts/workflows/runner-tools.json, as links in one folder.
// The real curl and the real jq then read a small server of this test, which answers as the REST API of GitHub does.
// The function github_read of each step does the read. Each step has the same text of it, and a test holds that. The tests
// of the steps with a gh are in changes.test.ts.
// The test starts on Linux only, because an own runner of the list is a Linux machine. CI skips none there.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import { realNow } from "../../scripts/workflows/real-now.ts";
import { runBlock } from "../../scripts/workflows/run-block.ts";
import { ownTools, readData } from "../../scripts/workflows/runner-tools.ts";

const here = import.meta.dirname;
const root = resolve(here, "..", "..");
const read = (path: string): string => readFileSync(join(root, path), "utf8");
const has = (tool: string): boolean => spawnSync(tool, ["--version"]).status === 0;
const skip = process.platform !== "linux" ? "an own runner is a Linux machine" : process.env["CI"] === undefined && !(has("curl") && has("jq")) ? "curl or jq is not installed" : false;

const REPO = "acme/widgets";
const HEAD = "1111111111111111111111111111111111111111";
const BEFORE = "4444444444444444444444444444444444444444";
const TOKEN = "t0ken-of-the-test";

/** An answer of the server: a status, a JSON body and the query of the next page. */
interface Answer {
  readonly status?: number;
  readonly body?: unknown;
  readonly next?: string;
}

const folder = mkdtempSync(join(tmpdir(), "github-read-"));
const bin = join(folder, "bin");
let server: Server;
let api = "";
/** The answers of the server by path and query. A list gives one answer for each request, and its last answer again. */
let answers: Record<string, Answer | readonly Answer[]> = {};
let requests: { readonly url: string; readonly token: string }[] = [];

function answer(request: IncomingMessage, response: ServerResponse): void {
  const url = request.url ?? "";
  const token = (request.headers.authorization ?? "").replace(/^Bearer /u, "");
  requests.push({ url, token });
  const known = answers[url];
  const list = Array.isArray(known) ? (known as readonly Answer[]) : known === undefined ? [] : [known as Answer];
  const count = requests.filter((one) => one.url === url).length;
  const one = list[Math.min(count, list.length) - 1] ?? { status: 404, body: { message: "Not Found" } };
  if (one.next !== undefined) response.setHeader("link", `<${api}/other?page=1>; rel="first", <${one.next.startsWith("http") ? one.next : `${api}${one.next}`}>; rel="next"`);
  response.statusCode = one.status ?? 200;
  response.setHeader("content-type", "application/json");
  response.end(JSON.stringify(one.body ?? {}));
}

before(async () => {
  if (skip !== false) return;
  mkdirSync(bin);
  for (const tool of ownTools(readData())) {
    const path = spawnSync("bash", ["-c", 'type -P "$1"', "bash", tool], { encoding: "utf8" }).stdout.trim();
    if (path !== "") symlinkSync(path, join(bin, tool));
  }
  server = createServer(answer);
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  api = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
});

after(async () => {
  if (server !== undefined) await new Promise((done) => server.close(done));
  rmSync(folder, { recursive: true, force: true });
});

interface Outcome {
  readonly status: number | null;
  readonly stdout: string;
  readonly log: string;
  /** The text of GITHUB_OUTPUT. */
  readonly output: string;
  /** The path and the query of each request. */
  readonly urls: readonly string[];
}

/** This function starts a script as GitHub starts a step with "shell: bash", with only the tools of an own runner. */
async function start(script: string, given: Record<string, Answer | readonly Answer[]>, env: Record<string, string> = {}): Promise<Outcome> {
  answers = given;
  requests = [];
  const cwd = mkdtempSync(join(folder, "step-"));
  const file = join(cwd, "step.sh");
  writeFileSync(file, script);
  writeFileSync(join(cwd, "output"), "");
  const child = spawn(join(bin, "bash"), ["--noprofile", "--norc", "-eo", "pipefail", file], {
    cwd,
    // The environment has no variable of the runner of this test, so the PATH is the only source of a tool
    env: { PATH: bin, HOME: cwd, TMPDIR: cwd, RUNNER_TEMP: cwd, GITHUB_API_URL: api, GITHUB_REPOSITORY: REPO, GITHUB_SHA: HEAD, GITHUB_OUTPUT: join(cwd, "output"), GITHUB_STEP_SUMMARY: join(cwd, "summary"), GH_TOKEN: TOKEN, ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stdout = "";
  let log = "";
  child.stdout.setEncoding("utf8").on("data", (text: string) => ((stdout += text), (log += text)));
  child.stderr.setEncoding("utf8").on("data", (text: string) => (log += text));
  const status = await new Promise<number | null>((done, fail) => child.on("error", fail).on("close", done));
  assert.ok(!log.includes(TOKEN), "The log has no token");
  return { status, stdout, log, output: readFileSync(join(cwd, "output"), "utf8"), urls: requests.map((one) => one.url) };
}

/** This function gives the text of github_read in a file, with no indent. */
function functionOf(text: string): string {
  const found = /^( *)github_read\(\) \(\n[^]*?^\1\)$/mu.exec(text);
  assert.ok(found, "The file has the function github_read");
  return found[0].replaceAll(new RegExp(`^${found[1]}`, "gmu"), "");
}

describe("the function github_read", () => {
  it("has the same text in each step that calls it", () => {
    const actions = readdirSync(here).map((name) => `.github/actions/${name}/action.yml`);
    const workflows = readdirSync(join(root, ".github/workflows")).map((name) => `.github/workflows/${name}`);
    const files = [...actions, ...workflows].filter((file) => existsSync(join(root, file)) && read(file).includes("github_read"));
    assert.deepEqual(files, [...["build-ref", "changes", "gate-summary", "green-main", "nightly-tick", "release-check"].map((name) => `.github/actions/${name}/action.yml`), ".github/workflows/reusable-ci.yml"]);
    const text = functionOf(read(".github/actions/changes/action.yml"));
    for (const file of files) assert.equal(functionOf(read(file)), text, file);
  });
});

describe("the PATH of an own runner", { skip }, () => {
  it("has curl, jq and the base tools, and has no gh and no Node", async () => {
    const out = await start("for tool in curl jq git sed gh node npm npx sudo; do if type -P $tool > /dev/null; then echo $tool; fi; done", {});
    assert.deepEqual(out.stdout.trim().split("\n"), ["curl", "jq", "git", "sed"]);
  });
});

describe("github_read with no gh", { skip }, () => {
  const call = (args: string): string => `${functionOf(read(".github/actions/changes/action.yml"))}\ngithub_read ${args}\n`;

  it("reads a path with the token, and gives the raw text of the filter", async () => {
    const out = await start(call(`"repos/${REPO}" --jq .default_branch`), { [`/repos/${REPO}`]: { body: { default_branch: "main" } } });
    assert.equal(out.status, 0, out.log);
    assert.equal(out.stdout, "main\n");
    assert.deepEqual(requests, [{ url: `/repos/${REPO}`, token: TOKEN }]);
  });

  it("follows each next page with --paginate, and reads one page with no --paginate", async () => {
    const pages = { "/list?per_page=2": { body: [1, 2], next: "/list?per_page=2&page=2" }, "/list?per_page=2&page=2": { body: [3], next: "/list?page=3" }, "/list?page=3": { body: [{ a: 4 }] } };
    const all = await start(call("--paginate 'list?per_page=2' --jq '.[]'"), pages);
    assert.equal(all.status, 0, all.log);
    assert.equal(all.stdout, '1\n2\n3\n{"a":4}\n');
    const one = await start(call("'list?per_page=2' --jq '.[]'"), pages);
    assert.equal(one.stdout, "1\n2\n");
    assert.equal(one.urls.length, 1);
  });

  it("fails with the status and the message of GitHub, and gives no line of the pages before the failure", async () => {
    const out = await start(call("--paginate list --jq '.[]'"), { "/list": { body: [1, 2], next: "/list?page=2" }, "/list?page=2": { status: 403, body: { message: "Resource not accessible" } } });
    assert.equal(out.status, 1);
    assert.equal(out.stdout, "");
    assert.match(out.log, /^HTTP 403: Resource not accessible \(/u);
  });

  it("reads again after a short server error, and does not give the text of the error", async () => {
    const out = await start(call("list --jq '.[]'"), { "/list": [{ status: 502, body: { message: "Bad Gateway" } }, { body: [7] }] });
    assert.equal(out.status, 0, out.log);
    assert.equal(out.stdout, "7\n");
    assert.equal(out.urls.length, 2);
  });

  it("fails for a filter that does not hold, a server that does not answer, no token and a wrong call", async () => {
    const filter = await start(call("list --jq '.[].a'"), { "/list": { body: [1] } });
    assert.notEqual(filter.status, 0);
    assert.equal(filter.stdout, "");
    // Port 9 (discard) has no server
    const closed = await start(call("list"), {}, { GITHUB_API_URL: "http://127.0.0.1:9" });
    assert.notEqual(closed.status, 0);
    for (const [args, env] of [["list", { GH_TOKEN: "" }], ["", {}], ["list --jq", {}], ["list --method POST", {}]] as const) {
      const out = await start(call(args), { "/list": { body: [1] } }, env);
      assert.notEqual(out.status, 0, args);
      assert.deepEqual(out.urls, [], args);
    }
  });

  it("does not send the token to a next page of another server", async () => {
    const out = await start(call("--paginate list --jq '.[]'"), { "/list": { body: [1], next: `${api.replace("127.0.0.1", "localhost")}/steal` } });
    assert.equal(out.status, 1);
    assert.deepEqual(out.urls, ["/list"]);
  });

  it("keeps the token out of the arguments of curl", async () => {
    // A curl that is first on the PATH and writes its arguments
    const spy = `curl() { printf '%s\\n' "$@" > args; command curl "$@"; }\n`;
    const out = await start(`${spy}${call("list --jq '.[]'")}cat args\n`, { "/list": { body: [1] } });
    assert.equal(out.status, 0, out.log);
    assert.match(out.stdout, /--config/u);
    assert.ok(!out.stdout.includes(TOKEN));
    assert.equal(requests[0]?.token, TOKEN);
  });
});

describe("changes with no gh", { skip }, () => {
  const step = skip === false ? runBlock(read(".github/actions/changes/action.yml"), "    - id: match\n") : "";
  const env = { GITHUB_ACTION_PATH: join(here, "changes"), GITHUB_JOB: "changes", EVENT: "pull_request", NUMBER: "5", PULL: "", PATHS: "packages/core/src/**", IGNORE: "", BEFORE: "", GROUP_BASE: "", PUSH_FILES: "", VERSION_BUMPS: "skip" };
  const files = `/repos/${REPO}/pulls/5/files?per_page=100`;
  const bump = { filename: "packages/core/src/package.json", status: "modified", patch: '-  "version": "1.0.0",\n+  "version": "1.0.1",' };

  it("reads each page of the files of the pull request, and gives the same outputs", async () => {
    const skipped = await start(step, { [files]: { body: [{ filename: "docs/a.md", status: "modified" }, bump], next: `${files}&page=2` }, [`${files}&page=2`]: { body: [{ filename: "README.md", status: "added" }] } }, env);
    assert.equal(skipped.status, 0, skipped.log);
    assert.equal(skipped.output, "match=false\n");
    assert.match(skipped.log, /3 files\. Match: false\./u);
    // The file of the gate is on the second page
    const matched = await start(step, { [files]: { body: [{ filename: "docs/a.md", status: "modified" }], next: `${files}&page=2` }, [`${files}&page=2`]: { body: [{ filename: "x.md", previous_filename: "packages/core/src/a.ts", status: "renamed" }] } }, env);
    assert.equal(matched.output, "match=true\n", matched.log);
  });

  it("never skips after a failed read: a pull_request run fails, and each other run starts the gate", async () => {
    const failed = await start(step, { [files]: { body: [{ filename: "docs/a.md", status: "modified" }], next: `${files}&page=2` }, [`${files}&page=2`]: { status: 403 } }, env);
    assert.notEqual(failed.status, 0);
    assert.equal(failed.output, "");
    const dispatched = { ...env, EVENT: "workflow_dispatch", NUMBER: "", PULL: "5" };
    const noHead = await start(step, {}, dispatched);
    assert.equal(noHead.status, 0, noHead.log);
    assert.equal(noHead.output, "match=true\n");
    const noFiles = await start(step, { [`/repos/${REPO}/pulls/5`]: { body: { head: { sha: HEAD } } } }, dispatched);
    assert.equal(noFiles.output, "match=true\n", noFiles.log);
    assert.match(noFiles.log, /The read of the files of #5 failed\. So the gate runs\./u);
    const noCompare = await start(step, {}, { ...env, EVENT: "merge_group", GROUP_BASE: BEFORE });
    assert.equal(noCompare.output, "match=true\n", noCompare.log);
    assert.match(noCompare.log, /The read of the files of the merge group failed\. So the gate runs\./u);
  });

  it("reads the pull request of a dispatched run, and the comparison of a push", async () => {
    const pull = await start(step, { [`/repos/${REPO}/pulls/5`]: { body: { head: { sha: HEAD } } }, [files]: { body: [{ filename: "docs/a.md", status: "modified" }] } }, { ...env, EVENT: "workflow_dispatch", NUMBER: "", PULL: "5" });
    assert.equal(pull.output, "match=false\n", pull.log);
    const push = { ...env, EVENT: "push", NUMBER: "", BEFORE, PUSH_FILES: "true" };
    const compare = `/repos/${REPO}/compare/${BEFORE}...${HEAD}`;
    const docs = await start(step, { [compare]: { body: { status: "ahead", files: [{ filename: "docs/a.md", status: "modified" }] } } }, push);
    assert.equal(docs.output, "match=false\n", docs.log);
    const forced = await start(step, { [compare]: { body: { status: "diverged", files: [{ filename: "docs/a.md", status: "modified" }] } } }, push);
    assert.equal(forced.output, "match=true\n", forced.log);
    assert.match(forced.log, /\(status "diverged"\)/u);
  });
});

describe("green-main with no gh", { skip }, () => {
  const step = skip === false ? runBlock(read(".github/actions/green-main/action.yml"), "    - id: find\n") : "";
  const env = { GITHUB_ACTION_PATH: join(here, "green-main"), WORKFLOW: "ci.yml", BRANCH: "main", COMMIT: "", PENDING: "head" };
  const commit = { [`/repos/${REPO}/commits/main`]: { body: { sha: HEAD } } };
  const runs = `/repos/${REPO}/actions/workflows/ci.yml/runs`;
  const ofHead = `${runs}?head_sha=${HEAD}&event=push&per_page=20`;
  const passed = `${runs}?branch=main&event=push&status=success&per_page=1`;
  const run = (status: string, conclusion: string | null): unknown => ({ status, conclusion, head_sha: HEAD });

  it("gives each state of the newest commit, and the last commit that passed for a red one", async () => {
    const last = { [passed]: { body: { workflow_runs: [{ head_sha: BEFORE }] } } };
    const cases = [
      [[run("completed", "success")], "green", HEAD],
      [[run("in_progress", null), run("completed", "failure")], "running", HEAD],
      [[], "none", HEAD],
      [[run("completed", "success"), run("completed", "failure")], "red", BEFORE],
    ] as const;
    for (const [list, state, sha] of cases) {
      const out = await start(step, { ...commit, ...last, [ofHead]: { body: { workflow_runs: list } } }, env);
      assert.equal(out.status, 0, out.log);
      assert.equal(out.output, `sha=${sha}\nstate=${state}\n`);
    }
  });

  it("fails for a failed read of the runs, and for a branch with no passed run", async () => {
    const unread = await start(step, commit, env);
    assert.notEqual(unread.status, 0);
    assert.equal(unread.output, "");
    const none = await start(step, { ...commit, [ofHead]: { body: { workflow_runs: [run("completed", "failure")] } }, [passed]: { body: { workflow_runs: [] } } }, env);
    assert.equal(none.status, 1);
    assert.match(none.log, /::error::ci\.yml has no passed run on main\./u);
  });
});

describe("release-check with no gh: the changed paths of the pull request", { skip }, () => {
  const step = skip === false ? runBlock(read(".github/actions/release-check/action.yml"), "    - name: Changed paths of the pull request\n") : "";
  const files = `/repos/${REPO}/pulls/5/files`;

  it("gives both names of a moved file, and fails for a failed read", async () => {
    const env = { GITHUB_ACTION_PATH: join(here, "release-check"), GIVEN: "", PR: "5", FOLDER: "." };
    const run = `RELEASE_CHECK_DIR="$PWD"\n${step}cat changed.txt\n`;
    const out = await start(run, { [files]: { body: [{ filename: "b.ts", previous_filename: "a.ts" }], next: `${files}?page=2` }, [`${files}?page=2`]: { body: [{ filename: "c.ts" }] } }, env);
    assert.equal(out.status, 0, out.log);
    assert.equal(out.stdout, "The pull request changes 3 paths.\nb.ts\na.ts\nc.ts\n");
    const failed = await start(run, {}, env);
    assert.equal(failed.status, 1);
    assert.match(failed.log, /GitHub did not give the changed files of pull request 5\./u);
  });
});

describe("gate-summary with no gh", { skip }, () => {
  const step = skip === false ? runBlock(read(".github/actions/gate-summary/action.yml"), "    - name: Each job of the gate passed\n") : "";
  const env = { GITHUB_ACTION_PATH: join(here, "gate-summary"), GITHUB_WORKFLOW: "Speed", CHANGES: "changes", ALLOW_SKIP: "", SHA: HEAD, LAST_RESULT: "speed=Speed run", NEEDS: JSON.stringify({ changes: { result: "success", outputs: { match: "true" } }, speed: { result: "skipped", outputs: {} } }) };
  const checks = `/repos/${REPO}/commits/${HEAD}/check-runs?per_page=100&filter=all`;
  const check = (conclusion: string): Answer => ({ body: { check_runs: [{ name: "Speed run", status: "completed", conclusion, completed_at: "2026-12-23T10:00:00Z", html_url: "https://example.com/1" }] } });

  it("passes for a passed last result, fails for a failed one, and does not pass a failed read as a pass", async () => {
    const pass = await start(step, { [checks]: check("success") }, env);
    assert.equal(pass.status, 0, pass.log);
    const fail = await start(step, { [checks]: check("failure") }, env);
    assert.equal(fail.status, 1, fail.log);
    const unread = await start(step, { [checks]: { status: 401, body: { message: "Bad credentials" } } }, env);
    assert.equal(unread.status, 1, unread.log);
    assert.match(unread.log, /HTTP 401: Bad credentials/u);
  });
});

describe("nightly-tick with no gh", { skip }, () => {
  const step = skip === false ? runBlock(read(".github/actions/nightly-tick/action.yml"), "    - id: tick\n") : "";
  const env = { GITHUB_ACTION_PATH: join(here, "nightly-tick"), GITHUB_WORKFLOW_REF: `${REPO}/.github/workflows/night.yml@refs/heads/main`, GITHUB_RUN_ID: "9", EVENT: "schedule", AFTER: "00:00", JOB: "night" };
  // The step takes the day from the program date, which keeps the real time in the daily run with a moved clock
  const day = (shift: number): string => new Date(realNow() + shift * 86_400_000).toISOString().slice(0, 10);
  const jobs = "/actions/runs/7/jobs?per_page=100";
  /** The answers of a day with the run 7, whose job "night" has the conclusion. A test at midnight UTC reads the next day. */
  const answersOf = (conclusion: string | undefined): Record<string, Answer> => ({
    ...Object.fromEntries([0, 1].map((shift) => [
      `/repos/${REPO}/actions/workflows/night.yml/runs?event=schedule&created=%3E%3D${day(shift)}T00%3A00%3A00Z&per_page=100`,
      { body: { workflow_runs: [{ id: 9, created_at: `${day(shift)}T00:00:00Z` }, { id: 7, created_at: `${day(shift)}T00:00:00Z` }] } },
    ])),
    ...(conclusion === undefined ? {} : {
      [`/repos/${REPO}${jobs}`]: { body: { jobs: [{ name: "tick", status: "completed", conclusion: "success" }] }, next: `/repos/${REPO}${jobs}&page=2` },
      [`/repos/${REPO}${jobs}&page=2`]: { body: { jobs: [{ name: "night", status: "completed", conclusion }] } },
    }),
  });

  it("starts the night run when a run of the day skipped the job, and not again when a run ran it", async () => {
    for (const [conclusion, due] of [["skipped", "true"], ["success", "false"], ["failure", "false"]] as const) {
      const out = await start(step, answersOf(conclusion), env);
      assert.equal(out.status, 0, out.log);
      assert.equal(out.output, `due=${due}\n`, conclusion);
      assert.equal(out.urls.length, 3, "The step does not read the jobs of its own run");
    }
  });

  it("fails for a failed read of the runs or of the jobs, so the next tick reads again", async () => {
    for (const [given, message] of [[{}, "schedule runs of night\\.yml"], [answersOf(undefined), "jobs of the run 7"]] as const) {
      const out = await start(step, given, env);
      assert.equal(out.status, 1, out.log);
      assert.equal(out.output, "");
      assert.match(out.log, new RegExp(`::error title=nightly-tick::The read of the ${message} failed`, "u"));
    }
  });
});

describe("changeset-check with no gh", { skip }, () => {
  it("reads the live labels of the pull request, and uses the labels of the event for a failed read", async () => {
    const module = JSON.stringify(join(here, "changeset-check", "check.ts"));
    const code = `import { resolveLabels } from ${module}; console.log(JSON.stringify(resolveLabels(process.env)));`;
    const script = `"${process.execPath}" --input-type=module -e '${code}'\n`;
    const env = { LABELS: '["old"]', PULL_NUMBER: "5", REPOSITORY: REPO };
    const live = await start(script, { [`/repos/${REPO}/issues/5/labels?per_page=100`]: { body: [{ name: "no-changeset" }, { name: "a b" }] } }, env);
    assert.deepEqual(JSON.parse(live.stdout), { labels: ["no-changeset", "a b"], source: "live" }, live.log);
    const failed = JSON.parse((await start(script, {}, env)).stdout) as { labels: string[]; source: string; warning: string };
    assert.deepEqual([failed.labels, failed.source], [["old"], "event"]);
    assert.match(failed.warning, /The live read of the labels failed/u);
  });
});

describe("build-ref with no gh", { skip }, () => {
  it("reads the default branch, then starts its script", async () => {
    const step = runBlock(read(".github/actions/build-ref/action.yml"), "    - id: ref\n");
    // The Node of the step comes from the setup before it. Here a function tells the start of the script.
    const out = await start(`node() { echo "node $1 $DEFAULT_BRANCH"; }\n${step}`, { [`/repos/${REPO}`]: { body: { default_branch: "trunk" } } }, { GITHUB_ACTION_PATH: join(here, "build-ref"), REF: "ref.ts", STATE: "", PENDING: "head" });
    assert.equal(out.status, 0, out.log);
    assert.equal(out.stdout, "node ref.ts trunk\n");
  });
});

describe("the step No open release of reusable-ci.yml with no gh", { skip }, () => {
  const step = skip === false ? runBlock(read(".github/workflows/reusable-ci.yml"), "      - id: window\n") : "";
  const runs = `/repos/${REPO}/actions/workflows/release.yml/runs?branch=main&per_page=20`;
  // A repository whose last commit changes a workflow file
  const repo = [
    "git init -q -b main . && git config user.email a@example.com && git config user.name a && git config commit.gpgsign false",
    "mkdir -p .github/workflows && echo 1 > .github/workflows/release.yml && git add .github && git commit -q -m one",
    "echo 2 > .github/workflows/release.yml && git add .github && git commit -q -m two",
    "",
  ].join("\n");
  const env = { BASE: "main", GITHUB_WORKSPACE: "" };
  const run = async (given: Record<string, Answer>): Promise<Outcome> => {
    const workspace = mkdtempSync(join(folder, "workspace-"));
    mkdirSync(join(workspace, ".release-template"));
    symlinkSync(join(root, ".github"), join(workspace, ".release-template", ".github"));
    return start(`${repo}${step}`, given, { ...env, GITHUB_WORKSPACE: workspace });
  };

  it("fails while a release run is open, passes with none, and warns for a failed read", async () => {
    const list = (status: string): Answer => ({ body: { workflow_runs: [{ status, html_url: "https://example.com/7" }] } });
    const open = await run({ [runs]: list("in_progress") });
    assert.equal(open.status, 1, open.log);
    assert.match(open.log, /::error::A release\.yml run of main is open: https:\/\/example\.com\/7\./u);
    const closed = await run({ [runs]: list("completed") });
    assert.equal(closed.status, 0, closed.log);
    assert.match(closed.log, /No release\.yml run of main is open\./u);
    const unread = await run({});
    assert.equal(unread.status, 0, unread.log);
    assert.match(unread.log, /::warning::The job cannot read the runs of release\.yml\./u);
  });
});
