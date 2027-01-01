/**
 * The command `api-report semver`: the semver gate of each package of a workspace. It reads the report and
 * the version of each package at the base commit from git, and at the head from the files. Then it checks
 * that the version bump fits the change of the API (`semver.ts`).
 */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { reportFolders } from "@mark1russell7/conventions/workspace";
import { relativePath, type Manifest } from "./entries.ts";
import { FAILURE_KINDS, warningText, warnsUntil, type FailureDays, type FailureId } from "./failures.ts";
import { REPORT_FORM, reportForm } from "./links.ts";
import type { CliIo } from "./run.ts";
import { fitChanges, fitSelf, type FitResult, type Typecheck, type TypeDiagnostic } from "./fit.ts";
import { apiLevel, bumpOf, changesetBumps, checkBump, classifyReports, largerBump, type ApiChange, type BumpCheck } from "./semver.ts";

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
const TSC_OPTIONS = {
  noEmit: true,
  strict: true,
  target: "esnext",
  module: "nodenext",
  lib: ["esnext", "dom", "dom.iterable"],
  allowImportingTsExtensions: true,
  skipLibCheck: true,
};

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
 *
 * The files import the packages that the package in `folder` installs, and then the packages of `root`. The two
 * versions of the report get the same installed packages. An error in a file of a package is not in the result.
 */
