// Tests of the rules of the audit of the time limits (scripts/limit-audit/limit-audit.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type Job,
  type Run,
  type Step,
  annotation,
  classify,
  exitCode,
  fails,
  failsOn,
  highShares,
  isCoverage,
  jobFindings,
  newestCiRuns,
  readsJob,
  readsRun,
  render,
  stallByRepo,
  stallOf,
} from "../limit-audit/limit-audit.ts";
import { calledFile, type JobLimit, jobLimits, limitOf } from "../limit-audit/job-limits.ts";

const run = (over: Partial<Run> = {}): Run => ({
  id: 1,
  name: "CI",
  path: ".github/workflows/ci.yml",
  event: "push",
  status: "completed",
  conclusion: "success",
  html_url: "https://github.com/o/r/actions/runs/1",
  created_at: "2026-11-09T10:00:00Z",
  run_attempt: 1,
  run_started_at: "2026-11-09T10:00:00Z",
  updated_at: "2026-11-09T10:20:00Z",
  ...over,
});

const job = (over: Partial<Job> = {}): Job => ({
  id: 7,
  name: "ci / checks (ubuntu-latest, node 26)",
  conclusion: "cancelled",
  run_attempt: 1,
  started_at: "2026-11-09T10:00:00Z",
  completed_at: "2026-11-09T10:15:00Z",
  ...over,
});

test("the annotation of a job at its limit is a stop, in both forms of the message", () => {
  // The form of 2026-11 (packing run 42645132958), and the older form
  assert.deepEqual(classify("The job has exceeded the maximum execution time of 15m0s"), { kind: "limit", detail: "reached its limit of 15m0s" });
  assert.deepEqual(classify("The job running on runner GitHub Actions 3 has exceeded the maximum execution time of 360 minutes."), {
    kind: "limit",
    detail: "reached its limit of 360 minutes",
  });
});

test("the messages of the coverage deadline and of the 80 % warning are findings", () => {
  // The messages of .github/actions/coverage/deadline.ts and of the step summary of the job coverage
  assert.equal(classify("pnpm run test:coverage stopped at the deadline of the coverage job.")?.kind, "deadline");
  assert.equal(classify("pnpm install did not start: the deadline of the coverage job is past.")?.kind, "deadline");
  const near = classify("The job coverage took 26 min 3 s of its limit of 30 min (86 %). Raise the input coverage-timeout-minutes, or make the tests faster.");
  assert.deepEqual(near, { kind: "near", detail: "took 26 min 3 s of its limit of 30 min (86 %)" });
});

test("other annotations are not findings", () => {
  for (const message of ["The operation was canceled.", "Process completed with exit code 1.", 'Write "start", not "run".']) {
    assert.equal(classify(message), undefined, message);
  }
});

test("the job coverage is found with and without the prefix of its caller", () => {
  assert.equal(isCoverage("coverage"), true);
  assert.equal(isCoverage("ci / coverage"), true);
  assert.equal(isCoverage("CI / ci / coverage"), true);
  assert.equal(isCoverage("ci / coverage-gate"), false);
  assert.equal(isCoverage("arm (active, 2)"), false);
});

test("the audit reads the jobs of a run that did not pass, a second attempt and a sampled CI run", () => {
  const none = new Set<number>();
  assert.equal(readsRun(run(), none), false);
  assert.equal(readsRun(run({ conclusion: "cancelled" }), none), true);
  assert.equal(readsRun(run({ conclusion: "failure" }), none), true);
  assert.equal(readsRun(run({ run_attempt: 2 }), none), true);
  assert.equal(readsRun(run(), new Set([1])), true);
  assert.equal(readsRun(run({ status: "in_progress", conclusion: null }), new Set([1])), false);
});

test("a run or a job of less than one minute cannot have reached a limit", () => {
  const none = new Set<number>();
  // A newer push cancels most runs before a minute
  assert.equal(readsRun(run({ conclusion: "cancelled", updated_at: "2026-11-09T10:00:40Z" }), none), false);
  assert.equal(readsRun(run({ conclusion: "cancelled", updated_at: "2026-11-09T10:01:00Z" }), none), true);
  // A time that is not known is read: a no-read is never a pass
  assert.equal(readsRun(run({ conclusion: "cancelled", run_started_at: null }), none), true);
  assert.equal(readsJob(job({ completed_at: "2026-11-09T10:00:30Z" })), false);
  assert.equal(readsJob(job({ completed_at: null })), true);
  assert.equal(readsJob(job()), true);
});

