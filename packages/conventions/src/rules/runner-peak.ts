/**
 * The rule `runner-peak`: the workflows of a repository hold at most its share of the runners in a busy minute. The peak
 * of a job is the jobs of one run (a matrix, capped by its `max-parallel`) times the runs that its concurrency group lets
 * run at one time. A burst of merges on `push` and a burst of pull requests give these runs. A job that `needs` a
 * different job does not run at the same time as it. Thus the peak of one run is the antichain with the largest weight
 * of the graph of the needs. The peak is exact for that graph.
 *
 * A step of the action `give-way` of the template holds the jobs after its job to its `slots` runs at one time. The
 * runs that wait still hold the runner of the job of the step. Each other event (a schedule, a dispatch) gives one run.
 * The repository counts the class `other` one time: its peak is the largest peak of that class of each workflow.
 *
 * The option `runs` gives the measured runs at one time of a workflow and a class. A model of the run records gives
 * them. The model is Little's law `L = λ·W`, with the law of the run minutes in place of one `W`. The measured runs
 * replace the burst. A measured class `other` adds to the peak of the repository. The burst and the class `other` one
 * time are the cases with no records.
 */
import { maxWeightAntichain } from "@mark1russell7/collections/graph";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { byCode } from "../workspace.ts";
import { repositoryOfRemote, type Rule } from "../rule.ts";
import { WORKFLOW, parseWorkflow, type ParsedConcurrency, type ParsedJob, type ParsedWorkflow } from "../workflow.ts";
import { evaluateExpression, groupParts, mayRun } from "../workflow-expression.ts";

/** The jobs of a matrix that the reader cannot count and that has no `max-parallel`: the most that the rule runner-budget lets run. */
export const UNKNOWN_MATRIX_JOBS = 3;

/** The kinds of events in a busy minute: a burst of merges (`push`), a burst of pull requests, and one run of each other event. */
export type EventClass = "push" | "pull" | "other";

const PUSH_EVENTS: ReadonlySet<string> = new Set(["push", "merge_group", "workflow_run"]);
const PULL_EVENTS: ReadonlySet<string> = new Set(["pull_request", "pull_request_target"]);

/** This function gives the class of an event, or undefined for `workflow_call`: the caller counts the jobs of a called workflow. */
export function eventClass(event: string): EventClass | undefined {
  if (event === "workflow_call") return undefined;
  return PUSH_EVENTS.has(event) ? "push" : PULL_EVENTS.has(event) ? "pull" : "other";
}

/** The facts that the peak needs. */
export interface PeakOptions {
  /** The runs of pull requests that start in a busy minute. It is also the runs of `push` when `pushBurst` is not given. */
  readonly burst: number;
  /** The runs of `push` (a burst of merges) that start in a busy minute. The default is `burst`. */
  readonly pushBurst?: number;
  /** The jobs of each run of a called workflow of another repository, by its file name (`reusable-ci.yml`). */
  readonly called: Readonly<Record<string, number>>;
  /** The measured runs at one time of a workflow and a class, by `<file>@<class>` (`lab.yml@pull`). They replace the burst. */
  readonly runs?: Readonly<Record<string, number>>;
  /** The repository `owner/name`. With it, a job with an `if` on a different `github.repository` counts no runner. */
  readonly repository?: string;
}

/** The peak of one job: the jobs of one run, and the runs at one time. */
export interface JobPeak {
  readonly id: string;
  readonly line: number;
  readonly jobs: number;
  readonly runs: number;
  /** The `slots` of a step `give-way` in a job that the job needs, when the step holds its runs. Else undefined. */
  readonly slots?: number;
  /** False when the reader could not count the jobs: a call of an unknown workflow counts 1. */
  readonly known: boolean;
}

/** The peak of a workflow: the most jobs at one time over its events, and the event and the jobs that give it. */
export interface WorkflowPeak {
  readonly file: string;
  readonly peak: number;
  /** The peak of each class of events. The peak of the workflow is their sum. */
  readonly classes: Readonly<Partial<Record<EventClass, { readonly event: string; readonly peak: number; readonly jobs: readonly JobPeak[]; readonly measured?: number }>>>;
}

