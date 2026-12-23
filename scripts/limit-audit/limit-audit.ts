// The rules of the audit of the time limits (.github/workflows/limit-audit.yml). `main.ts` reads the runs of the
// default branch of each repository, and this file decides what each job of those runs tells. It uses no network.
//
// A job that reaches its `timeout-minutes` gets the result "cancelled" and the annotation "The job has exceeded the
// maximum execution time of 15m0s". The job coverage of reusable-ci.yml stops its steps at a deadline before its
// limit, and it gives a warning when it takes more than 80 % of its limit. The audit finds the three cases.
//
// A job of the CI that takes more than 70 % of its limit fails the audit, although it passed. The next growth of its
// time cuts it: on 2026-12, a job of 29 to 30 minutes with a limit of 30 was cut in 3 of 8 runs.
//
// One more case is not a fault of the code. On 2026-12-04 GitHub did not end 6 jobs after their last step, and the
// limit cancelled them 5 to 20 minutes later. The audit tells these jobs by the end of their steps: a job at its limit
// whose steps all ended a minute or more before the end of the job is "not ended by GitHub". A longer limit does not
// help that job, so it is not a stop and it does not fail the audit.
import { type JobLimit, limitOf } from "./job-limits.ts";

/**
 * The kind of a finding. The job reached its limit, or the coverage stopped at its deadline, or the coverage is near
 * its limit. The kind "stalled" tells that GitHub did not end the job after its last step.
 * The kind "high" is a job of the CI that took more than `HIGH_SHARE` of its limit.
 */
export type Kind = "limit" | "deadline" | "near" | "high" | "stalled";

/** A finding of the audit: one job of one run, and what its annotation tells. */
export interface Finding {
  repo: string;
  workflow: string;
  job: string;
  run: number;
  attempt: number;
  url: string;
  date: string;
  kind: Kind;
  detail: string;
  /** The job end minus the last step end, in milliseconds. It is absent when the steps or the end of the job are not known. */
  stallMs?: number;
}

/** A run of the default branch, with the fields of the REST API that the audit uses. */
export interface Run {
  id: number;
  name: string;
  path: string;
  event: string;
  status: string;
  conclusion: string | null;
  html_url: string;
  created_at: string;
  run_attempt: number;
  run_started_at?: string | null;
  updated_at?: string | null;
}

/** A step of a job, with the fields of the REST API that the audit uses. */
export interface Step {
  name: string;
  conclusion: string | null;
  started_at?: string | null;
  completed_at?: string | null;
}

/** A job of a run. Its id is also the id of its check run, and the annotations are on the check run. */
export interface Job {
  id: number;
  name: string;
  conclusion: string | null;
  run_attempt: number;
  started_at?: string | null;
  completed_at?: string | null;
  steps?: readonly Step[];
}

const LIMIT = /exceeded the maximum execution time of ([^\s.]+(?: minutes)?)/;
const DEADLINE = /(stopped at|did not start:) the deadline of the coverage job/;
const NEAR = /The job coverage took (\d+) min (\d+) s of its limit of (\d+) min \((\d+) %\)/;

/** This function gives the finding of one annotation, or `undefined` when the annotation is not about a time limit. */
export function classify(message: string): { kind: Kind; detail: string } | undefined {
  const limit = LIMIT.exec(message);
  if (limit) return { kind: "limit", detail: `reached its limit of ${limit[1]}` };
  if (DEADLINE.test(message)) return { kind: "deadline", detail: "stopped at the deadline of the coverage job" };
  const near = NEAR.exec(message);
  if (near) return { kind: "near", detail: `took ${near[1]} min ${near[2]} s of its limit of ${near[3]} min (${near[4]} %)` };
  return undefined;
}

/** This function tells if a job is the job coverage of reusable-ci.yml, with or without the prefix of its caller. */
export function isCoverage(name: string): boolean {
  return name === "coverage" || name.endsWith(" / coverage");
}

