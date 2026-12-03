// Tests the steps of the action "pass-stamp" (pass-stamp/action.yml) with a real git repository. The steps stamp and
// read need jq. A computer with no bash or no jq skips the cases (on Windows, only the bash of Git for Windows counts).
// CI skips none. The two steps of the cache are actions/cache, and this test does not start them.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { after, describe, it } from "node:test";

const here = import.meta.dirname;
const root = resolve(here, "..", "..");
const actionDir = resolve(root, ".github/actions/pass-stamp");
const action = readFileSync(join(actionDir, "action.yml"), "utf8");

const ci = process.env["CI"] !== undefined;
const uname = spawnSync("bash", ["-c", "uname -s"], { encoding: "utf8" });
const hasBash = uname.status === 0 && (process.platform !== "win32" || /^(MINGW|MSYS|CYGWIN)/u.test(uname.stdout));
const hasJq = spawnSync("jq", ["--version"]).status === 0;
const skip = (!hasBash || !hasJq) && !ci ? "bash or jq is not installed" : false;

/** This function gives the script of the step `id`: the block of its key run, with the indent of the block removed. */
function stepScript(id: string): string {
  const step = action.indexOf(`\n    - id: ${id}\n`);
  assert.ok(step >= 0, `The action has the step ${id}.`);
  const key = "\n      run: |\n";
  const run = action.indexOf(key, step);
  assert.ok(run > step, `The step ${id} has a run block.`);
  const lines: string[] = [];
  for (const line of action.slice(run + key.length).split("\n")) {
    if (line !== "" && !line.startsWith("        ")) break;
    lines.push(line.slice(8));
  }
  return lines.join("\n");
}

const dirs: string[] = [];
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

const bashPath = (path: string): string => (process.platform === "win32" ? spawnSync("cygpath", ["-u", path], { encoding: "utf8" }).stdout.trim() || path : path);

const git = (cwd: string, ...args: string[]): string => {
  const result = spawnSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false", "-c", "core.autocrlf=false", ...args], { cwd, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
};

/** A new repository with one commit for each entry of `commits`: the files that the commit writes, with their text. */
function repository(commits: readonly Record<string, string>[]): string {
  const dir = mkdtempSync(join(tmpdir(), "pass-stamp-"));
  dirs.push(dir);
  const repo = join(dir, "repo");
  mkdirSync(repo);
  git(repo, "init", "-q", "-b", "main");
  for (const [index, files] of commits.entries()) {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(repo, path)), { recursive: true });
      writeFileSync(join(repo, path), text);
    }
    git(repo, "add", "-A");
    git(repo, "commit", "-q", "--allow-empty", "-m", `commit ${String(index)}`);
  }
  return repo;
}

/** This function starts a step script in `cwd`, and gives the lines of its outputs as a map. */
function runStep(id: string, cwd: string, env: Record<string, string>): { readonly outputs: Map<string, string>; readonly stdout: string } {
  const dir = mkdtempSync(join(tmpdir(), "pass-stamp-run-"));
  dirs.push(dir);
  const output = join(dir, "output");
  writeFileSync(output, "");
  const result = spawnSync("bash", ["-c", stepScript(id)], {
    cwd,
    encoding: "utf8",
    env: { ...process.env, GITHUB_OUTPUT: bashPath(output), GITHUB_ACTION_PATH: bashPath(actionDir), RUNNER_TEMP: bashPath(dir), ...env },
  });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  const outputs = new Map<string, string>();
  for (const line of readFileSync(output, "utf8").split("\n")) {
    const at = line.indexOf("=");
    if (at > 0) {
      assert.ok(!outputs.has(line.slice(0, at)), `The step writes ${line.slice(0, at)} one time.`);
      outputs.set(line.slice(0, at), line.slice(at + 1));
    }
  }
  return { outputs, stdout: result.stdout };
}

