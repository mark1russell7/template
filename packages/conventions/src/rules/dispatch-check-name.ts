/**
 * The rule `dispatch-check-name`: a run by hand that leaves work out does not give the check of the full gate. A run
 * from `workflow_dispatch` writes its checks on the same commit as the run of the pull request, with the same names. The
 * newest check of a name decides for the ruleset. So a small run by hand can replace a red or a waiting full run.
 *
 * The rule compares each condition in a run of the pull request and in a run by hand. An input that can only add work is
 * not a break. An input that a script reads (`env` or `run`) has no read, because the rule cannot tell what the script does.
 *
 * The option `checks` names the checks of the ruleset that are not a summary job. An example is `ci / checks` of a job that calls a
 * shared workflow. Such a job also gives its inputs (`with`) to the called workflow. The rule cannot read what that workflow does
 * with them, so each input of the run in `with` counts.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { byCode } from "../workspace.ts";
import { replaceLine, repositoryOfRemote, type Break, type Rule } from "../rule.ts";
import { SUMMARY } from "../summary-checks.ts";
import { WORKFLOW, applySplices, childIndent, indentOf, parseWorkflow, workflowLines, type ParsedInput, type ParsedJob, type ParsedWorkflow } from "../workflow.ts";
import { evaluateExpression } from "../workflow-expression.ts";

/** A reference to an input of the run in a condition: `inputs.x` or `github.event.inputs.x`. */
const INPUT = /(?<![\w.-])(?:github\.event\.)?inputs\.([A-Za-z_][\w-]*)/g;

/** This function gives the text of the default of an input, as an expression reads it. A boolean with no default is `false`. */
function defaultText(input: ParsedInput): string {
  if (input.default !== null) return String(input.default);
  return input.type === "boolean" ? "false" : "";
}

/** The certainty that a condition is true: 0 is no, 1 is not known, and 2 is yes. */
type Level = 0 | 1 | 2;

/** This function gives the level of a condition on an event, with the values of the inputs. */
function levelOf(condition: string, event: string, values: Readonly<Record<string, string>>, repository: string | undefined): Level {
  const whole = /^\$\{\{([\s\S]*)\}\}$/.exec(condition.trim());
  const body = (whole?.[1] ?? condition).replace(INPUT, (_, name: string) => {
    const value = values[name] ?? "";
    return value === "true" || value === "false" ? value : `'${value.replaceAll("'", "''")}'`;
  });
  const truthy = evaluateExpression(body, event, repository)?.truthy;
  return truthy === undefined ? 1 : truthy ? 2 : 0;
}

/**
 * This function gives the inputs of a condition that can leave its work out. A run of a pull request has no inputs. With
 * such an input, the condition is less certain in a run by hand than in the run of a pull request.
 */
export function reducingInputs(condition: string, inputs: Readonly<Record<string, ParsedInput>>, repository?: string): string[] {
  const names = [...new Set([...condition.matchAll(INPUT)].map((match) => match[1] ?? ""))].filter((name) => Object.hasOwn(inputs, name));
  if (names.length === 0) return [];
  const full = levelOf(condition, "pull_request", {}, repository);
  const defaults = Object.fromEntries(Object.entries(inputs).map(([name, input]) => [name, defaultText(input)]));
  // The values that the condition compares with, and one value that it does not know
  const texts = [...condition.matchAll(/'((?:[^']|'')*)'/g)].map((match) => (match[1] ?? "").replaceAll("''", "'"));
  return names.filter((name) => {
    const values = inputs[name]?.type === "boolean" ? ["true", "false"] : ["", "a value of a person", ...texts];
    return values.some((value) => levelOf(condition, "workflow_dispatch", { ...defaults, [name]: value }, repository) < full);
  });
}

/** This function tells if a run by hand with the default of each input leaves work out of the condition. */
function defaultReduces(condition: string, inputs: Readonly<Record<string, ParsedInput>>, repository: string | undefined): boolean {
  const defaults = Object.fromEntries(Object.entries(inputs).map(([name, input]) => [name, defaultText(input)]));
  return levelOf(condition, "workflow_dispatch", defaults, repository) < levelOf(condition, "pull_request", {}, repository);
}

/** This function tells if a job gives one of the checks. The checks of a job that calls a workflow are `<job> / <inner job>`. */
const givesCheck = (job: ParsedJob, checks: readonly string[]): boolean => checks.some((check) => check === job.name || (job.uses !== "" && check.startsWith(`${job.name} / `)));

/** The gap of a workflow: its summary jobs with a fixed name, and the inputs that can leave work out. */
export interface DispatchGap {
  readonly summaries: readonly ParsedJob[];
  /** The inputs that can leave work out, in the order of the file. */
  readonly inputs: readonly string[];
  /** The value `true` tells that a run by hand with only defaults also leaves work out. */
  readonly byDefault: boolean;
}

/**
 * This function gives the gap of a workflow, or undefined when each run by hand with the name of the check is a full run. The list
 * `checks` has the checks of the ruleset that are not a summary job.
 */
