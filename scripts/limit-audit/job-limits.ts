// The time limits of the jobs of a workflow, for the audit of the time limits. The REST API gives the times of a job, and
// it does not give its `timeout-minutes`. So the audit reads the limit from the workflow file and from the workflows that
// it calls. This file uses no network: the caller gives the reader of a called workflow.
import { escapeRegExp } from "@mark1russell7/text";
import { parse } from "yaml";

/** The limit that GitHub gives to a job with no `timeout-minutes`. */
export const DEFAULT_MINUTES = 360;

/** The limit of the jobs whose name matches a pattern. */
export interface JobLimit {
  /** The pattern of the name in the REST API. A `${{ }}` of the name matches each text. */
  readonly name: RegExp;
  /** The count of the characters of the name outside `${{ }}`. The pattern with the most of them wins. */
  readonly literal: number;
  /** The limit in minutes, or `undefined` when the audit cannot calculate the expression. */
  readonly minutes: number | undefined;
}

interface WorkflowJob {
  readonly name?: unknown;
  readonly uses?: unknown;
  readonly with?: Readonly<Record<string, unknown>> | null;
  readonly "timeout-minutes"?: unknown;
}

interface Workflow {
  readonly on?: { readonly workflow_call?: { readonly inputs?: Readonly<Record<string, { readonly default?: unknown } | null>> | null } | null } | null;
  readonly jobs?: Readonly<Record<string, WorkflowJob>>;
}

/** The place of a workflow file: the repository, the path and the ref. */
export interface WorkflowFile {
  readonly repo: string;
  readonly path: string;
  readonly ref: string;
}

/** This function gives the file that the `uses` of a job names, for a caller in `repo` at `ref`. A different text gives `undefined`. */
export function calledFile(uses: string, repo: string, ref: string): WorkflowFile | undefined {
  if (uses.startsWith("./")) return { repo, path: uses.slice(2), ref };
  const [, owner, path, at] = /^([^/]+\/[^/]+)\/(\.github\/workflows\/[^@]+)@(.+)$/.exec(uses) ?? [];
  return owner && path && at ? { repo: owner, path, ref: at } : undefined;
}

/** This function gives a number of minutes. It knows a number and `${{ inputs.<name> }}`, the two forms of the shared workflows. */
function minutesOf(value: unknown, inputs: Readonly<Record<string, unknown>>): number | undefined {
  if (value === undefined || value === null) return DEFAULT_MINUTES;
  const input = typeof value === "string" ? /^\$\{\{\s*(?:fromJSON\(\s*)?inputs\.([\w-]+)\s*\)?\s*\}\}$/i.exec(value)?.[1] : undefined;
  const minutes = Number(input === undefined ? value : (inputs[input] ?? Number.NaN));
  return Number.isFinite(minutes) && minutes > 0 ? minutes : undefined;
}

/** The deepest call of a workflow by a workflow that GitHub accepts. */
const DEPTH = 10;

/**
 * This function gives the limit of each job of a workflow and of the workflows that it calls. `read` gives the text of a
 * called workflow from its `uses`, or `undefined`. The jobs of a workflow with no text have no limit in the list.
 */
export async function jobLimits(text: string, read: (uses: string) => Promise<string | undefined>, inputs: Readonly<Record<string, unknown>> = {}, prefix = "", depth = 0): Promise<JobLimit[]> {
  const workflow = parse(text) as Workflow | null;
  const defaults = Object.fromEntries(Object.entries(workflow?.on?.workflow_call?.inputs ?? {}).map(([name, input]) => [name, input?.default]));
  const values = { ...defaults, ...inputs };
  const limits: JobLimit[] = [];
  for (const [id, job] of Object.entries(workflow?.jobs ?? {})) {
    const name = `${prefix}${typeof job.name === "string" ? job.name : id}`;
    if (typeof job.uses === "string") {
      const called = depth < DEPTH ? await read(job.uses) : undefined;
      if (called !== undefined) limits.push(...(await jobLimits(called, read, job.with ?? {}, `${name} / `, depth + 1)));
      continue;
    }
    const parts = name.split(/\$\{\{.*?\}\}/s);
    limits.push({
      // GitHub adds the values of the matrix to a name with no expression: "units (ubuntu-latest)"
      name: new RegExp(`^${parts.map(escapeRegExp).join(".*")}(?: \\(.*\\))?$`, "s"),
      literal: parts.join("").length,
      minutes: minutesOf(job["timeout-minutes"], values),
    });
  }
  return limits;
}

/** This function gives the limit of a job in minutes, or `undefined` when no workflow gives a limit that the audit can read. */
export function limitOf(limits: readonly JobLimit[], job: string): number | undefined {
  let best: JobLimit | undefined;
  for (const limit of limits) if (limit.name.test(job) && (best === undefined || limit.literal > best.literal)) best = limit;
  return best?.minutes;
}