const PATHS = "packages/lab/**\n!packages/lab/**/*.md\npnpm-lock.yaml\n.github/workflows/lab.yml";
const BASE: Record<string, string> = {
  "packages/lab/src/a.ts": "export const a = 1;\n",
  "packages/lab/README.md": "# lab\n",
  "packages/other/b.ts": "export const b = 1;\n",
  "pnpm-lock.yaml": "lockfileVersion: '9.0'\n",
  ".github/workflows/lab.yml": "name: Lab\n",
};

/** The stamp of the step stamp in `repo`, or "" for no stamp. */
const stampOf = (repo: string, env: Record<string, string> = {}): string => {
  const { outputs } = runStep("stamp", repo, { EVENT: "schedule", NAME: "lab", PATHS, EXTRA: "", COMMITS: "", ...env });
  const stamp = outputs.get("stamp");
  assert.ok(stamp !== undefined, "The step writes the output stamp.");
  return stamp;
};

describe("pass-stamp: the stamp of the inputs", { skip }, () => {
  it("gives a stamp of 64 hex digits, and the same stamp for the same inputs in two repositories", () => {
    const one = stampOf(repository([BASE]));
    assert.match(one, /^[0-9a-f]{64}$/u);
    assert.equal(stampOf(repository([BASE])), one);
  });

  it("keeps the stamp for a change of a file that the patterns do not keep", () => {
    const before = stampOf(repository([BASE]));
    assert.equal(stampOf(repository([BASE, { "packages/other/b.ts": "export const b = 2;\n" }])), before);
    assert.equal(stampOf(repository([BASE, { "packages/lab/README.md": "# the lab\n" }])), before, "A pattern with ! takes the Markdown out.");
  });

  it("moves the stamp for each kept input: the code, the lock file, the workflow, a new file and a removed file", () => {
    const before = stampOf(repository([BASE]));
    const changes: Record<string, string>[] = [
      { "packages/lab/src/a.ts": "export const a = 2;\n" },
      { "pnpm-lock.yaml": "lockfileVersion: '9.1'\n" },
      { ".github/workflows/lab.yml": "name: Lab 2\n" },
      { "packages/lab/src/c.ts": "export const c = 1;\n" },
    ];
    for (const change of changes) assert.notEqual(stampOf(repository([BASE, change])), before, JSON.stringify(change));
    const removed = repository([BASE]);
    git(removed, "rm", "-q", "packages/lab/src/a.ts");
    git(removed, "commit", "-q", "-m", "remove");
    assert.notEqual(stampOf(removed), before);
  });

  it("moves the stamp for a change of the extra inputs, and reads them line by line", () => {
    const repo = repository([BASE]);
    const one = stampOf(repo, { EXTRA: "ubuntu-26.04\nnode 26" });
    assert.notEqual(stampOf(repo, { EXTRA: "ubuntu-24.04\nnode 26" }), one);
    assert.equal(stampOf(repo, { EXTRA: "  ubuntu-26.04  \n\nnode 26\n" }), one, "Space at the ends of a line and empty lines do not count.");
  });

  it("puts the base commit of a pull request in the stamp: a change of the base alone moves it", () => {
    const repo = repository([BASE, { "packages/lab/src/a.ts": "export const a = 2;\n" }, { "packages/lab/src/a.ts": "export const a = 3;\n" }]);
    const pull = stampOf(repo, { EVENT: "pull_request" });
    assert.notEqual(pull, stampOf(repo), "A pull request stamps two trees, another event one tree.");
    assert.equal(stampOf(repo, { EVENT: "pull_request", COMMITS: "HEAD HEAD^1" }), pull);
    assert.notEqual(stampOf(repo, { EVENT: "pull_request", COMMITS: "HEAD HEAD^1^1" }), pull);
  });

  it("gives no stamp for each fault, so the gate runs", () => {
    const single = repository([BASE]);
    assert.equal(stampOf(single, { EVENT: "pull_request" }), "", "A checkout of depth 1 has no HEAD^1.");
    assert.equal(stampOf(single, { NAME: "" }), "");
    assert.equal(stampOf(single, { NAME: "lab/x" }), "");
    assert.equal(stampOf(single, { PATHS: "!packages/**\n# a comment" }), "", "Patterns that keep no file are a fault.");
    assert.equal(stampOf(single, { COMMITS: "nothing" }), "");
    const plain = mkdtempSync(join(tmpdir(), "pass-stamp-plain-"));
    dirs.push(plain);
    assert.equal(stampOf(plain), "", "A folder that is not a git checkout.");
  });

  it("reads paths with spaces, quotes and other scripts as their own text", () => {
    const odd = { ...BASE, "packages/lab/data/a b 'c' é.json": "{}\n" };
    const before = stampOf(repository([odd]));
    assert.notEqual(stampOf(repository([odd, { "packages/lab/data/a b 'c' é.json": "[]\n" }])), before);
  });
});