/**
 * The shortest time that a job can take to its limit, in milliseconds. A time limit is a whole number of minutes,
 * so a run or a job that took less than one minute did not reach a limit. Most runs that a newer push cancels are
 * shorter, so the audit does not read them.
 */
export const SHORTEST_LIMIT_MS = 60_000;

/** This function gives the time from `start` to `end` in milliseconds, or infinity when a time is not known. */
export function took(start: string | null | undefined, end: string | null | undefined): number {
  const ms = start && end ? Date.parse(end) - Date.parse(start) : Number.NaN;
  return Number.isNaN(ms) ? Number.POSITIVE_INFINITY : ms;
}

/** This function tells if the audit reads the jobs of a run. */
export function readsRun(run: Run, ciRuns: ReadonlySet<number>): boolean {
  if (run.status !== "completed") return false;
  // The job coverage passes also near its limit, so the audit reads a sample of the newest CI runs.
  if (ciRuns.has(run.id)) return true;
  // A job that reached its limit is cancelled, so its run does not pass. A run that passed at a later attempt can
  // have an attempt that reached the limit.
  return (run.conclusion !== "success" || run.run_attempt > 1) && took(run.run_started_at, run.updated_at) >= SHORTEST_LIMIT_MS;
}

/**
 * This function tells if the audit reads the annotations of a job. A job that reached its limit is always cancelled, so
 * the audit does not read a failed job. Thus a run with many failed checks costs one read of its jobs only.
 */
export function readsJob(job: Job): boolean {
  if (isCoverage(job.name)) return true;
  return job.conclusion === "cancelled" && took(job.started_at, job.completed_at) >= SHORTEST_LIMIT_MS;
}

/** This function gives the ids of the newest `count` runs of the CI workflow (`ci.yml`) in a list of runs. */
export function newestCiRuns(runs: readonly Run[], count: number): Set<number> {
  const ci = runs.filter((run) => run.path.endsWith("/ci.yml") && run.status === "completed");
  ci.sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id);
  return new Set(ci.slice(0, count).map((run) => run.id));
}

/** The shortest stall, in milliseconds, that makes a job "not ended by GitHub". It is the same minute as the shortest limit. */
export const STALL_MIN_MS: number = SHORTEST_LIMIT_MS;

/**
 * This function gives the stall of a job in milliseconds: the end of the job minus the end of its last step. The stall
 * is not negative. The function gives `undefined` in four cases. The job has no steps. A step has no end. A step
 * was cancelled, so its work did not end. The end of the job is not known.
 */
export function stallOf(job: Job): number | undefined {
  const steps = job.steps;
  if (!steps || steps.length === 0 || !job.completed_at) return undefined;
  let last = Number.NEGATIVE_INFINITY;
  for (const step of steps) {
    const end = step.completed_at ? Date.parse(step.completed_at) : Number.NaN;
    if (Number.isNaN(end) || step.conclusion === "cancelled") return undefined;
    last = Math.max(last, end);
  }
  const done = Date.parse(job.completed_at);
  return Number.isNaN(done) ? undefined : Math.max(0, done - last);
}

/** This function gives a time in milliseconds as text, for example "5 min 2 s". */
export function duration(ms: number): string {
  const seconds = Math.round(ms / 1000);
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}

/**
 * This function gives the findings of one job, from the messages of its annotations. A kind occurs once for each job.
 * A job at its limit whose steps all ended `STALL_MIN_MS` or more before the end of the job has the kind "stalled".
 */
