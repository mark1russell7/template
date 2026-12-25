/**
 * The rule `mutation-plan`: a workflow that starts on pull requests and calls the shared mutation workflow starts the
 * job `plan` on each pull request. The plan fails for a source file that no part of the mutation lane holds. A call
 * that a pull request can skip lets such a file merge green.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { byCode } from "../workspace.ts";
import type { Break, Rule } from "../rule.ts";
import { WORKFLOW, applySplices, childIndent, indentOf, parseWorkflow, workflowLines, type ParsedJob, type ParsedWorkflow, type Splice } from "../workflow.ts";
import { evaluateExpression, mayRun } from "../workflow-expression.ts";

/** The shared mutation workflow of the template, in a call of another repository or of the template itself. */
const MUTATION_CALL = /^(?:mark1russell7\/template|\.)\/\.github\/workflows\/reusable-mutation\.yml$/;

/** The events of a pull request that start a workflow. */
const EVENTS = ["pull_request", "pull_request_target"] as const;

/** A function of GitHub that reads the state of the run. A condition with one of them starts also after a skipped need. */
const STATUS_CALL = /\b(?:always|cancelled|failure|success)\s*\(\s*\)/i;

/**
 * This function tells if a job with the condition `condition` starts on each run of the event. A run that a person
 * cancels does not count, so `!cancelled()` starts on each run. A condition that reads an output of a job can be false.
 */
export function startsOnEach(condition: string, event: string): boolean {
  const text = condition.trim();
  if (text === "") return true;
  const whole = /^\$\{\{([\s\S]*)\}\}$/.exec(text);
  const body = (whole?.[1] ?? text).replace(/\bcancelled\s*\(\s*\)/gi, "false").replace(/\balways\s*\(\s*\)/gi, "true");
  return evaluateExpression(body, event)?.truthy === true;
}

/**
 * This function gives the job whose condition can skip the job `id` on the event, or undefined. It is the job itself, or
 * a job that it needs. GitHub skips a job after a skipped need, except when its condition has a status function.
 */
export function skippingJob(jobs: ReadonlyMap<string, ParsedJob>, id: string, event: string, seen: Set<string> = new Set()): ParsedJob | undefined {
  const job = jobs.get(id);
  if (job === undefined || seen.has(id)) return undefined;
  seen.add(id);
  if (!startsOnEach(job.if, event)) return job;
  if (STATUS_CALL.test(job.if)) return undefined;
  for (const need of job.needs) {
    const found = skippingJob(jobs, need, event, seen);
    if (found !== undefined) return found;
  }
  return undefined;
}

/** A fault of a call of the mutation workflow: its job, the line of the fault (from 1) and what is wrong. */
export interface PlanFault {
  readonly job: string;
  readonly line: number;
  readonly why: string;
}

/** This function gives the faults of each call of the mutation workflow in a workflow that starts on pull requests. */
export function planFaults(workflow: Pick<ParsedWorkflow, "triggers" | "jobs">): PlanFault[] {
  const jobs = new Map(workflow.jobs.map((job) => [job.id, job]));
  const faults: PlanFault[] = [];
  for (const event of EVENTS.filter((name) => workflow.triggers.includes(name))) {
    for (const job of workflow.jobs.filter((each) => MUTATION_CALL.test(each.uses))) {
      const skips = skippingJob(jobs, job.id, event);
      if (skips !== undefined) {
        const whose = skips.id === job.id ? "its `if`" : `the \`if\` of the job ${skips.id} that it needs`;
        faults.push({ job: job.id, line: skips.lines["if"] ?? skips.line, why: `${whose} can skip the call on ${event}` });
      }
      const planOnly = job.with["plan-only"];
      if (planOnly === undefined) faults.push({ job: job.id, line: job.line, why: `it gives no input plan-only, so ${event} starts the mutants or a dry run` });
      else if (!mayRun(planOnly, event)) faults.push({ job: job.id, line: job.lines["with.plan-only"] ?? job.line, why: `its input plan-only is false on each ${event}` });
    }
  }
  return faults;
}

/** This function gives the opposite of a condition of an expression, with no `${{ }}`. */
function negated(condition: string): string {
  // One comparison with a text. A condition with more parts gets brackets
  const one = /^([\w.-]+) (==|!=) ('[^']*'|true|false)$/.exec(condition);
  return one === null ? `!(${condition})` : `${String(one[1])} ${one[2] === "==" ? "!=" : "=="} ${String(one[3])}`;
}

