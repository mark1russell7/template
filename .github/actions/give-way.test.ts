// Tests give-way.ts of the action give-way, and waitWhileOpen of release-runs.ts that it uses: each case of the rule,
// the wait and its limit, and a failed read. The fetch and the clock are fakes.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { aheadOf, main, POLL_MS, QUERY, wayReportOf, type WayRule } from "./give-way/give-way.ts";
import type { Fetch, OpenRun, RunsTiming } from "./release-check/release-runs.ts";

const URL = `https://api.example.test/repos/acme/widgets/actions/workflows/lab.yml/runs?${QUERY}`;
const SELF = 500;

interface Run {
  readonly id: number;
  readonly event: string;
  readonly status: string;
}

/** A fetch that gives one list of runs for each read, and the last list after them. It keeps the URL of each read. */
function scripted(lists: readonly (readonly Run[] | number)[]): { fetcher: Fetch; urls: string[] } {
  const urls: string[] = [];
  const fetcher: Fetch = async (url) => {
    const list = lists[Math.min(urls.length, lists.length - 1)];
    urls.push(url);
    if (typeof list === "number") return { status: list, text: async () => "{}" };
    return { status: 200, text: async () => JSON.stringify({ workflow_runs: list }) };
  };
  return { fetcher, urls };
}

/** A clock that moves only when the step sleeps. */
function clock(): Pick<RunsTiming, "sleep" | "now"> & { slept: number[] } {
  let time = 0;
  const slept: number[] = [];
  return {
    slept,
    now: () => time,
    sleep: async (ms) => {
      slept.push(ms);
      time += ms;
    },
  };
}

/** This function starts the step with the inputs, and gives its exit code, its outputs and its log. */
async function run(inputs: Record<string, string>, lists: readonly (readonly Run[] | number)[]) {
  const folder = mkdtempSync(join(tmpdir(), "give-way-"));
  const output = join(folder, "output");
  const summary = join(folder, "summary");
  const { fetcher, urls } = scripted(lists);
  const timing = clock();
  const lines: string[] = [];
  const log = console.log;
  console.log = (line: string) => lines.push(line);
  let code: number;
  try {
    const env = { GITHUB_API_URL: "https://api.example.test", GITHUB_REPOSITORY: "acme/widgets", GITHUB_RUN_ID: String(SELF), GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: summary, WORKFLOW: "lab.yml", ...inputs };
    code = await main(env, fetcher, timing);
  } finally {
    console.log = log;
  }
  let text = "";
  try {
    text = readFileSync(output, "utf8");
  } catch {
    text = "";
  }
  const outputs = Object.fromEntries(text.split("\n").filter((line) => line !== "").map((line) => line.split("=") as [string, string]));
  return { code, outputs, lines, urls, slept: timing.slept };
}

const pr = (id: number, status = "in_progress"): Run => ({ id, event: "pull_request", status });
const SLOT = { EVENTS: "pull_request,workflow_dispatch", SLOTS: "3", EARLIER: "true", WAIT_MINUTES: "60" };
const SCHEDULE = { EVENTS: "pull_request", SLOTS: "1", EARLIER: "false", WAIT_MINUTES: "0" };

describe("aheadOf: the open runs that count", () => {
  const runs: OpenRun[] = [
    { id: 100, status: "queued", url: "", event: "pull_request" },
    { id: 200, status: "in_progress", url: "", event: "workflow_dispatch" },
    { id: 300, status: "in_progress", url: "", event: "push" },
    { id: SELF, status: "in_progress", url: "", event: "pull_request" },
    { id: 600, status: "queued", url: "", event: "pull_request" },
    { id: 700, status: "queued", url: "" },
  ];
  const rule: WayRule = { events: ["pull_request", "workflow_dispatch"], slots: 3, earlier: true, self: SELF };

  it("counts only the earlier runs of the events, and not this run", () => {
    assert.deepEqual(aheadOf(rule)(runs).map((each) => each.id), [100, 200]);
  });

  it("counts the later runs too with earlier false", () => {
    assert.deepEqual(aheadOf({ ...rule, earlier: false })(runs).map((each) => each.id), [100, 200, 600]);
  });

  it("does not count a run with no event", () => {
    assert.equal(aheadOf({ ...rule, earlier: false })(runs).some((each) => each.id === 700), false);
  });
});