/**
 * This function gives the runs of a concurrency group that run at one time on the event. A group that depends on the commit
 * or the run, or no group, gives a burst on `push` and on pull requests. A group of the branch gives one run on `push` (the
 * default branch) and a burst of pull requests. Each other event gives one run. The burst of `push` is `pushBurst`, and its default is `burst`.
 *
 * The measured runs replace the burst. On an other event, they hold when the group depends on the commit, the run, the
 * branch or an input. A group that all runs share gives one run. The reader of the group uses `repository` (`owner/name`)
 * and `workflowName`, the value of `github.workflow` in a run of the workflow.
 */
export function runsAtOnce(concurrency: ParsedConcurrency | null, event: string, burst: number, pushBurst: number = burst, measured?: number, repository?: string, workflowName?: string): number {
  const kind = eventClass(event);
  if (kind === undefined || (kind === "other" && measured === undefined)) return 1;
  const many = measured ?? (kind === "push" ? pushBurst : burst);
  if (concurrency === null) return many;
  const parts = groupParts(concurrency.group, event, repository, (path) => (path === "github.workflow" ? workflowName : undefined));
  if (parts.has("commit") || parts.has("run")) return many;
  if (kind === "other") return parts.has("ref") || parts.has("input") ? many : 1;
  return parts.has("ref") && kind === "pull" ? many : 1;
}

/** The action of the template that holds a run while earlier runs of a heavy workflow are open. */
const GIVE_WAY = ".github/actions/give-way";

/** This function gives the text of an input on the event: the text, or the value of an expression `${{ ... }}`. It gives undefined when the reader cannot read it. */
function inputOn(value: string, event: string, repository: string | undefined): string | undefined {
  const text = value.trim();
  if (!text.startsWith("${{") || !text.endsWith("}}")) return text;
  return evaluateExpression(text.slice(3, -2), event, repository)?.text;
}

/**
 * This function gives the runs at one time that a step `give-way` of the job lets past on the event: its input `slots`.
 * The default of `slots` is 1. The cap holds when the step can run on the event, and the event is in its input `events`.
 * The default of `events` is `pull_request`. The step passes after its `wait-minutes`. Thus the cap holds in a busy
 * minute, not in a long queue. A value that the reader cannot read gives no cap. The reader uses `repository` (`owner/name`).
 */
export function giveWaySlots(job: ParsedJob, event: string, repository?: string): number | undefined {
  let slots: number | undefined;
  for (const step of job.steps) {
    if (!step.uses.endsWith(GIVE_WAY) || !mayRun(step.if, event, repository)) continue;
    const events = inputOn(step.with["events"] ?? "pull_request", event, repository)?.split(",").map((each) => each.trim());
    const count = Number(inputOn(step.with["slots"] ?? "1", event, repository));
    if (events === undefined || !events.includes(event) || !Number.isSafeInteger(count) || count < 1) continue;
    slots = Math.min(slots ?? count, count);
  }
  return slots;
}

/** This function gives the cap of the runs of each job on the event. The cap is the least `slots` of a step `give-way` in a job that it needs. */
function slotsOfJobs(jobs: readonly ParsedJob[], event: string, repository: string | undefined): ReadonlyMap<string, number> {
  const byId = new Map(jobs.map((job) => [job.id, job]));
  const caps = new Map<string, number | undefined>();
  const visit = (id: string, path: ReadonlySet<string>): number | undefined => {
    if (caps.has(id)) return caps.get(id);
    const job = byId.get(id);
    // GitHub refuses a cycle of needs. A cycle gives no cap here.
    if (job === undefined || path.has(id)) return undefined;
    let cap: number | undefined;
    for (const need of job.needs) {
      const above = byId.get(need);
      if (above === undefined) continue;
      for (const each of [giveWaySlots(above, event, repository), visit(need, new Set([...path, id]))]) if (each !== undefined) cap = Math.min(cap ?? each, each);
    }
    caps.set(id, cap);
    return cap;
  };
  const out = new Map<string, number>();
  for (const job of jobs) {
    const cap = visit(job.id, new Set());
    if (cap !== undefined) out.set(job.id, cap);
  }
  return out;
}

/** The file name of the workflow that a job calls, and if it is a file of the same repository (`./.github/workflows/`). */
function callOf(job: ParsedJob): { readonly name: string; readonly local: boolean } | undefined {
  const marker = ".github/workflows/";
  const at = job.uses.indexOf(marker);
  if (at < 0) return undefined;
  return { name: job.uses.slice(at + marker.length), local: job.uses.startsWith("./") };
}

