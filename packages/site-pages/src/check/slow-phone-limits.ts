/**
 * The gate of the slow phone pass. A file of the site keeps the numbers of its earlier runs, and each limit comes from them.
 * A limit is the worst median plus the spread of the medians. A run measures two arms of the same build. Their difference is the noise
 * of the run.
 *
 * The verdict is `budgetVerdict` of `@mark1russell7/rigor-bench`. A run with too much noise cannot decide, and it does not fail.
 * But a run fails when each time is above the limit by more than the noise. It also fails when an arm lost too many times.
 */

import { readFileSync } from "node:fs";
import { isRecord } from "@mark1russell7/optional/read";
import { budgetVerdict, runLimit, type BudgetOutcome, type BudgetRound } from "@mark1russell7/rigor-bench";
import { median } from "@mark1russell7/rigor-statistics";
import type { SlowPhoneRound } from "./slow-phone.ts";

/** The format of the file with the limits. */
export const SLOW_PHONE_FORMAT = "site-pages-slow-phone/1";

/** The fewest runs that give a limit. With fewer runs, the budget of the measure is its limit. */
export const SLOW_PHONE_RUNS = 5;

/** The fewest rounds of each arm: the least odd number that decides at the level 0.95, which needs 6. */
export const SLOW_PHONE_ARM_ROUNDS = 7;

/** The fewest times of each arm. A lost round is often a round that was too slow, so more than one lost round of 7 is no result. */
const ARM_TIMES = 6;

/** The largest difference between the arms of a measure with too few runs, as a part of its budget. */
const YOUNG_NOISE = 0.25;

/** The numbers of one measure in one run, in milliseconds. */
export interface SlowPhoneTime {
  /** The median over the rounds of both arms. */
  median: number;
  /** The size of the difference between the medians of the two arms. */
  difference: number;
}

/** The content of the file with the limits. */
export interface SlowPhoneLimits {
  /**
   * The measures of the gate. A name is `firstPaint`, `press`, `frame`, or `mark:` and the name of a mark. The budget is the
   * time that a person accepts, in milliseconds. It is necessary until `SLOW_PHONE_RUNS` runs have the measure.
   */
  measures: Readonly<Record<string, { budget?: number | undefined }>>;
  /** The numbers of the earlier runs. `run` names the run, for example its id in GitHub Actions. */
  runs: readonly { run: string; times: Readonly<Record<string, SlowPhoneTime>> }[];
}

/** The verdict of one measure. */
export interface SlowPhoneVerdict {
  measure: string;
  /** The median over the rounds of both arms, or undefined when the outcome is `missing`. */
  median?: number | undefined;
  limit: number;
  /** The largest difference between the two arms that lets the measure have a verdict. */
  maxDifference: number;
  /** The count of the earlier runs with the measure. */
  runs: number;
  /** `beyond` fails the check, and so does `missing`: an arm has too few rounds that saw the time. */
  outcome: BudgetOutcome | "missing";
  reason: string;
}

/** The result of the gate. */
export interface SlowPhoneGate {
  ok: boolean;
  verdicts: SlowPhoneVerdict[];
  /** The numbers of this run. Put them into the field `runs` of the file to give the limits one more run. */
  times: Record<string, SlowPhoneTime>;
}

/** This function gives the time of a measure in a round, or undefined when the round did not see it. */
export function timeOf(round: SlowPhoneRound, measure: string): number | undefined {
  if (measure === "firstPaint") return round.firstPaintMs;
  if (measure === "press") return round.pressMs;
  if (measure === "frame") return round.frameMs;
  return Object.hasOwn(round.marks, measure.slice("mark:".length)) ? round.marks[measure.slice("mark:".length)] : undefined;
}

/** This function tells if a value is a time: a finite number of 0 or more. */
const isTime = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0;

/**
 * This function checks the content of the file with the limits. `names` has each measure that the pass takes, and `where`
 * names the file in the message.
 */
export function slowPhoneLimits(value: unknown, names: readonly string[], where: string): SlowPhoneLimits | Error {
  if (!isRecord(value) || value["format"] !== SLOW_PHONE_FORMAT) return new Error(`${where} does not have the format ${SLOW_PHONE_FORMAT}`);
  const { measures, runs } = value;
  if (!isRecord(measures) || Object.keys(measures).length === 0) return new Error(`${where}: measures must be an object with one measure or more`);
  if (!Array.isArray(runs)) return new Error(`${where}: runs must be a list`);
  const ids = new Set<string>();
  for (const [index, entry] of runs.entries()) {
    const at = `${where}: run ${index + 1}`;
    if (!isRecord(entry) || typeof entry["run"] !== "string" || entry["run"] === "" || !isRecord(entry["times"])) return new Error(`${at} must have a name in run and its numbers in times`);
    if (ids.has(entry["run"])) return new Error(`${at} has the name ${JSON.stringify(entry["run"])} of an earlier run`);
    ids.add(entry["run"]);
    for (const [name, time] of Object.entries(entry["times"])) {
      if (!isRecord(time) || !isTime(time["median"]) || !isTime(time["difference"])) return new Error(`${at}: ${name} must have a median and a difference of 0 or more`);
    }
  }
  const limits = { measures, runs } as unknown as SlowPhoneLimits;
  for (const [name, measure] of Object.entries(measures)) {
    if (!names.includes(name)) return new Error(`${where}: the pass does not take the measure ${JSON.stringify(name)}. It takes ${names.join(", ")}`);
    if (!isRecord(measure) || (measure["budget"] !== undefined && !(isTime(measure["budget"]) && measure["budget"] > 0))) return new Error(`${where}: the budget of ${name} must be a number above 0`);
    const count = runsOf(limits, name).length;
    if (measure["budget"] === undefined && count < SLOW_PHONE_RUNS) return new Error(`${where}: ${name} needs a budget, because ${count} of the ${SLOW_PHONE_RUNS} necessary runs have it`);
  }
  return limits;
}

