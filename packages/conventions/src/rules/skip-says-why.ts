/**
 * The rule `skip-says-why`: a green run with a skipped job says why in its step summary. GitHub gives such a run the
 * conclusion `success`. Its page then looks the same as the page of a run that did the work.
 *
 * The rule reads each job whose condition needs data that no person gave to this run. The data is an output of a job, an
 * input of a called workflow, or a variable. These conditions have no break:
 *
 * - The event of a run is on its page, and the person who starts a run by hand knows its inputs.
 * - A called workflow writes the summary for each caller. So a job that calls a workflow is not read, and an output of a
 *   called workflow is not read.
 * - The shared action `changes` writes the reason of its answer, so an output of its job is not read.
 * - The summary job of a gate reads each skip, so a gate is not read.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { byCode } from "../workspace.ts";
import type { Break, Rule } from "../rule.ts";
import { summaryNameOf } from "../summary-checks.ts";
import { WORKFLOW, applySplices, blockEnd, childIndent, indentOf, keyValue, parseWorkflow, workflowLines, type ParsedJob, type ParsedStep, type ParsedWorkflow } from "../workflow.ts";

/** The data that a condition reads: an output of a job, an input or a variable. The groups give the job and the input. */
const DATA = /(?<![\w.-])(?:needs\.([\w-]+)\.outputs|(?:github\.event\.)?inputs|vars)\.([A-Za-z_][\w-]*)/g;
/** A condition for a red run only. Its job is skipped in each green run, and that skip is correct. */
const RED_ONLY = /(?<![\w.!-])failure\(\)/;
/** The actions of a gate. They read the result of each job, so a skip is in their answer. */
const GATE_ACTION = /\/(?:gate-summary|last-result)$/;

/** The shared action that writes the reason of its answer to the step summary. */
const CHANGES_ACTION = /\/\.github\/actions\/changes$/;

/** This function tells if a workflow is a gate: it has a job `<Name> OK`, or it uses the action that reads each result. */
function isGate(workflow: ParsedWorkflow): boolean {
  return workflow.jobs.some((job) => summaryNameOf(job.name) !== undefined || job.steps.some((step) => GATE_ACTION.test(step.uses)));
}

/** This function tells if a step writes a step summary that names the job `id`, or that reads the result of each needed job. */
function namesJob(step: ParsedStep, id: string): boolean {
  if (!step.run.includes("GITHUB_STEP_SUMMARY")) return false;
  const text = [step.run, ...Object.values(step.env)].join("\n");
  return /toJSON\(\s*needs\s*\)/i.test(text) || text.split(/[^\w-]+/).includes(id);
}

/** This function tells if a condition reads data that only the workflow itself can explain. */
function readsData(workflow: ParsedWorkflow, condition: string): boolean {
  return [...condition.matchAll(DATA)].some(([text, need, name]) => {
    if (need !== undefined) return workflow.jobs.some((job) => job.id === need && job.uses === "" && !job.steps.some((step) => CHANGES_ACTION.test(step.uses)));
    if (text.startsWith("vars.")) return true;
    return Object.hasOwn(workflow.inputs, name ?? "");
  });
}

/** This function gives the jobs of a workflow that a green run can skip with no word in its step summary. */
export function silentSkips(workflow: ParsedWorkflow): ParsedJob[] {
  if (isGate(workflow)) return [];
  return workflow.jobs.filter(
    (job) =>
      job.uses === "" &&
      readsData(workflow, job.if) &&
      !RED_ONLY.test(job.if) &&
      // A skipped job runs no step, so another job must write the reason
      !workflow.jobs.some((other) => other.id !== job.id && other.steps.some((step) => namesJob(step, job.id))),
  );
}

/** The release workflow. Its owner changes it by hand, so `conventions fix` does not. */
const RELEASE_WORKFLOW = /(?:^|\/)release\.ya?ml$/;

/** The id of the job that `conventions fix` adds to a workflow with silent skips. */
export const SKIP_REASONS_JOB = "skip-reasons";

/** The condition of a job on one line, with no `${{ }}`. GitHub replaces such a mark also in the text of an `env`. */
const plainCondition = (job: ParsedJob): string => job.if.replaceAll("${{", "").replaceAll("}}", "").replace(/\s+/g, " ").trim();

/**
 * This function gives the text of a workflow with one more job, `skip-reasons`. The job runs after each job of `skips`
 * and writes a line for each one that the run skipped, with its condition. It has no permission and no checkout. The
 * function gives undefined when the new text does not read back with that job and with no silent skip.
 */
