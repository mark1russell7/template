// The store of test results. The main properties: a join of runs has no order, and a skip by a key never hides a failure
// that the store knows.
import { random } from "@mark1russell7/rigor-generators";
import { describe, expect, it } from "vitest";
import type { TestKey } from "./select-keys.ts";
import {
  joinResults,
  knownPasses,
  pruneResults,
  readResults,
  resultShadow,
  resultShadowSummary,
  resultsOfRun,
  resultsText,
  type TestOutcome,
  type TestResults,
} from "./select-results.ts";

const DAY = 86_400_000;
const NOW = 100 * DAY;
const LIMITS = { now: NOW, maxAgeMs: 14 * DAY };
const key = (path: string, content = "1"): TestKey => ({ path, key: `${path}@${content}`, files: [path] });
const KEYS = [key("a.test.ts"), key("b.test.ts"), key("c.test.ts")];
const ran = (path: string, passed = true, ms = 1000): TestOutcome => ({ path, passed, ms });
const run = (name: string, at: number, ...outcomes: TestOutcome[]): TestResults => resultsOfRun({ run: name, at }, KEYS, outcomes);
const paths = (store: TestResults, keys = KEYS, limits = LIMITS): string[] => knownPasses(keys, store, limits).map((item) => item.path);

/** Seeded runs of the three tests, some at the same time and some with a failure. */
function runsOf(seed: number): TestResults[] {
  const r = random(seed);
  return Array.from({ length: 2 + r.below(5) }, (_, index) =>
    run(`run-${String(r.below(3))}-${String(index % 2)}`, NOW - r.below(4) * DAY, ...KEYS.filter(() => r.chance(0.7)).map((item) => ran(item.path, r.chance(0.7), r.below(3) * 100))),
  );
}
const SEEDS = Array.from({ length: 200 }, (_, seed) => seed);

describe("the store of test results", () => {
  it("knows a pass of the same key from another run, and no pass of another key", () => {
    const store = run("1", NOW - DAY, ran("a.test.ts"));
    expect(paths(store)).toEqual(["a.test.ts"]);
    expect(paths(store, [key("a.test.ts", "2")])).toEqual([]);
  });

  it("does not know a pass of a key that also failed, in each order of the two", () => {
    const pass = run("1", NOW - DAY, ran("a.test.ts"));
    const fail = run("2", NOW - 2 * DAY, ran("a.test.ts", false));
    expect(paths(joinResults([pass, fail]))).toEqual([]);
    expect(paths(joinResults([fail, pass]))).toEqual([]);
  });

  it("gives no known pass after the age limit or for a time after the read", () => {
    expect(paths(run("1", NOW - LIMITS.maxAgeMs, ran("a.test.ts")))).toEqual(["a.test.ts"]);
    expect(paths(run("1", NOW - LIMITS.maxAgeMs - 1, ran("a.test.ts")))).toEqual([]);
    expect(paths(run("1", NOW + 1, ran("a.test.ts")))).toEqual([]);
  });

  it("gives no record for a test file with no key", () => {
    expect(run("1", NOW, ran("new.test.ts")).size).toBe(0);
  });

  it("joins runs in each order and each group to one store, also with a run two times", () => {
    for (const seed of SEEDS) {
      const runs = runsOf(seed);
      const text = resultsText(joinResults(runs));
      const [first = new Map(), ...rest] = runs;
      expect(resultsText(joinResults([...runs].reverse())), String(seed)).toBe(text);
      expect(resultsText(joinResults([joinResults(rest), first, first])), String(seed)).toBe(text);
    }
  });

  it("never knows a pass of a test that failed in one of the runs", () => {
    for (const seed of SEEDS) {
      const runs = runsOf(seed);
      const failed = new Set(runs.flatMap((store) => [...store.values()].filter((record) => record.fail !== undefined).map((record) => record.path)));
      expect(paths(joinResults(runs)).filter((path) => failed.has(path)), String(seed)).toEqual([]);
    }
  });
});

