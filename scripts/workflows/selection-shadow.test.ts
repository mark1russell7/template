// Tests of the shadow read of the selector (scripts/ci-minutes/selection.ts): the failed test files of a log, the saved
// time, the misses, the bound of the miss rate, and the repositories that can turn the skip on.
import assert from "node:assert/strict";
import { test } from "node:test";
import { type Selection, select } from "../../packages/conventions/src/select.ts";
import type { JobRecord } from "../ci-minutes/ci-minutes.ts";
import { type ShadowRecord, FLEET_RUNS, REPO_RUNS, failedTests, isJob, renderShadow, shadowRecord, shadowSummary } from "../ci-minutes/selection.ts";

const ABOUT = { repo: "demo", run: 1, pr: 7 };

const record = (over: Partial<JobRecord>): JobRecord => ({ repo: "demo", workflow: "CI", run: 1, pr: 7, id: 1, job: "ci / checks (ubuntu-latest, node 26)", conclusion: "success", queueMs: 0, ms: 120_000, minutes: 2, steps: [], ...over });

/** The selection of a change of one private package: it skips the jobs of the release. */
const SITE: Selection = select({
  base: "a".repeat(40),
  head: "b".repeat(40),
  files: [{ path: "site/src/page.ts", status: "M" }],
  root: "",
  packages: [
    { id: ".", name: "root", private: true, deps: [] },
    { id: "site", name: "site", private: true, deps: [] },
  ],
});
const TESTS: Selection = { ...SITE, tests: { everything: false, because: { kind: "files" }, count: 4, selected: [{ path: "site/src/page.test.ts", via: "site/src/page.ts" }], scans: [] } };
const CHECKS = record({ steps: [{ name: "Scripts", cls: "other", ms: 100_000, parts: [{ script: "test", cls: "test", ms: 80_000 }] }] });

test("failedTests reads the failed files of Vitest and of node --test, with the package of pnpm -r", () => {
  const log = [
    "2026-12-12T12:55:36.0828491Z packages/core test: \u001B[41m FAIL \u001B[49m src/a.test.ts > adds",
    "2026-12-12T12:55:36.0828491Z  FAIL  packages/app/src/b.spec.tsx [ packages/app/src/b.spec.tsx ]",
    "2026-12-12T12:55:36.0828491Z  FAIL  |unit| src/c.test.ts > c",
    "test at scripts/d.test.ts:12:3",
    "2026-12-12T12:55:36.0828491Z  ✓ src/ok.test.ts (3 tests)",
    "The word FAIL in a sentence about src/no.test.ts",
  ].join("\n");
  assert.deepEqual(failedTests(log), ["packages/app/src/b.spec.tsx", "packages/core/src/a.test.ts", "scripts/d.test.ts", "src/c.test.ts"]);
});

test("isJob takes the name of a job of a called workflow, with its matrix", () => {
  assert.equal(isJob("ci / checks (ubuntu-latest, node 26)", "checks"), true);
  assert.equal(isJob("coverage", "coverage"), true);
  assert.equal(isJob("ci / checks-of-more", "checks"), false);
});

test("isJob takes the name changesets as the job release-check, which has that name when its release check does not run", () => {
  assert.equal(isJob("ci / changesets", "release-check"), true);
  assert.equal(isJob("ci / changesets", "checks"), false);
});

test("shadowRecord gives the time of the skipped jobs, and no miss when they pass", () => {
  const shadow = shadowRecord(ABOUT, SITE, [CHECKS, record({ id: 2, job: "ci / changesets", ms: 30_000 }), record({ id: 3, job: "deploy", ms: 9_000 })], new Map());
  assert.deepEqual({ ms: shadow.ms, jobMs: shadow.jobMs, testMs: shadow.testMs, misses: shadow.misses }, { ms: 150_000, jobMs: 30_000, testMs: 0, misses: [] });
});

test("a failed job that the selection skips is a miss, and a cancelled job is not", () => {
  const shadow = shadowRecord(ABOUT, SITE, [record({ id: 2, job: "ci / release-check", conclusion: "failure" }), record({ id: 3, job: "ci / changesets", conclusion: "cancelled" })], new Map());
  assert.deepEqual(shadow.misses, [{ ...ABOUT, job: "ci / release-check", base: SITE.base, head: SITE.head }]);
});

test("a failed test file that the selection skips is a miss, and a selected one is not", () => {
  const failed = new Map([[1, ["src/page.test.ts", "packages/core/src/other.test.ts"]]]);
  const shadow = shadowRecord(ABOUT, TESTS, [{ ...CHECKS, conclusion: "failure" }], failed);
  assert.deepEqual(shadow.misses.map((miss) => miss.test), ["packages/core/src/other.test.ts"]);
  assert.equal(shadow.testMs, 60_000);
});

test("a selection of everything has no miss and saves nothing", () => {
  const everything = { ...TESTS, tests: { everything: true, because: { kind: "global" as const, files: ["vitest.config.ts"] }, count: 4, selected: [], scans: [] } };
  const shadow = shadowRecord(ABOUT, everything, [{ ...CHECKS, conclusion: "failure" }], new Map([[1, ["src/x.test.ts"]]]));
  assert.deepEqual([shadow.testMs, shadow.misses], [0, []]);
});

test("a run with no selection is a no read, not a run with 0 misses", () => {
  const records = [shadowRecord(ABOUT, undefined, [CHECKS], new Map()), shadowRecord(ABOUT, { format: "selection/1", noRead: "git failed" }, [CHECKS], new Map())];
  const summary = shadowSummary(records);
  assert.deepEqual([summary.all.runs, summary.all.noRead, summary.all.bound], [0, 2, null]);
  assert.match(renderShadow(summary).join("\n"), /No read: none of the 2 runs has a selection/);
});

const many = (repo: string, count: number, misses: ShadowRecord["misses"] = []): ShadowRecord[] =>
  Array.from({ length: count }, (_, index) => ({ repo, run: index, pr: index, noRead: null, everything: false, ms: 60_000, jobMs: 6_000, testMs: 0, misses: index === 0 ? misses : [] }));

test("the skip opens only after the runs of all and the runs of the repository, with 0 misses", () => {
  assert.deepEqual(shadowSummary([...many("a", FLEET_RUNS - REPO_RUNS), ...many("b", REPO_RUNS)]).ready, ["a", "b"]);
  assert.deepEqual(shadowSummary([...many("a", FLEET_RUNS), ...many("b", REPO_RUNS - 1)]).ready, ["a"]);
  assert.deepEqual(shadowSummary(many("a", FLEET_RUNS - 1)).ready, []);
  const miss = { repo: "b", run: 0, pr: 0, job: "coverage", base: "a", head: "b" };
  const missed = shadowSummary([...many("a", FLEET_RUNS), ...many("b", REPO_RUNS, [miss])]);
  assert.deepEqual([missed.ready, missed.all.bound, missed.misses.length], [[], null, 1]);
  assert.match(renderShadow(missed).join("\n"), /Miss: b run 0, the job coverage/);
});

test("the bound of the miss rate is 3 / n", () => {
  assert.equal(shadowSummary(many("a", FLEET_RUNS)).all.bound, 0.01);
});