/** This function gives the jobs of one run of a job that calls no workflow: 1, or the jobs of its matrix that run together. */
export function matrixPeak(job: ParsedJob): number {
  if (job.lines["strategy.matrix"] === undefined) return 1;
  const limit = job.maxParallel;
  if (job.matrixJobs === null) return limit ?? UNKNOWN_MATRIX_JOBS;
  return Math.max(1, Math.min(job.matrixJobs, limit ?? job.matrixJobs));
}

/** A job in the graph of the needs: its id, the jobs that it needs, and its weight. */
interface NeedsNode {
  readonly id: string;
  readonly needs: readonly string[];
  readonly jobs: number;
}

/**
 * This function gives the most jobs of one run that run at one time. It is the antichain with the largest weight of the
 * graph of the needs. The successors of a job are the jobs that list it in `needs`. A name in `needs` that is not a job of the
 * list is not an edge. GitHub refuses a workflow with a cycle of needs, so a cycle gives the sum of the jobs.
 */
export function needsPeak(jobs: readonly NeedsNode[]): number {
  const dependents = new Map<string, string[]>(jobs.map((job) => [job.id, []]));
  for (const job of jobs) for (const need of job.needs) dependents.get(need)?.push(job.id);
  const weight = new Map(jobs.map((job) => [job.id, job.jobs]));
  try {
    return maxWeightAntichain(
      jobs.map((job) => job.id),
      (id) => dependents.get(id) ?? [],
      (id) => weight.get(id) ?? 0,
    ).weight;
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    return jobs.reduce((sum, job) => sum + job.jobs, 0);
  }
}

/**
 * This function gives the most jobs at one time of the runs of one class of events. Each job has its own runs at one time.
 * Different runs can be at different stages, so the jobs of different runs overlap freely. Layer `r` has the jobs with
 * `r` or more runs, and the peak is the sum of the antichains of the layers. When each job has the same runs, the peak
 * is the runs times the antichain.
 */
export function layeredPeak(jobs: readonly (NeedsNode & { readonly runs: number })[]): number {
  const levels = [...new Set(jobs.map((job) => job.runs))].filter((runs) => runs > 0).sort((a, b) => a - b);
  let peak = 0;
  let below = 0;
  for (const level of levels) {
    peak += (level - below) * needsPeak(jobs.filter((job) => job.runs >= level));
    below = level;
  }
  return peak;
}

/** This function gives the jobs of one run of a workflow on the event. It is the antichain of the needs of the jobs that can run on it. */
function jobsOfRun(workflow: ParsedWorkflow, event: string, local: ReadonlyMap<string, ParsedWorkflow>, options: PeakOptions, seen: ReadonlySet<string>): { jobs: number; known: boolean } {
  const nodes: NeedsNode[] = [];
  let known = true;
  for (const job of workflow.jobs) {
    if (!mayRun(job.if, event, options.repository)) continue;
    const one = jobOfRun(job, event, local, options, seen);
    nodes.push({ id: job.id, needs: job.needs, jobs: one.jobs });
    known &&= one.known;
  }
  return { jobs: needsPeak(nodes), known };
}

/** This function gives the jobs of one run of a job: its matrix, or the jobs of the workflow that it calls. */
function jobOfRun(job: ParsedJob, event: string, local: ReadonlyMap<string, ParsedWorkflow>, options: PeakOptions, seen: ReadonlySet<string>): { jobs: number; known: boolean } {
  const call = callOf(job);
  if (call === undefined) return { jobs: matrixPeak(job), known: true };
  const file = call.local ? local.get(call.name) : undefined;
  // A called workflow gets the event of its caller. A loop of calls does not run on GitHub, and counts no job here.
  if (file !== undefined) return seen.has(call.name) ? { jobs: 0, known: true } : jobsOfRun(file, event, local, options, new Set([...seen, call.name]));
  const count = options.called[call.name];
  return count === undefined ? { jobs: 1, known: false } : { jobs: count, known: true };
}

/**
 * This function gives the peak of each workflow of a repository in a busy minute. In each class of events, it takes the
 * event with the most jobs. Each job has its jobs of one run and the runs of its group (the group at the top of the file,
 * else the group of the job). A job that `needs` a different job does not run at the same time as it in one run. Thus the
 * peak is the sum of the antichains of the layers of runs (`layeredPeak`). The peak is exact for the graph of the needs.
 * The option `runs` replaces the burst of a workflow and a class with its measured runs.
 */
