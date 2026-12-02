// Drift: a package whose shipped files differ from npm at the same version, while no person changed its code.
//
// A pull request of Renovate (lock file maintenance, or a bump of a development tool) changes no source file. But the
// new tools build other files: the bundler of vex 0.20.3 gave new chunk names and a new build/index.js (vex PR 434,
// 12-02). The release skips a version that is on npm, so before this module the release check failed on each such
// pull request until a person added a changeset by hand.
//
// In a repository with Changesets, a drift is not an error now:
//
//   - The release check of a pull request (.github/actions/release-check) gives a note for a drift package when the
//     pull request changes no file of the package other than the dependency files (DEPENDENCY_FILES). A change of
//     another file of the package (for example src/) still needs a changeset, as before.
//   - A release run on main (reusable-release-build.yml) writes each drift package to RELEASE_DRIFT_FILE. The job
//     "version" of release.yml then writes one patch changeset for them (driftChangeset), and the pull request
//     "Version the packages" carries the patch versions. The merge of that pull request publishes them.
//
// A repository without Changesets has no version step, so a difference still stops the release there.
//
// A build that is not deterministic gives a drift at each run. Such a build failed the check of each pull request
// before this module too, so it is not a new risk: the check of main shows it.

import { realpathSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * The files of a package folder that a dependency update changes. A change of only these files changes no code of
 * the package, so a drift that it gives is a drift of the tools.
 */
export const DEPENDENCY_FILES: readonly string[] = [
  "package.json",
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
  ".npmrc",
  ".nvmrc",
  ".node-version",
  "renovate.json",
  "renovate.json5",
];

/** The folders of a package folder whose files ship no code: the workflows and the changesets. */
const NO_CODE_FOLDERS: readonly string[] = [".github/", ".changeset/"];

/** This function gives the folder of a package relative to the repository, with "/" and no end "/" ("" for the root). */
export function packageFolder(repo: string, dir: string): string {
  return relative(repo, dir).split(sep).join("/");
}

/**
 * This function gives the changed paths of a pull request that are code changes of one package: each path in the
 * folder of the package, except the dependency files, the files of .github and .changeset, and the files of a nested
 * package folder (another package of the workspace). The paths are relative to the repository, with "/".
 */
export function codeChanges(folder: string, changed: readonly string[], otherFolders: readonly string[]): string[] {
  const prefix = folder === "" ? "" : `${folder}/`;
  const nested = otherFolders.filter((other) => other !== folder && other.startsWith(prefix)).map((other) => `${other}/`);
  return changed.filter((path) => {
    if (!path.startsWith(prefix)) return false;
    const inside = path.slice(prefix.length);
    if (DEPENDENCY_FILES.includes(inside)) return false;
    if (NO_CODE_FOLDERS.some((no) => inside.startsWith(no))) return false;
    return !nested.some((other) => path.startsWith(other));
  });
}

/** This function reads a list of paths or names: one on each line, or separated by spaces. Empty lines do not count. */
export function readList(text: string | undefined): string[] {
  return (text ?? "").split(/\s+/u).filter(Boolean);
}

/** The decision for one package whose shipped files differ from npm at the same version. */
export type Difference = "pending" | "drift" | "stop";

/** The facts of the decision for one package. */
export interface DifferenceFacts {
  /** A pending changeset raises the version of the package (RELEASE_PENDING). */
  readonly pending: boolean;
  /** The run can turn a drift into a patch changeset (RELEASE_DRIFT_FILE is set). */
  readonly driftAllowed: boolean;
  /** The code changes of the package in the pull request, or undefined out of a pull request (a run on main). */
  readonly codeChanges: readonly string[] | undefined;
}

/**
 * This function gives the decision for a package whose shipped files differ from npm at the same version:
 *
 *   pending  A pending changeset raises the version later, so the change ships with that version.
 *   drift    The run can write a patch changeset, and no code change of a person caused the difference: the run is on
 *            main, or the pull request changes only dependency files of the package.
 *   stop     The release would skip the change. A person sets a version or adds a changeset.
 */
export function classifyDifference(facts: DifferenceFacts): Difference {
  if (facts.pending) return "pending";
  if (!facts.driftAllowed) return "stop";
  if (facts.codeChanges === undefined || facts.codeChanges.length === 0) return "drift";
  return "stop";
}

/**
 * This function gives the text of the patch changeset for the drift packages, or undefined for no package. The names
 * are in order, each once, so the same drift gives the same file.
 */
export function driftChangeset(names: readonly string[]): string | undefined {
  const unique = [...new Set(names)].sort();
  if (unique.length === 0) return undefined;
  const front = unique.map((name) => `${JSON.stringify(name)}: patch`).join("\n");
  return (
    `---\n${front}\n---\n\n` +
    "Release the files that the current dependencies build. The shipped files differed from npm at the same version, " +
    "and no code of the package changed (a dependency or tool update).\n"
  );
}

/** The name of the changeset file of a drift, in .changeset/. */
export const DRIFT_CHANGESET_FILE = "release-drift.md";

/**
 * This function writes the patch changeset of the drift packages to `.changeset/release-drift.md` of a repository. It
 * gives the path of the file, or undefined when there is no drift package. A file of an earlier drift is replaced.
 */
export function writeDriftChangeset(repo: string, names: readonly string[]): string | undefined {
  const text = driftChangeset(names);
  if (text === undefined) return undefined;
  const file = join(repo, ".changeset", DRIFT_CHANGESET_FILE);
  writeFileSync(file, text);
  return file;
}

/**
 * The command of the job "version" of reusable-release-version.yml:
 *
 *   node scripts/release/drift.ts <names...>
 *
 * It writes the patch changeset of the drift packages (RELEASE_REPO, or the current folder) before `changeset version`.
 */
export function main(args: readonly string[], repo: string = process.env["RELEASE_REPO"] ?? process.cwd()): number {
  const names = args.flatMap((arg) => readList(arg));
  const file = writeDriftChangeset(repo, names);
  process.stdout.write(
    file === undefined
      ? "No drift package, so no drift changeset.\n"
      : `A patch changeset for the drift of ${String(new Set(names).size)} packages: ${file}\n`,
  );
  return 0;
}

if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  process.exitCode = main(process.argv.slice(2));
}
