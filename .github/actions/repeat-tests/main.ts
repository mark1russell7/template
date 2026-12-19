// The script of the action repeat-tests. It starts each test file that a pull request adds or changes COUNT times, each
// time in a new process, and exits with 1 when one of the runs fails. One green run tells little about a new test that
// depends on time or on the compiler of the JavaScript engine.
//
// COUNT      the number of runs of each file. 0 starts no run.
// MINUTES    the time limit of all the runs.
// DEADLINE   the deadline in epoch seconds, or "" for no deadline. The earlier of the two limits applies.
// BASE       the base commit of the change, or "" for the first parent of HEAD (the merge commit of a pull request).
// SCRIPTS    the scripts of the root package.json that the CI starts. RECURSIVE has the scripts of each package.
//
// The current folder is the folder of the root package.json. At a limit, the script gives a warning and not a failure: the
// script test of the CI ran each file one time already. A run that hangs is a failure, because the runs before it ended.
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { millisecondsLeft, runBeforeDeadline, STOPPED } from "../coverage/deadline.ts";
import { annotationData, annotationProperty } from "../security-scan/new-alerts.ts";
import { changedTests, planRuns, type Group, type Scripts } from "./commands.ts";

/** The result of one test file over its runs. */
export interface FileResult {
  readonly file: string;
  /** The number of runs that started this file and ended. */
  runs: number;
  failures: number;
  /** The names of the tests that failed, each with its number of failures. */
  readonly failed: Map<string, number>;
}

/** One test file of the JSON report of Vitest. */
interface ReportFile {
  readonly name: string;
  readonly status: string;
  readonly assertionResults?: readonly { readonly fullName: string; readonly status: string }[];
}

const TITLE = "Repeat runs";
/** The settings of the runs. */
export interface Options {
  readonly count: number;
  readonly minutes: number;
  readonly deadline: string;
  readonly base: string;
  readonly scripts: readonly string[];
  readonly recursive: readonly string[];
}

const words = (text: string | undefined): string[] => (text ?? "").split(/\s+/u).filter((word) => word !== "");

/** This function reads the settings from the variables of the step. A number that is not valid is an error. */
export function optionsOf(env: NodeJS.ProcessEnv): Options {
  const count = Number(env["COUNT"] || "5");
  const minutes = Number(env["MINUTES"] || "5");
  if (!Number.isInteger(count) || count < 0) throw new Error(`The count "${env["COUNT"] ?? ""}" is not a whole number, 0 or more.`);
  if (!(Number.isFinite(minutes) && minutes > 0)) throw new Error(`The limit "${env["MINUTES"] ?? ""}" is not a number of minutes above 0.`);
  return { count, minutes, deadline: env["DEADLINE"] ?? "", base: env["BASE"] || "HEAD^1", scripts: words(env["SCRIPTS"]), recursive: words(env["RECURSIVE"]) };
}

function say(line: string): void {
  process.stdout.write(`${line}\n`);
}

function annotate(level: "error" | "warning" | "notice", text: string, file?: string): void {
  say(`::${level} ${file === undefined ? "" : `file=${annotationProperty(file)},`}title=${TITLE}::${annotationData(text)}`);
}

function scriptsOf(dir: string): Scripts | undefined {
  const file = resolve(dir, "package.json");
  return existsSync(file) ? ((JSON.parse(readFileSync(file, "utf8")) as { scripts?: Scripts }).scripts ?? {}) : undefined;
}

