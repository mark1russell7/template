import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { runCheckCli } from "./check.ts";
import { readSlowPhone, slowPhoneLines, slowPhoneOptions, withRounds, type SlowPhoneRound } from "./slow-phone.ts";
import { readSlowPhoneLimits, slowPhoneGate, slowPhoneGateLines, slowPhoneLimit, slowPhoneLimits, SLOW_PHONE_FORMAT, type SlowPhoneLimits } from "./slow-phone-limits.ts";

const folder = mkdtempSync(join(tmpdir(), "slow-phone-limits-"));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

/** This function gives a file of limits for the first paint, with one run for each median. */
const file = (medians: readonly number[], budget?: number, difference = 20) => ({
  format: SLOW_PHONE_FORMAT,
  measures: { firstPaint: budget === undefined ? {} : { budget } },
  runs: medians.map((median, index) => ({ run: `run ${index}`, times: { firstPaint: { median, difference } } })),
});
const limits = (...input: Parameters<typeof file>) => slowPhoneLimits(file(...input), ["firstPaint"], "x") as SlowPhoneLimits;

/** This function gives the rounds of two arms from the first paints of each arm. */
const arms = (a: readonly number[], b: readonly number[]): SlowPhoneRound[] => [...a.map((time) => ({ time, arm: "a" as const })), ...b.map((time) => ({ time, arm: "b" as const }))].map(({ time, arm }) => ({ firstPaintMs: time, arm, marks: {}, problems: [] }));
/** Seven times around a middle. */
const around = (middle: number) => [-3, -2, -1, 0, 1, 2, 3].map((step) => middle + step);

describe("the limit of a measure", () => {
  it("is the worst median plus the spread of the medians, from 5 runs", () => {
    expect(slowPhoneLimit(limits([400, 380, 410, 390, 400]), "firstPaint")).toEqual({ limit: 440, maxDifference: 20, runs: 5 });
  });

  it("is at most a budget that each run holds. A budget below a run is a goal and does not change the limit", () => {
    expect(slowPhoneLimit(limits([400, 380, 410, 390, 400], 420), "firstPaint").limit).toBe(420);
    expect(slowPhoneLimit(limits([400, 380, 410, 390, 400], 395), "firstPaint").limit).toBe(440);
  });

  it("is the budget with fewer than 5 runs", () => {
    expect(slowPhoneLimit(limits([400, 380], 1000), "firstPaint")).toEqual({ limit: 1000, maxDifference: 250, runs: 2 });
  });
});