/** This function reads the file with the limits. A missing file is an Error too, so a wrong path does not turn the gate off. */
export function readSlowPhoneLimits(file: string, names: readonly string[], where: string): SlowPhoneLimits | Error {
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    return new Error(`${where}: the file does not read as JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  return slowPhoneLimits(value, names, where);
}

/** This function gives the numbers of a measure in each earlier run that has it. */
function runsOf(limits: SlowPhoneLimits, measure: string): SlowPhoneTime[] {
  return limits.runs.flatMap((run) => (Object.hasOwn(run.times, measure) ? [run.times[measure] as SlowPhoneTime] : []));
}

/**
 * This function gives the limit of a measure and the largest difference between its two arms. A budget that each earlier run
 * holds is an upper bound of the limit. A budget below an earlier run is a goal, and the limit comes from the runs.
 */
export function slowPhoneLimit(limits: SlowPhoneLimits, measure: string): { limit: number; maxDifference: number; runs: number } {
  const found = runsOf(limits, measure);
  const budget = limits.measures[measure]?.budget;
  if (found.length < SLOW_PHONE_RUNS) {
    if (budget === undefined) throw new RangeError(`${measure} has no budget and ${found.length} runs`);
    return { limit: budget, maxDifference: budget * YOUNG_NOISE, runs: found.length };
  }
  const { limit, worst } = runLimit(found.map((time) => time.median), { minimum: SLOW_PHONE_RUNS, digits: 1 });
  const noise = runLimit(found.map((time) => time.difference), { minimum: SLOW_PHONE_RUNS, digits: 1, spread: "worse-half" });
  return { limit: budget !== undefined && worst <= budget ? Math.min(limit, budget) : limit, maxDifference: noise.limit, runs: found.length };
}

/** This function gives the verdict of each measure of the file over the rounds of the two arms. */
export function slowPhoneGate(limits: SlowPhoneLimits, rounds: readonly SlowPhoneRound[]): SlowPhoneGate {
  const times: Record<string, SlowPhoneTime> = {};
  const verdicts = Object.keys(limits.measures).map((measure): SlowPhoneVerdict => {
    const limit = slowPhoneLimit(limits, measure);
    const arm = (name: "a" | "b"): BudgetRound[] =>
      rounds.flatMap((round, index) => {
        const value = round.arm === name ? timeOf(round, measure) : undefined;
        return value === undefined ? [] : [{ case: measure, round: index, value }];
      });
    const [a, b] = [arm("a"), arm("b")];
    const values = [...a, ...b].map(({ value }) => value);
    if (Math.min(a.length, b.length) < ARM_TIMES) {
      const all = (name: "a" | "b"): number => rounds.filter((round) => round.arm === name).length;
      return { measure, ...limit, outcome: "missing", reason: `${a.length} of ${all("a")} rounds of the arm a and ${b.length} of ${all("b")} of the arm b saw the time. Each arm needs ${ARM_TIMES}.` };
    }
    const middle = median(values);
    const difference = Math.abs(median(a.map(({ value }) => value)) - median(b.map(({ value }) => value)));
    times[measure] = { median: middle, difference };
    const { outcome, cases, reason } = budgetVerdict(a, b, limit);
    // The noise is the difference of the arms. It does not explain times that are all above the limit by more than it.
    const least = Math.min(...values);
    if (outcome === "cannot decide" && least > limit.limit + difference) {
      return { measure, median: middle, ...limit, outcome: "beyond", reason: `Each time is above the limit by more than the difference of the arms: the least time is ${least} ms, and the difference is ${difference} ms.` };
    }
    return { measure, median: middle, ...limit, outcome, reason: cases[0]?.reason ?? reason };
  });
  return { ok: verdicts.every(({ outcome }) => outcome !== "beyond" && outcome !== "missing"), verdicts, times };
}

/** The word of each outcome in the log. A run that cannot decide is not a pass, so it has a word of its own. */
const WORDS: Readonly<Record<SlowPhoneVerdict["outcome"], string>> = { within: "PASS", beyond: "FAIL", missing: "FAIL", "cannot decide": "NO READ" };

/** This function gives the log lines of the gate: one line for each measure. */
export function slowPhoneGateLines(gate: SlowPhoneGate): string[] {
  return gate.verdicts.map(({ measure, limit, outcome, reason }) => `${WORDS[outcome]} slow phone ${measure}: ${outcome}, the limit is ${limit} ms. ${reason}`);
}

/** This function gives the lines of the Markdown summary of the gate. `cell` makes a text safe for a cell. */
export function slowPhoneGateTable(gate: SlowPhoneGate, cell: (text: string) => string): string[] {
  return [
    "| Limit of the slow phone | Median | Limit | Runs of the limit | Result | Reason |",
    "| --- | ---: | ---: | ---: | --- | --- |",
    ...gate.verdicts.map(({ measure, median: middle, limit, runs, outcome, reason }) => {
      const result = outcome === "beyond" || outcome === "missing" ? `**${outcome}**` : outcome;
      return `| \`${cell(measure)}\` | ${middle === undefined ? "none" : `${Math.round(middle * 100) / 100} ms`} | ${limit} ms | ${runs} | ${result} | ${cell(reason)} |`;
    }),
    "",
  ];
}
