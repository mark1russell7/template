/**
 * The source gates as one procedure of `@procedures/client`: `conventions.sourceGates.check`. The gates are the functions of
 * `source-scan.ts`. The lists of a repository are data here, so a caller in another process or language can start the gates.
 *
 * The procedure reads each file one time, and all gates share the texts. The read is a span in the trace of the caller. The git commands
 * stop the thread, so a server hosts this procedure in a worker or in a process of its own.
 */
import { createRegistry, defineModule, defineProcedure, type Procedure, type ProcedureModule, type ProcedureRegistry } from "@procedures/client";
import { z } from "zod";
import { matchesAny, runGit } from "./rule.ts";
import {
  browserReadProblems,
  heldTimerProblems,
  programStartProblems,
  readSources,
  readSourcesAt,
  SCRIPT_FILE,
  wholeReadFaults,
  wholeReads,
  type RefusedArguments,
  type SourceText,
  type WholeReadEntry,
} from "./source-scan.ts";
import { globToRegExp } from "./workspace.ts";

/** The input of the check. A gate with no key does not start. */
export interface SourceGatesInput {
  /** The folder of the repository, or a folder in it. Each path of the input and of the output is from this folder. */
  readonly root: string;
  /** The commit whose files the gates read. With no commit, the gates read the work tree. */
  readonly ref?: string | undefined;
  /** The globs of the files that no gate reads. */
  readonly ignore?: readonly string[] | undefined;
  readonly programStarts?: {
      /** The text that names the home of the program starts and its functions. */
      readonly use: string;
      /** The files that can start a program, each with its reason. */
      readonly allowed?: Readonly<Record<string, string>> | undefined;
      readonly refused?: readonly RefusedArguments[] | undefined;
    } | undefined;
  readonly browserReads?: {
      /** The globs of the specifiers that open a page, for example `./*-fixture.ts`. */
      readonly helpers?: readonly string[] | undefined;
      /** The time limit of a poll, as the text of the code. */
      readonly timeout?: string | undefined;
      /** The code that gives the browser of the computer. With it, a fixed browser is a problem. */
      readonly channel?: string | undefined;
    } | undefined;
  readonly heldTimers?: {
      /** The files that can hold a timer, each with the owner that cancels it. */
      readonly kept?: Readonly<Record<string, string>> | undefined;
    } | undefined;
  readonly wholeReads?: { readonly ledger: readonly WholeReadEntry[] } | undefined;
}

/** The name of a gate: its key in the input. */
export type SourceGate = "programStarts" | "browserReads" | "heldTimers" | "wholeReads";

/** The output of the check. */
export interface SourceGatesOutput {
  /** The count of the files that the gates read. A check that reads no file throws. */
  readonly files: number;
  /** The result of each gate that started. A gate with no problem is a pass. */
  readonly gates: readonly { readonly gate: SourceGate; readonly problems: readonly string[] }[];
}

const reasons = z.record(z.string(), z.string().min(1));

const input: z.ZodType<SourceGatesInput> = z
  .object({
    root: z.string().min(1).describe("The folder of the repository, or a folder in it. Git keeps its files. Each path of the input and of the output is from this folder."),
    ref: z.string().min(1).optional().describe("The commit whose files the gates read. With no commit, the gates read the work tree."),
    ignore: z.array(z.string().min(1)).optional().describe("The globs of the files that no gate reads."),
    programStarts: z
      .object({
        use: z.string().min(1).describe("The text that names the home of the program starts and its functions."),
        allowed: reasons.optional().describe("The files that can start a program, each with its reason."),
        refused: z
          .array(z.object({ first: z.string().min(1), second: z.string().min(1), through: z.string().min(1).optional(), why: z.string().min(1) }))
          .optional()
          .describe("The pairs of arguments that no program takes. The name `through` is the one program that takes them safely."),
      })
      .optional()
      .describe("The gate that finds each use of node:child_process out of its home."),
    browserReads: z
      .object({
        helpers: z.array(z.string().min(1)).optional().describe("The globs of the specifiers that open a page, for example ./*-fixture.ts."),
        timeout: z.string().min(1).optional().describe("The time limit of a poll, as the text of the code."),
        channel: z.string().min(1).optional().describe("The code that gives the browser of the computer. With it, a fixed browser is a problem."),
      })
      .optional()
      .describe("The gate that finds a browser test that reads the page one time after an action."),
    heldTimers: z
      .object({ kept: reasons.optional().describe("The files that can hold a timer, each with the owner that cancels it.") })
      .optional()
      .describe("The gate that finds a timer on a clock that keeps a process alive."),
    wholeReads: z
      .object({
        ledger: z.array(
          z.object({
            file: z.string().min(1),
            kind: z.enum(["stdin-whole", "max-buffer", "stream-join"]),
            count: z.number().int().positive(),
            class: z.enum(["bounded", "chunked", "limit-param", "loud-limit", "open"]),
            why: z.string(),
            rung: z.string().optional(),
            test: z.string().optional(),
          }),
        ),
      })
      .optional()
      .describe("The gate that compares each read of a whole output with a ledger."),
  })
  .refine((value) => [value.programStarts, value.browserReads, value.heldTimers, value.wholeReads].some((gate) => gate !== undefined), "Give at least one gate: programStarts, browserReads, heldTimers or wholeReads.");