describe("pruneResults", () => {
  it("removes the old records, and then the oldest above the count", () => {
    const store = joinResults([run("1", NOW - 20 * DAY, ran("a.test.ts")), run("2", NOW - 2 * DAY, ran("b.test.ts")), run("3", NOW - DAY, ran("c.test.ts"))]);
    expect([...pruneResults(store, { ...LIMITS, maxCount: 9 }).values()].map((record) => record.path)).toEqual(["c.test.ts", "b.test.ts"]);
    expect([...pruneResults(store, { ...LIMITS, maxCount: 1 }).values()].map((record) => record.path)).toEqual(["c.test.ts"]);
  });

  it("keeps an old failure while the pass of its key is new, so a prune gives no known pass", () => {
    const store = joinResults([run("1", NOW - 20 * DAY, ran("a.test.ts", false)), run("2", NOW - DAY, ran("a.test.ts"))]);
    expect(paths(pruneResults(store, { ...LIMITS, maxCount: 9 }))).toEqual([]);
    for (const seed of SEEDS) {
      const all = joinResults(runsOf(seed));
      const known = new Set(paths(all));
      for (const maxCount of [1, 2, 3]) expect(paths(pruneResults(all, { now: NOW, maxAgeMs: 2 * DAY, maxCount })).filter((path) => !known.has(path)), String(seed)).toEqual([]);
    }
  });
});

describe("the text of the store", () => {
  it("reads back to the same store", () => {
    for (const seed of SEEDS) {
      const store = joinResults(runsOf(seed));
      expect(resultsText(readResults(resultsText(store))), String(seed)).toBe(resultsText(store));
      expect(paths(readResults(resultsText(store))), String(seed)).toEqual(paths(store));
    }
  });

  it("gives an empty store for a text that is not in the format", () => {
    for (const text of ["", "{", "null", "[]", '{"format":"test-results/2","results":[]}', '{"format":"test-results/1","results":{}}']) expect(readResults(text).size, text).toBe(0);
  });

  it("drops a bad record, and a pass whose failure it cannot read", () => {
    const pass = { run: "1", at: NOW, ms: 5 };
    const read = (...results: unknown[]): string[] => [...readResults(JSON.stringify({ format: "test-results/1", results })).keys()];
    expect(read({ key: "k", path: "a", pass })).toEqual(["k"]);
    expect(read({ key: "k", path: "a", pass, fail: "yes" }, { key: "k", path: "a" }, { key: "k", pass }, { path: "a", pass }, null, 7)).toEqual([]);
    expect(read({ key: "k", path: "a", pass: { ...pass, at: "x" } }, { key: "k", path: "a", pass: { ...pass, ms: -1 } }, { key: "k", path: "a", pass: { ...pass, run: 1 } })).toEqual([]);
  });
});

describe("resultShadow", () => {
  const store = joinResults([run("41", NOW - DAY, ran("a.test.ts"), ran("b.test.ts"))]);

  it("counts the time of the known passes, and gives each one that failed as a miss", () => {
    const shadow = resultShadow(KEYS, store, [ran("a.test.ts", true, 2000), ran("b.test.ts", false, 500), ran("c.test.ts", false, 1500), ran("new.test.ts")], LIMITS);
    expect(shadow).toMatchObject({ tests: 3, known: 2, ms: 4000, savedMs: 2500 });
    expect(shadow.misses.map((miss) => miss.path)).toEqual(["b.test.ts"]);
    expect(resultShadowSummary(shadow)).toEqual([
      "Test files with a known pass: 2 of 3. Their time is 2.5 s of 4.0 s.",
      "Misses: 1. Each one failed, and the store had a pass of its key.",
      "- `b.test.ts` passed in the run 41, with the key `b.test.ts@1`",
    ]);
  });

  it("tells the count 0 of the misses", () => {
    expect(resultShadowSummary(resultShadow(KEYS, store, [ran("a.test.ts")], LIMITS)).at(-1)).toBe("Misses: 0.");
  });
});