function git(...args: readonly string[]): string {
  const result = spawnSync("git", args, { encoding: "utf8", maxBuffer: 1 << 28 });
  if (result.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${(result.stderr ?? String(result.error)).trim()}`);
  return result.stdout;
}

/** The files of the JSON report of Vitest, or `undefined` when Vitest wrote no report. */
function reportOf(file: string): readonly ReportFile[] | undefined {
  if (!existsSync(file)) return undefined;
  const text = readFileSync(file, "utf8");
  rmSync(file);
  try {
    return (JSON.parse(text) as { testResults: readonly ReportFile[] }).testResults;
  } catch {
    return undefined;
  }
}

/** One start of a runner: a folder, a command and the files of the folder that it runs. */
interface Start {
  readonly group: Group;
  readonly files: readonly string[];
}

// Vitest takes all the files of a group in one start, and its report tells the files apart. node --test has one start for
// each file, so the exit code gives the result of the file.
const startsOf = (group: Group): Start[] => (group.command.runner === "vitest" ? [{ group, files: group.files }] : group.files.map((file) => ({ group, files: [file] })));

function argvOf({ group, files }: Start, report: string): string[] {
  const { argv, env, runner } = group.command;
  const front = env.length === 0 ? [] : ["env", ...env];
  if (runner === "node") return [...front, "pnpm", "exec", ...argv, ...files];
  const paths = files.map((file) => resolve(file));
  return [...front, "pnpm", "exec", ...argv, "--passWithNoTests", "--coverage.enabled=false", "--reporter=default", "--reporter=json", `--outputFile.json=${report}`, ...paths];
}

/** The name of a failure of a file with no failed test, for example a fault of an import. */
const WHOLE_FILE = "(the file)";

/** This function adds one run of a start to the results of its files. It gives false when the failure has no file. */
function record(start: Start, code: number, report: readonly ReportFile[] | undefined, results: ReadonlyMap<string, FileResult>, root: string): boolean {
  const { group, files } = start;
  const resultOf = (file: string): FileResult | undefined => results.get(group.dir === "." ? file : `${group.dir}/${file}`);
  const fail = (result: FileResult, names: readonly string[]): void => {
    result.failures += 1;
    for (const name of names) result.failed.set(name, (result.failed.get(name) ?? 0) + 1);
  };
  if (group.command.runner === "node" || (report === undefined && code !== 0)) {
    for (const file of files) {
      const result = resultOf(file);
      if (result === undefined) continue;
      result.runs += 1;
      if (code !== 0) fail(result, [WHOLE_FILE]);
    }
    return true;
  }
  // A file can be in more than one project of Vitest, so the report can have it more than one time
  const byFile = Map.groupBy(report ?? [], (one) => relative(root, realpathSync(one.name)).replaceAll("\\", "/"));
  let blamed = code === 0;
  for (const [file, parts] of byFile) {
    const result = results.get(file);
    if (result === undefined) continue;
    result.runs += 1;
    const broken = parts.filter((part) => part.status === "failed");
    if (broken.length === 0) continue;
    blamed = true;
    const names = broken.flatMap((part) => (part.assertionResults ?? []).filter((test) => test.status === "failed").map((test) => test.fullName));
    fail(result, names.length === 0 ? [WHOLE_FILE] : [...new Set(names)]);
  }
  return blamed;
}

const cell = (text: string): string => text.replace(/[\\|`]/gu, "\\$&").replace(/\s+/gu, " ");

/** This function gives the Markdown of the summary: one row for each test file. */
export function summaryOf(results: readonly FileResult[], count: number, node: string): string {
  const rows = results.map(({ file, runs, failures, failed }) => {
    const names = [...failed].map(([name, times]) => `${cell(name)} (${String(times)})`).join(", ");
    const result = runs === 0 ? "no run" : failures > 0 ? `failed ${String(failures)} of ${String(runs)}: ${names}` : "passed";
    return `| ${cell(file)} | ${String(runs)} of ${String(count)} | ${result} |`;
  });
  return [`### Repeat runs of the changed tests (Node.js ${node})`, "", "| Test file | Runs | Result |", "|---|---:|---|", ...rows, ""].join("\n");
}

