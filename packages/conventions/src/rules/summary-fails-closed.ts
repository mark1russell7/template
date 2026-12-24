/**
 * The rule `summary-fails-closed`: a summary job `<Name> OK` passes only when each job of its `needs` passed. The ruleset
 * names only this check, so a summary job that passes with no result opens the gate.
 *
 * The rule reads each job with the name of a summary job and with `needs`. It finds two faults:
 *
 * - The condition of the job has no `!cancelled()`. GitHub then skips the job after a failure, and a skipped check counts
 *   as a pass for the ruleset.
 * - No step reads the results in a closed form. The shared actions `gate-summary` and `security-scan` are closed. A shell
 *   step is closed when it reads `toJSON(needs)`, stops on an empty list (`[ ! -s <file> ]`) and has a last case `*)` that
 *   fails. A step that looks only for bad words passes an empty list and each word that it does not know.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { byCode } from "../workspace.ts";
import type { Break, Rule } from "../rule.ts";
import { summaryNameOf } from "../summary-checks.ts";
import { WORKFLOW, applySplices, blockEnd, childIndent, indentOf, parseWorkflow, workflowLines, type ParsedJob, type ParsedStep, type ParsedWorkflow } from "../workflow.ts";
import { ACTIONS_COMMIT, skippableJobs, summaryJob } from "./gate-trigger.ts";

/** The shared action that reads the result of each needed job. */
const SUMMARY_ACTION = /(?:^|\/)actions\/gate-summary$/;
/** The shared action of the scans. The job `Security OK` does the scans itself, so it has no `needs`. */
const SCAN_ACTION = /(?:^|\/)actions\/security-scan$/;
/** A condition that starts the job after a failure. The rule `gate-after-cancel` changes `always()` to `!cancelled()`. */
const AFTER_FAILURE = /!\s*cancelled\(\)|always\(\)/;
const READS_NEEDS = /toJSON\(\s*needs\b/i;
/** The guard of an empty list of results. */
const STOPS_ON_EMPTY = /\[\s+!\s+-s\s+[^\]]+\][^\n]*\bexit 1\b/;
/** The last case of a `case`: each word that no other case names fails. */
const LAST_CASE_FAILS = /^\s*\*\)[^\n]*(?:\bexit 1\b|\w+=1\b)/m;
/** A condition of a step that does not leave the step out after a failure. */
const STEP_RUNS = /^(?:\$\{\{\s*)?(?:always\(\)|!\s*cancelled\(\))?(?:\s*\}\})?$/;
/** The job of the action `changes`. The action `gate-summary` reads its output `match`. */
const CHANGES_JOB = "changes";
/** A step that fails on each skip, in the form of an expression. */
const FAILS_ON_SKIP = /contains\(\s*needs\.\*\.result\s*,\s*'skipped'\s*\)/;

/** A summary job that can pass with no pass of its jobs. */
export interface OpenSummary {
  readonly job: ParsedJob;
  /** `condition`: the job is skipped after a failure. `results`: no step reads the results in a closed form. */
  readonly fault: "condition" | "results";
}

/** This function tells if a step reads the results of the needed jobs in a closed form. A step that its own `if` can skip does not count. */
function readsClosed(step: ParsedStep): boolean {
  if (!STEP_RUNS.test(step.if)) return false;
  if (SUMMARY_ACTION.test(step.uses)) return READS_NEEDS.test(step.with["needs"] ?? "");
  const text = [step.run, ...Object.values(step.env)].join("\n");
  return READS_NEEDS.test(text) && STOPS_ON_EMPTY.test(step.run) && LAST_CASE_FAILS.test(step.run);
}

/** This function gives the summary jobs of a workflow that do not fail closed. */
export function openSummaries(workflow: ParsedWorkflow): OpenSummary[] {
  const found: OpenSummary[] = [];
  for (const job of workflow.jobs) {
    // A job with no needs reads no result: it is a check of its own, such as the job of the scans
    if (summaryNameOf(job.name) === undefined || job.needs.length === 0 || job.steps.some((step) => SCAN_ACTION.test(step.uses))) continue;
    if (!AFTER_FAILURE.test(job.if)) found.push({ job, fault: "condition" });
    if (!job.steps.some(readsClosed)) found.push({ job, fault: "results" });
  }
  return found;
}

/**
 * This function puts the action `gate-summary` in place of the one shell step of a summary job. It gives the new text, or the
 * reason why a person must change it. The new step permits no skip that the old step stopped.
 */
