/**
 * The rule `workflow-parses`: each workflow file and each action file of the repository parses with the
 * reader of its kind. Each `uses` value has a form that GitHub takes.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { byCode } from "../workspace.ts";
import type { Break, Rule } from "../rule.ts";
import { WORKFLOW, parseAction, parseWorkflow, stepFaults, type YamlFault } from "../workflow.ts";

// The YAML faults live with the parser reader of workflow.ts. This module gives them again for its old importers.
export { yamlFaults, type YamlFault } from "../workflow.ts";

/**
 * A file that GitHub reads as YAML: a workflow, or the file `action.yml` of an action. An action can be in each folder of
 * the repository, because `uses: ./path` and `uses: owner/repo/path@ref` name a folder.
 */
export const GITHUB_YAML: RegExp = /^\.github\/workflows\/[^/]+\.ya?ml$|(?:^|\/)action\.ya?ml$/;

/** This function gives the fault of a file with no value for a necessary key. An empty file has no key. */
const noKey = (key: string): YamlFault => ({ line: 1, column: 1, message: `The file has no key \`${key}\`, and GitHub refuses such a file` });

/**
 * This function gives the faults that stop GitHub from the read of a workflow file or an action file. The reader of the kind
 * of the file gives them: `parseWorkflow` for a workflow, and `parseAction` for an action. The readers give no fault for an
 * empty file, so this function adds one for each necessary key that is not there.
 */
export function githubYamlFaults(file: string, text: string): readonly YamlFault[] {
  if (WORKFLOW.test(file)) {
    const { faults, lines } = parseWorkflow(file, text);
    return faults.length > 0 ? faults : ["on", "jobs"].filter((key) => lines[key] === undefined).map(noKey);
  }
  const { faults, using } = parseAction(file, text);
  return faults.length > 0 || using !== "" ? faults : [noKey("runs.using")];
}

export const workflowParses: Rule = {
  id: "workflow-parses",
  title: "Each workflow file and each file `action.yml` of the repository parses, and each `uses` value has a valid form.",
  reason:
    "GitHub refuses a workflow that does not parse, and starts no job. A workflow that starts only on a schedule, a dispatch or `workflow_run` does not start on its pull request, so no check finds the fault before the merge. On 2026-11-06 a line at column 1 ended a block `run: |`, and main went red. On 2026-11-08 a script wrote a backquote for each `@`, and only the jobs found the broken `uses` lines. On 2026-12-29 a `run` value on one line held `: `, so an action did not parse, and each job that used it stopped.",
  fix: "Correct the YAML at the line of the break. A line of a block scalar (`run: |`) has the indent of the block, also a line of a string with quotes: write `\\n` in place of a real line break. Write each `uses` value as `owner/repo@ref`, `./path` or `docker://image`. Write a command that holds `: ` or ` #` as a block: put `run: |` on its own line, and the command on the next line.",
  sources: [
    { repo: "layout-contract", rule: "memory-probe", doc: "run 42172612147 (2026-11-06): GitHub refused memory-probe.yml, and the run had no jobs" },
    { repo: "highways", rule: "predicate-dump", doc: "predicate-dump.yml starts only on a schedule and a dispatch, and the monthly census of algebra reads its dumps" },
    { repo: "algebra", rule: "study-monthly", doc: "study-monthly.yml starts only on a schedule and a dispatch, and refreshes the data of the site" },
    { repo: "systems", rule: "apt-install", doc: "job 162749362848 (2026-12-29): GitHub refused .github/actions/apt-install/action.yml at line 34, and each job with the action stopped" },
  ],
  options: {},
  check(context) {
    const files = context.gitFiles();
    if (files === undefined) return { skipped: "the root is not in a git repository" };
    const breaks: Break[] = [];
    for (const file of files.filter((path) => GITHUB_YAML.test(path)).sort(byCode)) {
      let text: string;
      try {
        text = readFileSync(join(context.root, file), "utf8");
      } catch {
        continue;
      }
      // A fault often causes more faults after it, so the break names the first fault of the file and counts the others
      const [first, ...more] = githubYamlFaults(file, text);
      if (first === undefined) {
        for (const fault of stepFaults(text)) breaks.push({ file, line: fault.line, message: `${file}:${fault.line}: ${fault.message}.` });
        continue;
      }
      const others = more.length === 0 ? "" : ` The parser finds ${more.length} more ${more.length === 1 ? "fault" : "faults"} after it.`;
      breaks.push({ file, line: first.line, message: `${file} does not parse, so GitHub ${WORKFLOW.test(file) ? "starts no job of it" : "stops each job that uses it"}: ${first.message}.${others}` });
    }
    return breaks;
  },
};