test("the audit reads a cancelled job and each job coverage, not a failed job", () => {
  // A job at its limit is always cancelled: a failed job costs no read
  assert.equal(readsJob(job({ conclusion: "failure" })), false);
  assert.equal(readsJob(job({ conclusion: "success" })), false);
  assert.equal(readsJob(job({ name: "ci / coverage", conclusion: "success", completed_at: "2026-11-09T10:00:10Z" })), true);
});

test("the sample of CI runs is the newest completed runs of ci.yml", () => {
  const runs = [
    run({ id: 1, created_at: "2026-11-09T01:00:00Z" }),
    run({ id: 2, created_at: "2026-11-09T03:00:00Z" }),
    run({ id: 3, created_at: "2026-11-09T02:00:00Z" }),
    run({ id: 4, created_at: "2026-11-09T04:00:00Z", status: "in_progress" }),
    run({ id: 5, created_at: "2026-11-09T05:00:00Z", path: ".github/workflows/pages.yml" }),
  ];
  assert.deepEqual([...newestCiRuns(runs, 2)], [2, 3]);
  assert.deepEqual([...newestCiRuns(runs, 0)], []);
});

test("a job gives one finding of each kind, and a stop fails the audit but a near limit does not", () => {
  const messages = [
    "The job has exceeded the maximum execution time of 15m0s",
    "The job has exceeded the maximum execution time of 15m0s",
    "The operation was canceled.",
  ];
  const found = jobFindings("packing", run({ id: 9, conclusion: "cancelled" }), job(), messages);
  assert.equal(found.length, 1);
  assert.equal(found[0]?.repo, "packing");
  assert.equal(found[0]?.run, 9);
  assert.equal(fails(found[0]!), true);
  const near = jobFindings("r", run(), job({ name: "ci / coverage" }), ["The job coverage took 25 min 0 s of its limit of 30 min (83 %)."]);
  assert.equal(fails(near[0]!), false);
  assert.match(annotation(found[0]!), /^::error title=Time limit%3A packing::CI \/ ci \/ checks .* reached its limit of 15m0s in run https:/);
  assert.match(annotation(near[0]!), /^::warning /);
});

test("before the day fails-from a stop is a warning and a strict audit passes, from that day it fails", () => {
  const stop = jobFindings("packing", run({ id: 9 }), job(), ["The job has exceeded the maximum execution time of 15m0s"]);
  const near = jobFindings("r", run(), job({ name: "ci / coverage" }), ["The job coverage took 25 min 0 s of its limit of 30 min (83 %)."]);
  assert.equal(failsOn("2026-11-23", "2026-11-22"), false);
  assert.equal(failsOn("2026-11-23", "2026-11-23"), true);
  assert.equal(failsOn("2026-11-23", "2026-12-01"), true);
  assert.equal(failsOn("", "2026-11-01"), true);
  assert.throws(() => failsOn("23.11.2026", "2026-11-01"), /not a date/);
  // Before the day: a warning that names the day, and exit code 0.
  assert.match(annotation(stop[0]!, "2026-11-23", "2026-11-22"), /^::warning title=Time limit%3A packing::CI \/ ci \/ checks .* in run https:.*\. From 2026-11-23, a stop fails the audit\.$/);
  assert.equal(exitCode(stop, [], true, "2026-11-23", "2026-11-22"), 0);
  // From the day: an error with no note, and exit code 1.
  assert.match(annotation(stop[0]!, "2026-11-23", "2026-11-23"), /^::error title=Time limit%3A packing::.*\.$/);
  assert.doesNotMatch(annotation(stop[0]!, "2026-11-23", "2026-11-23"), /From 2026/);
  assert.equal(exitCode(stop, [], true, "2026-11-23", "2026-11-23"), 1);
  // A near limit never fails, a no-read always fails a strict audit, and a report never fails.
  assert.match(annotation(near[0]!, "2026-11-23", "2026-11-23"), /^::warning /);
  assert.doesNotMatch(annotation(near[0]!, "2026-11-23", "2026-11-22"), /From 2026/);
  assert.equal(exitCode(near, [], true, "2026-11-23", "2026-11-23"), 0);
  assert.equal(exitCode([], ["x (HTTP 403)"], true, "2026-11-23", "2026-11-22"), 1);
  assert.equal(exitCode(stop, ["x (HTTP 403)"], false, "", "2026-11-23"), 0);
});

