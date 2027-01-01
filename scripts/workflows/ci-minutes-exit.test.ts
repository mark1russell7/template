// The exit code of the read of the CI minutes (scripts/ci-minutes/main.ts), from the start of the script to its end. A
// fake `gh` gives one repository with one run. A miss of the selector must fail the read, with and without --strict.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { after, test } from "node:test";
import { exitCode } from "../ci-minutes/selection.ts";

const main = resolve(import.meta.dirname, "..", "ci-minutes", "main.ts");
const temp = mkdtempSync(join(tmpdir(), "ci-minutes-exit-"));
after(() => rmSync(temp, { recursive: true, force: true }));

const at = (minute: number): string => new Date(Date.UTC(2026, 0, 1, 0, minute)).toISOString();

/** The selection of the run: the job checks starts one of two test files, and the job coverage does not start. */
const SELECTION = {
  format: "selection/1",
  base: "a".repeat(40),
  head: "b".repeat(40),
  everything: false,
  jobs: [{ job: "checks", run: true }, { job: "coverage", run: false }],
  tests: { everything: false, because: { kind: "files" }, count: 2, selected: [{ path: "src/page.test.ts", via: "src/page.ts" }], scans: [] },
};

/** This function starts the script on one run. `failed` is the test file that fails in the job checks, and `coverage` is the end of the job coverage. */
function read(failed: string | undefined, coverage: string, args: readonly string[] = []): { status: number | null; out: string; misses: number } {
  const folder = mkdtempSync(join(temp, "run-"));
  const bin = join(folder, "bin");
  mkdirSync(bin);
  const step = { name: "Scripts", conclusion: "success", started_at: at(1), completed_at: at(3) };
  const job = (id: number, name: string, conclusion: string): object => ({ id, name, runner_name: "runner", conclusion, created_at: at(0), started_at: at(1), completed_at: at(3), steps: [step] });
  const answers = {
    limit: { remaining: 5000, reset: 0 },
    repo: { owner: "example", name: "demo", default_branch: "main", fork: false },
    run: { id: 1, name: "CI", event: "pull_request", status: "completed", conclusion: "success", created_at: at(0), pull_requests: [{ number: 7 }], total_count: 1 },
    jobs: [job(1, "ci / checks (ubuntu-latest, node 26)", failed === undefined ? "success" : "failure"), job(2, "ci / coverage", coverage)],
    log: failed === undefined ? "" : `2026-01-01T00:01:00.0000000Z  FAIL  ${failed} > fails\n`,
    selection: SELECTION,
  };
  const gh = `#!/usr/bin/env node
const { mkdirSync, writeFileSync } = require("node:fs");
const answers = ${JSON.stringify(answers)};
const args = process.argv.slice(2);
const path = args.find((arg) => /^(users|repos)\\/|^rate_limit$/.test(arg)) ?? "";
const say = (...values) => console.log(values.map((value) => JSON.stringify(value)).join("\\n"));
if (args[0] === "run") {
  const folder = args[args.indexOf("--dir") + 1] + "/selection";
  mkdirSync(folder, { recursive: true });
  writeFileSync(folder + "/selection.json", JSON.stringify(answers.selection));
} else if (path === "rate_limit") say(answers.limit);
else if (path.startsWith("users/")) say(answers.repo);
else if (path.includes("/logs")) process.stdout.write(answers.log);
else if (path.includes("/jobs?")) say(...answers.jobs);
else if (path.includes("/actions/runs?")) say(answers.run);
else if (path.includes("/files?")) say("src/page.ts");
else if (path.includes("/contents/packages")) say("core");
else { console.error("the fake gh has no answer for " + args.join(" ")); process.exit(1); }
`;
  writeFileSync(join(bin, "gh"), gh, { mode: 0o755 });
  const out = join(folder, "out");
  const env = { ...process.env, PATH: `${bin}${delimiter}${process.env["PATH"] ?? ""}`, GITHUB_STEP_SUMMARY: "" };
  const run = spawnSync(process.execPath, [main, "--owners", "example", "--sample", "1", "--out", out, ...args], { encoding: "utf8", env });
  assert.equal(run.stderr, "", run.stderr);
  const { summary } = JSON.parse(readFileSync(join(out, "selection.json"), "utf8")) as { summary: { all: { runs: number }; misses: unknown[] } };
  assert.equal(summary.all.runs, 1, "the read must read the selection of the run");
  return { status: run.status, out: run.stdout, misses: summary.misses.length };
}

test("a failed test file that the selection skips fails the read, and an error names the file", () => {
  const { status, out, misses } = read("src/other.test.ts", "success");
  assert.deepEqual([status, misses], [1, 1]);
  assert.match(out, /^::error title=Selection%3A a miss::demo run 1: the selection skips src\/other\.test\.ts, and it failed\.$/m);
});

test("a failed job that the selection skips fails the read, and an error names the job", () => {
  const { status, out } = read(undefined, "failure", ["--strict"]);
  assert.equal(status, 1);
  assert.match(out, /^::error title=Selection%3A a miss::demo run 1: the selection skips the job ci \/ coverage, and it failed\.$/m);
});

test("a run whose failures the selection starts is a pass", () => {
  assert.deepEqual([read("src/page.test.ts", "success", ["--strict"]).status, read(undefined, "success", ["--strict"]).status], [0, 0]);
});

test("the exit code: a miss always fails, and a repository with no read fails only a strict read", () => {
  const code = (strict: boolean, notRead: number, misses: number): number => exitCode({ strict, notRead, misses });
  assert.deepEqual([code(false, 0, 0), code(true, 0, 0), code(false, 1, 0), code(true, 1, 0), code(false, 0, 1), code(true, 0, 1)], [0, 0, 0, 1, 1, 1]);
});
