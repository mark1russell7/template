/**
 * The rule `window-gate`: a workflow that follows another run reads that run. It does not look for the records that are
 * newer than the start of a run. Two clocks and the order of two jobs decide such a window, so it can be empty each time.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { byCode } from "../workspace.ts";
import type { Break, Rule } from "../rule.ts";
import { WORKFLOW, parseWorkflow, type ParsedStep, type ParsedWorkflow } from "../workflow.ts";

/** The time when a record was made: a release, a tag, a run or an artifact. */
const CREATED = /\b(?:createdAt|created_at|publishedAt|published_at)\b/;
/** The time when a run started. The time `workflow_run.created_at` is of the followed run. */
const RUN_START = /\b(?:run_started_at|runStartedAt|startedAt|started_at|workflow_run\.created_at)\b/;
/** A read of the followed run: its id, its commit, its files or its facts. */
const FOLLOWED = /\bworkflow_run\.(?:id|head_sha|artifacts_url)\b|\bgh\s+run\s+download\b|\brun-id\b/;

/** This function gives the texts of a step that can hold a command or an expression. The key of an input counts too. */
function scalarText(step: ParsedStep): string {
  return [step.run, step.if, ...Object.values(step.env), ...Object.entries(step.with).map(([key, value]) => `${key}: ${value}`)].join("\n");
}

/** This function gives the steps that compare the time of a record with the start of a run. A workflow that reads the run that it follows gives none. */
export function windowSteps(workflow: ParsedWorkflow): ParsedStep[] {
  if (!workflow.triggers.includes("workflow_run")) return [];
  const steps = workflow.jobs.flatMap((job) => job.steps);
  if (steps.some((step) => FOLLOWED.test(scalarText(step)))) return [];
  return steps.filter((step) => {
    const text = scalarText(step);
    // The start of the run is also a created_at, so the record needs a second time
    return RUN_START.test(text) && CREATED.test(text.replaceAll("workflow_run.created_at", ""));
  });
}

export const windowGate: Rule = {
  id: "window-gate",
  title: "A workflow that follows a run reads that run, not the records of a time window.",
  reason:
    "On 2026-11-05 a gate of crawler looked for the releases with a creation time after the start of the Release run. It found 0 releases each time, so 23 green runs in a row skipped the main job. The id and the commit of the followed run have no such gap.",
  fix: "Read the run that started the workflow: `github.event.workflow_run.id` with `gh run download` or `actions/download-artifact`, or the tags of `github.event.workflow_run.head_sha`.",
  sources: [
    { repo: "crawler", rule: "window-gate", doc: "2026-11-05: the release gate of eval.yml compared the time of a release with the start of the Release run, and found 0 releases" },
    { repo: "lag", rule: "window-gate", doc: ".github/workflows/pages.yml: the page reads the reports of a run by its id" },
    { repo: "template", rule: "window-gate", doc: ".github/workflows/reusable-pages.yml: the site is built from the head commit of the followed run" },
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
      for (const step of windowSteps(parseWorkflow(file, text))) {
        breaks.push({
          file,
          line: step.line,
          message: `${file}: the step "${step.label}" compares the time of a record with the start of a run, and the workflow does not read the run that it follows.`,
        });
      }
    }
    return breaks;
  },
};
