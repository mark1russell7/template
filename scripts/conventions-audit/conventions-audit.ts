// The rules of the audit of the conventions check. `main.ts` reads the repositories, and the test of these rules does not
// start it.
//
// The rules of @mark1russell7/conventions (no-console and the others) hold a repository only when its CI runs the full
// `conventions check`. A rule in a repository cannot find that its own check does not run. Thus this audit examines each
// repository from the outside. For each one, it reads the root package.json and the workflow files of the default branch,
// and it gives a verdict:
//   - "covered": a workflow that a push or a pull request starts runs the full check.
//   - "no dependency", "no script", "partial script", "not in CI": the check does not hold the repository.
//   - "no package.json" and "fork": the audit does not apply.
// A repository can have an exception: its reason and its last day. After that day, the exception does not count.
//
// The audit also counts the console calls in the sources of the default branch, with the functions of the rule
// no-console. A repository with no baseline has only a warning until the last day of the rule, so its count can grow.
// The audit compares each count with the count of its last run: a count that rises with no baseline is a fault.
import { isObject } from "../../packages/conventions/src/config.ts";
import { consoleBreaks, isConsoleSource, NOT_SOURCE, pageCallsOf } from "../../packages/conventions/src/rules/no-console.ts";
import { parseWorkflow, shellCode, type ParsedJob, type ParsedWorkflow } from "../../packages/conventions/src/workflow.ts";

/** The shared CI of the template. A job that calls it runs the scripts of its input `scripts`, or the default list. */
export const SHARED_CI = "mark1russell7/template/.github/workflows/reusable-ci.yml";

/** The script of the root package.json that runs the check. */
export const CHECK_SCRIPT = "check:conventions";

/** The events that start CI for a change: a push, a pull request, or the merge queue. */
const CHANGE_EVENTS = ["push", "pull_request", "pull_request_target", "merge_group"];

/** The verdict of one repository. */
export type Verdict = "covered" | "no dependency" | "no script" | "partial script" | "not in CI" | "no package.json" | "fork";

/** The verdicts of a gap: the check does not hold the repository. */
export const GAPS: readonly Verdict[] = ["no dependency", "no script", "partial script", "not in CI"];

/** A workflow file of a repository. */
export interface WorkflowFile {
  readonly file: string;
  readonly text: string;
}

/** An exception of the audit, from `exceptions.json`. */
export interface Exception {
  /** The repository, as owner/name. */
  readonly repo: string;
  readonly reason: string;
  /** The last day of the exception, YYYY-MM-DD. */
  readonly until: string;
}

/** The options of the rule no-console of a repository, from its root package.json. */
export interface ConsoleOptions {
  readonly baseline: number | null;
  readonly failFrom: string | null;
  /** The reason of the field `off`, when the repository turns the rule off. */
  readonly off: string | null;
  /** The globs of the option `skip`: the files that are not sources. Null is the default of the rule. */
  readonly skip: readonly string[] | null;
  /** The entries of the option `page`: the calls that a browser page runs. Null when the repository has none. */
  readonly page: readonly string[] | null;
}

/** The count of the console calls in the sources of the default branch of a repository. */
export interface ConsoleCount {
  readonly count: number;
  /** The count of the last run of the audit, or null when the last run has no count of the repository. */
  readonly previous: number | null;
}

/** The result of one repository. */
export interface RepoResult {
  readonly repo: string;
  readonly verdict: Verdict;
  /** Each workflow and job that runs the full check, as `ci.yml / ci`. */
  readonly runs: readonly string[];
  /** The text of the script check:conventions, or null. */
  readonly script: string | null;
  readonly noConsole: ConsoleOptions | null;
  /** The exception that covers a gap of the repository, or null. */
  readonly exception: Exception | null;
  /** The faults of the workflow files. GitHub starts no job of a file with a fault. */
  readonly faults: readonly string[];
  /** The count of the console calls, or null when the audit did not count them (a fork or no package.json). */
  readonly console: ConsoleCount | null;
}

type Json = Readonly<Record<string, unknown>>;