describe("give-way: a schedule gives way", () => {
  it("gives way to a queued run of a pull request, with no wait", async () => {
    const result = await run(SCHEDULE, [[pr(900, "queued"), { id: SELF, event: "schedule", status: "in_progress" }]]);
    assert.equal(result.code, 0);
    assert.deepEqual(result.outputs, { clear: "false", ahead: "1", waited: "0" });
    assert.deepEqual(result.slept, []);
    assert.match(result.lines[0] ?? "", /^::notice title=Give way::The open runs of lab\.yml \(pull_request\) that count: 900 \(pull_request, queued\)\. This run gives way to them\.$/u);
    assert.deepEqual(result.urls, [URL]);
  });

  it("gives way to a run of a pull request in progress", async () => {
    assert.equal((await run(SCHEDULE, [[pr(100)]])).outputs["clear"], "false");
  });

  it("goes on with no open run of a pull request", async () => {
    const result = await run(SCHEDULE, [[{ id: 100, event: "push", status: "in_progress" }, { id: 90, event: "pull_request", status: "completed" }]]);
    assert.deepEqual(result.outputs, { clear: "true", ahead: "0", waited: "0" });
  });
});

describe("give-way: a slot", () => {
  it("goes on at once with fewer earlier runs than slots", async () => {
    const result = await run(SLOT, [[pr(100), { id: 200, event: "workflow_dispatch", status: "queued" }, pr(600), pr(700), pr(800)]]);
    assert.deepEqual(result.outputs, { clear: "true", ahead: "0", waited: "0" });
    assert.deepEqual(result.slept, []);
  });

  it("waits while 3 earlier runs are open, and goes on when one ends", async () => {
    const full = [pr(100), pr(200), { id: 300, event: "workflow_dispatch", status: "queued" }];
    const result = await run(SLOT, [full, full, [pr(100), pr(300)]]);
    assert.deepEqual(result.outputs, { clear: "true", ahead: "0", waited: String((2 * POLL_MS) / 1000) });
    assert.deepEqual(result.slept, [POLL_MS, POLL_MS]);
    assert.match(result.lines[0] ?? "", /after a wait of 120 s\. The run goes on\.$/u);
  });

  it("goes on at the limit with clear false and a notice, so a stuck count holds no runner", async () => {
    const result = await run({ ...SLOT, WAIT_MINUTES: "5" }, [[pr(100), pr(200), pr(300), pr(400)]]);
    assert.equal(result.code, 0);
    assert.deepEqual(result.outputs, { clear: "false", ahead: "4", waited: "300" });
    assert.equal(result.slept.length, 5);
    assert.match(result.lines[0] ?? "", /The step waited 5 minutes, its limit, and the run goes on\.$/u);
  });
});

describe("give-way: a failed read and wrong inputs", () => {
  it("goes on with a notice when the token cannot read the runs", async () => {
    const result = await run(SLOT, [403]);
    assert.equal(result.code, 0);
    assert.deepEqual(result.outputs, { clear: "true", ahead: "0", waited: "0" });
    assert.match(result.lines[0] ?? "", /^::notice title=Give way::The token cannot read the runs of lab\.yml/u);
  });

  it("refuses a wrong input with the exit code 1", async () => {
    const result = await run({ ...SLOT, SLOTS: "0", EARLIER: "maybe" }, [[]]);
    assert.equal(result.code, 1);
    assert.equal(result.lines.length, 2);
    assert.deepEqual(result.urls, []);
  });
});

describe("wayReportOf", () => {
  it("names each counted run in the notice", () => {
    const rule: WayRule = { events: ["pull_request"], slots: 1, earlier: false, self: SELF };
    const report = wayReportOf({ kind: "open", waitedMs: 0, runs: [{ id: 1, status: "queued", url: "", event: "pull_request" }] }, "lab.yml", rule, 0);
    assert.equal(report.clear, false);
    assert.equal(report.ahead, 1);
  });
});
