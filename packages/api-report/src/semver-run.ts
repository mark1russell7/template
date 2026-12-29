/**
 * The command `api-report semver`: the semver gate of each package of a workspace. It reads the report and
 * the version of each package at the base commit from git, and at the head from the files. Then it checks
 * that the version bump fits the change of the API (`semver.ts`).
 */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { reportFolders } from "@mark1russell7/conventions/workspace";
import { relativePath, type Manifest } from "./entries.ts";
import { FAILURE_KINDS, warningText, warnsUntil, type FailureDays, type FailureId } from "./failures.ts";
import type { CliIo } from "./run.ts";
import { apiLevel, bumpOf, changesetBumps, checkBump, classifyReports, fitChanges, largerBump, type ApiChange, type BumpCheck, type FitResult, type Typecheck, type TypeDiagnostic } from "./semver.ts";

/** A read of git: the standard output of `git <args>`, or undefined when git fails. */
export type GitRead = (args: readonly string[]) => string | undefined;

/** The options of `runSemver`. */
export interface SemverOptions extends FailureDays {
  /** The root of the repository. */
  readonly root: string;
  /** The base commit or branch, for example `origin/main`. The command compares the head with the merge base of this commit and `HEAD`. */
  readonly base: string;
  /** The globs of the package folders. The default is the globs of the workspace and a public root package. */
  readonly packages?: readonly string[];
  /** The package folders to examine. They replace the globs. */
  readonly folders?: readonly string[];
  /** The path of the report in each package folder. */
  readonly report?: string;
  /** The read of git. The default starts `git` in `root`. */
  readonly git?: GitRead;
  /** The type check of a fit. The default starts the `tsc` of the package `typescript` of `root`. */
  readonly typecheck?: Typecheck;
}

/** The result of the gate for one package. */
export interface SemverPackage {
  /** The package folder, relative to the root, with `/`. */
  readonly folder: string;
  readonly name: string;
  /**
   * `pass`: the bump fits the change. `fail`: the bump is too small. `new`: the base has no report, so the
   * package has no old API. `skip`: the head has no report. `error`: the command did not finish the check.
   */
  readonly status: "pass" | "fail" | "new" | "skip" | "error";
  readonly changes?: readonly ApiChange[];
  readonly fits?: readonly FitResult[];
  readonly check?: BumpCheck;
  readonly error?: string;
  /** The failure of the package that only warns until its day (`failsFrom` of `FAILURE_KINDS`). It does not fail the command. */
  readonly warning?: string;
}

/** The result of `runSemver`. */
export interface SemverResult {
  readonly base: string;
  readonly packages: readonly SemverPackage[];
  /** True when a package has the status `fail` or `error`, and its failure is not a warning. */
  readonly failed: boolean;
}

/** This function gives a read of git in the folder `root`. */
export function gitRead(root: string): GitRead {
  return (args) => {
    try {
      return execFileSync("git", [...args], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 256 * 1024 * 1024 });
    } catch {
      return undefined;
    }
  };
}

/** The options of the type check of a fit: strict, with the DOM and the newest library. */
const TSC_FLAGS = ["--noEmit", "--pretty", "false", "--strict", "--target", "esnext", "--module", "nodenext", "--lib", "esnext,dom", "--allowImportingTsExtensions", "--skipLibCheck"];

/** The text between the place and the code of an error of `tsc --pretty false`. */
const ERROR_MARK = "): error TS";

/** This function reads the errors of the output of `tsc --pretty false`. */
export function parseTscOutput(output: string): TypeDiagnostic[] {
  const diagnostics: TypeDiagnostic[] = [];
  for (const line of output.split(/\r?\n/)) {
    // `file(line,column): error TS<code>: <text>`, read from the mark in the middle, so a long line takes linear time
    const mark = line.indexOf(ERROR_MARK);
    const open = mark < 0 ? -1 : line.lastIndexOf("(", mark);
    if (open < 1) continue;
    const place = /^(\d+),\d+$/.exec(line.slice(open + 1, mark));
    const error = /^(\d+): (.*)$/.exec(line.slice(mark + ERROR_MARK.length));
    if (place === null || error === null) continue;
    diagnostics.push({ file: line.slice(0, open).replaceAll("\\", "/").split("/").at(-1) ?? "", line: Number(place[1]), code: Number(error[1]), text: error[2] ?? "" });
  }
  return diagnostics;
}

