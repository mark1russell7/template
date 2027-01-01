// The part of the conventions audit that looks at the dated steps of the shared CI. `main.ts` gives it the files of each
// repository, and `scripts/workflows/conventions-audit-steps.test.ts` tests it.
//
// A step of a reusable workflow can warn until a day and fail from it, as a rule of the conventions does. The day is in
// the variable FAILS_FROM of the step. The rules of a repository say nothing about such a step. On 2026-12-28 a person
// found by hand that the step "Version bump of the API change" was to turn 71 repositories red on 2027-01-15.
// Thus each dated step has a check here, and a test fails when a new one has none.
import { lockedVersion } from "../../.github/actions/pull-of-run/locked-version.ts";
import { compareVersions, parseVersion } from "../../.github/actions/changeset-check/versions.ts";
import { type Typecheck } from "../../packages/api-report/src/fit.ts";
import { readConfig } from "../../packages/api-report/src/run.ts";
import { type SelfPackage, runSelf } from "../../packages/api-report/src/semver-run.ts";
import { parseWorkflow } from "../../packages/conventions/src/workflow.ts";
import { escapeMarkdown } from "@mark1russell7/text";
import { type WorkflowFile, callsSharedCi } from "./conventions-audit.ts";
import { type OpenPart } from "./items.ts";
import { type UpcomingBreak, daysUntil, inWindow } from "./upcoming.ts";

/** A step of a reusable workflow that fails from a day. */
export interface DatedStep {
  /** The file name of the workflow, for example `reusable-ci.yml`. */
  readonly file: string;
  /** The name of the step. */
  readonly name: string;
  /** The first day on which the step fails, YYYY-MM-DD. */
  readonly failsFrom: string;
}

/** The name of the variable of a step that holds its day. */
export const DAY_VARIABLE = "FAILS_FROM";

/** The step that holds the version bump of a pull request to the change of its API. */
export const API_STEP = "Version bump of the API change";

/** The package of the command `api-report semver`. */
export const API_REPORT = "@mark1russell7/api-report";

/** The first version of `api-report` with the command `semver`. With an older version, the step gives a notice. */
export const SEMVER_SINCE = "0.7.0";

/**
 * The first version that takes a renamed field of a parameter (TS2842) as a note. In it, an error also counts only for
 * the exports that use its declaration. Before it, one error stopped the comparison of each export of the package.
 */
export const NOTE_SINCE = "0.7.4";

/** What a dated step does in one repository from its day. */
export type StepState =
  /** The step starts, and the comparison can read each export. */
  | "ready"
  /** The step starts, and it is red for a change that is correct. */
  | "red"
  /** The step starts and gives only a notice, because the installed tool is too old. */
  | "no gate"
  /** The CI of the repository does not start the step. */
  | "not started"
  /** The check could not read a part, and it found no break in the other parts. */
  | "not read";

/** The result of one dated step in one repository. */
export interface StepResult {
  /** The repository, as owner/name. */
  readonly repo: string;
  readonly step: string;
  readonly failsFrom: string;
  readonly state: StepState;
  /** The version of the tool of the step in the lockfile. Absent when the lockfile gives none. */
  readonly version?: string;
  /** The reason of the states "no gate", "not started" and "not read", else an empty text. */
  readonly reason: string;
  readonly breaks: readonly UpcomingBreak[];
  /** The exports that the check cannot judge, because the audit installs no packages. They are no fault of the read. */
  readonly unjudged?: readonly string[];
  /** The parts that the check could not read, each with its reason. */
  readonly noRead: readonly string[];
}

/** The facts of one repository that a check of a step reads. */
export interface StepFacts {
  /** The repository, as owner/name. */
  readonly repo: string;
  /** The folder with the files of the repository. */
  readonly root: string;
  /** The text of the root package.json. */
  readonly packageJson: string;
  readonly workflows: readonly WorkflowFile[];
  /** The text of pnpm-lock.yaml, or null when the repository has none. */
  readonly lock: string | null;
  /** The default of the input `scripts` of the shared CI. */
  readonly defaultScripts: string;
  /**
   * The text of `reusable-ci.yml` at each pin of `pinsOf(workflows)`, or null when the audit could not read it. With no
   * map, the check takes the step of this checkout.
   */
  readonly pinned?: ReadonlyMap<string, string | null>;
}