/** This function runs the changed test files of the current folder and gives the exit code of the step. */
export async function repeatTests(options: Options, summary: string | undefined): Promise<number> {
  if (options.count === 0) {
    say("The number of repeat runs is 0. The step starts no test.");
    return 0;
  }
  // Three dots: from the merge base, so a newer commit of the base branch is not a change of a dispatched run
  const files = changedTests(git("diff", "--name-status", "-z", "-M", "--relative", `${options.base}...HEAD`));
  if (files.length === 0) {
    say("The change adds or changes no test file.");
    return 0;
  }
  const { groups } = planRuns(files, scriptsOf, options.scripts, options.recursive);
  const results = new Map(files.map((file): [string, FileResult] => [file, { file, runs: 0, failures: 0, failed: new Map() }]));
  const starts = groups.flatMap(startsOf);
  const root = realpathSync(process.cwd());
  const temp = mkdtempSync(join(tmpdir(), "repeat-tests-"));
  const report = join(temp, "report.json");
  const limit = Date.now() + Math.min(options.minutes * 60_000, millisecondsLeft(options.deadline, Date.now()) ?? Infinity);
  let rounds = 0;
  let slowest = 0;
  let unknown = 0;
  let hung = false;
  let stopped = false;
  try {
    while (starts.length > 0 && rounds < options.count && !stopped) {
      // A new round starts only when two times the slowest round fit. Thus a later round at the limit is a round that hangs.
      if (limit - Date.now() <= 2 * slowest) break;
      const from = Date.now();
      say(`::group::Repeat runs: round ${String(rounds + 1)} of ${String(options.count)}`);
      for (const start of starts) {
        const left = limit - Date.now();
        process.chdir(resolve(root, start.group.dir));
        const code = left <= 0 ? STOPPED : await runBeforeDeadline(argvOf(start, report), { durationMs: left, level: "warning", label: "the repeat runs" });
        // A timer can end some milliseconds early. A command that gives 124 far before the limit is a failed run.
        if (code === STOPPED && limit - Date.now() <= 1000) {
          stopped = true;
          hung = rounds > 0;
          break;
        }
        if (!record(start, code, start.group.command.runner === "vitest" ? reportOf(report) : undefined, results, root)) unknown += 1;
      }
      say("::endgroup::");
      if (stopped) break;
      rounds += 1;
      slowest = Math.max(slowest, Date.now() - from);
    }
  } finally {
    process.chdir(root);
    rmSync(temp, { recursive: true, force: true });
  }

  const all = [...results.values()];
  if (summary !== undefined && summary !== "") appendFileSync(summary, `${summaryOf(all, options.count, process.version)}\n`);
  const prefix = git("rev-parse", "--show-prefix").trim();
  for (const { file, runs, failures, failed } of all) {
    if (failures > 0) annotate("error", `${file} failed ${String(failures)} of ${String(runs)} runs on Node.js ${process.version}: ${[...failed.keys()].join(", ")}. Find the cause: the test can fail on main with no change.`, `${prefix}${file}`);
    else if (runs === 0 && !stopped) annotate("notice", `No script of the CI runs ${file}, so it has no repeat run.`, `${prefix}${file}`);
  }
  if (unknown > 0) annotate("error", `${String(unknown)} runs failed with no failed test file in the report, for example for an error outside a test. The log of the runs has the cause.`);
  if (hung) annotate("error", `Round ${String(rounds + 1)} did not end in two times the time of the slowest round before it, so the step stopped it.`);
  else if (starts.length > 0 && rounds < options.count) annotate("warning", `The step ended ${String(rounds)} of ${String(options.count)} rounds before its time limit. The tests of the change have no more repeat runs.`);
  return unknown > 0 || hung || all.some(({ failures }) => failures > 0) ? 1 : 0;
}

if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const options = optionsOf(process.env);
  // The tests start with the variables that the script test has, not with the settings of this step
  for (const name of ["COUNT", "MINUTES", "DEADLINE", "BASE", "SCRIPTS", "RECURSIVE", "SCRIPT"]) delete process.env[name];
  process.exitCode = await repeatTests(options, process.env["GITHUB_STEP_SUMMARY"]);
}
