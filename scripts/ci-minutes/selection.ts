// The shadow read of the selector of precise CI (CI.md, "The shadow read"). Each pull request of the shared CI has the
// record `selection/1`, and each job still runs. This file compares the record of a run with the jobs that ran. It gives
// the minutes that the selection saves, and each miss: a job or a test file that failed and that the selection skips.
//
// With 0 misses in n runs, the upper bound of the miss rate at 95 % is 3 / n. A repository can turn the skip on after
// `FLEET_RUNS` runs of all repositories and `REPO_RUNS` of its own, each with 0 misses. The functions use no network.
import type { Selection, SelectionNoRead } from "../../packages/conventions/src/select.ts";
import { type JobRecord, addStep } from "./ci-minutes.ts";

/** The runs of all repositories with 0 misses before a repository can skip: an upper bound of 1 % of the miss rate. */
export const FLEET_RUNS = 300;

/** The runs of one repository with 0 misses before it can skip. */
export const REPO_RUNS = 30;

/** A failure that the selection skips. A person or a flaky test can still be its cause, so the record has the run. */
export interface Miss {
  readonly repo: string;
  readonly run: number;
  readonly pr: number;
  /** The job that failed. */
  readonly job: string;
  /** The test file that failed, or `undefined` when the selection skips the whole job. */
  readonly test?: string;
  /** The change of the record, so that the miss can become a fixture of the selector. */
  readonly base: string;
  readonly head: string;
}

/** The compare of the selection of one run with its jobs. */
export interface ShadowRecord {
  readonly repo: string;
  readonly run: number;
  readonly pr: number;
  /** The reason why the run has no selection to compare, or `null`. */
  readonly noRead: string | null;
  readonly everything: boolean;
  /** The time of the jobs of the run that the selection knows. */
  readonly ms: number;
  /** The time of the jobs that the selection skips. */
  readonly jobMs: number;
  /** The test time that the choice of the test files saves in the other jobs: an estimate, with an equal time for each file. */
  readonly testMs: number;
  readonly misses: readonly Miss[];
}