/**
 * This function gives a type check that writes the files in a temporary folder and starts `tsc` of the
 * package `typescript`. The package resolves from the folder `root`, then from this package.
 */
export function tscTypecheck(root: string): Typecheck {
  const resolveTsc = (): string => {
    for (const from of [join(root, "package.json"), import.meta.url]) {
      try {
        const manifestFile = createRequire(from).resolve("typescript/package.json");
        const manifest = JSON.parse(readFileSync(manifestFile, "utf8")) as { bin?: Record<string, string> };
        return join(dirname(manifestFile), manifest.bin?.["tsc"] ?? "bin/tsc");
      } catch {
        // The next folder
      }
    }
    throw new Error("The semver gate needs the package typescript: add it to the devDependencies of the root.");
  };
  return (files) => {
    const tsc = resolveTsc();
    const folder = mkdtempSync(join(tmpdir(), "api-report-semver-"));
    try {
      for (const [name, text] of Object.entries(files)) writeFileSync(join(folder, name), text);
      const sources = Object.keys(files).filter((name) => /\.ts$/.test(name));
      const run = spawnSync(process.execPath, [tsc, ...TSC_FLAGS, ...sources], { cwd: folder, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
      if (run.error !== undefined) throw run.error;
      // The text of an error names the temporary folder: the result names only the file
      const diagnostics = parseTscOutput(run.stdout.replaceAll(`${folder}/`, "").replaceAll(`${folder.replaceAll("\\", "/")}/`, ""));
      if (run.status !== 0 && diagnostics.length === 0) throw new Error(`tsc stopped with the code ${String(run.status)}: ${(run.stderr || run.stdout).trim()}`);
      return diagnostics;
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  };
}

/** This function reads the version of a manifest text, or throws an error. */
function versionIn(text: string, where: string): string {
  const version = (JSON.parse(text) as Manifest)["version"];
  if (typeof version !== "string") throw new Error(`${where} has no version.`);
  return version;
}

/** This function gives the text of each changeset of the folder `.changeset` of `root`, or undefined when the repository does not use Changesets. */
function changesetsOf(root: string): string[] | undefined {
  const folder = join(root, ".changeset");
  if (!existsSync(join(folder, "config.json"))) return undefined;
  return readdirSync(folder)
    .filter((name) => name.endsWith(".md") && name !== "README.md")
    .map((name) => readFileSync(join(folder, name), "utf8"));
}

/** This function gives the result of the packages. A failure before its day `failsFrom` gets the field `warning`, and it does not fail the command. */
function semverResult(base: string, packages: readonly SemverPackage[], days: FailureDays): SemverResult {
  let failed = false;
  const checked = packages.map((item): SemverPackage => {
    const id: FailureId | undefined = item.status === "fail" ? "bump-too-small" : item.status === "error" ? "bump-error" : undefined;
    if (id === undefined) return item;
    const day = warnsUntil(id, days);
    if (day === undefined) failed = true;
    return day === undefined ? item : { ...item, warning: warningText((days.kinds ?? FAILURE_KINDS)[id].title, day) };
  });
  return { base, packages: checked, failed };
}

/**
 * This function checks each package with a report. The bump of a package is the bump of its version from
 * the merge base to the head. In a repository with Changesets, the largest bump of its changesets also counts.
 */
export function runSemver(options: SemverOptions): SemverResult {
  const root = resolve(options.root);
  const git = options.git ?? gitRead(root);
  const typecheck = options.typecheck ?? tscTypecheck(root);
  const reportPath = (options.report ?? "test/api/public-api.txt").replaceAll("\\", "/").replace(/^\.\//, "");
  const mergeBase = git(["merge-base", options.base, "HEAD"])?.trim();
  if (mergeBase === undefined || mergeBase === "") {
    return semverResult(options.base, [{ folder: ".", name: "", status: "error", error: `git finds no merge base of ${options.base} and HEAD. Fetch the base branch with its history.` }], options);
  }
  const folders = options.folders !== undefined && options.folders.length > 0 ? options.folders.map((folder) => resolve(root, folder)) : reportFolders(root, options.packages);
  const changesets = changesetsOf(root);
  const bumps = changesetBumps(changesets ?? []);
  const packages: SemverPackage[] = [];
  for (const folder of folders) {
    const shown = relativePath(root, folder) || ".";
    const prefix = shown === "." ? "" : `${shown}/`;
    const manifestFile = join(folder, "package.json");
    const reportFile = join(folder, reportPath);
    if (!existsSync(manifestFile) || !existsSync(reportFile)) {
      packages.push({ folder: shown, name: "", status: "skip" });
      continue;
    }
    let name = "";
    try {
      const manifestText = readFileSync(manifestFile, "utf8");
      name = (JSON.parse(manifestText) as Manifest).name ?? "";
      const baseReport = git(["show", `${mergeBase}:${prefix}${reportPath}`]);
      const baseManifest = git(["show", `${mergeBase}:${prefix}package.json`]);
      if (baseReport === undefined || baseManifest === undefined) {
        packages.push({ folder: shown, name, status: "new" });
        continue;
      }
      const headReport = readFileSync(reportFile, "utf8");
      const baseVersion = versionIn(baseManifest, `The package.json of ${shown} at the base`);
      const headVersion = versionIn(manifestText, `The package.json of ${shown}`);
      const changes = classifyReports(baseReport, headReport);
      const fits = changes.some((change) => change.change === "changed") ? fitChanges(baseReport, headReport, typecheck, changes) : [];
      const actual = largerBump(bumpOf(baseVersion, headVersion), bumps.get(name) ?? "none");
      const check = checkBump(apiLevel(changes, fits), baseVersion, actual);
      packages.push({ folder: shown, name, status: check.ok ? "pass" : "fail", changes, fits, check });
    } catch (error) {
      packages.push({ folder: shown, name, status: "error", error: error instanceof Error ? error.message : String(error) });
    }
  }
  return semverResult(options.base, packages, options);
}

/** This function gives the name of an export in the output: the name, and the entry when it is not the root entry. */
function exportText(change: ApiChange): string {
  if (change.subpath === "bin") return `the command ${change.name}`;
  if (change.name === "") return `the entry ${change.subpath}`;
  return change.subpath === "." ? change.name : `${change.name} (${change.subpath})`;
}

/** This function gives the text of a result for a terminal or a CI log. */
export function formatSemver(result: SemverResult): string {
  const out: string[] = [];
  for (const item of result.packages) {
    const label = item.name === "" ? item.folder : `${item.name} (${item.folder})`;
    if (item.warning !== undefined) out.push(`${label}: warning: ${item.warning}`);
    if (item.status === "skip") continue;
    if (item.status === "new") {
      out.push(`${label}: no report at the base, so no old API to check.`);
      continue;
    }
    if (item.status === "error") {
      out.push(`${label}: error: ${item.error ?? "unknown error"}`);
      continue;
    }
    out.push(`${label}: ${item.status === "pass" ? "pass" : "FAIL"}: ${item.check?.message ?? ""}`);
    const fitOf = new Map((item.fits ?? []).map((fit) => [fit.change, fit]));
    for (const change of item.changes ?? []) {
      const fit = fitOf.get(change);
      const verdict = fit === undefined ? "" : ` (${fit.verdict}${fit.reason === "" ? "" : `: ${fit.reason}`})`;
      out.push(`  ${change.change}: ${exportText(change)}${verdict}`);
    }
    // Many exports can use one declaration, so a note shows one time
    for (const note of new Set((item.fits ?? []).flatMap((fit) => fit.notes ?? []))) out.push(`  note: ${note}`);
  }
  if (out.length === 0) out.push("No package with a report of the API.");
  if (result.failed) out.push("", "A break of the API needs MAJOR (MINOR before 1.0.0). A new feature needs MINOR (PATCH before 1.0.0).");
  return `${out.join("\n")}\n`;
}

/** The help text of the command `api-report semver`. */
export const SEMVER_USAGE: string = `Usage: api-report semver [--base <commit>] [options] [<package folder>...]

  Check that the version bump of each package fits the change of its public API. The command compares the
  report at the merge base of <commit> and HEAD with the report in the folder. A TypeScript check of each
  changed export tells a break from a change that fits. A break needs MAJOR (MINOR before 1.0.0). A new
  feature needs MINOR (PATCH before 1.0.0). In a repository with Changesets, the changesets also give a bump.

  --base <commit>        The base. The default is origin/$GITHUB_BASE_REF in a pull request, else origin/main.
  --root <folder>        The root of the repository. The default is the current folder.
  --packages <glob>      A glob of package folders. Use it again for more globs.
  --report <path>        The path of the report in each package folder.
  -h, --help             Show this text.

  Exit codes: 0 when each bump fits, 1 when a bump is too small or a check has an error, 2 for wrong arguments.
`;

/**
 * This function starts the command `api-report semver` with the arguments after `semver`, and gives its exit
 * code. `config` reads the field `apiReport` of the root `package.json`. `options` replaces the read of git
 * and the type check in a test.
 */
export function runSemverCli(
  args: readonly string[],
  io: CliIo,
  config: (root: string) => { readonly packages?: readonly string[]; readonly report?: string },
  options: Pick<SemverOptions, "git" | "typecheck"> = {},
): number {
  let root = io.cwd;
  let base: string | undefined;
  let report: string | undefined;
  const packages: string[] = [];
  const folders: string[] = [];
  for (let index = 0; index < args.length; index++) {
    const arg = args[index] ?? "";
    const next = args[index + 1];
    const needsValue = arg === "--base" || arg === "--root" || arg === "--packages" || arg === "--report";
    if (needsValue && (next === undefined || next.startsWith("-"))) {
      io.stderr(`api-report: The option ${arg} needs a value.\n\n${SEMVER_USAGE}`);
      return 2;
    }
    if (needsValue) index++;
    if (arg === "--base") base = next;
    else if (arg === "--root") root = resolve(io.cwd, next ?? "");
    else if (arg === "--packages") packages.push(next ?? "");
    else if (arg === "--report") report = next;
    else if (arg === "--help" || arg === "-h") {
      io.stdout(SEMVER_USAGE);
      return 0;
    } else if (arg.startsWith("-")) {
      io.stderr(`api-report: An unknown option: ${arg}\n\n${SEMVER_USAGE}`);
      return 2;
    } else folders.push(arg);
  }
  const baseRef = base ?? (io.env["GITHUB_BASE_REF"] ? `origin/${io.env["GITHUB_BASE_REF"]}` : "origin/main");
  let result: SemverResult;
  try {
    const read = config(root);
    const reportFile = report ?? read.report;
    const globs = packages.length > 0 ? packages : read.packages;
    result = runSemver({
      root,
      base: baseRef,
      ...(globs === undefined ? {} : { packages: globs }),
      ...(reportFile === undefined ? {} : { report: reportFile }),
      folders: folders.map((folder) => resolve(io.cwd, folder)),
      ...options,
    });
  } catch (error) {
    io.stderr(`api-report: ${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  }
  io.stdout(formatSemver(result));
  return result.failed ? 1 : 0;
}
