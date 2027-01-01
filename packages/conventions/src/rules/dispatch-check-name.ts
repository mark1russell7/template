/**
 * The rule `dispatch-check-name`: a run by hand that leaves work out does not give the check of the full gate. A run
 * from `workflow_dispatch` writes its checks on the same commit as the run of the pull request, with the same names. A
 * person or a script that reads the checks of the commit can take the small run for the full run.
 *
 * The ruleset does not. It reads only the checks of the runs from the events of the pull request, and a run by hand does not
 * replace them. Two public runs of layout-contract show it (the field `sources`).
 *
 * The rule compares each condition in a run of the pull request and in a run by hand. An input that can only add work is
 * not a break. An input that a script reads (`env` or `run`) has no read, because the rule cannot tell what the script does.
 * The one exception is a number in `env` whose name tells an amount of work, for example `ROWS` or `EXPECTED_CELLS`. The `env` can be of a
 * step, a job or the workflow. A smaller number in a run by hand tells that the run does less work. A number
 * that changes only the pace does not count, for example `PARALLEL` or `TIMEOUT_MINUTES`.
 *
 * A person can type each count into an input that is not a `choice`, so `${{ inputs.rounds || '5' }}` counts. A list of counts, for example
 * `10,100`, is not a number and has no read.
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
import { evaluateExpression, type ExpressionValue } from "../workflow-expression.ts";

/** A reference to an input of the run in a condition: `inputs.x` or `github.event.inputs.x`. */
const INPUT = /(?<![\w.-])(?:github\.event\.)?inputs\.([A-Za-z_][\w-]*)/g;

/** The name of a variable that tells an amount of work, for example `ROWS`, `EXPECTED_CELLS` or `CASE_COUNT`. */
const AMOUNT = /^(?!.*PARALLEL)(?:.*_)?(?:ROW|CELL|CASE|PAIR|SAMPLE|SEED|TEST|ROUND|ITERATION|GRAPH|RUN)(?:S|_COUNT)$/i;

/** This function gives the text of the default of an input, as an expression reads it. A boolean with no default is `false`. */
function defaultText(input: ParsedInput): string {
  if (input.default !== null) return String(input.default);
  return input.type === "boolean" ? "false" : "";
}

/** The inputs of the run by hand, by their names. */
type Inputs = Readonly<Record<string, ParsedInput>>;

/** One run of a workflow: its event, the texts of its inputs, and its repository. */
interface Run {
  readonly event: string;
  readonly values: Readonly<Record<string, string>>;
  readonly inputs: Inputs;
  readonly repository: string | undefined;
}

/** A measure of the work that an expression asks for in a run. The value undefined tells that the reader does not know it. */
type Measure = (expression: string, run: Run) => number | undefined;

/** The text of an expression in its braces. */
const WHOLE = /^\$\{\{([\s\S]*)\}\}$/;

/**
 * This function gives the value of an expression in a run. The value of `inputs.x` is a boolean only for the type `boolean`. For each
 * other type it is a text, and the text `'false'` is truthy. The value of `github.event.inputs.x` is a text for each type.
 */
function valueIn(body: string, { event, values, inputs, repository }: Run): ExpressionValue | undefined {
  const text = body.replace(INPUT, (reference, name: string) => {
    const value = values[name] ?? "";
    return reference.startsWith("inputs.") && inputs[name]?.type === "boolean" && value !== "" ? value : `'${value.replaceAll("'", "''")}'`;
  });
  return evaluateExpression(text, event, repository);
}

/** This function gives the certainty that a condition is true: 0 is no, 1 is not known, and 2 is yes. */
const levelOf: Measure = (condition, run) => {
  const truthy = valueIn(WHOLE.exec(condition.trim())?.[1] ?? condition, run)?.truthy;
  return truthy === undefined ? 1 : truthy ? 2 : 0;
};

/** This function gives the number of a variable that is one expression, for example `${{ inputs.all == 'true' && '75' || '10' }}`. */
const amountOf: Measure = (variable, run) => {
  const body = WHOLE.exec(variable.trim())?.[1];
  const text = body === undefined ? undefined : valueIn(body, run)?.text;
  return text !== undefined && /^\d+(\.\d+)?$/.test(text) ? Number(text) : undefined;
};

/** This function tells if a run by hand with these texts asks for less work than a run of a pull request. */
function asksLess(expression: string, inputs: Inputs, values: Readonly<Record<string, string>>, repository: string | undefined, measure: Measure): boolean {
  const full = measure(expression, { event: "pull_request", values: {}, inputs, repository });
  const small = measure(expression, { event: "workflow_dispatch", values, inputs, repository });
  return full !== undefined && small !== undefined && small < full;
}

