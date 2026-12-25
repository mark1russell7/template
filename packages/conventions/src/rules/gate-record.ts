/**
 * The rule `gate-record`: each speed gate keeps its run as data. A gate that prints only its line (`writeGateLine`) keeps
 * its value in the log of one job. Then no reader sees how near a gate is to its limit.
 *
 * The rule reads each source file that writes a gate line or a gate record of `@mark1russell7/rigor-bench`. It finds
 * three faults:
 *
 * - The file writes the line and no record (`writeGateRecord`). A call of a function of an imported file of the same
 *   repository, whose text has the call of `writeGateRecord`, is a record too.
 * - A workflow job runs the file, and no job that runs it has the shared action `gate-record` around the run. The action
 *   sets the folder of the records before the run. With no folder, `writeGateRecord` writes nothing.
 * - The step of the mode `upload` has no condition that is true after a failure, so a gate that blocks keeps no record.
 *
 * A job runs a file when a word of a `run` step is its path from the folder of the step. After a `cd` in the script, the
 * end of the path is sufficient. The rule reads no workflow for a file that no job names, because a different file
 * starts it.
 */
import { readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { byCode } from "../workspace.ts";
import { cleanPath, type Break, type Rule } from "../rule.ts";
import { WORKFLOW, parseWorkflow, type ParsedJob, type ParsedStep, type ParsedWorkflow } from "../workflow.ts";
import { resolveImport } from "./job-install.ts";

const SOURCE = /\.[cm]?[jt]s$/;
const TEST = /\.(?:test|spec|e2e)\.[cm]?[jt]s$|(?:^|\/)(?:fixtures?|__tests__)\//;
/** An import of the home of the gates. The home itself imports its own files, so the rule does not read it. */
const HOME_IMPORT = /(?:\bfrom|\bimport\s*\()\s*["']@mark1russell7\/rigor-bench["']/;
const COMMENT = /^\s*(?:\/\/|\/\*|\*)/;
const LINE_CALL = /\bwriteGateLine\s*\(/;
const RECORD_CALL = /\bwriteGateRecord\s*\(/;
const RECORD_ACTION = /(?:^|\/)actions\/gate-record$/;
/** A condition of a step that is true after a failure. */
const AFTER_FAILURE = /!\s*cancelled\(\)|always\(\)/;

/** The calls of a gate program: the line (from 1) of the first call of each kind, or undefined. */
export interface GateCalls {
  readonly line: number | undefined;
  readonly record: number | undefined;
}

/** This function gives the calls of a source file that writes a gate line or a gate record, or undefined for each other file. */
export function gateCalls(text: string): GateCalls | undefined {
  if (!HOME_IMPORT.test(text)) return undefined;
  const lines = text.split(/\r?\n/);
  const first = (call: RegExp): number | undefined => {
    const index = lines.findIndex((each) => !COMMENT.test(each) && call.test(each));
    return index < 0 ? undefined : index + 1;
  };
  const calls = { line: first(LINE_CALL), record: first(RECORD_CALL) };
  return calls.line === undefined && calls.record === undefined ? undefined : calls;
}

/** The start of a function or a constant at the top level of a file. The group gives its name. */
const TOP_LEVEL = /^(?:export\s+)?(?:async\s+)?(?:function\*?|const|let|class)\s+([A-Za-z_$][\w$]*)/;

/** This function gives the names of the functions and the constants of a file whose text has a call of `writeGateRecord`. */
export function recordWriters(text: string): string[] {
  if (gateCalls(text)?.record === undefined) return [];
  const names = new Set<string>();
  let name: string | undefined;
  for (const line of text.split(/\r?\n/)) {
    name = TOP_LEVEL.exec(line)?.[1] ?? name;
    if (name !== undefined && !COMMENT.test(line) && RECORD_CALL.test(line)) names.add(name);
  }
  return [...names];
}

/** A named import of a file of the same repository. The groups give the names and the path. */
const LOCAL_IMPORT = /\bimport\s*\{([^}]*)\}\s*from\s*["'](\.{1,2}\/[^"']+)["']/g;

/**
 * This function gives the line (from 1) of the first call of an imported function that writes the record, or undefined.
 * The set `files` has the paths of the repository, and the function `read` gives the text of one of them.
 */
export function recordThroughImport(file: string, text: string, files: ReadonlySet<string>, read: (file: string) => string): number | undefined {
  const lines = text.split(/\r?\n/);
  for (const [, names = "", path = ""] of text.matchAll(LOCAL_IMPORT)) {
    const target = resolveImport(file, path, files);
    const writers = target === undefined ? [] : recordWriters(read(target));
    for (const entry of names.split(",")) {
      const [name = "", local = name] = entry.trim().split(/\s+as\s+/);
      if (!writers.includes(name)) continue;
      const index = lines.findIndex((line) => !COMMENT.test(line) && line.replaceAll(/[^\w$(]+/g, " ").split(" ").some((word) => word.split("(").slice(0, -1).includes(local)));
      if (index >= 0) return index + 1;
    }
  }
  return undefined;
}

/** A script that changes its folder. The rule then does not know the folder of each word. */
const MOVES = /(?:^|\s)(?:cd|-C|--dir|--prefix|--filter)[\s=]/;

/**
 * This function tells if a step runs a file. One of the words of its script is then the path of the file from the folder
 * of the step. The end of the path is sufficient when the folder comes from an expression or the script changes it.
 */
export function runsFile(step: Pick<ParsedStep, "run" | "directory">, file: string, defaultDirectory = ""): boolean {
  const folder = step.directory === "" ? defaultDirectory : step.directory;
  const unknown = folder.includes("${{") || MOVES.test(step.run);
  return step.run.split(/[\s"'`;&|()=]+/).some((word) => {
    const path = cleanPath(word);
    if (!SOURCE.test(path)) return false;
    return posix.join(folder, path) === file || (unknown && path.includes("/") && file.endsWith(`/${path}`));
  });
}

/** The state of the records of a job: kept, no start before the run, no upload after it, or an upload that a failure skips. */
export type RecordSteps = "kept" | "no-start" | "no-upload" | "upload-skipped";

/** This function gives the state of the records of a job that runs a gate file. */
export function recordSteps(job: ParsedJob, file: string): RecordSteps {
  const at = job.steps.findIndex((step) => runsFile(step, file, job.defaultDirectory));
  const isMode = (index: number, mode: string): boolean => {
    const step = job.steps[index];
    return step !== undefined && RECORD_ACTION.test(step.uses) && step.with["mode"] === mode;
  };
  const indexes = job.steps.map((_, index) => index);
  if (!indexes.some((index) => index < at && isMode(index, "start"))) return "no-start";
  const uploads = indexes.filter((index) => index > at && isMode(index, "upload"));
  if (uploads.length === 0) return "no-upload";
  return uploads.some((index) => AFTER_FAILURE.test(job.steps[index]?.if ?? "")) ? "kept" : "upload-skipped";
}

const FAULTS: Readonly<Record<Exclude<RecordSteps, "kept">, string>> = {
  "no-start": "has no step gate-record with mode start before the run, so writeGateRecord has no folder and writes nothing",
  "no-upload": "has no step gate-record with mode upload after the run, so the record goes away with the runner",
  "upload-skipped": 'has a step gate-record with mode upload and no "if: always()", so a gate that blocks keeps no record',
};

/** This function gives the breaks of one gate file: its calls, and the jobs that run it. */
export function gateBreaks(file: string, calls: GateCalls, workflows: readonly { readonly path: string; readonly workflow: ParsedWorkflow }[]): Break[] {
  // The job of a program with no record has nothing to keep. Thus an exception for a program that is no gate names one file
  if (calls.record === undefined) return [{ file, line: calls.line ?? 1, message: `${file} writes a gate line and no gate record. Its value and its limit stay in the log of one job.` }];
  const jobs = workflows.flatMap(({ path, workflow }) => workflow.jobs.filter((job) => job.steps.some((step) => runsFile(step, file, job.defaultDirectory))).map((job) => ({ path, job, state: recordSteps(job, file) })));
  // A bench can run its file in a job that only measures, and in the job of the verdict. One job that keeps the record is sufficient
  if (jobs.some(({ state }) => state === "kept")) return [];
  // The last job is the job of the verdict, or the job nearest to correct
  const nearest = jobs.findLast(({ state }) => state !== "no-start") ?? jobs.at(-1);
  if (nearest === undefined || nearest.state === "kept") return [];
  return [{ file: nearest.path, line: nearest.job.line, message: `${nearest.path}: the job ${nearest.job.id} runs the gate ${file} and ${FAULTS[nearest.state]}.` }];
}

export const gateRecordRule: Rule = {
  id: "gate-record",
  title: "A speed gate writes a gate record with its line, and its workflow job keeps the record with the action `gate-record`.",
  reason:
    "A gate line stays in the log of one job. A record keeps the outcome, the value and the limit of each case as data, so a reader sees a gate that comes near its limit before it blocks. On 2026-12-24, 48 programs of 15 public repositories wrote a gate line, and only one repository kept its records.",
  fix: 'Call writeGateRecord(gateRecord({ gate, at, cases })) of @mark1russell7/rigor-bench 0.3.34 or later next to the line, also for a pass. Put the action gate-record with "mode: start" before the run, and with "mode: upload" and "if: always()" after it (CI.md, "The records of a gate run"). A line that is no gate, for example of a failed download, goes into "ignore" with its reason.',
  sources: [
    { repo: "coeval", rule: "gate-record", doc: ".github/workflows/bench.yml (2026-12-24): the two gate jobs keep their records with the action gate-record" },
    { repo: "collections", rule: "gate-record", doc: "packages/collections/bench/report.ts (2026-12-24): the gate writes only its line, so its margin is only in the log" },
    { repo: "algebra", rule: "gate-record", doc: ".github/workflows/bench-integer.yml (2026-12-24): the program writes a record, but the job gives no folder, so nothing is kept" },
  ],
  options: {},
  failsFrom: "2027-01-22",
  check(context) {
    const files = context.gitFiles();
    if (files === undefined) return { skipped: "the root is not in a git repository" };
    const read = (file: string): string => {
      try {
        return readFileSync(join(context.root, file), "utf8");
      } catch {
        return "";
      }
    };
    const paths = new Set(files);
    const gates = files.filter((path) => SOURCE.test(path) && !TEST.test(path)).sort(byCode).flatMap((file) => {
      const text = read(file);
      const calls = gateCalls(text);
      return calls === undefined ? [] : [{ file, calls: calls.record === undefined ? { ...calls, record: recordThroughImport(file, text, paths, read) } : calls }];
    });
    if (gates.length === 0) return [];
    const workflows = files.filter((path) => WORKFLOW.test(path)).sort(byCode).map((path) => ({ path, workflow: parseWorkflow(path, read(path)) }));
    return gates.flatMap(({ file, calls }) => gateBreaks(file, calls, workflows));
  },
};