export function jobFindings(repo: string, run: Run, job: Job, messages: readonly string[]): Finding[] {
  const out: Finding[] = [];
  const stall = stallOf(job);
  for (const message of messages) {
    const classified = classify(message);
    const found =
      classified?.kind === "limit" && stall !== undefined && stall >= STALL_MIN_MS
        ? { kind: "stalled" as const, detail: `not ended by GitHub: all its steps ended ${duration(stall)} before the job ended at its limit` }
        : classified;
    if (!found || out.some((f) => f.kind === found.kind)) continue;
    out.push({
      repo,
      workflow: run.name,
      job: job.name,
      run: run.id,
      attempt: job.run_attempt,
      url: run.html_url,
      date: run.created_at,
      ...found,
      ...(stall === undefined ? {} : { stallMs: stall }),
    });
  }
  return out;
}

/** The largest part of its limit that a job of the CI can take. */
export const HIGH_SHARE = 0.7;

/** A run of the CI and its jobs. */
export interface CiRun {
  readonly run: Run;
  readonly jobs: readonly Job[];
}

/**
 * This function gives a finding for each job that took more than `HIGH_SHARE` of its limit in one of the runs. A job
 * gives one finding, for its slowest run. A cancelled job and a skipped job tell no time of their work. The function also
 * gives the names of the jobs whose limit the audit does not know.
 */
export function highShares(repo: string, runs: readonly CiRun[], limits: readonly JobLimit[]): { readonly findings: Finding[]; readonly unknown: string[] } {
  const slowest = new Map<string, { ms: number; finding: Finding }>();
  const unknown = new Set<string>();
  for (const { run, jobs } of runs) {
    for (const job of jobs) {
      const ms = took(job.started_at, job.completed_at);
      if ((job.conclusion !== "success" && job.conclusion !== "failure") || !Number.isFinite(ms)) continue;
      const minutes = limitOf(limits, job.name);
      if (minutes === undefined) unknown.add(job.name);
      else if (ms > minutes * 60_000 * HIGH_SHARE && ms > (slowest.get(job.name)?.ms ?? 0)) {
        const detail = `took ${duration(ms)} of its limit of ${minutes} min (${Math.round(ms / minutes / 600)} %)`;
        slowest.set(job.name, { ms, finding: { repo, workflow: run.name, job: job.name, run: run.id, attempt: job.run_attempt, url: run.html_url, date: run.created_at, kind: "high", detail } });
      }
    }
  }
  return { findings: [...slowest.values()].map((each) => each.finding), unknown: [...unknown] };
}

/** This function tells if a finding is a job that stopped before its work ended. */
const stopped = (finding: Finding): boolean => finding.kind === "limit" || finding.kind === "deadline";

/** This function tells if a finding fails the audit: a stop, or a high part of the limit. A job that GitHub did not end does not. */
export function fails(finding: Finding): boolean {
  return stopped(finding) || finding.kind === "high";
}

/** This function gives the stall of each repository in milliseconds: the sum of the stalls of its jobs that GitHub did not end. */
export function stallByRepo(findings: readonly Finding[]): Record<string, number> {
  const sums: Record<string, number> = {};
  for (const f of findings) if (f.kind === "stalled" && f.stallMs !== undefined) sums[f.repo] = (sums[f.repo] ?? 0) + f.stallMs;
  return sums;
}

const cell = (text: string): string =>
  text.replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\r?\n/g, " ");

/**
 * This function gives the Markdown summary of the audit. It has a headline and a table of the stops and of the jobs
 * near a limit. A second table has the jobs that GitHub did not end, with the stall of each repository. The jobs of
 * `unknown` have a limit that the audit cannot read, so the summary names them.
 */