export function workflowPeaks(workflows: readonly ParsedWorkflow[], options: PeakOptions): WorkflowPeak[] {
  const local = new Map(workflows.map((workflow) => [workflow.file, workflow]));
  return workflows.flatMap((workflow) => {
    const classes: Partial<Record<EventClass, { event: string; peak: number; jobs: JobPeak[]; measured?: number }>> = {};
    for (const event of workflow.triggers) {
      const kind = eventClass(event);
      if (kind === undefined) continue;
      const running = workflow.jobs.filter((job) => mayRun(job.if, event, options.repository));
      const slots = slotsOfJobs(running, event, options.repository);
      const measured = options.runs?.[`${workflow.file}@${kind}`];
      const jobs = running.map((job): JobPeak => {
        const one = jobOfRun(job, event, local, options, new Set([workflow.file]));
        const runs = runsAtOnce(workflow.concurrency ?? job.concurrency, event, options.burst, options.pushBurst, measured, options.repository, workflow.name);
        const cap = slots.get(job.id);
        const held = cap !== undefined && cap < runs;
        return { id: job.id, line: job.line, jobs: one.jobs, runs: held ? cap : runs, ...(held ? { slots: cap } : {}), known: one.known };
      });
      const peak = layeredPeak(jobs.map((job, at) => ({ ...job, needs: running[at]?.needs ?? [] })));
      if (peak > (classes[kind]?.peak ?? -1)) classes[kind] = { event, peak, jobs, ...(measured === undefined ? {} : { measured }) };
    }
    const peak = Object.values(classes).reduce((sum, item) => sum + item.peak, 0);
    return Object.keys(classes).length === 0 ? [] : [{ file: workflow.file, peak, classes }];
  });
}

/**
 * This function gives the most jobs of the workflows of a repository at one time in a busy minute. The classes `push` and
 * `pull` of each workflow add up. A class `other` with measured runs adds up too. The class `other` with no measured
 * runs counts one time for the repository: one schedule or one dispatch, the largest of each workflow.
 */
export function repositoryPeak(peaks: readonly WorkflowPeak[]): number {
  const bursts = peaks.reduce((sum, item) => sum + (item.classes.push?.peak ?? 0) + (item.classes.pull?.peak ?? 0), 0);
  const others = peaks.flatMap((item) => (item.classes.other === undefined ? [] : [item.classes.other]));
  const measured = others.reduce((sum, item) => sum + (item.measured === undefined ? 0 : item.peak), 0);
  return bursts + measured + Math.max(0, ...others.map((item) => (item.measured === undefined ? item.peak : 0)));
}

/** This function reads the options `called` and `runs`: a list of `<key>=<count>`. A pair that does not parse is left out. */
export function calledJobs(values: readonly string[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const value of values) {
    const match = /^\s*([^=\s]+)\s*=\s*(\d+)\s*$/.exec(value);
    if (match) out[match[1] ?? ""] = Number(match[2]);
  }
  return out;
}

/** This function gives the text of the peak of a workflow: `ci.yml 15 (push: 5 runs of 3 jobs)`. */
function peakText(item: WorkflowPeak): string {
  const parts = Object.entries(item.classes).map(([kind, value]) => {
    const runs = Math.max(...value.jobs.map((job) => job.runs), 0);
    const unknown = value.jobs.some((job) => !job.known) ? ", a call of an unknown workflow counts 1" : "";
    const held = value.jobs.filter((job) => job.slots !== undefined).map((job) => job.id);
    const slots = held.length === 0 ? "" : `, give-way holds ${held.join(", ")}`;
    const measured = value.measured === undefined ? "" : ", measured";
    return `${kind} ${String(value.peak)} on ${value.event} (up to ${String(runs)} runs at one time${measured}${slots}${unknown})`;
  });
  return `${item.file.slice(item.file.lastIndexOf("/") + 1)} ${String(item.peak)}: ${parts.join("; ")}`;
}

/**
 * The jobs of each run of the shared workflows of the template, on the event with the most jobs. A test of the template
 * computes them from its files, so a change of a shared workflow changes this list.
 */
