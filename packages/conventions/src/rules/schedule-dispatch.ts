/**
 * The rule `schedule-dispatch`: a workflow that starts on `schedule` also has `workflow_dispatch`. GitHub can drop a
 * scheduled run. A person, or a sweep of a dropped period, can start the workflow by hand again only when it has the
 * trigger `workflow_dispatch`.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { byCode } from "../workspace.ts";
import type { Break, Rule } from "../rule.ts";
import { WORKFLOW, applySplices, blockEnd, childKeys, indentOf, keyValue, parseWorkflow, workflowLines, type Splice } from "../workflow.ts";

/** The trigger that starts a run on a schedule. */
const SCHEDULE = "schedule";

/** The trigger that starts a run by hand, with the CLI, the API or the page of the workflow. */
const DISPATCH = "workflow_dispatch";

/** This function tells if a workflow has `on.schedule` and has no `on.workflow_dispatch`. */
export function lacksDispatch(triggers: readonly string[]): boolean {
  return triggers.includes(SCHEDULE) && !triggers.includes(DISPATCH);
}

/**
 * This function gives the text of the workflow with `workflow_dispatch:` after the last trigger. It writes only the
 * block form of `on` (a key on each line). It gives undefined for another form, because a person must write that.
 */
export function addDispatch(text: string, file: string): string | undefined {
  const lines = workflowLines(text);
  const on = lines.findIndex((line) => indentOf(line) === 0 && keyValue(line, "on") !== undefined);
  if (on < 0 || keyValue(lines[on] ?? "", "on") !== "") return undefined;
  const keys = childKeys(lines, on);
  const last = keys.at(-1);
  if (last === undefined) return undefined;
  // The new key goes after the block of the last trigger, and not after the blank lines or the comments that follow it
  let end = blockEnd(lines, last);
  while (end > last + 1 && (lines[end - 1] ?? "").trim() === "") end -= 1;
  const pad = " ".repeat(indentOf(lines[last] ?? ""));
  const name = file.slice(file.lastIndexOf("/") + 1);
  const splice: Splice = { at: end, remove: 0, insert: [`${pad}# A person starts a run by hand, for example after GitHub drops a scheduled run: gh workflow run ${name}`, `${pad}${DISPATCH}:`] };
  return applySplices(text, [splice]);
}

export const scheduleDispatch: Rule = {
  id: "schedule-dispatch",
  title: "A workflow that starts on schedule also has workflow_dispatch.",
  reason:
    "GitHub can drop a scheduled run. On 2026-11-18 it dropped 4 of 8 scheduled runs of the workflow that builds the index of codeatlas. A run that a person or a sweep starts again after a drop needs the trigger workflow_dispatch. Without it, the missed period stays missed.",
  fix: "Add `workflow_dispatch:` under `on`, next to `schedule`. `conventions fix` writes it when `on` has a key on each line. A workflow with inputs for a run by hand lists them under `workflow_dispatch`.",
  sources: [
    { repo: "codeatlas", rule: "fresh-index", doc: "2026-11-18: GitHub dropped 4 of 8 scheduled runs of the workflow Fresh index, and a missed period needs a run by hand" },
    { repo: "alerts", rule: "schedule-dispatch", doc: ".github/workflows/measure.yml, rates.yml and cap.yml start on a schedule, and each has workflow_dispatch" },
    { repo: "client", rule: "schedule-dispatch", doc: ".github/workflows/nightly.yml and harness.yml start on a schedule, and each has workflow_dispatch" },
    { repo: "template", rule: "schedule-dispatch", doc: ".github/workflows/security.yml, ci-minutes.yml, rulesets.yml and clock-forward.yml have a schedule and workflow_dispatch" },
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
      // A file with a YAML fault gives no trigger here: the rule workflow-parses names the fault
      const parsed = parseWorkflow(file, text);
      if (!lacksDispatch(parsed.triggers)) continue;
      const after = addDispatch(text, file);
      const written = after !== undefined && !lacksDispatch(parseWorkflow(file, after).triggers);
      breaks.push({
        file,
        line: parsed.lines["on.schedule"] ?? parsed.lines["on"] ?? 1,
        message: `${file} starts on schedule and has no workflow_dispatch, so nobody can start it again by hand after GitHub drops a scheduled run.`,
        ...(written ? { edits: [{ file, before: text, after }] } : { fix: `A person must add it, because the form of on is not a key on each line. ${scheduleDispatch.fix}` }),
      });
    }
    return breaks;
  },
};