export function closeSummary(text: string, workflow: ParsedWorkflow, job: ParsedJob, commit: string = ACTIONS_COMMIT): { text: string } | { reason: string } {
  const [step, more] = job.steps;
  if (step === undefined || more !== undefined || step.run === "") return { reason: `the job ${job.id} does not have one shell step` };
  if (job.needs.includes(CHANGES_JOB)) return { reason: `the action gate-summary reads the output match of the job ${CHANGES_JOB}, and only a person knows which output has that meaning` };
  const lines = workflowLines(text);
  const steps = (job.lines["steps"] ?? 0) - 1;
  const at = job.line - 1;
  const jobLine = lines[at];
  const keyIndent = childIndent(lines, at);
  if (steps < 0 || jobLine === undefined || keyIndent === undefined) return { reason: `the job ${job.id} is not in the block form` };

  const needsOf = new Map(workflow.jobs.map((each) => [each.id, each.needs]));
  const own = new Set(workflow.jobs.filter((each) => each.if !== "" && each.id !== job.id).map((each) => each.id));
  const skippable = job.needs.filter((id) => skippableJobs(needsOf, own).has(id));
  const strict = FAILS_ON_SKIP.test(step.run);
  // Another read of the word can permit a skip or stop it, and only a person knows which
  if (skippable.length > 0 && !strict && step.run.includes("skipped")) return { reason: `the step of the job ${job.id} has its own rule for a skipped job` };

  const jobIndent = " ".repeat(indentOf(jobLine));
  const whole = summaryJob({ jobIndent, unit: " ".repeat(keyIndent - jobIndent.length), id: job.id, name: job.name, needs: job.needs, allow: strict ? [] : skippable, grouped: true, commit });
  const insert = whole.slice(whole.findIndex((line) => line.trim() === "steps:"));
  let end = blockEnd(lines, steps);
  while (end > steps + 1 && (lines[end - 1] ?? "").trim() === "") end -= 1;
  return { text: applySplices(text, [{ at: steps, remove: end - steps, insert }]) };
}

export const summaryFailsClosed: Rule = {
  id: "summary-fails-closed",
  title: "A summary job `<Name> OK` passes only when each job of its `needs` passed: an empty list, an unknown result and a skip with no name fail it.",
  reason:
    "The ruleset names only the summary checks, so a summary job that passes with no result opens the gate. On 2026-12-24, a read of 239 summary jobs of 66 public repositories found two open forms. One looked for the words failure, cancelled and skipped, so an empty list passed. The other looked for failure and cancelled, so a skipped gate passed too.",
  fix: 'Read the results with the action gate-summary: "needs: ${{ toJSON(needs) }}", and "allow-skip" with each job that its own "if" can skip (CI.md, "The check of the ruleset"). Give the job "if: ${{ !cancelled() }}".',
  sources: [
    { repo: "render", rule: "summary-fails-closed", doc: ".github/workflows/ci.yml (2026-12-24): the job ci-ok reads contains(needs.*.result, ...), so an empty needs passes" },
    { repo: "packing", rule: "summary-fails-closed", doc: ".github/workflows/promotion.yml (2026-12-24): the job promotion-ok looks only for failure and cancelled, so each skip passes" },
    { repo: "template", rule: "gate", doc: "pull request 85: CI OK fails on a skip with no name and on an empty needs" },
  ],
  options: {},
  failsFrom: "2027-01-15",
  check(context) {
    const files = context.gitFiles();
    if (files === undefined) return { skipped: "the root is not in a git repository" };
    const breaks: Break[] = [];
    for (const file of files.filter((path) => WORKFLOW.test(path)).sort(byCode)) {
      let text: string;
      try {
        text = readFileSync(join(context.root, file), "utf8");
      } catch {
        continue;
      }
      const workflow = parseWorkflow(file, text);
      for (const { job, fault } of openSummaries(workflow)) {
        if (fault === "condition") {
          breaks.push({ file, line: job.lines["if"] ?? job.line, message: `${file}: the summary job ${job.id} has no !cancelled() in its condition. A failure skips it, and the ruleset reads the skip as a pass.` });
          continue;
        }
        const closed = closeSummary(text, workflow, job);
        breaks.push({
          file,
          line: job.lines["steps"] ?? job.line,
          message: `${file}: the summary job ${job.id} does not fail closed. No step reads toJSON(needs), stops on an empty list and fails on each unknown result.`,
          ...("text" in closed ? { edits: [{ file, before: text, after: closed.text }] } : { fix: `A person must change it, because ${closed.reason}. ${summaryFailsClosed.fix}` }),
        });
      }
    }
    return breaks;
  },
};
