// Tests of the action data-stamps with the input base: a fault fails a change only when the change causes it. Each case
// starts the script of the step in a repository of its own, with the bundle of the gate.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import { realNow } from "../../scripts/workflows/real-now.ts";
import { runBlock } from "../../scripts/workflows/run-block.ts";

const script = runBlock(
  readFileSync(join(import.meta.dirname, "data-stamps/action.yml"), "utf8"),
  "    - name: Data stamps of the measured pages\n",
);
const folders: string[] = [];
after(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

/** This function gives the file of stamps of one page with one run. The limit of the page is 30 days. */
function stamps(id: string, date: string): string {
  const run = {
    id,
    url: `https://example.com/${id}`,
    date,
    engines: { redis: "7.4" },
    commit: "abcdef0123456789abcdef0123456789abcdef01",
  };
  const limit = {
    days: 30,
    reason: "The runs are heavy.",
    workflow: "stamps-fixture.yml",
    ruling: "https://example.com/ruling",
  };
  return JSON.stringify({
    schema: "data-stamp/1",
    pages: [{ page: "index.html", study: true, limit, runs: [run] }],
  });
}

const DAY = 86_400_000;
// The step starts with an environment of its own, so it has the real time, also in the daily run with a moved clock
const now = realNow();
const FRESH = stamps("8", new Date(now - DAY).toISOString());
const OLD = stamps("7", new Date(now - 200 * DAY).toISOString());
const OLDER = stamps("6", new Date(now - 230 * DAY).toISOString());

/** This function gives a repository with the branch main at a base with old data, on the branch `change`. */
function repository() {
  const root = mkdtempSync(join(tmpdir(), "data-stamps-"));
  folders.push(root);
  const git = (...args: string[]): string => {
    const done = spawnSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", ...args], {
      cwd: root,
      encoding: "utf8",
    });
    assert.equal(done.status, 0, done.stderr);
    return done.stdout.trim();
  };
  const commit = (text: string, data?: string): string => {
    if (data !== undefined) writeFileSync(join(root, "stamps.json"), data);
    git("add", ".");
    git("commit", "-q", "--allow-empty", "-m", text);
    return git("rev-parse", "HEAD");
  };
  git("init", "-q", "-b", "main");
  writeFileSync(join(root, "stamps-fixture.yml"), 'on:\n  schedule:\n    - cron: "0 5 * * *"\n');
  const base = commit("A base with old data", OLD);
  git("update-ref", "refs/remotes/origin/main", base);
  git("switch", "-q", "-c", "change");
  return { root, git, commit, base };
}

/** This function starts the step in a repository and gives its exit code, its output and the count of base builds. */
function check(root: string, head: string, env: Record<string, string> = {}) {
  const built = join(root, ".git/base-builds");
  const done = spawnSync("bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", script], {
    cwd: root,
    encoding: "utf8",
    env: {
      PATH: process.env["PATH"] ?? "",
      HOME: root,
      TMPDIR: join(root, ".git"),
      GITHUB_ACTION_PATH: join(import.meta.dirname, "data-stamps"),
      GITHUB_STEP_SUMMARY: join(root, ".git/summary"),
      GITHUB_REF: "refs/heads/change",
      STAMPS: "stamps.json",
      CONFIG_SHA: head,
      BASE: "auto",
      BUILD: `echo "token=\${GITHUB_TOKEN:-none}" >> "${built}"`,
      TOKEN: "",
      EVENT: "push",
      DEFAULT_BRANCH: "main",
      PULL_BASE_REF: "",
      GROUP_BASE: "",
      ...env,
    },
  });
  const builds = existsSync(built) ? readFileSync(built, "utf8").trim().split("\n") : [];
  return { status: done.status, text: done.stdout + done.stderr, builds };
}

describe("data-stamps with a base", () => {
  it("passes a change that does not touch the old data, and fails the same change with no base", () => {
    const { root, commit, git } = repository();
    const head = commit("A change of the text");
    const against = check(root, head);
    assert.equal(against.status, 0, against.text);
    assert.equal(against.builds.length, 1);
    assert.equal(git("worktree", "list").split("\n").length, 1, "The worktree of the base is gone.");
    assert.equal(check(root, head, { BASE: "" }).status, 1);
  });

  it("fails a change to an older run", () => {
    const { root, commit } = repository();
    const result = check(root, commit("A change to an older run", OLDER));
    assert.equal(result.status, 1, result.text);
    assert.equal(result.builds.length, 1);
  });

  it("builds no base for a change with no fault", () => {
    const { root, commit } = repository();
    const result = check(root, commit("A change to a new run", FRESH));
    assert.equal(result.status, 0, result.text);
    assert.deepEqual(result.builds, []);
  });

  it("takes the first parent of the merge commit in a pull request", () => {
    const { root, commit, git } = repository();
    commit("A change of the text");
    git("switch", "-q", "main");
    commit("The base branch moves");
    git("merge", "-q", "--no-ff", "-m", "The merge commit", "change");
    git("update-ref", "-d", "refs/remotes/origin/main");
    const env = { EVENT: "pull_request", GITHUB_REF: "refs/pull/1/merge", PULL_BASE_REF: "main" };
    const result = check(root, git("rev-parse", "HEAD"), env);
    assert.equal(result.status, 0, result.text);
    assert.equal(result.builds.length, 1);
  });

  it("takes the base commit of a merge group", () => {
    const { root, commit, base } = repository();
    const result = check(root, commit("A change"), { EVENT: "merge_group", GROUP_BASE: base });
    assert.equal(result.status, 0, result.text);
    assert.equal(result.builds.length, 1);
  });

  it("checks all the rules on the default branch", () => {
    const { root, base } = repository();
    const result = check(root, base, { GITHUB_REF: "refs/heads/main" });
    assert.equal(result.status, 1, result.text);
    assert.deepEqual(result.builds, []);
  });

  it("checks all the rules, with a warning, when the base does not build", () => {
    const { root, commit } = repository();
    const result = check(root, commit("A change of the text"), { BUILD: "false\ntrue" });
    assert.equal(result.status, 1, result.text);
    assert.match(result.text, /::warning::The base [0-9a-f]{7} does not build/u);
  });

  it("gives the build of the base a token only when the input token has one", () => {
    const { root, commit } = repository();
    const head = commit("A change of the text");
    check(root, head, { GITHUB_TOKEN: "of-the-gate" });
    const result = check(root, head, { GITHUB_TOKEN: "of-the-gate", TOKEN: "of-the-build" });
    assert.deepEqual(result.builds, ["token=none", "token=of-the-build"]);
  });

  it("gets from pages-build an install script that is beside the action", () => {
    const pages = readFileSync(join(import.meta.dirname, "pages-build/action.yml"), "utf8");
    const install = /node "\$GITHUB_ACTION_PATH\/(.*install\.ts)"/u.exec(pages)?.[1];
    assert.ok(install !== undefined && existsSync(join(import.meta.dirname, "data-stamps", install)));
  });

  it("refuses a base with no build", () => {
    const { root, commit } = repository();
    const result = check(root, commit("A change of the text"), { BUILD: "" });
    assert.equal(result.status, 1);
    assert.match(result.text, /needs the input build/u);
  });
});
