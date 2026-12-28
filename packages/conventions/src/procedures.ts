/**
 * The entry of the subpath `@mark1russell7/conventions/procedures`: operations of the conventions as procedures of
 * `@procedures/client`. A caller starts them in its process, over HTTP or WebSocket, on a command line or over MCP. The
 * client of the procedures makes a span and the metrics of each call, in the context of the caller.
 *
 * The packages `@procedures/client` and `zod` are optional peers. The check and its command do not load them.
 */
import { createRegistry, defineModule, defineProcedure, type Procedure, type ProcedureModule, type ProcedureRegistry } from "@procedures/client";
import { z } from "zod";
import { mergeProblems, mergeViews, type MergeCase, type MergeResult, type Tree, type ViewRenderers } from "./generated-merge.ts";
import { generatedFiles } from "./rules/generated-files.ts";
import { runChecks } from "./run.ts";

/** The input of the check. */
export interface GeneratedFilesInput {
  /** The folder of the repository. */
  readonly root: string;
  /** The day of the check, as YYYY-MM-DD. The default is the day of the host. */
  readonly today?: string | undefined;
}

/** The output of the check. */
export interface GeneratedFilesOutput {
  /** The result of the rule: `pass`, `warn`, `break`, `skipped`, `off` or `error`. */
  readonly status: string;
  /** The reason of a skipped rule or of an error. */
  readonly note?: string | undefined;
  /** The day from which a break is a failure. */
  readonly failsFrom?: string | undefined;
  /** One entry for each wrong entry of the registry, and for each generated file that no entry names. */
  readonly breaks: readonly { readonly file: string; readonly line?: number | undefined; readonly message: string }[];
}

const checkInput: z.ZodType<GeneratedFilesInput> = z.object({
  root: z.string().min(1).describe("The folder of the repository. It has a package.json, and git keeps its files."),
  today: z.iso.date().optional().describe("The day of the check, as YYYY-MM-DD. A break is a warning before the day on which the rule fails. The default is the day of the host."),
});

const checkOutput: z.ZodType<GeneratedFilesOutput> = z.object({
  status: z.string().describe("The result of the rule: `pass`, `warn`, `break`, `skipped`, `off` or `error`."),
  note: z.string().optional().describe("The reason of a skipped rule or of an error."),
  failsFrom: z.string().optional().describe("The day from which a break is a failure."),
  breaks: z
    .array(z.object({ file: z.string(), line: z.number().int().optional(), message: z.string() }))
    .describe("One entry for each wrong entry of the registry, and for each generated file that no entry names."),
});

/** This function applies the rule `generated-files` on a repository, with the configuration of its `package.json`. */
export function checkGeneratedFiles({ root, today }: GeneratedFilesInput): GeneratedFilesOutput {
  const [result] = runChecks({ root, only: [generatedFiles.id], ...(today === undefined ? {} : { today }) }).rules;
  if (result === undefined) throw new Error(`The check gave no result for the rule ${generatedFiles.id}.`);
  return {
    status: result.status,
    ...(result.note === undefined ? {} : { note: result.note }),
    ...(generatedFiles.failsFrom === undefined ? {} : { failsFrom: generatedFiles.failsFrom }),
    breaks: result.breaks.map(({ file, line, message }) => ({ file, ...(line === undefined ? {} : { line }), message })),
  };
}

/** The text of a view that git keeps, from the sources of each tree of a case. */
export interface GeneratedViewTexts {
  readonly base: string;
  readonly a: string;
  readonly b: string;
  /** The text of the view from the sources of the two branches. */
  readonly merged: string;
}

/** A base and two branches, as the text of each source by its path. */
export interface GeneratedMergeCase {
  readonly name: string;
  readonly base: Readonly<Record<string, string>>;
  readonly a: Readonly<Record<string, string>>;
  readonly b: Readonly<Record<string, string>>;
  /** The texts of each view that git keeps, by its path. */
  readonly views?: Readonly<Record<string, GeneratedViewTexts>> | undefined;
}

/** The input of the merge check. */
export interface GeneratedMergeInput {
  readonly cases: readonly GeneratedMergeCase[];
}

/** The output of the merge check. */
export interface GeneratedMergeOutput {
  readonly results: readonly MergeResult[];
  /** One text for each conflict and for each stale view. */
  readonly problems: readonly string[];
}

const files = z.record(z.string(), z.string());

