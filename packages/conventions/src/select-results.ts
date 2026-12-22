/**
 * The store of test results by their keys. The key of `testKeys` is the content hash of each input of a test. Thus a pass
 * of one run is a pass of each other run with the same key.
 *
 * The store is a join of runs. The order of the runs does not change it, and a run that comes two times changes nothing.
 * Thus two jobs can each write a store, and a later job joins them. A key with a pass and a failure is not a known pass.
 * Its test is flaky, or the key does not have one of its inputs. The functions use no file and no network.
 */
import { canonicalJson } from "@mark1russell7/rigor-generators";
import type { TestKey } from "./select-keys.ts";
import { byCode } from "./workspace.ts";

/** The format of the store. */
export const TEST_RESULTS_FORMAT = "test-results/1";

/** One result of a key: the run that gave it, its time as milliseconds of the Unix epoch, and the time of the test. */
export interface TestEvent {
  readonly run: string;
  readonly at: number;
  readonly ms: number;
}

/** The results of one key: the newest pass and the newest failure. A record has one of the two or both. */
export interface TestResult {
  readonly key: string;
  readonly path: string;
  readonly pass?: TestEvent;
  readonly fail?: TestEvent;
}

/** The store: the record of each key. */
export type TestResults = ReadonlyMap<string, TestResult>;

/** The result of one test file in a run. */
export interface TestOutcome {
  readonly path: string;
  readonly passed: boolean;
  /** The time of the test file in milliseconds. */
  readonly ms: number;
}

/** The limits of the store. */
export interface ResultLimits {
  /** The time of the read, as milliseconds of the Unix epoch. */
  readonly now: number;
  /** The age at which a result ends. The environment can have a change that the caller does not declare. */
  readonly maxAgeMs: number;
}

/** A test with a known pass: a skip of the test is safe when its key has each input. */
export interface KnownPass {
  readonly path: string;
  readonly key: string;
  readonly pass: TestEvent;
}

/** The compare of the store with a run that started each test. */
export interface ResultShadow {
  /** The count of the test files with a key and a result in the run. */
  readonly tests: number;
  /** The count of these files that had a known pass before the run. */
  readonly known: number;
  /** The time of the files in this run, and the part of the files with a known pass. */
  readonly ms: number;
  readonly savedMs: number;
  /** Each test that failed and that had a known pass: a skip by the key hides this failure. */
  readonly misses: readonly KnownPass[];
}

/** The newer of two events. Equal times go by the run and then by the time of the test, so the order of the two is not important. */
function newer(a: TestEvent | undefined, b: TestEvent | undefined): TestEvent | undefined {
  if (a === undefined || b === undefined) return a ?? b;
  return (a.at - b.at || byCode(a.run, b.run) || a.ms - b.ms) >= 0 ? a : b;
}

function joined(a: TestResult | undefined, b: TestResult): TestResult {
  if (a === undefined) return b;
  const pass = newer(a.pass, b.pass);
  const fail = newer(a.fail, b.fail);
  return { key: b.key, path: byCode(a.path, b.path) <= 0 ? a.path : b.path, ...(pass === undefined ? {} : { pass }), ...(fail === undefined ? {} : { fail }) };
}

function joinRecords(records: Iterable<TestResult>): Map<string, TestResult> {
  const all = new Map<string, TestResult>();
  for (const record of records) all.set(record.key, joined(all.get(record.key), record));
  return all;
}

/** This function joins stores. Each order of the stores gives the same result. */
export function joinResults(stores: Iterable<TestResults>): TestResults {
  return joinRecords([...stores].flatMap((store) => [...store.values()]));
}

/** This function gives the store of one run. A test file with no key gives no record. */
export function resultsOfRun(run: { readonly run: string; readonly at: number }, keys: readonly TestKey[], outcomes: Iterable<TestOutcome>): TestResults {
  const keyOf = new Map(keys.map((item) => [item.path, item.key]));
  return joinRecords(
    [...outcomes].flatMap(({ path, passed, ms }): TestResult[] => {
      const key = keyOf.get(path);
      const event = { run: run.run, at: run.at, ms };
      return key === undefined ? [] : [{ key, path, ...(passed ? { pass: event } : { fail: event }) }];
    }),
  );
}

const inTime = (event: TestEvent | undefined, { now, maxAgeMs }: ResultLimits): boolean => event !== undefined && event.at <= now && now - event.at <= maxAgeMs;