describe("the verdict of the two arms", () => {
  const five = limits([400, 380, 410, 390, 400]);

  it("passes a time within the limit", () => {
    const gate = slowPhoneGate(five, arms(around(400), around(405)));
    expect([gate.ok, gate.verdicts[0]?.outcome]).toEqual([true, "within"]);
    expect(gate.times).toEqual({ firstPaint: { median: 402.5, difference: 5 } });
  });

  it("fails a time above the limit", () => {
    const gate = slowPhoneGate(five, arms(around(500), around(505)));
    expect([gate.ok, gate.verdicts[0]?.outcome]).toEqual([false, "beyond"]);
    expect(slowPhoneGateLines(gate)[0]).toMatch(/^FAIL slow phone firstPaint: beyond, the limit is 440 ms\. /);
  });

  it("does not decide when the two arms of the same build differ too much, also above the limit", () => {
    const gate = slowPhoneGate(five, arms(around(500), around(560)));
    expect([gate.ok, gate.verdicts[0]?.outcome]).toEqual([true, "cannot decide"]);
    expect(gate.verdicts[0]?.reason).toContain("the A/A difference is above 20");
  });

  it("fails times that are all far above the limit, also when the arms differ too much", () => {
    const gate = slowPhoneGate(limits([400], 1000), arms(around(5000), around(5300)));
    expect([gate.ok, gate.verdicts[0]?.outcome]).toEqual([false, "beyond"]);
    expect(gate.verdicts[0]?.reason).toContain("the least time is 4997 ms, and the difference is 300 ms");
  });

  it("fails such times also when the earlier runs had no difference between the arms", () => {
    const gate = slowPhoneGate(limits([400, 380, 410, 390, 400], undefined, 0), arms(around(500), around(501)));
    expect([gate.ok, gate.verdicts[0]?.outcome]).toEqual([false, "beyond"]);
    expect(gate.verdicts[0]?.maxDifference).toBeCloseTo(0);
  });

  it("does not write PASS for a run that cannot decide", () => {
    expect(slowPhoneGateLines(slowPhoneGate(five, arms(around(500), around(560))))[0]).toMatch(/^NO READ slow phone firstPaint: cannot decide/);
  });

  it.each([["a", arms(around(400), [])], ["b", arms([], around(400))]])("fails with the arm %s only", (_, rounds) => {
    const gate = slowPhoneGate(five, rounds);
    expect([gate.ok, gate.verdicts[0]?.outcome, gate.times]).toEqual([false, "missing", {}]);
  });

  it("passes with one lost round in an arm, and fails with two, because a lost round is often a slow round", () => {
    const lost = (count: number) => arms(around(400), around(400)).map((round, index) => (index < count ? { marks: {}, problems: ["no first paint"], arm: round.arm } : round)) as SlowPhoneRound[];
    expect(slowPhoneGate(five, lost(1)).ok).toBe(true);
    const gate = slowPhoneGate(five, lost(2));
    expect([gate.ok, gate.verdicts[0]?.outcome]).toEqual([false, "missing"]);
    expect(gate.verdicts[0]?.reason).toBe("5 of 7 rounds of the arm a and 7 of 7 of the arm b saw the time. Each arm needs 6.");
  });

  it("fails a measure that no round saw, so a lost mark does not turn its limit off", () => {
    const gate = slowPhoneGate({ measures: { "mark:ready": { budget: 9000 } }, runs: [] }, arms(around(400), around(400)));
    expect([gate.ok, gate.verdicts[0]?.outcome, gate.verdicts[0]?.median]).toEqual([false, "missing", undefined]);
  });

  it("reads each kind of time", () => {
    const rounds = arms(around(400), around(400)).map((round) => ({ ...round, pressMs: 200, frameMs: 20, marks: { ready: 900 } }));
    const gate = slowPhoneGate({ measures: { press: { budget: 300 }, frame: { budget: 16.7 }, "mark:ready": { budget: 1000 } }, runs: [] }, rounds);
    expect(gate.verdicts.map(({ measure, outcome }) => [measure, outcome])).toEqual([["press", "within"], ["frame", "beyond"], ["mark:ready", "within"]]);
  });

  it("writes the verdicts below the times", () => {
    const rounds = arms(around(500), around(505)).map((round) => ({ ...round, frameMs: 8.25 }));
    const text = slowPhoneLines({ page: "/", rounds, middle: { marks: {}, frameMs: 8.25 }, gate: slowPhoneGate(five, rounds) }, (value) => value).join("\n");
    expect(text).toContain("| Main thread for one frame | 8.25 ms |");
    expect(text).toContain("| `firstPaint` | 502.5 ms | 440 ms | 5 | **beyond** |");
    expect(text).not.toContain("do not fail the check");
  });
});