export const TEMPLATE_CALLED: readonly string[] = [
  "reusable-ci.yml=5",
  "reusable-clock-forward.yml=2",
  "reusable-lockfile.yml=1",
  "reusable-mutation.yml=3",
  "reusable-pages-check.yml=1",
  "reusable-pages.yml=2",
  "reusable-queue.yml=1",
  "reusable-release-build.yml=1",
  "reusable-release-tag.yml=1",
  "reusable-release-tree.yml=1",
  "reusable-release-version.yml=1",
  "reusable-rigs.yml=1",
  "reusable-security.yml=3",
  "reusable-stamp.yml=1",
  "reusable-study-refresh.yml=1",
];

export const runnerPeak: Rule = {
  id: "runner-peak",
  title: "The workflows of a repository hold at most its share of the runners in a busy minute.",
  reason:
    "The repositories of an account or an organization share its runners. The rule runner-budget caps each matrix and each workflow, but not the sum. When each run of main has the group of its commit, a burst of merges starts a full run for each merge (the rule main-runs-finish gives the runs of push one group). On 2026-11-24, five push runs of one repository waited with 58 of the 60 jobs of its organization, and a bench of that repository waited 15.9 minutes for a runner.",
  fix: "Lower the `max-parallel` of the largest matrices, run heavy jobs only on `workflow_dispatch` or a schedule, or give a job that a run of `push` does not need an `if` that is false on `push`. Else the organization gives the repository a larger share (the option share).",
  sources: [{ repo: "private", rule: "runner-slots", doc: "a decision of 2026-10-30: the runner slots: a cap of 40, heavy work at most 28" }],
  failsFrom: "2026-12-09",
  options: {
    share: {
      type: "number",
      default: 0,
      description:
        "The most jobs that the workflows of the repository hold at one time in a busy minute. The organization gives each repository its share of the pool. 0 turns the rule off: the CI of the template alone can hold 148 jobs in a busy minute, so no one share fits each repository.",
    },
    burst: { type: "number", default: 5, description: "The runs of pull requests that start in a busy minute when each run has its own group. It is also the burst of push when pushBurst is 0." },
    pushBurst: { type: "number", default: 0, description: "The runs of push (a burst of merges) that start in a busy minute when each run has its own group. 0 uses the option burst." },
    runs: {
      type: "strings",
      default: [],
      description:
        "The measured runs at one time of a workflow and a class, as `<file>@<class>=<runs>` (`lab.yml@pull=13`). The class is push, pull or other. They replace the burst. A model of the run records gives them.",
    },
    called: {
      type: "strings",
      default: TEMPLATE_CALLED,
      description: "The jobs of each run of a called workflow of another repository, as `<file>=<jobs>`. A call of a workflow that is not in the list counts 1.",
    },
  },
  check(context, options) {
    const share = Number(options["share"]);
    if (!(share > 0)) return { skipped: "the option share is 0" };
    const files = context.gitFiles();
    if (files === undefined) return { skipped: "the root is not in a git repository" };
    const paths = files.filter((path) => WORKFLOW.test(path)).sort(byCode);
    if (paths.length === 0) return { skipped: "the repository has no workflow" };
    const workflows: ParsedWorkflow[] = [];
    for (const path of paths) {
      try {
        workflows.push(parseWorkflow(path.slice(path.lastIndexOf("/") + 1), readFileSync(join(context.root, path), "utf8")));
      } catch {
        continue;
      }
    }
    const called = calledJobs(Array.isArray(options["called"]) ? (options["called"] as readonly string[]) : []);
    const burst = Math.max(1, Number(options["burst"]));
    const push = Number(options["pushBurst"]);
    const runs = calledJobs(Array.isArray(options["runs"]) ? (options["runs"] as readonly string[]) : []);
    const remote = context.git(["remote", "get-url", "origin"]);
    const repository = context.env["GITHUB_REPOSITORY"] ?? (remote === undefined ? undefined : repositoryOfRemote(remote));
    const peaks = workflowPeaks(workflows, { burst, pushBurst: push >= 1 ? push : burst, called, runs, ...(repository === undefined ? {} : { repository }) }).sort((a, b) => b.peak - a.peak);
    const total = repositoryPeak(peaks);
    if (total <= share) return [];
    const top = peaks[0];
    const file = `.github/workflows/${top?.file ?? ""}`;
    return [{ file, message: `The workflows can hold ${String(total)} jobs at one time in a busy minute, and the share of the repository is ${String(share)}. ${peaks.map(peakText).join(". ")}.` }];
  },
};