export function tscTypecheck(root: string, folder: string = root): Typecheck {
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
  /** The folders with installed packages: the files are in `package`, so its own packages come first. */
  const installed = [
    { from: join(root, "node_modules"), to: "node_modules" },
    { from: join(folder, "node_modules"), to: "package/node_modules" },
  ].filter(({ from }) => existsSync(from));
  const types = installed.some(({ from }) => existsSync(join(from, "@types/node"))) ? ["node"] : [];
  return (files) => {
    const tsc = resolveTsc();
    const temporary = realpathSync(mkdtempSync(join(tmpdir(), "api-report-semver-")));
    const place = join(temporary, "package");
    try {
      mkdirSync(place);
      for (const { from, to } of installed) symlinkSync(realpathSync(from), join(temporary, to), "junction");
      for (const [name, text] of Object.entries(files)) writeFileSync(join(place, name), text);
      const sources = Object.keys(files).filter((name) => name.endsWith(".ts"));
      writeFileSync(join(place, "tsconfig.json"), JSON.stringify({ compilerOptions: { ...TSC_OPTIONS, types }, files: sources }));
      const run = spawnSync(process.execPath, [tsc, "--project", "tsconfig.json", "--pretty", "false"], { cwd: place, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
      if (run.error !== undefined) throw run.error;
      if (run.status !== 0 && !run.stdout.includes(ERROR_MARK)) throw new Error(`tsc stopped with the code ${String(run.status)}: ${(run.stderr || run.stdout).trim()}`);
      // The text of an error names the temporary folder: the result names only the file. The path of an error is relative to the folder of the files: a path with a folder is a file of a package
      const output = [place, place.replaceAll("\\", "/")].reduce((text, path) => text.replaceAll(`${path}/`, ""), run.stdout);
      const lines = output.split(/\r?\n/);
      // After a fault of the options or of the library, no type of the check is sure
      const whole = lines.find((line) => line.startsWith("error TS") || line.startsWith("tsconfig.json("));
      if (whole !== undefined) throw new Error(`tsc cannot do the check: ${whole.trim()}`);
      return parseTscOutput(lines.filter((line) => Object.hasOwn(files, line.slice(0, line.indexOf("(")))).join("\n"));
    } finally {
      rmSync(temporary, { recursive: true, force: true });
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
      const fits = changes.some((change) => change.change === "changed") ? fitChanges(baseReport, headReport, options.typecheck ?? tscTypecheck(root, folder), changes) : [];
      const actual = largerBump(bumpOf(baseVersion, headVersion), bumps.get(name) ?? "none");
      const check = checkBump(apiLevel(changes, fits), baseVersion, actual);
      packages.push({ folder: shown, name, status: check.ok ? "pass" : "fail", changes, fits, check });
    } catch (error) {
      packages.push({ folder: shown, name, status: "error", error: error instanceof Error ? error.message : String(error) });
    }
  }
  return semverResult(options.base, packages, options);
}

/** The options of `runSelf`: the options of `runSemver` with no base. */
export type SelfOptions = Pick<SemverOptions, "root" | "packages" | "folders" | "report" | "typecheck">;

/** The result of the comparison of one report with itself. */
export interface SelfPackage {
  /** The package folder, relative to the root, with `/`. */
  readonly folder: string;
  /** `pass`: each export fits itself. `fail`: an export does not. `skip`: the folder has no report. `error`: the command did not finish the check. */
  readonly status: "pass" | "fail" | "skip" | "error";
  /** The number of exports of the report. */
  readonly exports: number;
  /** The exports that do not fit, each with its reason. */
  readonly faults: readonly FitResult[];
  /** The notes of the checker, for example a package that it does not find. */
  readonly notes: readonly string[];
  readonly error?: string;
}

/** The note of a report that does not fit itself and has an old form. The new form can give each export its verdict. */
const OLD_FORM_NOTE = "The report has the form 1, and this form cannot tell two declarations with one name apart. Start `api-report update`, and compare again.";

/**
 * This function compares the report of each package with itself (`fitSelf`). A report that is current and does not
 * pass has a declaration that the gate cannot read. So the gate does not see a change of it.
 */
export function runSelf(options: SelfOptions): SelfPackage[] {
  const root = resolve(options.root);
  const report = options.report ?? "test/api/public-api.txt";
  const folders = options.folders !== undefined && options.folders.length > 0 ? options.folders.map((folder) => resolve(root, folder)) : reportFolders(root, options.packages);
  return folders.map((folder): SelfPackage => {
    const shown = relativePath(root, folder) || ".";
    const file = join(folder, report);
    if (!existsSync(file)) return { folder: shown, status: "skip", exports: 0, faults: [], notes: [] };
    try {
      const text = readFileSync(file, "utf8");
      const fits = fitSelf(text, options.typecheck ?? tscTypecheck(root, folder));
      const faults = fits.filter((fit) => fit.verdict !== "fits");
      return { folder: shown, status: faults.length > 0 ? "fail" : "pass", exports: fits.length, faults, notes: [...new Set(fits.flatMap((fit) => fit.notes ?? [])), ...(faults.length > 0 && reportForm(text) < REPORT_FORM ? [OLD_FORM_NOTE] : [])] };
    } catch (error) {
      return { folder: shown, status: "error", exports: 0, faults: [], notes: [], error: error instanceof Error ? error.message : String(error) };
    }
  });
}

/** This function gives the text of the result of `runSelf` for a terminal or a CI log. */
export function formatSelf(packages: readonly SelfPackage[]): string {
  const out: string[] = [];
  for (const { folder, status, exports, faults, notes, error } of packages) {
    if (status === "skip") continue;
    if (status === "error") out.push(`${folder}: error: ${error ?? "unknown error"}`);
    else out.push(`${folder}: ${status === "pass" ? "pass" : "FAIL"}: ${exports - faults.length} of ${exports} exports fit themselves.`);
    for (const { change, verdict, reason } of faults) out.push(`  ${exportText(change)} (${verdict}: ${reason})`);
    for (const note of notes) out.push(`  note: ${note}`);
  }
  if (out.length === 0) out.push("No package with a report of the API.");
  return `${out.join("\n")}\n`;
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
       api-report semver --self [options] [<package folder>...]

  Check that the version bump of each package fits the change of its public API. The command compares the
  report at the merge base of <commit> and HEAD with the report in the folder. A TypeScript check of each
  changed export tells a break from a change that fits. A break needs MAJOR (MINOR before 1.0.0). A new
  feature needs MINOR (PATCH before 1.0.0). In a repository with Changesets, the changesets also give a bump.

  --base <commit>        The base. The default is origin/$GITHUB_BASE_REF in a pull request, else origin/main.
  --self                 Compare each report with itself, and not with a base. Each export must fit itself. A different result is a
                         fault of the report or of the gate.
  --root <folder>        The root of the repository. The default is the current folder.
  --packages <glob>      A glob of package folders. Use it again for more globs.
  --report <path>        The path of the report in each package folder.
  -h, --help             Show this text.

  Exit codes: 0 when each bump fits, 1 when a bump is too small, an export does not fit itself (--self) or a check has an
  error, 2 for wrong arguments.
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
  let self = false;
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
    else if (arg === "--self") self = true;
    else if (arg === "--help" || arg === "-h") {
      io.stdout(SEMVER_USAGE);
      return 0;
    } else if (arg.startsWith("-")) {
      io.stderr(`api-report: An unknown option: ${arg}\n\n${SEMVER_USAGE}`);
      return 2;
    } else folders.push(arg);
  }
  if (self && base !== undefined) {
    io.stderr(`api-report: The options --self and --base do not go together.\n\n${SEMVER_USAGE}`);
    return 2;
  }
  const baseRef = base ?? (io.env["GITHUB_BASE_REF"] ? `origin/${io.env["GITHUB_BASE_REF"]}` : "origin/main");
  let result: SemverResult;
  try {
    const read = config(root);
    const reportFile = report ?? read.report;
    const globs = packages.length > 0 ? packages : read.packages;
    const common = {
      root,
      ...(globs === undefined ? {} : { packages: globs }),
      ...(reportFile === undefined ? {} : { report: reportFile }),
      folders: folders.map((folder) => resolve(io.cwd, folder)),
    };
    if (self) {
      const found = runSelf({ ...common, ...(options.typecheck === undefined ? {} : { typecheck: options.typecheck }) });
      io.stdout(formatSelf(found));
      return found.some(({ status }) => status === "fail" || status === "error") ? 1 : 0;
    }
    result = runSemver({ ...common, base: baseRef, ...options });
  } catch (error) {
    io.stderr(`api-report: ${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  }
  io.stdout(formatSemver(result));
  return result.failed ? 1 : 0;
}