test("the summary puts the stops first, names the no-reads, and escapes the cells", () => {
  const stop = jobFindings("b", run({ id: 2 }), job({ name: "a | b" }), ["The job has exceeded the maximum execution time of 15m0s"]);
  const near = jobFindings("a", run({ id: 3 }), job({ name: "ci / coverage" }), ["The job coverage took 25 min 0 s of its limit of 30 min (83 %)."]);
  const lines = render([...near, ...stop], 5, ["x (HTTP 403)"], 24);
  assert.equal(lines[0], "## Time limits: 1 jobs stopped at a limit in 1 of 5 repositories, 1 near a limit (last 24 hours)");
  assert.ok(lines.includes("**Not read:** x (HTTP 403)"));
  const rows = lines.filter((line) => line.startsWith("| ") && !line.startsWith("| Repository") && !line.startsWith("| ---"));
  assert.match(rows[0] ?? "", /^\| b \| CI \| a \\\| b \| \*\*reached its limit of 15m0s\*\* \|/);
  assert.match(rows[1] ?? "", /^\| a \| CI \| ci \/ coverage \| took 25 min/);
  assert.match(render([], 3, [], 24).at(-1) ?? "", /^No job/);
});

const LIMIT_MESSAGE = "The job has exceeded the maximum execution time of 5m0s";

const step = (end: string, over: Partial<Step> = {}): Step => ({
  name: "step",
  conclusion: "success",
  started_at: "2026-12-04T01:00:00Z",
  completed_at: end,
  ...over,
});

// The shape of the jobs of 2026-12-04 (run 47284834836): the steps ended in 2 to 12 s, the limit cancelled the job at 5 min.
const stalledJob = (over: Partial<Job> = {}): Job =>
  job({
    started_at: "2026-12-04T01:00:00Z",
    completed_at: "2026-12-04T01:05:00Z",
    steps: [step("2026-12-04T01:00:02Z"), step("2026-12-04T01:00:12Z")],
    ...over,
  });

test("the stall of a job is its end minus the end of its last step, and it is not known without the end of each step", () => {
  assert.equal(stallOf(stalledJob()), 288_000);
  // A stall is never negative
  assert.equal(stallOf(stalledJob({ completed_at: "2026-12-04T01:00:10Z" })), 0);
  assert.equal(stallOf(job()), undefined);
  assert.equal(stallOf(stalledJob({ steps: [] })), undefined);
  assert.equal(stallOf(stalledJob({ completed_at: null })), undefined);
  assert.equal(stallOf(stalledJob({ steps: [step("2026-12-04T01:00:02Z"), step("2026-12-04T01:00:12Z", { completed_at: null })] })), undefined);
  // A step that the limit cancelled did not end its work
  assert.equal(stallOf(stalledJob({ steps: [step("2026-12-04T01:00:02Z", { conclusion: "cancelled" })] })), undefined);
});

test("a job at its limit whose steps all ended a minute or more before is not ended by GitHub, and it does not fail the audit", () => {
  const found = jobFindings("coeval", run({ id: 5, conclusion: "cancelled" }), stalledJob(), [LIMIT_MESSAGE]);
  assert.equal(found.length, 1);
  assert.equal(found[0]?.kind, "stalled");
  assert.equal(found[0]?.stallMs, 288_000);
  assert.match(found[0]?.detail ?? "", /^not ended by GitHub: all its steps ended 4 min 48 s before the job ended at its limit$/);
  assert.equal(fails(found[0]!), false);
  assert.match(annotation(found[0]!, "", "2026-12-05"), /^::notice title=Time limit%3A coeval::/);
  assert.equal(exitCode(found, [], true, "", "2026-12-05"), 0);
});