const mergeInput: z.ZodType<GeneratedMergeInput> = z.object({
  cases: z
    .array(
      z.object({
        name: z.string().min(1),
        base: files.describe("The text of each source of the base, by its path."),
        a: files.describe("The sources of the first branch."),
        b: files.describe("The sources of the second branch."),
        views: z
          .record(z.string(), z.object({ base: z.string(), a: z.string(), b: z.string(), merged: z.string() }))
          .optional()
          .describe("The text of each view that git keeps, by its path: from the sources of the base, of each branch and of the merge."),
      }),
    )
    .min(1),
});

const mergeOutput: z.ZodType<GeneratedMergeOutput> = z.object({
  results: z.array(
    z.object({
      name: z.string(),
      conflicts: z.array(z.string()).describe("The paths with a conflict."),
      stale: z.array(z.string()).describe("The views of a clean merge that are not the views of the merged sources."),
    }),
  ),
  problems: z.array(z.string()).describe("One text for each conflict and for each stale view."),
});

/** The path of the source that holds the number of a case. */
const CASE_FILE = ".generated-merge-case";

/** This function gives a text that is the same for two trees with the same files. */
const keyOf = (tree: Tree): string => JSON.stringify([...tree].sort(([x], [y]) => (x < y ? -1 : 1)));

/**
 * This function does the merge check on data. `mergeViews` takes a function that renders a view, and a call has only
 * data. So the caller gives the text of each view for each tree, and the renderer of this function looks the text up.
 */
export function checkGeneratedMerge(input: GeneratedMergeInput): GeneratedMergeOutput {
  // Each tree has a source with the number of its case, so one fixture repository serves all the cases
  const treeOf = (sources: Readonly<Record<string, string>>, index: number): Tree => new Map([...Object.entries(sources), [CASE_FILE, String(index)]]);
  const cases = input.cases.map(({ name, base, a, b }, index): MergeCase => ({ name, base: treeOf(base, index), a: treeOf(a, index), b: treeOf(b, index) }));
  const sides = cases.map((each) => new Map([[keyOf(each.base), "base"], [keyOf(each.a), "a"], [keyOf(each.b), "b"]] as const));
  const render = (path: string) => (sources: Tree): string => {
    const index = Number(sources.get(CASE_FILE));
    // A case with no such view has the same empty text in each tree, so its merge has no problem
    return input.cases[index]?.views?.[path]?.[sides[index]?.get(keyOf(sources)) ?? "merged"] ?? "";
  };
  const paths = new Set(input.cases.flatMap((each) => Object.keys(each.views ?? {})));
  const views: ViewRenderers = Object.fromEntries([...paths].map((path) => [path, render(path)]));
  const results = mergeViews(cases, views);
  return { results, problems: mergeProblems(results) };
}

/** The procedure `conventions.generatedFiles.check`: the rule `generated-files` on one repository. */
export const generatedFilesCheck: Procedure<GeneratedFilesInput, GeneratedFilesOutput> = defineProcedure({
  path: ["conventions", "generatedFiles", "check"],
  input: checkInput,
  output: checkOutput,
  metadata: {
    title: "Check the generated files",
    description: "This procedure finds each file that a script writes, that git keeps and that the registry does not name. It also gives the wrong entries of the registry.",
    tags: ["conventions", "read"],
    effects: { reads: ["fs", "git"], writes: [], idempotent: true },
    fsRoot: { paths: ["root"] },
  },
  handler: async (input) => checkGeneratedFiles(input),
});

/** The procedure `conventions.generatedFiles.mergeCheck`: the merge check of the views, on data. */
export const generatedFilesMergeCheck: Procedure<GeneratedMergeInput, GeneratedMergeOutput> = defineProcedure({
  path: ["conventions", "generatedFiles", "mergeCheck"],
  input: mergeInput,
  output: mergeOutput,
  metadata: {
    title: "Check the merge of the generated files",
    description: "This procedure merges the two branches of each case in a temporary repository. It names each conflict, and each view that is stale after a clean merge.",
    tags: ["conventions", "read"],
    effects: { reads: ["git"], writes: [], idempotent: true },
  },
  handler: async (input) => checkGeneratedMerge(input),
});

/** The module of the procedures of the conventions. */
export const conventionsModule: ProcedureModule = defineModule("@mark1russell7/conventions", [generatedFilesCheck, generatedFilesMergeCheck]);

/** This function gives a new registry with the procedures of the conventions. */
export function conventionsRegistry(): ProcedureRegistry {
  return createRegistry(conventionsModule);
}