/** The answer of the check of one step, with no day. */
type Answer = Pick<StepResult, "state" | "reason" | "noRead" | "unjudged"> & { readonly version?: string; readonly breaks: readonly Pick<UpcomingBreak, "file" | "message">[] };

/** A check of one dated step in the files of one repository. */
export type StepCheck = (facts: StepFacts, typecheck?: Typecheck) => Answer;

/** This function gives the steps of the reusable workflows that have a day in their variable `FAILS_FROM`, in the order of their days. */
export function datedSteps(files: readonly WorkflowFile[]): DatedStep[] {
  return files
    .flatMap(({ file, text }) => parseWorkflow(file, text).jobs.flatMap((job) => job.steps.flatMap((step) => (step.env[DAY_VARIABLE] === undefined ? [] : [{ file, name: step.label, failsFrom: step.env[DAY_VARIABLE] }]))))
    .sort((a, b) => a.failsFrom.localeCompare(b.failsFrom));
}

const olderThan = (version: string, limit: string): boolean => {
  const [a, b] = [parseVersion(version), parseVersion(limit)];
  return a !== undefined && b !== undefined && compareVersions(a, b) < 0;
};

/** This function tells if a job of a workflow calls the shared CI with the script `check:api`. */
function startsApiCheck(facts: StepFacts): boolean {
  return facts.workflows.some(({ file, text }) =>
    parseWorkflow(file, text).jobs.some((job) => {
      if (job.if.trim() === "false" || !callsSharedCi(job, facts.repo)) return false;
      const list = Object.hasOwn(job.with, "scripts") ? (job.with["scripts"] ?? "") : facts.defaultScripts;
      return list.split(/\s+/).includes("check:api");
    }),
  );
}

/**
 * This function tells if a fault can come from a package that is not installed. The audit has only the files of the
 * repository, so each other package has the type `any` here. A class with `override` then has a fault that the CI of
 * the repository does not have. `api-report` names each such package in the notes of the fault.
 * A report of the form 1 has no such note, and its faults are the same in the CI of the repository: there, the compare
 * gives each outside name the type `any` also with the packages installed.
 */
const needsPackages = (fault: SelfPackage["faults"][number]): boolean => (fault.notes ?? []).some((note) => note.startsWith("The checker does not find "));