/** A color code of a terminal in a log. */
const COLOR = /\u001B\[[0-9;]*m/g;

/** The time at the start of a line of a log, and the package that `pnpm -r` puts before a line of a script. */
const LINE_START = /^\uFEFF?(?:\d{4}-\d\d-\d\dT[\d:.]+Z )?(?:(\S+) [\w:.-]+: )?/;

/** A failed test file of Vitest: `FAIL  src/a.test.ts > name`, with the project name in bars. */
const VITEST_FAIL = /^\s*FAIL\s+(?:\|[^|]+\|\s+)?((?:[\w@.+-]+\/)*[\w@.+-]+\.(?:test|spec)\.[cm]?[jt]sx?)(?:\s|$)/;

/** A failed test of `node --test`: `test at src/a.test.ts:12:3`. */
const NODE_FAIL = /^\s*test at ((?:[\w@.+-]+\/)*[\w@.+-]+\.(?:test|spec)\.[cm]?[jt]sx?):\d+:\d+/;

/** This function gives the test files that failed in the log of a job, each with the folder of its package when the log has it. */
export function failedTests(log: string): string[] {
  const found = new Set<string>();
  for (const raw of log.split("\n")) {
    const line = raw.replace(COLOR, "");
    const start = LINE_START.exec(line);
    const text = line.slice(start?.[0].length ?? 0);
    const file = VITEST_FAIL.exec(text)?.[1] ?? NODE_FAIL.exec(text)?.[1];
    if (file === undefined) continue;
    const folder = start?.[1];
    found.add(folder === undefined || folder === "." || file.startsWith(`${folder}/`) ? file : `${folder}/${file}`);
  }
  return [...found].sort();
}

/**
 * This function tells if a job of the API is a job of a rule. A called workflow puts the name of its caller before the job, and
 * the job `checks` has the names of its matrix after it: `ci / checks (ubuntu-latest, node 26)`. The job `release-check`
 * has the name `changesets` when its release check does not run.
 */
export function isJob(name: string, rule: string): boolean {
  const last = name.split(" / ").at(-1) ?? name;
  return last === rule || last.startsWith(`${rule} (`) || (rule === "release-check" && last === "changesets");
}

/** The time of the scripts of a job that start tests. The scripts of the job `checks` are parts of one step. */
function testTime(record: JobRecord): number {
  const sums = { setup: 0, install: 0, build: 0, test: 0, check: 0, other: 0 };
  for (const step of record.steps) addStep(sums, step);
  return sums.test;
}

/**
 * This function compares the selection of a run with its jobs. `failed` gives the test files that failed in each job, by
 * the id of the job. A failed test file counts as selected when the selection has a path that ends with it: the log of a
 * package can give the path from the folder of the package.
 */
export function shadowRecord(
  about: { readonly repo: string; readonly run: number; readonly pr: number },
  selection: Selection | SelectionNoRead | undefined,
  jobs: readonly JobRecord[],
  failed: ReadonlyMap<number, readonly string[]>,
): ShadowRecord {
  const none = { ...about, everything: false, ms: 0, jobMs: 0, testMs: 0, misses: [] };
  if (selection === undefined) return { ...none, noRead: "the run has no artifact of the selection" };
  if ("noRead" in selection) return { ...none, noRead: selection.noRead };
  const misses: Miss[] = [];
  let ms = 0;
  let jobMs = 0;
  let testMs = 0;
  for (const record of jobs) {
    const choice = selection.jobs.find((job) => isJob(record.job, job.job));
    if (choice === undefined) continue;
    ms += record.ms;
    const miss = { ...about, job: record.job, base: selection.base, head: selection.head };
    if (!choice.run) {
      jobMs += record.ms;
      if (record.conclusion === "failure") misses.push(miss);
      continue;
    }
    const tests = selection.tests;
    if (tests === undefined || tests.everything || tests.count === 0) continue;
    testMs += testTime(record) * (1 - tests.selected.length / tests.count);
    for (const test of failed.get(record.id) ?? []) {
      if (!tests.selected.some((item) => item.path === test || item.path.endsWith(`/${test}`))) misses.push({ ...miss, test });
    }
  }
  return { ...about, noRead: null, everything: selection.everything, ms, jobMs, testMs: Math.round(testMs), misses };
}

/** The sum of the shadow records of one repository, or of all. */
export interface ShadowSum {
  readonly repo: string;
  /** The runs with a selection. */
  readonly runs: number;
  readonly noRead: number;
  readonly everything: number;
  readonly ms: number;
  readonly savedMs: number;
  readonly misses: number;
  /** The upper bound of the miss rate at 95 %, or `null` with a miss or with no run: then the rule of three gives nothing. */
  readonly bound: number | null;
}

/** The summary of the shadow records. */
export interface ShadowSummary {
  readonly all: ShadowSum;
  readonly repos: readonly ShadowSum[];
  readonly misses: readonly Miss[];
  /** The repositories that have the runs and the 0 misses to turn the skip on. */
  readonly ready: readonly string[];
}

/** This function gives the sum of a list of shadow records. */
function sumOf(repo: string, records: readonly ShadowRecord[]): ShadowSum {
  const read = records.filter((record) => record.noRead === null);
  const total = (of: (record: ShadowRecord) => number): number => read.reduce((sum, record) => sum + of(record), 0);
  const misses = total((record) => record.misses.length);
  return {
    repo,
    runs: read.length,
    noRead: records.length - read.length,
    everything: read.filter((record) => record.everything).length,
    ms: total((record) => record.ms),
    savedMs: total((record) => record.jobMs + record.testMs),
    misses,
    bound: misses > 0 || read.length === 0 ? null : Math.min(1, 3 / read.length),
  };
}

/** This function gives the summary of the shadow records, and the repositories that can turn the skip on. */
export function shadowSummary(records: readonly ShadowRecord[]): ShadowSummary {
  const all = sumOf("all", records);
  const repos = [...new Set(records.map((record) => record.repo))].sort().map((repo) => sumOf(repo, records.filter((record) => record.repo === repo)));
  const open = all.misses === 0 && all.runs >= FLEET_RUNS;
  return {
    all,
    repos,
    misses: records.flatMap((record) => record.misses),
    ready: open ? repos.filter((sum) => sum.misses === 0 && sum.runs >= REPO_RUNS).map((sum) => sum.repo) : [],
  };
}

/**
 * This function gives the exit code of the read. A miss always fails the read: the selector skipped a failure, so a cut
 * that uses it can let a fault pass. A repository with no read fails only a strict read.
 */
export function exitCode(read: { readonly strict: boolean; readonly notRead: number; readonly misses: number }): 0 | 1 {
  return read.misses > 0 || (read.strict && read.notRead > 0) ? 1 : 0;
}

const minutes = (ms: number): string => (ms / 60_000).toFixed(1);

/** This function gives the Markdown of the shadow read. */
export function renderShadow(summary: ShadowSummary): string[] {
  const { all } = summary;
  const out = ["", "## The shadow read of the selector", ""];
  if (all.runs === 0) return [...out, `No read: none of the ${String(all.noRead)} runs has a selection.`];
  const bound = all.bound === null ? "The miss rate has no upper bound from this read." : `The upper bound of the miss rate at 95 % is ${(100 * all.bound).toFixed(1)} %.`;
  out.push(
    `${String(all.runs)} runs have a selection, and ${String(all.noRead)} have none. The selection skips ${minutes(all.savedMs)} of ${minutes(all.ms)} minutes. ` +
      `It has ${String(all.misses)} misses. ${bound}`,
    "",
    summary.ready.length > 0 ? `These repositories can turn the skip on: ${summary.ready.join(", ")}.` : `No repository can turn the skip on: it needs ${String(FLEET_RUNS)} runs of all and ${String(REPO_RUNS)} of its own, with 0 misses.`,
    "",
    "| Repository | Runs | No selection | Everything | Minutes | Saved | Misses |",
    "| --- | ---: | ---: | ---: | ---: | ---: | ---: |",
  );
  for (const sum of [...summary.repos].sort((a, b) => b.savedMs - a.savedMs || a.repo.localeCompare(b.repo))) {
    out.push(`| ${sum.repo} | ${String(sum.runs)} | ${String(sum.noRead)} | ${String(sum.everything)} | ${minutes(sum.ms)} | ${minutes(sum.savedMs)} | ${String(sum.misses)} |`);
  }
  for (const miss of summary.misses) {
    out.push(`- Miss: ${miss.repo} run ${String(miss.run)}, the job ${miss.job}${miss.test === undefined ? "" : `, the test file \`${miss.test}\``} (\`${miss.base.slice(0, 10)}...${miss.head.slice(0, 10)}\`).`);
  }
  return out;
}