/** This function gives the scripts of a package.json, each as text. */
function scriptsOf(pkg: Json): Readonly<Record<string, string>> {
  const scripts = isObject(pkg["scripts"]) ? pkg["scripts"] : {};
  return Object.fromEntries(Object.entries(scripts).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
}

/** This regular expression finds a start of the full check: `conventions check` with no `--rule`. */
const CHECK_COMMAND = /(?:^|[\s;&|(/])conventions(?:@[\w.^~-]+)?\s+check\b(?![^;&|\n]*--rule\b)/;

/** This regular expression finds a start of a script of the package: `pnpm x`, `pnpm run x`, `npm run x`, `yarn x`. */
const SCRIPT_START = /(?:^|[\s;&|(])(?:pnpm|yarn|npm)\s+(?:(?:run|run-script)\s+)?(?:-[\w-]+\s+)*([\w:.-]+)/g;

/** This function gives a shell text with each quoted part and each comment removed, line by line. */
const codeOf = (text: string): string => text.split(/\r?\n/).map(shellCode).join("\n");

/**
 * This function tells if a script of the package runs the full check, also through other scripts. A script that names
 * `check:conventions` runs it when that script is the full check.
 */
export function scriptRunsCheck(scripts: Readonly<Record<string, string>>, name: string, seen: ReadonlySet<string> = new Set()): boolean {
  const text = scripts[name];
  if (text === undefined || seen.has(name)) return false;
  const code = codeOf(text);
  if (CHECK_COMMAND.test(code)) return true;
  const next = new Set([...seen, name]);
  return [...code.matchAll(SCRIPT_START)].some((match) => scriptRunsCheck(scripts, match[1] ?? "", next));
}

/**
 * This function tells if a shell script of a step runs the full check. Three forms count: a direct `conventions check`,
 * a start of a script that runs it, and a loop over script names with one such name (`for script in lint check:conventions`).
 */
export function runRunsCheck(run: string, scripts: Readonly<Record<string, string>>): boolean {
  const code = codeOf(run);
  if (CHECK_COMMAND.test(code)) return true;
  if ([...code.matchAll(SCRIPT_START)].some((match) => scriptRunsCheck(scripts, match[1] ?? ""))) return true;
  // A loop gives the script names as words, and its body starts each one with a variable
  for (const loop of code.matchAll(/\bfor\s+\w+\s+in\s+([^;\n]*)/g)) {
    if (/(?:pnpm|npm\s+run|yarn)\s+(?:run\s+)?(?:""|\$)/.test(code) && (loop[1] ?? "").split(/\s+/).some((word) => scriptRunsCheck(scripts, word))) return true;
  }
  return false;
}

/** This function tells if a job that calls the shared CI runs the full check: its input `scripts`, or the default list. */
function sharedCiRunsCheck(job: ParsedJob, scripts: Readonly<Record<string, string>>, defaultScripts: string): boolean {
  const list = Object.hasOwn(job.with, "scripts") ? (job.with["scripts"] ?? "") : defaultScripts;
  return list.split(/[\s,]+/).some((name) => name !== "" && scriptRunsCheck(scripts, name));
}

/** The file name of a workflow of the same repository that a job calls (`./.github/workflows/x.yml`), or undefined. */
function localCall(job: ParsedJob): string | undefined {
  const marker = "./.github/workflows/";
  return job.uses.startsWith(marker) ? job.uses.slice(marker.length) : undefined;
}

/**
 * This function tells if a job calls the shared CI. A local call in the repository of the shared CI
 * (`./.github/workflows/reusable-ci.yml` in the template) is the same workflow.
 */
export function callsSharedCi(job: ParsedJob, repo: string): boolean {
  const called = job.uses.startsWith("./") ? `${repo}/${job.uses.slice(2)}` : job.uses;
  return called.toLowerCase() === SHARED_CI.toLowerCase();
}

/** This function gives the jobs of a workflow that run the full check, also through the workflows of the repository that they call. */
function checkJobs(
  repo: string,
  workflow: ParsedWorkflow,
  byFile: ReadonlyMap<string, ParsedWorkflow>,
  scripts: Readonly<Record<string, string>>,
  defaultScripts: string,
  seen: ReadonlySet<string>,
): string[] {
  const out: string[] = [];
  for (const job of workflow.jobs) {
    const label = `${workflow.file} / ${job.id}`;
    if (job.if.trim() === "false") continue;
    if (callsSharedCi(job, repo)) {
      if (sharedCiRunsCheck(job, scripts, defaultScripts)) out.push(label);
    } else if (job.steps.some((step) => step.if.trim() !== "false" && runRunsCheck(step.run, scripts))) out.push(label);
    else {
      const called = localCall(job);
      const target = called === undefined ? undefined : byFile.get(called);
      if (target !== undefined && !seen.has(target.file) && checkJobs(repo, target, byFile, scripts, defaultScripts, new Set([...seen, target.file])).length > 0) out.push(`${label} (${target.file})`);
    }
  }
  return out;
}

/** This function gives the options of the rule no-console of a package.json, or null when it has none. */
export function consoleOptions(pkg: Json): ConsoleOptions | null {
  const conventions = isObject(pkg["conventions"]) ? pkg["conventions"] : {};
  const rules = isObject(conventions["rules"]) ? conventions["rules"] : {};
  const rule = rules["no-console"];
  if (!isObject(rule)) return null;
  const options = isObject(rule["options"]) ? rule["options"] : rule;
  const baseline = options["baseline"];
  const failFrom = options["failFrom"];
  const texts = (value: unknown): string[] | null => (Array.isArray(value) && value.every((each) => typeof each === "string") ? (value as string[]) : null);
  return {
    baseline: typeof baseline === "number" ? baseline : null,
    failFrom: typeof failFrom === "string" ? failFrom : null,
    off: typeof rule["off"] === "string" ? rule["off"] : null,
    skip: texts(options["skip"]),
    page: texts(options["page"]),
  };
}

/** This function gives the options of the rule no-console of the text of a package.json, or null. */
export function consoleOptionsOf(packageJson: string | null): ConsoleOptions | null {
  if (packageJson === null) return null;
  try {
    const parsed: unknown = JSON.parse(packageJson);
    return isObject(parsed) ? consoleOptions(parsed) : null;
  } catch {
    return null;
  }
}

/**
 * This function counts the console calls in the sources of a repository, as the rule no-console does: `paths` are the
 * paths of the files of the branch from its root, and `read` gives the text of a file, or null. `skip` is the option of
 * the repository, or the default of the rule. `page` has the calls that a browser page runs: a file with the count of its
 * entry adds no call.
 */
export function consoleCount(paths: readonly string[], read: (path: string) => string | null, skip: readonly string[] | null = null, page: readonly string[] | null = null): number {
  const inPage = new Map((page ?? []).map(pageCallsOf).flatMap((each) => (each === undefined ? [] : [[each.file, each.count] as const])));
  let count = 0;
  for (const path of paths) {
    if (!isConsoleSource(path, skip ?? NOT_SOURCE)) continue;
    const text = read(path);
    if (text === null || !text.includes("console")) continue;
    const calls = consoleBreaks(path, text).length;
    if (calls !== inPage.get(path)) count += calls;
  }
  return count;
}

/** This function gives the count of each repository in the report of the last run (conventions-audit.json), by owner/name. */
export function previousCounts(report: unknown): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  const results = isObject(report) && Array.isArray(report["results"]) ? (report["results"] as unknown[]) : [];
  for (const each of results) {
    if (!isObject(each) || typeof each["repo"] !== "string" || !isObject(each["console"])) continue;
    const count = each["console"]["count"];
    if (typeof count === "number") counts.set(each["repo"].toLowerCase(), count);
  }
  return counts;
}

/** The facts of one repository that the audit reads. */
export interface RepoFacts {
  readonly repo: string;
  readonly fork: boolean;
  /** The text of the root package.json, or null when the repository has none. */
  readonly packageJson: string | null;
  readonly workflows: readonly WorkflowFile[];
  /** The count of the console calls of the default branch, when the audit counted them. */
  readonly console?: ConsoleCount | null;
}

/** This function gives the exception of a repository on a day, or null. An exception after its last day does not count. */
export function exceptionOf(repo: string, exceptions: readonly Exception[], today: string): Exception | null {
  return exceptions.find((each) => each.repo.toLowerCase() === repo.toLowerCase() && today <= each.until) ?? null;
}

/** This function gives the verdict of one repository. `defaultScripts` is the default of the input `scripts` of the shared CI. */
export function judge(facts: RepoFacts, defaultScripts: string, exceptions: readonly Exception[], today: string): RepoResult {
  const base = { repo: facts.repo, runs: [] as string[], script: null, noConsole: null, exception: null, faults: [] as string[], console: null };
  if (facts.fork) return { ...base, verdict: "fork" };
  if (facts.packageJson === null) return { ...base, verdict: "no package.json" };
  let parsed: unknown;
  try {
    parsed = JSON.parse(facts.packageJson);
  } catch {
    parsed = {};
  }
  const pkg = isObject(parsed) ? parsed : {};
  const scripts = scriptsOf(pkg);
  const workflows = facts.workflows.map((each) => parseWorkflow(each.file, each.text));
  const byFile = new Map(workflows.map((each) => [each.file, each]));
  const faults = workflows.flatMap((each) => each.faults.map((fault) => `${each.file}:${String(fault.line)}: ${fault.message}`));
  const runs = workflows
    .filter((each) => each.triggers.some((event) => CHANGE_EVENTS.includes(event)))
    .flatMap((each) => checkJobs(facts.repo, each, byFile, scripts, defaultScripts, new Set([each.file])));
  const deps = { ...(isObject(pkg["dependencies"]) ? pkg["dependencies"] : {}), ...(isObject(pkg["devDependencies"]) ? pkg["devDependencies"] : {}) };
  const script = scripts[CHECK_SCRIPT] ?? null;
  const verdict: Verdict =
    runs.length > 0
      ? "covered"
      : !Object.hasOwn(deps, "@mark1russell7/conventions")
        ? "no dependency"
        : script === null
          ? "no script"
          : !scriptRunsCheck(scripts, CHECK_SCRIPT)
            ? "partial script"
            : "not in CI";
  return {
    ...base,
    verdict,
    runs,
    script,
    noConsole: consoleOptions(pkg),
    exception: GAPS.includes(verdict) ? exceptionOf(facts.repo, exceptions, today) : null,
    faults,
    console: facts.console ?? null,
  };
}

/** This function tells if a result is a gap that fails the audit: a gap with no exception. */
export const failing = (result: RepoResult): boolean => GAPS.includes(result.verdict) && result.exception === null;

/**
 * This function gives the fault of the console calls of a repository, or null. The fault: the count rose since the last
 * run, and the repository has no baseline of no-console, so its own check does not stop the new calls. A repository that
 * turns the rule off with a reason has no fault.
 */
export function consoleRise(result: RepoResult): string | null {
  const counted = result.console;
  if (counted === null || counted.previous === null || counted.count <= counted.previous) return null;
  const options = result.noConsole;
  if (options !== null && (options.off !== null || (options.baseline !== null && options.baseline >= 0))) return null;
  return (
    `${result.repo} has ${String(counted.count)} console calls in its sources, ${String(counted.count - counted.previous)} more than the last run ` +
    `(${String(counted.previous)}), and no baseline of no-console. Remove the new calls, then set the option baseline to the count.`
  );
}

/** This function checks the list of exceptions and gives a message for each problem. */
export function exceptionProblems(exceptions: unknown): string[] {
  if (!Array.isArray(exceptions)) return ["exceptions.json must be a list."];
  const problems: string[] = [];
  exceptions.forEach((each: unknown, i) => {
    const where = `exceptions.json[${String(i)}]`;
    if (!isObject(each)) return void problems.push(`${where} must be an object with repo, reason and until.`);
    if (typeof each["repo"] !== "string" || !/^[\w.-]+\/[\w.-]+$/.test(each["repo"])) problems.push(`${where}.repo must be owner/name.`);
    if (typeof each["reason"] !== "string" || each["reason"].trim() === "") problems.push(`${where}.reason must be a text.`);
    if (typeof each["until"] !== "string" || !DATE.test(each["until"])) problems.push(`${where}.until must be a day, YYYY-MM-DD.`);
  });
  return problems;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** This function tells if the gaps fail on a day. An empty `failsFrom` fails at once. */
export function failsOn(failsFrom: string, today: string): boolean {
  if (failsFrom === "") return true;
  if (!DATE.test(failsFrom)) throw new Error(`"${failsFrom}" is not a date: use YYYY-MM-DD, or "" to fail at once.`);
  return today >= failsFrom;
}

const signed = (change: number): string => (change > 0 ? `+${String(change)}` : String(change));

const cell = (text: string): string => text.replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\r?\n/g, " ");

/** The words of each verdict of a gap, for the summary and the annotations. */
const GAP_TEXT: Readonly<Record<string, string>> = {
  "no dependency": "has no dependency on @mark1russell7/conventions in its root package.json",
  "no script": "has no script check:conventions",
  "partial script": "has a script check:conventions that is not the full `conventions check`",
  "not in CI": "has the script check:conventions, but no workflow of a push or a pull request runs it",
};

/** This function gives the Markdown summary: a headline, the gaps, and the options of no-console of each repository. */
export function render(results: readonly RepoResult[], notRead: readonly string[]): string[] {
  const inScope = results.filter((each) => each.verdict !== "fork" && each.verdict !== "no package.json");
  const gaps = inScope.filter((each) => GAPS.includes(each.verdict));
  const covered = inScope.length - gaps.length;
  const out = [`## Conventions check: ${String(covered)} of ${String(inScope.length)} repositories run it in CI, ${String(gaps.length)} gaps`, ""];
  if (gaps.length > 0) {
    out.push("| Repository | Gap | Exception |", "| --- | --- | --- |");
    for (const gap of gaps) out.push(`| ${cell(gap.repo)} | ${cell(GAP_TEXT[gap.verdict] ?? gap.verdict)} | ${gap.exception === null ? "none" : cell(`${gap.exception.reason} (until ${gap.exception.until})`)} |`);
    out.push("");
  }
  const consoles = inScope.filter(
    (each) => (each.console?.count ?? 0) > 0 || (each.noConsole !== null && ((each.noConsole.baseline ?? 0) > 0 || each.noConsole.off !== null || each.noConsole.failFrom !== null)),
  );
  if (consoles.length > 0) {
    const withBaseline = consoles.filter((each) => (each.noConsole?.baseline ?? -1) >= 0);
    const total = withBaseline.reduce((sum, each) => sum + Math.max(0, each.noConsole?.baseline ?? 0), 0);
    const counted = consoles.filter((each) => each.console !== null);
    const calls = counted.reduce((sum, each) => sum + (each.console?.count ?? 0), 0);
    out.push(
      `### The rule no-console: ${String(calls)} console calls in the sources of ${String(counted.length)} repositories, ${String(total)} in the baselines of ${String(withBaseline.length)} repositories`,
      "",
      "| Repository | Calls | Change | Baseline | Fails from | Off |",
      "| --- | --- | --- | --- | --- | --- |",
    );
    for (const each of consoles) {
      const nc = each.noConsole;
      const count = each.console;
      const change = count === null ? "" : count.previous === null ? "first count" : signed(count.count - count.previous);
      out.push(
        `| ${cell(each.repo)} | ${count === null ? "no count" : String(count.count)} | ${change} | ${String(nc?.baseline ?? "none")} | ${cell(nc?.failFrom ?? "the default day")} | ${cell(nc?.off ?? "")} |`,
      );
    }
    out.push("");
  }
  for (const each of inScope) {
    const rise = consoleRise(each);
    if (rise !== null) out.push(`- The console calls rose: ${cell(rise)}`);
  }
  const faulty = inScope.filter((each) => each.faults.length > 0);
  for (const each of faulty) out.push(`- ${cell(each.repo)}: a workflow file does not parse: ${cell(each.faults.join("; "))}`);
  for (const repo of notRead) out.push(`- No read: ${cell(repo)}`);
  return out;
}

/** This function gives the GitHub annotation of a gap: an error from the day `failsFrom`, a warning before it or with an exception. */
export function annotation(result: RepoResult, failsFrom: string, today: string): string {
  const text = GAP_TEXT[result.verdict] ?? result.verdict;
  if (result.exception !== null) return `::notice title=Conventions check%3A ${result.repo}::${result.repo} ${text}. Exception until ${result.exception.until}: ${result.exception.reason}`;
  const level = failsOn(failsFrom, today) ? "error" : "warning";
  const after = level === "warning" ? ` From ${failsFrom}, the gap fails the audit.` : "";
  return `::${level} title=Conventions check%3A ${result.repo}::${result.repo} ${text}, so the rules of conventions do not hold it.${after}`;
}

/**
 * This function gives the GitHub annotation of a rise of the console calls, or null: an error from the day
 * `consoleFailsFrom`, a warning before it or with no day.
 */
export function consoleAnnotation(result: RepoResult, consoleFailsFrom: string | undefined, today: string): string | null {
  const rise = consoleRise(result);
  if (rise === null) return null;
  const level = consoleFailsFrom !== undefined && failsOn(consoleFailsFrom, today) ? "error" : "warning";
  const after = level === "warning" && consoleFailsFrom !== undefined ? ` From ${consoleFailsFrom}, a rise fails the audit.` : "";
  return `::${level} title=Console calls%3A ${result.repo}::${rise}${after}`;
}

/**
 * This function gives the exit code of a strict audit: a no-read fails it, a gap with no exception fails it from
 * `failsFrom`, and a rise of the console calls fails it from `consoleFailsFrom`. With no `consoleFailsFrom`, a rise
 * gives only a warning.
 */
export function exitCode(results: readonly RepoResult[], notRead: readonly string[], strict: boolean, failsFrom: string, today: string, consoleFailsFrom?: string): number {
  if (!strict) return 0;
  if (notRead.length > 0) return 1;
  if (results.some(failing) && failsOn(failsFrom, today)) return 1;
  return consoleFailsFrom !== undefined && failsOn(consoleFailsFrom, today) && results.some((each) => consoleRise(each) !== null) ? 1 : 0;
}