/** This function gives the pins (`uses: ...@<pin>`) of the calls of the shared CI in the workflows of a repository. A local call has none. */
export const pinsOf = (workflows: readonly WorkflowFile[]): string[] => [...new Set(workflows.flatMap(({ text }) => [...text.matchAll(/^\s*uses:\s*["']?mark1russell7\/template\/\.github\/workflows\/reusable-ci\.yml@([\w./-]+)/gim)].map((match) => match[1] ?? "")))];

/** The comparison of the help text in the step. A step with no such text takes the general help of an old `api-report` as the command. */
const READS_HELP_TEXT = '*"api-report semver"*';

/** What the step does at the pins of a repository. */
interface PinFacts {
  /** One pin or more has the step. */
  readonly has: boolean;
  /** The pins whose step is red with an `api-report` that has no command semver. */
  readonly old: readonly string[];
  /** The pins that the audit could not read. */
  readonly noRead: readonly string[];
}

/** This function reads the step at each pin of a repository. A repository gets a repair of the step only when its pin moves. */
function pinFacts(facts: StepFacts): PinFacts {
  const pins = [...(facts.pinned ?? [])];
  if (pins.length === 0) return { has: true, old: [], noRead: [] };
  const read = pins.flatMap(([pin, text]) => (text === null ? [] : [{ pin, step: parseWorkflow("reusable-ci.yml", text).jobs.flatMap((job) => job.steps).find((step) => step.label === API_STEP) }]));
  return {
    has: read.length < pins.length || read.some(({ step }) => step !== undefined),
    old: read.flatMap(({ pin, step }) => (step !== undefined && !step.run.includes(READS_HELP_TEXT) ? [pin] : [])),
    noRead: pins.flatMap(([pin, text]) => (text === null ? [pin] : [])),
  };
}

/** This function gives the breaks of one package: the exports that the installed version cannot compare with themselves. */
function selfBreaks(found: SelfPackage, version: string | undefined, report: string): Pick<UpcomingBreak, "file" | "message">[] {
  const file = found.folder === "." ? report : `${found.folder}/${report}`;
  const ask = `Update ${API_REPORT} and start \`api-report update\`.`;
  const breaks: Pick<UpcomingBreak, "file" | "message">[] = [];
  const sure = found.faults.filter((fault) => !needsPackages(fault));
  const [first] = sure;
  if (first !== undefined) {
    breaks.push({ file, message: `${String(sure.length)} of ${String(found.exports)} exports do not fit themselves, for example ${first.change.name} (${first.reason}). ${version !== undefined && olderThan(version, NOTE_SINCE) ? `The installed ${version} then counts a compatible change of each export of the package as a break.` : "A compatible change of such an export counts as a break."} ${ask}` });
  }
  const renamed = found.notes.find((note) => note.includes("TS2842"));
  if (renamed !== undefined && version !== undefined && olderThan(version, NOTE_SINCE)) {
    breaks.push({ file, message: `The installed ${version} stops the comparison at a renamed field of a parameter (${renamed}), so each changed export counts as a break. ${ask}` });
  }
  return breaks;
}

/** This function examines the step "Version bump of the API change" in one repository. */
export const checkApiStep: StepCheck = (facts, typecheck) => {
  const idle = (state: StepState, reason: string, version?: string): Answer => ({ state, reason, breaks: [], noRead: [], ...(version === undefined ? {} : { version }) });
  const pkg = JSON.parse(facts.packageJson) as { readonly scripts?: Readonly<Record<string, unknown>>; readonly devDependencies?: Readonly<Record<string, unknown>> };
  // The same test as in the step
  if (!/\bapi-report\b/.test(String(pkg.scripts?.["check:api"] ?? ""))) return idle("not started", "no script check:api starts api-report");
  if (!startsApiCheck(facts)) return idle("not started", "no job calls the shared CI with the script check:api");
  const pins = pinFacts(facts);
  if (!pins.has) return idle("not started", "the pin of the shared CI is older than the step");
  const own = String(pkg.devDependencies?.[API_REPORT] ?? "").startsWith("workspace:");
  const version = facts.lock === null || own ? undefined : lockedVersion(facts.lock, API_REPORT);
  if (version === undefined && !own) return idle("no gate", "the lockfile gives no version of api-report");
  if (version !== undefined && olderThan(version, SEMVER_SINCE) && pins.noRead.length > 0) {
    return { state: "not read", reason: "no read of the pin of the shared CI", version, breaks: [], noRead: pins.noRead.map((pin) => `${API_STEP}: no read of reusable-ci.yml at ${pin}`) };
  }
  if (version !== undefined && olderThan(version, SEMVER_SINCE) && pins.old.length > 0) {
    const message = `api-report ${version} has no command semver, and the step at the pin ${pins.old.map((pin) => pin.slice(0, 12)).join(", ")} of the shared CI fails for it. Move the pin, and update ${API_REPORT}.`;
    return { state: "red", reason: "", version, breaks: [{ file: "pnpm-lock.yaml", message }], noRead: [] };
  }
  if (version !== undefined && olderThan(version, SEMVER_SINCE)) return idle("no gate", `api-report ${version} has no command semver`, version);
  const config = readConfig(facts.root);
  const report = config.report ?? "test/api/public-api.txt";
  const found = runSelf({ root: facts.root, report, ...(config.packages === undefined ? {} : { packages: config.packages }), ...(typecheck === undefined ? {} : { typecheck }) });
  const breaks = found.flatMap((each) => selfBreaks(each, version, report));
  const failed = found.filter((each) => each.status === "error");
  // A fault that needs the packages is no break and no failed read: the summary names the export, and the run stays green
  const open = found.flatMap((each) => each.faults.filter(needsPackages).map((fault) => `${fault.change.name} of ${each.folder}`));
  const state = breaks.length > 0 ? "red" : failed.length > 0 || open.length > 0 ? "not read" : "ready";
  const reasons = [...(failed.length > 0 ? [`no read of ${failed.map((each) => each.folder).join(", ")}`] : []), ...(open.length > 0 ? [`the audit installs no packages, so it cannot judge ${open.join(", ")}`] : [])];
  return {
    state,
    reason: state === "not read" ? reasons.join("; ") : "",
    breaks,
    ...(open.length === 0 ? {} : { unjudged: open }),
    noRead: failed.map((each) => `${API_STEP}: ${each.folder}: ${each.error ?? "unknown error"}`),
    ...(version === undefined ? {} : { version }),
  };
};

/** The check of each dated step, by the name of the step. */
export const STEP_CHECKS: Readonly<Record<string, StepCheck>> = { [API_STEP]: checkApiStep };

/** This function gives the dated steps that have no check in `STEP_CHECKS`. The audit cannot tell which repositories such a step turns red. */
export const stepsWithoutCheck = (steps: readonly DatedStep[], checks: Readonly<Record<string, StepCheck>> = STEP_CHECKS): DatedStep[] => steps.filter((step) => !Object.hasOwn(checks, step.name));

/** This function gives the no-reads of the dated steps of the window that have no check. */
export const stepNoReads = (steps: readonly DatedStep[], today: string, checks: Readonly<Record<string, StepCheck>> = STEP_CHECKS): string[] =>
  stepsWithoutCheck(steps, checks)
    .filter((step) => inWindow(step.failsFrom, today))
    .map((step) => `${step.file} (the step "${step.name}" fails from ${step.failsFrom}, and STEP_CHECKS of shared-steps.ts has no check for it)`);

/** This function gives the repositories with an export that the check cannot judge, as one open part for each step. */
export const openSteps = (results: readonly StepResult[]): OpenPart[] =>
  [...Map.groupBy(results.filter((each) => (each.unjudged ?? []).length > 0), (each) => each.step)].map(([step, group]) => ({
    what: `${step}, from ${group[0]?.failsFrom ?? ""}: the audit installs no packages, so it cannot judge an export`,
    repos: group.map((each) => each.repo).sort(),
  }));

/**
 * This function examines the dated steps of the window in the files of one repository. A step whose day is in the past has
 * no result: a repository that it turns red shows that in its own CI.
 */
export function stepResults(steps: readonly DatedStep[], facts: StepFacts, today: string, checks: Readonly<Record<string, StepCheck>> = STEP_CHECKS, typecheck?: Typecheck): StepResult[] {
  return steps.filter((step) => inWindow(step.failsFrom, today)).flatMap((step) => {
    const check = checks[step.name];
    if (check === undefined) return [];
    const base = { repo: facts.repo, step: step.name, failsFrom: step.failsFrom };
    try {
      const answer = check(facts, typecheck);
      const daysLeft = daysUntil(step.failsFrom, today);
      return [{ ...base, ...answer, breaks: answer.breaks.map((item) => ({ rule: step.name, failsFrom: step.failsFrom, daysLeft, line: null, ...item })) }];
    } catch (error) {
      return [{ ...base, state: "not read" as const, reason: "the check threw", breaks: [], noRead: [`${step.name}: ${error instanceof Error ? error.message : String(error)}`] }];
    }
  });
}

const STATE_TEXT: Readonly<Record<StepState, string>> = {
  ready: "Ready",
  red: "Red for a correct change",
  "no gate": "No gate: only a notice",
  "not started": "The CI does not start the step",
  "not read": "Not read",
};

/** This function gives the Markdown section of the dated steps: one table for each step, with the repositories of each state. */
export function renderSteps(results: readonly StepResult[]): string[] {
  return [...Map.groupBy(results, (each) => each.step)].flatMap(([step, group]) => {
    const ready = group.filter((each) => each.state === "ready").length;
    const out = [`## The step "${step}" fails from ${group[0]?.failsFrom ?? ""}: ${String(ready)} of ${String(group.length)} repositories are ready`, "", "| State | Repositories | Names |", "| --- | ---: | --- |"];
    for (const state of ["red", "not read", "no gate", "not started", "ready"] as const) {
      const of = group.filter((each) => each.state === state).sort((a, b) => a.repo.localeCompare(b.repo));
      if (of.length === 0) continue;
      const names = [...Map.groupBy(of, (each) => each.reason)].map(([reason, each]) => `${each.map(({ repo }) => escapeMarkdown(repo)).join(", ")}${reason === "" ? "" : ` (${escapeMarkdown(reason)})`}`);
      out.push(`| ${STATE_TEXT[state]} | ${String(of.length)} | ${names.join("; ")} |`);
    }
    return [...out, ""];
  });
}