describe("pass-stamp: the record of a pass", { skip }, () => {
  const STAMP = "a".repeat(64);
  const record = (text: string): string => {
    const dir = mkdtempSync(join(tmpdir(), "pass-stamp-record-"));
    dirs.push(dir);
    writeFileSync(join(dir, "pass.json"), text);
    return bashPath(join(dir, "pass.json"));
  };
  const read = (env: Record<string, string>): Map<string, string> => runStep("read", root, env).outputs;

  it("gives the run of a record of the same stamp", () => {
    const outputs = read({ HIT: "true", STAMP, RECORD: record(JSON.stringify({ stamp: STAMP, run: "https://example.com/run/1" })) });
    assert.equal(outputs.get("hit"), "true");
    assert.equal(outputs.get("run"), "https://example.com/run/1");
  });

  it("gives no hit for a miss, a record of another stamp, a broken record or no stamp", () => {
    const good = record(JSON.stringify({ stamp: STAMP, run: "https://example.com/run/1" }));
    assert.equal(read({ HIT: "", STAMP, RECORD: good }).get("hit"), "false");
    assert.equal(read({ HIT: "false", STAMP, RECORD: good }).get("hit"), "false");
    assert.equal(read({ HIT: "true", STAMP: "b".repeat(64), RECORD: good }).get("hit"), "false");
    assert.equal(read({ HIT: "true", STAMP, RECORD: record("{") }).get("hit"), "false");
    assert.equal(read({ HIT: "true", STAMP, RECORD: record(JSON.stringify({ stamp: STAMP })) }).get("hit"), "false");
    assert.equal(read({ HIT: "true", STAMP: "", RECORD: good }).get("hit"), "false");
  });

  it("writes a record only for a stamp of 64 hex digits and a name", () => {
    const dir = mkdtempSync(join(tmpdir(), "pass-stamp-write-"));
    dirs.push(dir);
    const env = { NAME: "lab", STAMP, RUN: "https://example.com/run/2", SHA: "c".repeat(40), EVENT: "pull_request", RECORD: bashPath(join(dir, "lab")) };
    assert.equal(runStep("write", root, env).outputs.get("save"), "true");
    assert.deepEqual(JSON.parse(readFileSync(join(dir, "lab", "pass.json"), "utf8")), { stamp: STAMP, run: env.RUN, sha: env.SHA, event: "pull_request" });
    assert.equal(runStep("write", root, { ...env, STAMP: "" }).outputs.get("save"), "false");
    assert.equal(runStep("write", root, { ...env, STAMP: "A".repeat(64) }).outputs.get("save"), "false");
    assert.equal(runStep("write", root, { ...env, NAME: "" }).outputs.get("save"), "false");
  });
});

describe("pass-stamp: the form of the action", () => {
  it("restores and saves the record under one key, and reads the cache only with a stamp", () => {
    assert.match(action, /key: pass-\$\{\{ inputs\.name \}\}-\$\{\{ steps\.stamp\.outputs\.stamp \}\}/u);
    assert.match(action, /key: pass-\$\{\{ inputs\.name \}\}-\$\{\{ inputs\.stamp \}\}/u);
    assert.match(action, /if: inputs\.mode == 'check' && steps\.stamp\.outputs\.stamp != ''/u);
    assert.match(action, /if: inputs\.mode == 'save' && steps\.write\.outputs\.save == 'true'/u);
  });
});