/** This function gives the text of the default of each input. */
const defaultsOf = (inputs: Inputs): Record<string, string> => Object.fromEntries(Object.entries(inputs).map(([name, input]) => [name, defaultText(input)]));

/**
 * This function gives the inputs of a condition that can leave its work out. A run of a pull request has no inputs. With
 * such an input, the condition is less certain in a run by hand than in the run of a pull request.
 */
export function reducingInputs(condition: string, inputs: Inputs, repository?: string): string[] {
  return reducers(condition, inputs, repository, levelOf);
}

/**
 * This function gives the texts of an input that the rule tries. A person selects a `choice` from its options. For a
 * text or a number, the rule tries these values: no text, an unknown text, the count `1` and the `texts` of the condition.
 */
function valuesOf(input: ParsedInput | undefined, texts: readonly string[]): readonly string[] {
  if (input?.type === "boolean") return ["true", "false"];
  return input?.options ?? ["", "a value of a person", "1", ...texts];
}

/** This function gives the inputs of an expression with which a run by hand asks for less than the run of a pull request. */
function reducers(condition: string, inputs: Inputs, repository: string | undefined, measure: Measure): string[] {
  const names = [...new Set([...condition.matchAll(INPUT)].map((match) => match[1] ?? ""))].filter((name) => Object.hasOwn(inputs, name));
  if (names.length === 0) return [];
  const defaults = defaultsOf(inputs);
  // The values that the condition compares with, and one value that it does not know
  const texts = [...condition.matchAll(/'((?:[^']|'')*)'/g)].map((match) => (match[1] ?? "").replaceAll("''", "'"));
  return names.filter((name) => {
    return valuesOf(inputs[name], texts).some((value) => asksLess(condition, inputs, { ...defaults, [name]: value }, repository, measure));
  });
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
  const inputs = workflow.dispatchInputs;
  const variables = [workflow.env, ...workflow.jobs.flatMap((job) => [job.env, ...job.steps.map((step) => step.env)])].flatMap((env) => Object.entries(env ?? {}));
  const reads = [
    ...work.flatMap((job) => [job.if, ...job.steps.map((step) => step.if)]).map((text) => ({ text, measure: levelOf })),
    ...variables.filter(([name]) => AMOUNT.test(name)).map(([, text]) => ({ text, measure: amountOf })),
  ].map((read) => ({ ...read, names: reducers(read.text, inputs, repository, read.measure) }));
  const found = new Set(reads.flatMap((read) => read.names));
  for (const value of named.flatMap((job) => Object.values(job.with))) for (const match of value.matchAll(INPUT)) if (match[1] !== undefined && Object.hasOwn(inputs, match[1])) found.add(match[1]);
  if (found.size === 0) return undefined;
  return {
    summaries,
    inputs: Object.keys(inputs).filter((name) => found.has(name)),
    byDefault: reads.some((read) => read.names.length > 0 && asksLess(read.text, inputs, defaultsOf(inputs), repository, read.measure)),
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
    "A run from workflow_dispatch writes its checks on the commit of the pull request, with the same names. A person or a script that reads the checks of the commit can take the small run for the full run. GitHub does not count a run by hand for a required check, so the ruleset still needs the run of the pull request. On 2026-11-05 a run by hand of a gate of highways read 10 rows, and the run of the pull request read 75 rows. Both gave the same green check.",
  fix: "Give the summary job a name that depends on the run: `<Name> OK` for a full run and `<Name> part` for a run by hand that leaves work out. `conventions fix` writes the expression from the inputs and their defaults. The ruleset keeps the name `<Name> OK`.",
  sources: [
    { repo: "highways", rule: "dispatch-check-name", doc: "2026-11-05: Xplat OK of a run by hand read 10 rows, and the run of the pull request read 75" },
    { repo: "layout-contract", rule: "dispatch-check-name", doc: "commit 15657984 of pull request 524: CI OK is red in the run 52333489817 of the pull request and green in the later run 52334953608 by hand. The commit lists the two checks. The checks of the pull request have only the red one, and the required check stays red" },
    { repo: "layout-contract", rule: "dispatch-check-name", doc: "pull request 455: the runs 50621765664 (cancelled) and 50621765818 (green) of Joint bench OK are two runs of the pull request on one commit, and the newer one decided" },
    { repo: "github/docs", rule: "dispatch-check-name", doc: "troubleshooting-required-status-checks: the checks of a run from workflow_dispatch do not satisfy a required status check in a branch ruleset" },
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
