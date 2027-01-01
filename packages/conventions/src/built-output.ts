/**
 * The build output that a repository declares: the folders that a tsconfig writes with `outDir`. A rule that
 * examines source skips these folders, because a build makes their files from the source.
 */
import { isAbsolute, join, relative, sep } from "node:path";
import type { RuleContext } from "./rule.ts";
import { compilerOption, optionPath } from "./tsconfig.ts";

/** The rules that skip declared build output. They report hand-written source, and a build makes the files of `outDir`. */
export const BUILT_OUTPUT_RULES: ReadonlySet<string> = new Set(["typed-scripts"]);

/** The names of the files that this function reads as a tsconfig: `tsconfig.json`, `tsconfig.build.json` and the like. */
const TSCONFIG_NAME = /^tsconfig(?:\..+)?\.json$/;

/**
 * This function gives the globs of the build output that the tracked tsconfig files declare, for example `dist/**`. A
 * tsconfig counts when it has an `outDir` (its own or from the configs that it extends) inside the root, below the root
 * folder, and does not set `noEmit`. It gives no glob for a config that it cannot read.
 */
export function builtOutputGlobs(context: Pick<RuleContext, "root" | "gitFiles">): readonly string[] {
  const globs = new Set<string>();
  for (const file of context.gitFiles() ?? []) {
    if (!TSCONFIG_NAME.test(file.slice(file.lastIndexOf("/") + 1))) continue;
    const tsconfig = join(context.root, file);
    const outDir = compilerOption(tsconfig, "outDir");
    if (outDir === null || outDir === undefined || typeof outDir.value !== "string" || outDir.value === "") continue;
    if (compilerOption(tsconfig, "noEmit")?.value === true) continue;
    const folder = relative(context.root, optionPath(tsconfig, { file: outDir.file, value: outDir.value })).split(sep).join("/");
    if (folder === "" || folder === ".." || folder.startsWith("../") || isAbsolute(folder)) continue;
    globs.add(`${folder}/**`);
  }
  return [...globs].sort();
}