test("a job that ran to its limit stays a stop: a running step, a stall under a minute, or steps that are not known", () => {
  const run1 = run({ id: 6, conclusion: "cancelled" });
  const kinds = (j: Job) => jobFindings("r", run1, j, [LIMIT_MESSAGE]).map((f) => f.kind);
  // The last step ran until the job end: the limit cut the work
  assert.deepEqual(kinds(stalledJob({ steps: [step("2026-12-04T01:00:02Z"), step("2026-12-04T01:05:00Z", { conclusion: "cancelled" })] })), ["limit"]);
  assert.deepEqual(kinds(stalledJob({ steps: [step("2026-12-04T01:04:30Z")] })), ["limit"]);
  // Exactly one minute counts as a stall, 59 s does not
  assert.deepEqual(kinds(stalledJob({ steps: [step("2026-12-04T01:04:00Z")] })), ["stalled"]);
  assert.deepEqual(kinds(stalledJob({ steps: [step("2026-12-04T01:04:01Z")] })), ["limit"]);
  // No step list or a step with no end: a no-read is never a pass, so the stop stays
  assert.deepEqual(kinds(job()), ["limit"]);
  assert.deepEqual(kinds(stalledJob({ steps: [step("2026-12-04T01:00:02Z", { completed_at: null })] })), ["limit"]);
  const stop = jobFindings("r", run1, stalledJob({ steps: [step("2026-12-04T01:04:30Z")] }), [LIMIT_MESSAGE]);
  assert.equal(fails(stop[0]!), true);
  assert.equal(exitCode(stop, [], true, "", "2026-12-05"), 1);
});

test("the coverage deadline and the near limit keep their kind when their job has stopped steps", () => {
  const kinds = jobFindings("r", run(), stalledJob({ name: "ci / coverage" }), [
    "pnpm run test:coverage stopped at the deadline of the coverage job.",
    "The job coverage took 4 min 0 s of its limit of 5 min (80 %).",
  ]).map((f) => f.kind);
  assert.deepEqual(kinds, ["deadline", "near"]);
});

test("the summary has a table of its own for the jobs that GitHub did not end, and the stall of each repository", () => {
  const at = (id: number, repo: string, over: Partial<Job> = {}) => jobFindings(repo, run({ id, conclusion: "cancelled" }), stalledJob(over), [LIMIT_MESSAGE]);
  const stalled = [...at(1, "geo"), ...at(2, "geo", { completed_at: "2026-12-04T01:02:12Z" }), ...at(3, "room-view")];
  const stop = jobFindings("packing", run({ id: 4 }), job(), ["The job has exceeded the maximum execution time of 15m0s"]);
  assert.deepEqual(stallByRepo([...stalled, ...stop]), { geo: 288_000 + 120_000, "room-view": 288_000 });
  const lines = render([...stalled, ...stop], 9, [], 24);
  assert.equal(lines[0], "## Time limits: 1 jobs stopped at a limit in 1 of 9 repositories, 0 near a limit, 3 not ended by GitHub (last 24 hours)");
  const at3 = lines.indexOf("### Jobs that GitHub did not end");
  assert.ok(at3 > 0);
  // The stop is in the first table and the stalled jobs are in the second
  const first = lines.slice(0, at3).filter((l) => l.startsWith("| packing"));
  const second = lines.slice(at3).filter((l) => l.startsWith("| geo") || l.startsWith("| room-view"));
  assert.equal(first.length, 1);
  assert.equal(second.length, 3);
  assert.equal(lines.slice(0, at3).some((l) => l.startsWith("| geo")), false);
  assert.equal(lines.at(-1), "**Stall of each repository:** geo 6 min 48 s, room-view 4 min 48 s");
  // With no stalled job, the summary keeps its old form
  assert.doesNotMatch(render(stop, 9, [], 24)[0] ?? "", /not ended/);
  assert.equal(render(stop, 9, [], 24).includes("### Jobs that GitHub did not end"), false);
  // Only stalled jobs: one table
  assert.equal(render(stalled, 9, [], 24).filter((l) => l.startsWith("| Repository")).length, 1);
});

const CALLER = `
jobs:
  ci:
    name: CI
    uses: o/template/.github/workflows/reusable-ci.yml@abc
    with:
      timeout-minutes: 25
  local:
    uses: ./.github/workflows/local.yml
  shards:
    name: Coverage (shard \${{ matrix.shard }} of 3)
    timeout-minutes: 20
    strategy: { matrix: { shard: [1, 2, 3] } }
  units:
    timeout-minutes: 12
    strategy: { matrix: { os: [a, b] } }
  free:
    steps: []
  faults:
    timeout-minutes: \${{ matrix.fault == 'hang' && 8 || 25 }}
`;
const CALLED: Readonly<Record<string, string>> = {
  "o/template/.github/workflows/reusable-ci.yml@abc": `
on:
  workflow_call:
    inputs:
      timeout-minutes: { type: number, default: 15 }
      coverage-timeout-minutes: { type: number, default: 30 }
jobs:
  checks:
    name: checks (\${{ matrix.os }}, node \${{ matrix.node }})
    timeout-minutes: \${{ inputs.timeout-minutes }}
  coverage:
    timeout-minutes: \${{ inputs.coverage-timeout-minutes }}
`,
  "./.github/workflows/local.yml": "jobs:\n  one:\n    timeout-minutes: 5\n",
};
const limits: readonly JobLimit[] = await jobLimits(CALLER, async (uses) => CALLED[uses]);