/**
 * This function removes the records whose newest result is older than the limit, and then the oldest records above `maxCount`.
 * A record goes as one part, so a failure does not go before the pass that it refuses.
 */
export function pruneResults(store: TestResults, limits: ResultLimits & { readonly maxCount: number }): TestResults {
  const last = (record: TestResult): number => Math.max(record.pass?.at ?? -Infinity, record.fail?.at ?? -Infinity);
  const kept = [...store.values()].filter((record) => limits.now - last(record) <= limits.maxAgeMs);
  kept.sort((a, b) => last(b) - last(a) || byCode(a.key, b.key));
  return new Map(kept.slice(0, limits.maxCount).map((record) => [record.key, record]));
}

/**
 * This function gives each test with a known pass, in the order of the keys. A pass that is too old, a pass from a time
 * after `now` and a key with a failure give no known pass.
 */
export function knownPasses(keys: readonly TestKey[], store: TestResults, limits: ResultLimits): KnownPass[] {
  return keys.flatMap(({ path, key }) => {
    const record = store.get(key);
    return record?.pass === undefined || record.fail !== undefined || !inTime(record.pass, limits) ? [] : [{ path, key, pass: record.pass }];
  });
}

/**
 * This function compares the store before a run with the results of the run. The run started each test, so a miss is a
 * failure that a skip hides. The count of the misses tells if the keys have each input.
 */
export function resultShadow(keys: readonly TestKey[], store: TestResults, outcomes: Iterable<TestOutcome>, limits: ResultLimits): ResultShadow {
  const known = new Map(knownPasses(keys, store, limits).map((item) => [item.path, item]));
  const keyed = new Set(keys.map((item) => item.path));
  const sum = { tests: 0, known: 0, ms: 0, savedMs: 0 };
  const misses: KnownPass[] = [];
  for (const { path, passed, ms } of outcomes) {
    if (!keyed.has(path)) continue;
    sum.tests += 1;
    sum.ms += ms;
    const item = known.get(path);
    if (item === undefined) continue;
    sum.known += 1;
    sum.savedMs += ms;
    if (!passed) misses.push(item);
  }
  return { ...sum, misses };
}

/** This function gives the Markdown lines of a compare for the summary of a job. */
export function resultShadowSummary(shadow: ResultShadow): string[] {
  const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;
  return [
    `Test files with a known pass: ${String(shadow.known)} of ${String(shadow.tests)}. Their time is ${seconds(shadow.savedMs)} of ${seconds(shadow.ms)}.`,
    ...(shadow.misses.length === 0 ? ["Misses: 0."] : [`Misses: ${String(shadow.misses.length)}. Each one failed, and the store had a pass of its key.`]),
    ...shadow.misses.map((miss) => `- \`${miss.path}\` passed in the run ${miss.pass.run}, with the key \`${miss.key}\``),
  ];
}

/** This function gives the text of a store. Two equal stores give the same text. */
export function resultsText(store: TestResults): string {
  const results = [...store.values()].sort((a, b) => byCode(a.key, b.key));
  return `${canonicalJson({ format: TEST_RESULTS_FORMAT, results })}\n`;
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isTime = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0;

/** This function gives the event of a value, `undefined` for no value, and `null` for a value that is not an event. */
function eventOf(value: unknown): TestEvent | undefined | null {
  if (value === undefined) return undefined;
  if (!isObject(value)) return null;
  const { run, at, ms } = value;
  return typeof run === "string" && isTime(at) && isTime(ms) ? { run, at, ms } : null;
}

/**
 * This function reads the text of a store. It fails open: a text that is not in the format gives an empty store, and a bad
 * record gives no record. A test with no record runs. A record with a bad failure goes with its pass, because the pass alone
 * is not the full truth.
 */
export function readResults(text: string): TestResults {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return new Map();
  }
  if (!isObject(value) || value["format"] !== TEST_RESULTS_FORMAT || !Array.isArray(value["results"])) return new Map();
  return joinRecords(
    value["results"].flatMap((item: unknown): TestResult[] => {
      if (!isObject(item)) return [];
      const { key, path } = item;
      const pass = eventOf(item["pass"]);
      const fail = eventOf(item["fail"]);
      if (typeof key !== "string" || typeof path !== "string" || pass === null || fail === null || (pass ?? fail) === undefined) return [];
      return [{ key, path, ...(pass === undefined ? {} : { pass }), ...(fail === undefined ? {} : { fail }) }];
    }),
  );
}
