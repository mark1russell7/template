// The tests of the count of the browser starts (scripts/browser-starts): node --test scripts/workflows/browser-starts.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";
import { type LogLine, type RunStarts, countStarts, jobLines, logLines, redFromStart, table } from "../browser-starts/browser-starts.ts";

const CHROME = "/home/runner/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome";
const PASSED = `site-pages check: 18 of 18 views passed (${CHROME}).`;
const AGAIN = "so the check starts the browser one more time with a new profile";
const log = (...texts: string[]): LogLine[] => texts.map((text) => ({ job: "stamp", text }));

test("a check with a result counts as one start that worked", () => {
  assert.deepEqual(countStarts(log("build", PASSED)), { checks: 1, second: 0, failedJobs: [], fakes: 0 });
});

test("a second start counts one time, also when the output of the browser comes before its words", () => {
  assert.equal(countStarts(log(`site-pages check: ${CHROME}: no DevTools port after 30000 ms, ${AGAIN}`, PASSED)).second, 1);
  const split = countStarts(log(`site-pages check: ${CHROME}: no DevTools port after 30000 ms. The browser wrote:`, "ERROR:dbus: no bus", `ERROR:x, ${AGAIN}`, PASSED));
  assert.deepEqual(split, { checks: 1, second: 1, failedJobs: [], fakes: 0 });
});

test("a second start with no port is a failed start", () => {
  const starts = countStarts(log(`site-pages check: ${CHROME}: no DevTools port after 30000 ms, ${AGAIN}`, `site-pages check: ${CHROME}: no DevTools port after 30000 ms`));
  assert.deepEqual(starts, { checks: 0, second: 1, failedJobs: ["stamp"], fakes: 0 });
});

test("a browser that stops and a launch error of Playwright are failed starts", () => {
  assert.deepEqual(countStarts(log(`Error: ${CHROME}: the browser stopped (code 1, signal null)`)).failedJobs, ["stamp"]);
  assert.deepEqual(countStarts(log("Error: browserType.launch: Timeout 180000ms exceeded.")).failedJobs, ["stamp"]);
});

test("the fake browser of a test is no start, and the name of a test is no fault", () => {
  const starts = countStarts(
    log(
      `packages/site-pages test: site-pages check: /tmp/process-end-fnmiuj/browser.mjs: no DevTools port after 1500 ms, ${AGAIN}`,
      "✓ launch: a browser that gives no DevTools port in the wait (7)",
    ),
  );
  assert.deepEqual(starts, { checks: 0, second: 0, failedJobs: [], fakes: 1 });
});

test("a line of another job does not end the fault of a job", () => {
  const lines = [
    { job: "a", text: `${CHROME}: no DevTools port after 30000 ms. The browser wrote:` },
    { job: "b", text: `x, ${AGAIN}` },
  ];
  assert.deepEqual(countStarts(lines), { checks: 0, second: 0, failedJobs: ["a"], fakes: 0 });
});

test("logLines reads the job and drops the step and the color codes", () => {
  assert.deepEqual(logLines("stamp\tThe check\t2026-12-29T00:00:00Z \u001b[31mred\u001b[0m\tend\nmore"), [
    { job: "stamp", text: "2026-12-29T00:00:00Z red\tend" },
    { job: "stamp", text: "more" },
  ]);
  assert.deepEqual(jobLines("site", "a\t\u001b[1mb\u001b[0m\tc"), [{ job: "site", text: "a\tb\tc" }]);
});

test("a run is red from a start only when it failed, and a run with no log is a no read", () => {
  const run = (id: number, conclusion: string, starts: RunStarts["starts"]): RunStarts => ({ id, created: "2026-12-29T00:00", event: "push", conclusion, starts });
  const failed = { checks: 0, second: 1, failedJobs: ["stamp"], fakes: 0 };
  const runs = [run(1, "failure", failed), run(2, "success", failed), run(3, "failure", { ...failed, failedJobs: [] }), run(4, "cancelled", undefined)];
  assert.deepEqual(runs.map(redFromStart), [true, false, false, false]);
  const text = table(runs);
  assert.match(text, /\| 4 \| 2026-12-29T00:00 \| push \| cancelled \| no read \| no read \| no read \|/);
  assert.match(text, /Runs: 4, with a log: 3\. .*Second starts: 3\. .*Runs red from a browser start: 1\.$/);
});
