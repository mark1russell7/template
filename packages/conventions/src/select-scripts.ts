/**
 * The script selection of precise CI (CI.md, "The script selection"). It gives the scripts that a change can affect, each
 * with the changed files that select it. A git hook uses it: the hook then starts only the checks of CI that the push can
 * break.
 *
 * The scripts are data of the caller. A script reads the paths of its globs. A package script is one script for each
 * package, for example `typecheck`. It reads the paths of its globs in the folder of the package. The caller can name more
 * paths for a package, for example the folders that its `tsconfig.json` includes.
 *
 * The choice does not fail open: a file that no rule names selects nothing. Thus a caller uses it only for an early check,
 * and CI starts each script. A caller that skips a job or a script of CI uses `selectWork`.
 */
import { packageOf } from "./select.ts";
import { globTest } from "./select-tests.ts";

/** A script and the files that can change its result. The globs start at the repository root. */
export interface ScriptRule {
  readonly name: string;
  readonly paths: readonly string[];
  /** The globs of the files that `paths` names and the script does not read. */
  readonly not?: readonly string[];
}

/** A script that each package has. */
export interface PackageScriptRule {
  readonly name: string;
  /** The globs of the files that the script reads in the folder of its package. They start at that folder. */
  readonly paths: readonly string[];
  /** The globs of the files that the script of a package reads outside its folder, by the id of the package. They start at the repository root. */
  readonly reads?: Readonly<Record<string, readonly string[]>>;
}

/** The choice of one script. */
export interface ScriptChoice {
  readonly name: string;
  /** The id of the package of a package script, or `null` for a script of the repository. */
  readonly package: string | null;
  readonly run: boolean;
  readonly because: { readonly kind: "paths"; readonly files: readonly string[] } | { readonly kind: "none" };
}

/** The input of `selectScripts`. */
export interface SelectScriptsInput {
  /** The changed files. The paths start at the repository root and have `/`. */
  readonly files: readonly string[];
  readonly scripts?: readonly ScriptRule[];
  readonly packageScripts?: readonly PackageScriptRule[];
  /** The ids of the packages: the folder of each package from the repository root, and `.` for the root (`readWorkspace`). */
  readonly packages?: readonly string[];
}

/**
 * This function gives the choice of each script of a change: first the scripts in their order, then each package script
 * for each package. It is a pure function. It throws when `reads` names a package that is not in `packages`, because no
 * file can then start that script.
 */
export function selectScripts(input: SelectScriptsInput): ScriptChoice[] {
  const { files, packages = [] } = input;
  const choice = (name: string, id: string | null, hits: readonly string[]): ScriptChoice => ({ name, package: id, run: hits.length > 0, because: hits.length > 0 ? { kind: "paths", files: hits } : { kind: "none" } });
  const choices = (input.scripts ?? []).map((rule) => {
    const reads = globTest(rule.paths);
    const skips = globTest(rule.not ?? []);
    return choice(rule.name, null, files.filter((path) => reads(path) && !skips(path)));
  });
  const owners = files.map((path) => ({ path, id: packageOf(path, packages) }));
  for (const rule of input.packageScripts ?? []) {
    const unknown = Object.keys(rule.reads ?? {}).filter((id) => !packages.includes(id));
    if (unknown.length > 0) throw new Error(`The script ${rule.name} names a package that is not in the workspace: ${unknown.join(", ")}`);
    const own = globTest(rule.paths);
    for (const id of packages) {
      const more = globTest(rule.reads?.[id] ?? []);
      const start = id === "." ? 0 : id.length + 1;
      choices.push(choice(rule.name, id, owners.filter((file) => (file.id === id && own(file.path.slice(start))) || more(file.path)).map((file) => file.path)));
    }
  }
  return choices;
}
