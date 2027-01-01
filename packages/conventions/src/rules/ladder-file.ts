/**
 * The rule `ladder-file`: each product keeps its scale ladder as a data file, and a test holds the form of the file.
 *
 * A scale ladder is a file of the format `rigor-ladder/1` of `@mark1russell7/rigor-bench`: the dimensions that a product
 * grows in, and its rungs with their budgets. The list `LADDER_FILES` gives the files of the public products. A
 * repository that is not in the list names its files in the option `files`.
 *
 * The function `checkLadder` of rigor-bench knows the whole form. The rule does not copy it. It asks for a test that
 * names the file and calls that function.
 */
import { isObject } from "../config.ts";
import { type Break, type Rule, type RuleContext } from "../rule.ts";
import { repoOf } from "./home-package.ts";
import { applyKnown, KNOWN_OPTION } from "./known-packages.ts";
import { fileText } from "./source-constants.ts";
import { isTestFile } from "./tsconfig-test.ts";

/** The format of a ladder file. Its home is `LADDER_FORMAT` of `@mark1russell7/rigor-bench`. */
export const LADDER_FORMAT = "rigor-ladder/1";

/** The ladder files of the public products, by the repository in lowercase. */
export const LADDER_FILES: ReadonlyMap<string, readonly string[]> = new Map([
  ["metrograph-labs/systems", ["ladders/tenants.json", "ladders/service.json"]],
  ["mark1russell7/client", ["ladders/peer.json"]],
  ["metrograph-labs/packing", ["ladders/packing.json"]],
  ["metrograph-labs/highways", ["ladders/highways.json"]],
  ["metrograph-labs/ireko", ["ladders/ireko.json"]],
  ["metrograph-labs/vex", ["ladders/vex.json"]],
  ["metrograph-labs/typeset", ["ladders/typeset.json"]],
  ["mark1russell7/coeval", ["ladders/coeval.json"]],
  ["mark1russell7/collections", ["ladders/collections.json"]],
  ["mark1russell7/crawler", ["ladders/crawler.json"]],
]);

/** An import of rigor-bench, which gives `checkLadder`. */
const BENCH_IMPORT = /\bfrom\s*["']@mark1russell7\/rigor-bench["']/;

/** The files of JavaScript and TypeScript. */
const CODE = /\.(?:[cm]?[jt]s|[jt]sx)$/;

/** This function gives the problem of the text of a ladder file, or undefined. It reads only the parts that each reader needs first. */
export function ladderProblem(text: string): string | undefined {
  let ladder: unknown;
  try {
    ladder = JSON.parse(text);
  } catch {
    return "is not JSON";
  }
  if (!isObject(ladder) || ladder["format"] !== LADDER_FORMAT) return `does not have the format "${LADDER_FORMAT}"`;
  const missing = ["dimensions", "rungs"].find((name) => !Array.isArray(ladder[name]) || ladder[name].length === 0);
  return missing === undefined ? undefined : `has no ${missing}`;
}

/** This function tells if a test of the repository names a ladder file and calls `checkLadder`. */
function hasTest(context: RuleContext, files: readonly string[], ladder: string): boolean {
  return files.some((path) => {
    if (!CODE.test(path) || !isTestFile(path)) return false;
    const text = fileText(context.root, path) ?? "";
    return text.includes(ladder) && text.includes("checkLadder(") && BENCH_IMPORT.test(text);
  });
}

export const ladderFile: Rule = {
  id: "ladder-file",
  title: "Each product of the list of ladders has its scale ladder as a file `ladders/<subject>.json` of the format `rigor-ladder/1`, and a test calls `checkLadder` on it.",
  reason:
    "A scale ladder tells how far a product is proven: the dimensions that it grows in, and the budgets of each rung. A product with no ladder has no answer to the question of its next limit. A ladder that no test reads can lose its form, and then no reader of the ladders can use it.",
  fix: "Write ladders/<subject>.json with the type Ladder of @mark1russell7/rigor-bench. Add a test that names the file and expects checkLadder(ladder) to give an empty list. Until then, add the file to the option known with the id of its item.",
  sources: [
    { repo: "private", rule: "scale-ladder", doc: "a decision of 2026-11-04: each product states its scale ladder, with its dimensions and rungs" },
    { repo: "rigor", rule: "ladder-format", doc: "packages/bench/src/ladder.ts: the format rigor-ladder/1 and checkLadder" },
  ],
  options: {
    known: { ...KNOWN_OPTION, description: "The ladder files that break the rule today, each as `<file> <item id>`. A listed file that passes fails, so the list only gets shorter." },
    files: { type: "strings", default: [], description: "More ladder files that the repository must have, for a repository that the list of the rule does not name." },
  },
  failsFrom: "2027-01-18",
  check(context, options) {
    const wanted = new Set([...(LADDER_FILES.get(repoOf(context) ?? "") ?? []), ...(options["files"] as readonly string[])]);
    if (wanted.size === 0) return { skipped: "the list of ladders does not name this repository" };
    const files = context.gitFiles();
    if (files === undefined) return { skipped: "the root is not in a git repository" };
    const byFile = new Map<string, Break[]>();
    for (const file of wanted) {
      const text = files.includes(file) ? fileText(context.root, file) : undefined;
      const problem = text === undefined ? "does not exist" : ladderProblem(text);
      const message =
        problem !== undefined ? `The ladder file ${file} ${problem}.`
        : hasTest(context, files, file) ? undefined
        : `No test names ${file} and calls checkLadder of @mark1russell7/rigor-bench, so nothing holds the form of the ladder.`;
      byFile.set(file, message === undefined ? [] : [{ file: text === undefined ? "package.json" : file, line: 1, message }]);
    }
    return applyKnown("ladder-file", options, context.rootPackage.text, byFile);
  },
};