export function withSkipReasons(file: string, text: string, skips: readonly ParsedJob[]): string | undefined {
  const workflow = parseWorkflow(file, text);
  const lines = workflowLines(text);
  const jobs = lines.findIndex((line) => indentOf(line) === 0 && keyValue(line, "jobs") !== undefined);
  const indent = jobs < 0 ? undefined : childIndent(lines, jobs);
  if (indent === undefined || skips.length === 0 || workflow.jobs.some((job) => job.id === SKIP_REASONS_JOB)) return undefined;
  let end = blockEnd(lines, jobs);
  while (end > jobs + 1 && (lines[end - 1] ?? "").trim() === "") end -= 1;
  const body = [
    "# GitHub gives a run with a skipped job the conclusion success. This job writes each skip and its condition to the step summary.",
    `${SKIP_REASONS_JOB}:`,
    "  name: Skip reasons",
    "  if: ${{ !cancelled() }}",
    `  needs: [${skips.map((job) => job.id).join(", ")}]`,
    "  runs-on: ubuntu-latest",
    "  timeout-minutes: 10",
    "  permissions: {}",
    "  steps:",
    "    - name: Write the reason of each skip",
    "      env:",
    "        NEEDS: ${{ toJSON(needs) }}",
    "        CONDITIONS: |",
    ...skips.map((job) => `          ${job.id}: ${plainCondition(job)}`),
    "      run: |",
    "        jq -r --arg conditions \"$CONDITIONS\" '",
    '          ($conditions | split("\\n") | map(select(. != "") | capture("^(?<key>[^:]+): (?<value>.*)$")) | from_entries) as $starts',
    '          | to_entries | map(select(.value.result == "skipped") | "- This run skipped the job `\\(.key)`. The job starts only when: `\\($starts[.key])`")',
    '          | if length == 0 then "This run skipped no job." else .[] end',
    "        ' <<< \"$NEEDS\" >> \"$GITHUB_STEP_SUMMARY\"",
  ];
  const after = applySplices(text, [{ at: end, remove: 0, insert: ["", ...body.map((line) => " ".repeat(indent) + line)] }]);
  const written = parseWorkflow(file, after);
  return written.jobs.length === workflow.jobs.length + 1 && written.jobs.some((job) => job.id === SKIP_REASONS_JOB) && silentSkips(written).length === 0 ? after : undefined;
}

export const skipSaysWhy: Rule = {
  id: "skip-says-why",
  title: "A green run with a skipped job says why in its step summary.",
  reason:
    "GitHub gives a run with a skipped job the conclusion success. On 2026-11-05, 23 green runs in a row of a workflow of crawler had skipped its main job, and no person saw it. A read of 219 workflows on 2026-12-21 found 95 workflows with such runs, and 93 of them wrote no step summary.",
  fix: "Add a step to a job that always runs. The step writes the name of the job and the reason of its skip to `$GITHUB_STEP_SUMMARY`. The job that gives the output (`needs.<id>.outputs`) is a good place. A job with `if: ${{ !cancelled() }}` can also write each result from `toJSON(needs)`. `conventions fix` adds such a job, `skip-reasons`.",
  sources: [
    { repo: "crawler", rule: "skip-says-why", doc: "2026-11-05: 23 green runs in a row skipped the main job of the workflow" },
    { repo: "vex", rule: "skip-says-why", doc: ".github/workflows/nightly.yml: the job mutation is skipped when the job lane-plan gives no part, and the run has no summary" },
    { repo: "highways", rule: "skip-says-why", doc: ".github/workflows/gate-flip.yml: the jobs quick and sections are skipped by outputs of the job which, and the run has no summary" },
  ],
  options: {},
  failsFrom: "2027-01-11",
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
      const silent = silentSkips(parseWorkflow(file, text));
      // One job writes the reason of each skip of the file, so each break of the file has the same edit
      const after = silent.length === 0 || RELEASE_WORKFLOW.test(file) ? undefined : withSkipReasons(file, text, silent);
      for (const job of silent) {
        breaks.push({
          file,
          line: job.lines["if"] ?? job.line,
          message: `${file}: a green run can skip the job ${job.id}, and no step summary names the job. Its condition is: ${job.if.replace(/\s+/g, " ").trim()}`,
          ...(after === undefined ? {} : { edits: [{ file, before: text, after }] }),
        });
      }
    }
    return breaks;
  },
};