export function render(findings: readonly Finding[], repos: number, notRead: readonly string[], hours: number, unknown: readonly string[] = []): string[] {
  const stalled = findings.filter((f) => f.kind === "stalled");
  const rest = findings.filter((f) => f.kind !== "stalled");
  const stops = rest.filter(stopped);
  const repoCount = new Set(stops.map((f) => f.repo)).size;
  const notEnded = stalled.length > 0 ? `, ${stalled.length} not ended by GitHub` : "";
  const lines = [
    `## Time limits: ${stops.length} jobs stopped at a limit in ${repoCount} of ${repos} repositories, ${rest.length - stops.length} near a limit${notEnded} (last ${hours} hours)`,
    "",
  ];
  if (notRead.length > 0) lines.push(`**Not read:** ${notRead.map(cell).join(", ")}`, "");
  if (unknown.length > 0) lines.push(`**Limit not known:** ${unknown.map(cell).join(", ")}`, "");
  if (findings.length === 0) return [...lines, "No job of a run of a default branch reached its limit or came near it."];
  const row = (f: Finding, bold: boolean): string =>
    `| ${cell(f.repo)} | ${cell(f.workflow)} | ${cell(f.job)} | ${bold ? "**" : ""}${cell(f.detail)}${bold ? "**" : ""} | [${f.run}${f.attempt > 1 ? ` (attempt ${f.attempt})` : ""}](${f.url}) | ${f.date.slice(0, 10)} |`;
  const head = ["| Repository | Workflow | Job | Finding | Run | Date |", "| --- | --- | --- | --- | --- | --- |"];
  const sorted = [...rest].sort((a, b) => Number(stopped(b)) - Number(stopped(a)) || Number(fails(b)) - Number(fails(a)) || a.repo.localeCompare(b.repo) || b.date.localeCompare(a.date));
  const out = [...lines];
  if (sorted.length > 0) out.push(...head, ...sorted.map((f) => row(f, fails(f))));
  if (stalled.length > 0) {
    const sums = Object.entries(stallByRepo(stalled)).sort(([a], [b]) => a.localeCompare(b));
    out.push(
      ...(sorted.length > 0 ? [""] : []),
      "### Jobs that GitHub did not end",
      "",
      "All steps of these jobs ended a minute or more before the job ended at its limit. A longer limit does not help them, and they do not fail the audit.",
      "",
      ...head,
      ...[...stalled].sort((a, b) => a.repo.localeCompare(b.repo) || b.date.localeCompare(a.date)).map((f) => row(f, false)),
      "",
      `**Stall of each repository:** ${sums.map(([repo, ms]) => `${cell(repo)} ${duration(ms)}`).join(", ")}`,
    );
  }
  return out;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/u;

/** This function tells if a stop fails the audit on the day `today` (YYYY-MM-DD). An empty `failsFrom` fails at once. */
export function failsOn(failsFrom: string, today: string): boolean {
  if (failsFrom === "") return true;
  if (!DATE.test(failsFrom)) throw new Error(`"${failsFrom}" is not a date: use YYYY-MM-DD, or "" to fail at once.`);
  return today >= failsFrom;
}

/**
 * This function gives the GitHub annotation of a finding. A stop is an error from the day `failsFrom`, and a warning
 * before it. The same rule holds for a high part of a limit. The 80 % warning of the coverage stays a warning, and a job that GitHub did not end is a notice.
 */
export function annotation(finding: Finding, failsFrom = "", today = ""): string {
  const failing = fails(finding) && failsOn(failsFrom, today);
  const level = failing ? "error" : finding.kind === "stalled" ? "notice" : "warning";
  const title = `Time limit%3A ${finding.repo}`;
  const after = fails(finding) && !failing ? ` From ${failsFrom}, ${stopped(finding) ? "a stop" : "this"} fails the audit.` : "";
  return `::${level} title=${title}::${finding.workflow} / ${finding.job} ${finding.detail} in run ${finding.url}.${after}`;
}

/**
 * This function gives the exit code of a strict audit. A no-read always fails it, because a no-read is never a pass.
 * A stop or a high part of a limit fails it only from the day `failsFrom`. A report (not strict) always gives 0.
 */
export function exitCode(findings: readonly Finding[], notRead: readonly string[], strict: boolean, failsFrom: string, today: string): number {
  if (!strict) return 0;
  if (notRead.length > 0) return 1;
  return findings.some(fails) && failsOn(failsFrom, today) ? 1 : 0;
}