export function dispatchGap(workflow: ParsedWorkflow, repository?: string, checks: readonly string[] = []): DispatchGap | undefined {
  if (Object.keys(workflow.dispatchInputs).length === 0 || !workflow.triggers.some((trigger) => /^pull_request(_target)?$/.test(trigger))) return undefined;
  const named = workflow.jobs.filter((job) => givesCheck(job, checks));
  const summaries = workflow.jobs.filter((job) => SUMMARY.test(job.name) || named.includes(job));
  if (summaries.length === 0) return undefined;
  // A named check does its work itself, and a summary job only reads the results of the others
  const work = workflow.jobs.filter((job) => !SUMMARY.test(job.name));
  const conditions = work.flatMap((job) => [job.if, ...job.steps.map((step) => step.if)]).filter((condition) => condition !== "");
  const found = new Set(conditions.flatMap((condition) => reducingInputs(condition, workflow.dispatchInputs, repository)));
  for (const value of named.flatMap((job) => Object.values(job.with))) for (const match of value.matchAll(INPUT)) if (match[1] !== undefined && Object.hasOwn(workflow.dispatchInputs, match[1])) found.add(match[1]);
  if (found.size === 0) return undefined;
  return {
    summaries,
    inputs: Object.keys(workflow.dispatchInputs).filter((name) => found.has(name)),
    byDefault: conditions.some((condition) => reducingInputs(condition, workflow.dispatchInputs, repository).length > 0 && defaultReduces(condition, workflow.dispatchInputs, repository)),
  };
}

/**
 * This function gives the name of a summary job that depends on the run. A run by hand that changes an input of the gap
 * gives `<Name> part`, and each other run gives the check. A check with no `OK` gets the word `part` too. When a run with only defaults leaves work out, each run by hand gives `<Name> part`.
 */
export function nameOfRun(check: string, gap: DispatchGap, inputs: Readonly<Record<string, ParsedInput>>): string {
  const part = `${check.replace(/ OK$/, "")} part`;
  const changed = gap.inputs.map((name) => {
    const input = inputs[name];
    const text = input === undefined ? "" : defaultText(input);
    return `inputs.${name} != ${input?.type === "boolean" || input?.type === "number" ? text || "0" : `'${text.replaceAll("'", "''")}'`}`;
  });
  const by = gap.byDefault ? "" : ` && ${changed.length > 1 ? `(${changed.join(" || ")})` : (changed[0] ?? "true")}`;
  return `\${{ github.event_name == 'workflow_dispatch'${by} && '${part}' || '${check}' }}`;
}

/** This function gives the text with a first key `name` in the job at `line` (from 1). A job with no key on a line of its own gets no edit. */
function withName(text: string, line: number, name: string): string {
  const indent = childIndent(workflowLines(text), line - 1);
  return indent === undefined ? text : applySplices(text, [{ at: line, remove: 0, insert: [`${" ".repeat(indent)}name: ${name}`] }]);
}

export const dispatchCheckName: Rule = {
  id: "dispatch-check-name",
  title: "A run by hand that leaves work out of a gate does not give the check of the full gate.",
  reason:
    "A run from workflow_dispatch writes its checks on the commit of the pull request, and the newest check of a name decides for the ruleset. On 2026-11-05 a run by hand of a gate of highways read 10 rows, and the run of the pull request read 75 rows. Both gave the same green check, so the small run could satisfy the ruleset.",
  fix: "Give the summary job a name that depends on the run: `<Name> OK` for a full run and `<Name> part` for a run by hand that leaves work out. `conventions fix` writes the expression from the inputs and their defaults. The ruleset keeps the name `<Name> OK`.",
  sources: [
    { repo: "highways", rule: "dispatch-check-name", doc: "2026-11-05: Xplat OK of a run by hand read 10 rows, and the run of the pull request read 75" },
    { repo: "layout-contract", rule: "dispatch-check-name", doc: "2026-12-17 to 2026-12-22: 14 merged pull requests had a cancelled check and a later green check of one name, and the state of the commit was green" },
    { repo: "systems", rule: "dispatch-check-name", doc: ".github/workflows/kind.yml: a run by hand with the input only skips the job capture, and the check is Kind OK" },
  ],
  options: {
    checks: {
      type: "strings",
      default: [],
      description: "The checks of the ruleset that are not a summary job `<Name> OK`, for example `ci / checks` of a job that calls a shared workflow. An input of a run by hand that goes to such a job (`with`) also counts.",
    },
  },
  failsFrom: "2027-01-11",
  check(context, options) {
    const checks = options["checks"] as readonly string[];
    const files = context.gitFiles();
    if (files === undefined) return { skipped: "the root is not in a git repository" };
    const remote = context.git(["remote", "get-url", "origin"]);
    const repository = context.env["GITHUB_REPOSITORY"] ?? (remote === undefined ? undefined : repositoryOfRemote(remote));
    const breaks: Break[] = [];
    for (const file of files.filter((path) => WORKFLOW.test(path)).sort(byCode)) {
      let text: string;
      try {
        text = readFileSync(join(context.root, file), "utf8");
      } catch {
        continue;
      }
      const workflow = parseWorkflow(file, text);
      const gap = dispatchGap(workflow, repository, checks);
      if (gap === undefined) continue;
      for (const job of gap.summaries) {
        const line = job.lines["name"] ?? job.line;
        const name = nameOfRun(job.name, gap, workflow.dispatchInputs);
        const old = workflowLines(text)[line - 1] ?? "";
        // A name with a comment on its line, or a form that does not read back as the same name, needs a person
        const after =
          job.lines["name"] === undefined
            ? withName(text, line, name)
            : /^\s*name:\s*["']?[^"'#]*["']?\s*$/.test(old)
              ? replaceLine(text, line, [`${" ".repeat(indentOf(old))}name: ${name}`])
              : text;
        const written = parseWorkflow(file, after).jobs.some((other) => other.id === job.id && other.name === name);
        const inputs = gap.inputs.map((input) => `\`${input}\``).join(", ");
        breaks.push({
          file,
          line,
          message: `${file}: a run by hand can leave work out with the inputs ${inputs}, and it still gives the check ${job.name} of a full run.`,
          ...(written ? { edits: [{ file, before: text, after }] } : { fix: `A person writes the name: ${name}` }),
        });
      }
    }
    return breaks;
  },
};