describe("the file of the limits", () => {
  const time = { median: 1, difference: 0 };
  const good = { format: SLOW_PHONE_FORMAT, measures: { press: { budget: 5 } }, runs: [] };
  it.each([
    [[], "x does not have the format site-pages-slow-phone/1"],
    [{ ...good, format: "other/1" }, "x does not have the format site-pages-slow-phone/1"],
    [{ ...good, measures: {} }, "x: measures must be an object with one measure or more"],
    [{ ...good, runs: {} }, "x: runs must be a list"],
    [{ ...good, runs: [{ times: {} }] }, "x: run 1 must have a name in run and its numbers in times"],
    [{ ...good, runs: [{ run: "1", times: {} }, { run: "1", times: {} }] }, 'x: run 2 has the name "1" of an earlier run'],
    [{ ...good, runs: [{ run: "1", times: { press: { ...time, median: -1 } } }] }, "x: run 1: press must have a median and a difference of 0 or more"],
    [{ ...good, measures: { frame: { budget: 5 } } }, 'x: the pass does not take the measure "frame". It takes firstPaint, press'],
    [{ ...good, measures: { press: { budget: 0 } } }, "x: the budget of press must be a number above 0"],
    [{ ...good, measures: { press: {} }, runs: [{ run: "1", times: { press: time } }] }, "x: press needs a budget, because 1 of the 5 necessary runs have it"],
  ])("refuses %j", (value, message) => {
    expect((slowPhoneLimits(value, ["firstPaint", "press"], "x") as Error).message).toBe(message);
  });

  it("is an error when the file is missing, so a wrong path does not turn the gate off", () => {
    expect((readSlowPhoneLimits(join(folder, "none.json"), ["press"], "none.json") as Error).message).toContain("none.json: the file does not read as JSON");
  });
});

describe("the settings with limits and a frame", () => {
  const manifest = (slowPhone: unknown) => writeFileSync(join(folder, "package.json"), JSON.stringify({ sitePages: { slowPhone } }));

  it("reads the file from the folder of package.json", () => {
    const content = { format: SLOW_PHONE_FORMAT, measures: { frame: { budget: 16.7 }, "mark:ready": { budget: 900 } }, runs: [] };
    writeFileSync(join(folder, "limits.json"), JSON.stringify(content));
    const frame = { focus: "canvas", key: "o", ready: "[data-view=orrery]" };
    manifest({ rounds: 7, marks: ["ready"], frame, limits: "limits.json" });
    expect(readSlowPhone(folder)).toEqual({ rounds: 7, marks: ["ready"], frame, limits: { measures: content.measures, runs: [] } });
    manifest({ rounds: 7, marks: ["ready"], limits: "limits.json" });
    expect((readSlowPhone(folder) as Error).message).toContain('the pass does not take the measure "frame"');
  });

  it.each([
    [{ rounds: 5, limits: "x.json" }, "x: rounds must be 7 or more with a file of limits, not 5"],
    [{ rounds: 7, limits: 3 }, "x: limits must be the path of a file"],
    [{ rounds: 1, frame: "o" }, "x: frame must be an object with the fields focus, key, ready"],
    [{ rounds: 1, frame: { keys: "o" } }, 'x: frame has the field "keys": the fields are focus, key, ready'],
    [{ rounds: 1, frame: { ready: "" } }, "x: ready of frame must be a text"],
    [{ rounds: 1, frame: { key: "F5" } }, 'x: key of frame must be one letter, one digit, Enter or Space, not "F5"'],
  ])("refuses %j", (value, message) => {
    expect((slowPhoneOptions(value, "x") as Error).message).toBe(message);
  });

  it("keeps the limits when the command line gives the rounds, and refuses too few rounds", async () => {
    const options = { rounds: 9, marks: [], limits: limits([400], 1000) };
    expect(withRounds(options, 7, "x")).toEqual({ ...options, rounds: 7 });
    expect(withRounds(undefined, 3, "x")).toEqual({ rounds: 3, marks: [] });
    writeFileSync(join(folder, "limits.json"), JSON.stringify(file([400], 1000)));
    manifest({ rounds: 7, limits: "limits.json" });
    const err: string[] = [];
    expect(await runCheckCli(["--out", folder, "--base", "/x/", "--slow-phone=5"], { cwd: folder, env: {}, stdout: () => {}, stderr: (text) => err.push(text) })).toBe(2);
    expect(err.join("")).toContain("--slow-phone: rounds must be 7 or more with a file of limits, not 5");
  });
});
