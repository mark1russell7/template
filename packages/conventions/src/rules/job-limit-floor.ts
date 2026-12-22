/**
 * The rule `job-limit-floor`: each job of a workflow has a time limit (`timeout-minutes`) of at least
 * {@link JOB_LIMIT_FLOOR_MINUTES} minutes. GitHub counts the limit from the start of the runner, not from the first step.
 * A runner that starts slowly uses up a short limit before a step runs, and GitHub then cancels the job with no step.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { byCode } from "../workspace.ts";
import { replaceLine, type Break, type Rule } from "../rule.ts";
import { WORKFLOW, parseWorkflow } from "../workflow.ts";

/**
 * The smallest time limit of a job, in minutes. The summary job and the job `changes` that the rules write get this
 * limit, so the rule and the generated jobs share one number.
 */
export const JOB_LIMIT_FLOOR_MINUTES = 10;

/** The key `timeout-minutes` of a job with a whole number, and the text after the number (a comment). */
const LIMIT_LINE = /^(\s*timeout-minutes:\s*)(\d+)(\s*(?:#.*)?)$/;

/** A job of a workflow with a time limit under the floor. */
export interface ShortJobLimit {
  /** The id of the job. */
  readonly job: string;
  /** The line (from 1) of the key `timeout-minutes` of the job. */
  readonly line: number;
  /** The time limit of the job, in minutes. */
  readonly minutes: number;
}

/**
 * This function gives each job of a workflow with a time limit under `floor` minutes. The function does not read a limit
 * that an expression gives, and a step limit is not a job limit.
 */
export function shortJobLimits(file: string, text: string, floor: number = JOB_LIMIT_FLOOR_MINUTES): ShortJobLimit[] {
  const lines = text.split(/\r?\n/);
  const found: ShortJobLimit[] = [];
  for (const job of parseWorkflow(file, text).jobs) {
    const line = job.lines["timeout-minutes"];
    if (line === undefined) continue;
    const match = LIMIT_LINE.exec(lines[line - 1] ?? "");
    if (match === null) continue;
    const minutes = Number(match[2]);
    if (minutes < floor) found.push({ job: job.id, line, minutes });
  }
  return found;
}

/** This function gives the text of a workflow with each job limit under `floor` raised to `floor`. */
export function raiseJobLimits(file: string, text: string, floor: number = JOB_LIMIT_FLOOR_MINUTES): string {
  let after = text;
  for (const short of shortJobLimits(file, text, floor)) {
    const old = after.split(/\r?\n/)[short.line - 1] ?? "";
    after = replaceLine(after, short.line, [old.replace(LIMIT_LINE, (_all, start: string, _minutes: string, end: string) => `${start}${floor}${end}`)]);
  }
  return after;
}

export const jobLimitFloor: Rule = {
  id: "job-limit-floor",
  title: `Each job of a workflow has a time limit (timeout-minutes) of at least ${JOB_LIMIT_FLOOR_MINUTES} minutes.`,
  reason:
    "GitHub counts the time limit of a job from the start of its runner. On 2026-12-04 runners took 2 to 3 minutes to start, and GitHub cancelled four jobs with a limit of 2 or 3 minutes before their first step. Each cancel stopped a release or a merge until a person started the job again.",
  fix: `Set timeout-minutes of the job to ${JOB_LIMIT_FLOOR_MINUTES} or more. A short job still ends fast, because the limit is only an upper bound.`,
  sources: [
    { repo: "alerts", rule: "start-gate", doc: "runs 47228718413 and 47242618266 (2026-12-04): the jobs Start gate OK (2 minutes) and night-base (2 minutes) were cancelled with no step" },
    { repo: "rigor", rule: "release", doc: "run 47240263263 (2026-12-04): the job CI OK (2 minutes) of the release was cancelled with no step, so rigor-bench 0.3.28 waited" },
    { repo: "template", rule: "reusable-ci", doc: "the job release-window of reusable-ci.yml had a limit of 3 minutes. GitHub cancelled it with no step in rigor run 47243279369 (2026-12-04)" },
  ],
  options: {},
  failsFrom: "2026-12-18",
  check(context) {
    const files = context.gitFiles();
    if (files === undefined) return { skipped: "the root is not in a git repository" };
    const workflows = files.filter((path) => WORKFLOW.test(path)).sort(byCode);
    if (workflows.length === 0) return { skipped: "the repository has no workflow" };
    const breaks: Break[] = [];
    for (const file of workflows) {
      let text: string;
      try {
        text = readFileSync(join(context.root, file), "utf8");
      } catch {
        continue;
      }
      const shorts = shortJobLimits(file, text);
      if (shorts.length === 0) continue;
      const after = raiseJobLimits(file, text);
      // Each break has the same edit of the whole file. The first edit applies, and the others are then stale
      for (const short of shorts) {
        breaks.push({
          file,
          line: short.line,
          message: `${file}: the job ${short.job} has a time limit of ${short.minutes} minutes. A slow runner start uses it up before the first step, and GitHub cancels the job.`,
          edits: [{ file, before: text, after }],
        });
      }
    }
    return breaks;
  },
};