/**
 * This function gives the text of a workflow whose call of the mutation workflow starts on each pull request. The
 * condition of the call becomes `!cancelled()`, and its opposite goes to `plan-only`. A pull request that skipped the
 * call then starts only the plan, and each other run does the same work. The function gives undefined when a person decides:
 *
 * - The call has no condition and no `plan-only`. Then the mutants of a pull request are a choice of the repository.
 * - The call has a `plan-only` that is false on each pull request.
 * - The condition has a status function or more than one line, or `pull_request_target` starts the workflow.
 */
export function withPlan(file: string, text: string, id: string): string | undefined {
  const workflow = parseWorkflow(file, text);
  const job = workflow.jobs.find((each) => each.id === id);
  if (job === undefined || job.if === "" || STATUS_CALL.test(job.if) || job.with["plan-only"] !== undefined || workflow.triggers.includes("pull_request_target")) return undefined;
  const whole = /^\$\{\{([\s\S]*)\}\}$/.exec(job.if.trim());
  const condition = (whole?.[1] ?? job.if).trim();
  const lines = workflowLines(text);
  const at = job.lines["if"];
  const uses = job.lines["uses"];
  const indent = childIndent(lines, job.line - 1);
  if (at === undefined || uses === undefined || indent === undefined || condition.includes("${{") || !(lines[at - 1] ?? "").includes(condition)) return undefined;
  const planOnly = `plan-only: \${{ github.event_name == 'pull_request' && ${negated(condition)} }}`;
  const block = job.lines["with"];
  const splices: Splice[] = [{ at: at - 1, remove: 1, insert: [`${" ".repeat(indent)}if: \${{ !cancelled() }}`] }];
  if (block === undefined) splices.push({ at: uses, remove: 0, insert: [`${" ".repeat(indent)}with:`, `${" ".repeat(indent + 2)}${planOnly}`] });
  else {
    const inner = childIndent(lines, block - 1);
    // An inline map `with: { … }` has no line for one more key
    if (inner === undefined || inner <= indentOf(lines[block - 1] ?? "")) return undefined;
    splices.push({ at: block, remove: 0, insert: [`${" ".repeat(inner)}${planOnly}`] });
  }
  const after = applySplices(text, splices);
  const written = parseWorkflow(file, after);
  return written.jobs.length === workflow.jobs.length && !planFaults(written).some((fault) => fault.job === id) ? after : undefined;
}

export const mutationPlan: Rule = {
  id: "mutation-plan",
  title: "A workflow that starts on pull requests and calls `reusable-mutation.yml` starts its plan on each pull request: no `if` can skip the call, and the call gives `plan-only`.",
  reason:
    "The job plan of the shared mutation workflow fails for a source file that no part of the mutation lane holds. An `if` on the call that reads the changed files skips the plan. A pull request with a new source file in no part then merges green, and no mutation run reads that file.",
  fix: "Remove the `if` from the job that calls reusable-mutation.yml, or write `if: ${{ !cancelled() }}`. Give the call `plan-only: ${{ github.event_name == 'pull_request' && needs.changes.outputs.match != 'true' }}` (CI.md of the template, the example of the mutation workflow). `conventions fix` writes the two lines from the condition of the call.",
  sources: [
    { repo: "template", rule: "mutation", doc: "CI.md: the job mutation has no if, because an if with the output match skips the plan" },
    { repo: "collections", rule: "mutation", doc: ".github/workflows/mutation.yml (pull request 224): each pull request starts the plan" },
    { repo: "client", rule: "mutation", doc: ".github/workflows/ci.yml: the if of the job mutation reads no output, because such an if skips the plan" },
    { repo: "visuals", rule: "mutation", doc: ".github/workflows/ci.yml: the if of the job mutation reads no output, because such an if skips the plan" },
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
      // A file with a YAML fault gives no job here: the rule workflow-parses names the fault
      for (const fault of planFaults(parseWorkflow(file, text))) {
        const after = withPlan(file, text, fault.job);
        breaks.push({
          file,
          line: fault.line,
          message: `${file}: the job ${fault.job} calls the mutation workflow, and ${fault.why}. A new source file in no part of the lane can then merge green.`,
          ...(after === undefined ? {} : { edits: [{ file, before: text, after }] }),
        });
      }
    }
    return breaks;
  },
};