const output: z.ZodType<SourceGatesOutput> = z.object({
  files: z.number().int().positive().describe("The count of the files that the gates read. A check that reads no file is an error."),
  gates: z
    .array(z.object({ gate: z.enum(["programStarts", "browserReads", "heldTimers", "wholeReads"]), problems: z.array(z.string()) }))
    .describe("The result of each gate that started. A gate with no problem is a pass."),
});

/** This function gives the pattern of a glob of specifiers. A glob of a path drops its first `./`, but a specifier needs it: `./a.ts` is a file and `a.ts` is a package. */
function specifierPattern(glob: string): RegExp {
  const { source } = globToRegExp(glob);
  return glob.startsWith("./") ? new RegExp(`^\\./${source.slice(1)}`) : new RegExp(source);
}

/** This function reads the files of a commit below `root`, with paths from `root` as in the work tree. Git lists a commit from the top of the repository. */
function sourcesAt(root: string, ref: string, pick: (path: string) => boolean): SourceText[] {
  const folder = runGit(root, ["rev-parse", "--show-prefix"])?.trim();
  if (folder === undefined) throw new Error(`git gave no place of ${root} in its repository`);
  return readSourcesAt(root, ref, (path) => path.startsWith(folder) && pick(path.slice(folder.length))).map(({ path, text }) => ({ path: path.slice(folder.length), text }));
}

/** This function reads the source files of the input. It throws when git gives no list, no text or no file, because no read is no pass. */
function sourcesOf({ root, ref, ignore = [] }: SourceGatesInput): SourceText[] {
  const pick = (path: string): boolean => SCRIPT_FILE.test(path) && !matchesAny(path, ignore);
  const sources = ref === undefined ? readSources(root, pick) : sourcesAt(root, ref, pick);
  if (sources.length === 0) throw new Error(`The gates read no source file of ${root}${ref === undefined ? "" : ` at ${ref}`}. No read is no pass. Correct the root or the globs of ignore.`);
  return sources;
}

/** This function starts the gates of the input on texts. */
function problemsOf(sources: readonly SourceText[], { programStarts, browserReads, heldTimers, wholeReads: whole }: SourceGatesInput): SourceGatesOutput {
  const gates: { gate: SourceGate; problems: string[] }[] = [];
  if (programStarts !== undefined) {
    const { use, allowed = {}, refused } = programStarts;
    gates.push({ gate: "programStarts", problems: programStartProblems(sources, { use, allowed: new Map(Object.entries(allowed)), refused }) });
  }
  if (browserReads !== undefined) {
    const { helpers = [], timeout, channel } = browserReads;
    const options = { helperPatterns: helpers.map(specifierPattern), ...(timeout === undefined ? {} : { timeout }), ...(channel === undefined ? {} : { channel }) };
    gates.push({ gate: "browserReads", problems: browserReadProblems(sources, options) });
  }
  if (heldTimers !== undefined) gates.push({ gate: "heldTimers", problems: heldTimerProblems(sources, new Map(Object.entries(heldTimers.kept ?? {}))) });
  if (whole !== undefined) gates.push({ gate: "wholeReads", problems: wholeReadFaults(sources.flatMap(({ path, text }) => wholeReads(path, text)), whole.ledger) });
  return { files: sources.length, gates };
}

/** This function starts the gates of the input on the source files of a repository. It throws when it reads no file, because no read is no pass. */
export function checkSourceGates(value: SourceGatesInput): SourceGatesOutput {
  return problemsOf(sourcesOf(value), value);
}

/** The scope of the span of the read. */
const SCOPE = "@mark1russell7/conventions/source-gates";

/** This function does the check. The read of the files has a span, so a trace tells the time of git from the time of the gates. */
async function tracedCheck(value: SourceGatesInput): Promise<SourceGatesOutput> {
  const { SpanKind, SpanStatusCode, trace } = await import("@opentelemetry/api");
  const sources = trace.getTracer(SCOPE).startActiveSpan("git", { kind: SpanKind.CLIENT, attributes: { "process.executable.name": "git" } }, (span) => {
    try {
      const read = sourcesOf(value);
      span.setAttribute("conventions.source_gates.files", read.length);
      return read;
    } catch (error) {
      span.setAttribute("error.type", error instanceof Error ? error.name : "_OTHER");
      span.setStatus({ code: SpanStatusCode.ERROR });
      throw error;
    } finally {
      span.end();
    }
  });
  return problemsOf(sources, value);
}

/** The procedure `conventions.sourceGates.check`: the source gates on one repository, with its lists as data. */
export const sourceGatesCheck: Procedure<SourceGatesInput, SourceGatesOutput> = defineProcedure({
  path: ["conventions", "sourceGates", "check"],
  input,
  output,
  metadata: {
    title: "Check the source files with the source gates",
    description: "This procedure finds program starts out of their home, browser tests that do not wait, timers that keep a process alive, and reads of a whole output with no entry in a ledger. The lists of the repository are in the input.",
    tags: ["conventions", "read"],
    effects: { reads: ["fs", "git"], writes: [], idempotent: true },
    fsRoot: { paths: ["root"] },
  },
  handler: tracedCheck,
});

/** The module of the procedure of the source gates. */
export const sourceGatesModule: ProcedureModule = defineModule(SCOPE, [sourceGatesCheck]);

/** This function gives a new registry with the procedure of the source gates. */
export function sourceGatesRegistry(): ProcedureRegistry {
  return createRegistry(sourceGatesModule);
}