test("the limit of a job comes from the workflow, from the input of the caller and from the default of the input", () => {
  assert.equal(limitOf(limits, "CI / checks (ubuntu-latest, node 26)"), 25);
  assert.equal(limitOf(limits, "CI / coverage"), 30);
  assert.equal(limitOf(limits, "local / one"), 5);
  assert.equal(limitOf(limits, "Coverage (shard 2 of 3)"), 20);
  assert.equal(limitOf(limits, "units (a)"), 12);
  // GitHub gives a job with no limit 360 minutes
  assert.equal(limitOf(limits, "free"), 360);
});

test("a limit that the audit cannot read is not a number, and it is not a pass", async () => {
  assert.equal(limitOf(limits, "faults (hang)"), undefined);
  assert.equal(limitOf(limits, "a job of no workflow"), undefined);
  assert.equal(limitOf(await jobLimits(CALLER, async () => undefined), "CI / coverage"), undefined);
});

test("the file of a called workflow has its repository and its ref", () => {
  assert.deepEqual(calledFile("o/template/.github/workflows/reusable-ci.yml@abc", "me/r", "def"), { repo: "o/template", path: ".github/workflows/reusable-ci.yml", ref: "abc" });
  assert.deepEqual(calledFile("./.github/workflows/local.yml", "me/r", "def"), { repo: "me/r", path: ".github/workflows/local.yml", ref: "def" });
  assert.equal(calledFile("a text", "me/r", "def"), undefined);
});

/** A job `CI / coverage` that took this number of minutes. */
const took = (minutes: number, over: Partial<Job> = {}): Job =>
  job({ name: "CI / coverage", conclusion: "success", started_at: "2026-12-22T10:00:00Z", completed_at: new Date(Date.parse("2026-12-22T10:00:00Z") + minutes * 60_000).toISOString(), ...over });

test("a job that passes with more than 70 % of its limit fails the audit before a run is cut", () => {
  const high = highShares("client", [{ run: run({ id: 4 }), jobs: [took(29.8)] }], limits);
  assert.equal(high.findings.length, 1);
  assert.equal(high.findings[0]?.detail, "took 29 min 48 s of its limit of 30 min (99 %)");
  assert.equal(fails(high.findings[0]!), true);
  assert.match(annotation(high.findings[0]!), /^::error title=Time limit%3A client::CI \/ CI \/ coverage took 29 min 48 s/);
  assert.equal(exitCode(high.findings, [], true, "", "2026-12-23"), 1);
  // At 70 % exactly, the job passes
  assert.deepEqual(highShares("client", [{ run: run(), jobs: [took(21)] }], limits).findings, []);
  assert.equal(highShares("client", [{ run: run(), jobs: [took(21.1)] }], limits).findings.length, 1);
});

test("a job in many runs gives one finding, for its slowest run", () => {
  const { findings } = highShares("client", [{ run: run({ id: 1 }), jobs: [took(22)] }, { run: run({ id: 2 }), jobs: [took(29)] }, { run: run({ id: 3 }), jobs: [took(25)] }], limits);
  assert.deepEqual(findings.map((f) => f.run), [2]);
});

test("a cancelled or skipped job tells no time, and a job with no known limit is named", () => {
  const jobs = [took(29, { conclusion: "cancelled" }), took(0, { conclusion: "skipped" }), took(3, { name: "faults (hang)" })];
  const high = highShares("client", [{ run: run(), jobs }], limits);
  assert.deepEqual(high.findings, []);
  assert.deepEqual(high.unknown, ["faults (hang)"]);
  assert.match(render([], 3, [], 24, ["client: faults (hang)"]).join("\n"), /\*\*Limit not known:\*\* client: faults \(hang\)/);
});
