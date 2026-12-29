/**
 * The commands `check` and `update` of the bin `api-report`, as functions. `runReports` compares or
 * writes the reports of each package, and `runCli` reads the arguments and writes the result.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { unifiedDiff } from "./diff.ts";
import { byCode, relativePath, type Manifest } from "./entries.ts";
import { FAILURE_KINDS, warningText, warnsUntil, type FailureDays, type FailureId } from "./failures.ts";
import { pageFaults, type ApiPage, type FrontmatterValue } from "./page.ts";
import { REPORT_FORM, reportForm } from "./links.ts";
import { apiModel, MODEL_FORMAT, packageModel, undocumentedExports, type ApiModel, type ApiModelFile } from "./model.ts";
import { referencePage } from "./reference.ts";
import { DEFAULT_TOOL, documentedPackageReport, withoutCount, type DocumentedReport } from "./report.ts";
import { runSemverCli } from "./semver-run.ts";
import { globFolders, reportFolders, workspaceGlobs } from "@mark1russell7/conventions/workspace";

/** The path of the report in a package folder, when the configuration gives no other path. */
export const REPORT_FILE = "test/api/public-api.txt";

/** The configuration of the reports: the field `apiReport` of the root `package.json`, or the options of the CLI. */
export interface ApiReportConfig {
  /** The globs of the package folders, relative to the root. A glob that starts with `!` removes folders. The default is the globs of the workspace and a public root package. */
  readonly packages?: readonly string[];
  /** The path of the report in each package folder. The default is `test/api/public-api.txt`. */
  readonly report?: string;
  /** When true, each private package also gets a report. The default is false. */
  readonly includePrivate?: boolean;
  /** When false, the report reads the fields of `package.json` without `publishConfig`. The default is true. */
  readonly publishConfig?: boolean;
  /** The command that the header of each report names. The default is `api-report`. */
  readonly tool?: string;
  /**
   * When true, the commands fail for a package with a declaration outside the declaration files of its
   * entries. A chunk of a bundler is such a file. The default is false.
   */
  readonly entriesOnly?: boolean;
  /**
   * When true, the commands fail for a package with a declaration that the bundler renamed with `$` and a
   * number, for example `Pick$1`. The default is false.
   */
  readonly uniqueNames?: boolean;
  /** The pages of an API. The command `check` holds their names against the report of each package. */
  readonly pages?: readonly ApiPage[];
  /**
   * The number of exports that can have no doc comment, for each package folder. The command `check` fails when a package
   * has more, and also when it has fewer. Thus the number only goes down. A package with no number has no limit.
   */
  readonly undocumented?: Readonly<Record<string, number>>;
}

/** The command: `check` compares the reports, and `update` writes them. */
export type Mode = "check" | "update";

/** The options of `runReports`. */
export interface RunOptions extends ApiReportConfig, FailureDays {
  readonly mode: Mode;
  /** The root of the repository. */
  readonly root: string;
  /** The package folders to examine. They replace the globs, and a named private package gets a report. */
  readonly folders?: readonly string[];
}

/** The result of one package. */
export interface PackageResult {
  /** The package folder, relative to the root, with `/`. */
  readonly folder: string;
  /** The report file, relative to the root, with `/`. */
  readonly file: string;
  /**
   * `same`: the report is current. `changed` and `new`: the report differs or is missing (`check`),
   * or the command wrote it (`update`). `stale`: a folder has a report, and the run does not read
   * the package: it is private, excluded by a `!` glob, or removed. `private`: the package has no
   * report. `error`: the command did not make the report.
   */
  readonly status: "same" | "changed" | "new" | "stale" | "private" | "error";
  /** The change from the committed report to the new report, in the unified format. */
  readonly diff?: string;
  readonly error?: string;
  /** The form of the committed report, when it is not the form that `update` writes (`REPORT_FORM`). The command `check` accepts the form 1. */
  readonly oldForm?: number;
  /** The faults of the hand-written pages of this package against its report. */
  readonly pageFaults?: readonly string[];
  /** The fault of the doc comments of this package against its number of the field `undocumented`. */
  readonly docFaults?: readonly string[];
  /** The failures that only warn until their day (`failsFrom` of `FAILURE_KINDS`). They do not fail the command. */
  readonly warnings?: readonly string[];
  /** The pages of each export that the command `update` wrote. */
  readonly writtenPages?: readonly string[];
}

/** The result of `runReports`. */
export interface RunResult {
  readonly mode: Mode;
  readonly packages: readonly PackageResult[];
  /** True when the command fails: an error, or (`check` only) a report that is not current. */
  readonly failed: boolean;
}

/**
 * This function reads the field `apiReport` of the `package.json` file at `root`. The result is an
 * empty configuration when the field does not exist.
 *
 * @throws Error when the field is not an object, or a value has the wrong type
 */
export function readConfig(root: string): ApiReportConfig {
  const file = join(root, "package.json");
  if (!existsSync(file)) return {};
  const value = (JSON.parse(readFileSync(file, "utf8")) as Manifest)["apiReport"];
  if (value === undefined) return {};
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("The field apiReport of package.json must be an object.");
  const config = value as Record<string, unknown>;
  const result: { -readonly [K in keyof ApiReportConfig]: ApiReportConfig[K] } = {};
  const packages = config["packages"];
  if (packages !== undefined) {
    if (!Array.isArray(packages) || !packages.every((glob) => typeof glob === "string")) throw new Error("apiReport.packages must be an array of globs.");
    result.packages = packages;
  }
  for (const key of ["report", "tool"] as const) {
    const item = config[key];
    if (item === undefined) continue;
    if (typeof item !== "string" || item === "") throw new Error(`apiReport.${key} must be a string.`);
    result[key] = item;
  }
  for (const key of ["includePrivate", "publishConfig", "entriesOnly", "uniqueNames"] as const) {
    const item = config[key];
    if (item === undefined) continue;
    if (typeof item !== "boolean") throw new Error(`apiReport.${key} must be true or false.`);
    result[key] = item;
  }
  const pages = config["pages"];
  if (pages !== undefined) result.pages = readPages(pages);
  const undocumented = config["undocumented"];
  if (undocumented !== undefined) {
    if (typeof undocumented !== "object" || undocumented === null || Array.isArray(undocumented)) throw new Error("apiReport.undocumented must be an object of package folders and numbers.");
    const wrong = Object.entries(undocumented).find(([, limit]) => !Number.isSafeInteger(limit) || (limit as number) < 0);
    if (wrong !== undefined) throw new Error(`apiReport.undocumented[${JSON.stringify(wrong[0])}] must be 0 or a larger integer.`);
    result.undocumented = undocumented as Record<string, number>;
  }
  const unknown = Object.keys(config).filter((key) => !["packages", "report", "tool", "includePrivate", "publishConfig", "entriesOnly", "uniqueNames", "pages", "undocumented"].includes(key));
  if (unknown.length > 0) throw new Error(`apiReport has unknown fields: ${unknown.join(", ")}.`);
  return result;
}

/** This function reads the field `pages` of `apiReport`. */
function readPages(value: unknown): readonly ApiPage[] {
  if (!Array.isArray(value)) throw new Error("apiReport.pages must be an array.");
  return value.map((item: unknown, index): ApiPage => {
    const at = `apiReport.pages[${index}]`;
    if (typeof item !== "object" || item === null || Array.isArray(item)) throw new Error(`${at} must be an object.`);
    const { package: folder, pages, except, reference, frontmatter, docs } = item as Record<string, unknown>;
    if (typeof folder !== "string" || folder === "") throw new Error(`${at}.package must be a string.`);
    if (reference !== undefined && (typeof reference !== "string" || !isRootPath(reference))) throw new Error(`${at}.reference must be a path in the repository.`);
    const emptyOk = reference !== undefined;
    if (!Array.isArray(pages) || (pages.length === 0 && !emptyOk) || !pages.every((page) => typeof page === "string")) throw new Error(`${at}.pages must be an array of paths.`);
    if (frontmatter !== undefined && reference === undefined) throw new Error(`${at}.frontmatter needs the field reference.`);
    if (docs !== undefined && typeof docs !== "boolean") throw new Error(`${at}.docs must be a boolean.`);
    if (docs !== undefined && reference === undefined) throw new Error(`${at}.docs needs the field reference.`);
    const fields = frontmatter === undefined ? undefined : readFrontmatter(frontmatter, `${at}.frontmatter`);
    const named = {
      package: folder,
      pages: pages as string[],
      ...(reference === undefined ? {} : { reference: reference as string }),
      ...(fields === undefined ? {} : { frontmatter: fields }),
      ...(docs === undefined ? {} : { docs }),
    };
    if (except === undefined) return named;
    if (typeof except !== "object" || except === null || Array.isArray(except) || !Object.values(except).every((reason) => typeof reason === "string")) {
      throw new Error(`${at}.except must be an object of names and reasons.`);
    }
    return { ...named, except: except as Record<string, string> };
  });
}

/** This function reads the field `frontmatter` of an item of `pages`: names of fields, each with a text, a number or a boolean. */
function readFrontmatter(value: unknown, at: string): Readonly<Record<string, FrontmatterValue>> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error(`${at} must be an object of fields.`);
  for (const [key, field] of Object.entries(value)) {
    if (!/^[A-Za-z_][\w-]*$/.test(key)) throw new Error(`${at} has a field name that is not a plain name: ${JSON.stringify(key)}.`);
    const ok = typeof field === "string" || typeof field === "boolean" || typeof field === "number";
    if (!ok) throw new Error(`${at}.${key} must be a text, a number or a boolean.`);
  }
  return value as Record<string, FrontmatterValue>;
}

/** This function is true for a relative path with no `..`. */
function isRootPath(path: string): boolean {
  const clean = path.replaceAll("\\", "/");
  return clean !== "" && !isAbsolute(path) && !clean.split("/").includes("..");
}

/** This function gives the text of a file with `\n` line ends, or undefined when the file does not exist. */
function textOf(file: string): string | undefined {
  return existsSync(file) ? readFileSync(file, "utf8").replace(/\r\n/g, "\n") : undefined;
}

/** A fault of a page or of the doc comments, with the kind of the failure. */
interface PageFault {
  readonly id: FailureId;
  readonly text: string;
}

/** This function gives the faults of the pages of one package. A file that does not exist is a fault, and so is a page of each export that differs from the report. */
function faultsOfPages(root: string, entry: ApiPage, report: DocumentedReport, packageName: string): PageFault[] {
  const missing = entry.pages.filter((page) => !existsSync(resolve(root, page)));
  if (missing.length > 0) return missing.map((page) => ({ id: "page-missing", text: `${page}: the page does not exist.` }));
  const faults: PageFault[] = [];
  if (entry.reference !== undefined && textOf(resolve(root, entry.reference)) !== referenceOf(entry, report, packageName)) {
    faults.push({ id: "page-reference", text: `${entry.reference}: the page differs from the report. Start the command update, and commit the page.` });
  }
  const pages = entry.pages.map((page) => readFileSync(resolve(root, page), "utf8"));
  const names = pageFaults(report.text, packageName, pages, entry.except, entry.reference !== undefined);
  return [...faults, ...names.map((text): PageFault => ({ id: "page-names", text }))];
}

/** This function gives the fault of the doc comments of one package against its limit, or an empty list. */
function faultsOfDocs(folder: string, limit: number, report: DocumentedReport, packageName: string): PageFault[] {
  const missing = undocumentedExports(apiModel(report.text, packageName, report.docs));
  if (missing.length === limit) return [];
  const count = missing.length === 1 ? "1 export has no doc comment" : `${missing.length} exports have no doc comment`;
  if (missing.length < limit) {
    return [{ id: "doc-limit", text: `${count}, and the limit is ${limit}. Set apiReport.undocumented[${JSON.stringify(folder)}] to ${missing.length}, so the number does not go up again.` }];
  }
  return [{ id: "doc-missing", text: `${count}, and the limit is ${limit}: ${missing.join(", ")}. Write the doc comment of each new export in the source, and build the package.` }];
}

/** This function gives the kind of the failure of a package by its status. It gives undefined when the status is not a failure of the command. */
function failureOf(status: PackageResult["status"], mode: Mode): FailureId | undefined {
  if (status === "error") return "package-error";
  if (mode === "update") return undefined;
  if (status === "changed") return "report-changed";
  if (status === "new") return "report-missing";
  return status === "stale" ? "report-stale" : undefined;
}

/** This function gives the page of each export of one package. With the field `docs`, the page also has the doc comments. */
function referenceOf(entry: ApiPage, report: DocumentedReport, packageName: string): string {
  return referencePage(apiModel(report.text, packageName, entry.docs === true ? report.docs : undefined), entry.frontmatter);
}

/** This function writes the page of each export of one package, and gives its path when the text changes. */
function writeReference(root: string, entry: ApiPage, report: DocumentedReport, packageName: string): string[] {
  if (entry.reference === undefined) return [];
  const file = resolve(root, entry.reference);
  const text = referenceOf(entry, report, packageName);
  if (textOf(file) === text) return [];
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
  return [entry.reference];
}

/** This function makes sure that the path of a report stays in its package folder. */
function checkReportPath(report: string): string {
  const clean = report.replaceAll("\\", "/").replace(/^\.\//, "");
  if (clean === "" || isAbsolute(report) || clean.split("/").includes("..")) throw new Error(`The path of a report must be relative to the package folder, with no "..": ${report}`);
  return clean;
}

/**
 * This function gives the folders that the globs name, as absolute paths, in the order of the code
 * units. It ignores the `!` globs and needs no `package.json` file, so the result also has the
 * excluded folders and the folders of removed packages.
 */
function globbedFolders(root: string, globs: readonly string[] | undefined): string[] {
  const found = new Set<string>();
  for (const glob of (globs ?? workspaceGlobs(root) ?? []).filter((item) => !item.startsWith("!"))) {
    for (const folder of globFolders(root, glob)) found.add(folder);
  }
  return [...found].sort(byCode).map((folder) => join(root, folder));
}

/**
 * This function compares (`check`) or writes (`update`) the report of each package. It writes nothing
 * in `check` mode. Without named folders, a run that finds no package fails: it examined nothing,
 * and that is not a pass. A repository of private packages passes: it has no public API to report.
 * A report in a folder that the run does not read is `stale`.
 */
export function runReports(options: RunOptions): RunResult {
  const root = resolve(options.root);
  const report = checkReportPath(options.report ?? REPORT_FILE);
  const named = options.folders !== undefined && options.folders.length > 0;
  const folders = named ? (options.folders ?? []).map((folder) => resolve(root, folder)) : reportFolders(root, options.packages);
  const results: PackageResult[] = [];
  const limits = new Map(Object.entries(options.undocumented ?? {}).map(([folder, count]) => [resolve(root, folder), { folder, count }]));
  const skipped = new Set<string>();
  for (const folder of folders) {
    const shown = relativePath(root, folder) || ".";
    const file = join(folder, report);
    const shownFile = relativePath(root, file);
    const manifestFile = join(folder, "package.json");
    if (!existsSync(manifestFile)) {
      results.push({ folder: shown, file: shownFile, status: "error", error: "no package.json" });
      continue;
    }
    // A CRLF checkout gives the same text
    const current = existsSync(file) ? readFileSync(file, "utf8").replace(/\r\n/g, "\n") : undefined;
    let manifest: Manifest;
    try {
      manifest = JSON.parse(readFileSync(manifestFile, "utf8")) as Manifest;
    } catch (error) {
      results.push({ folder: shown, file: shownFile, status: "error", error: error instanceof Error ? error.message : String(error) });
      continue;
    }
    // A private package has no public API. A named folder gets a report all the same.
    if (manifest.private === true && !named && options.includePrivate !== true) {
      skipped.add(folder);
      if (current === undefined) results.push({ folder: shown, file: shownFile, status: "private" });
      else {
        if (options.mode === "update") rmSync(file);
        results.push({ folder: shown, file: shownFile, status: "stale" });
      }
      continue;
    }
    let documented: DocumentedReport;
    try {
      documented = documentedPackageReport(folder, {
        tool: options.tool ?? DEFAULT_TOOL,
        ...(options.publishConfig === undefined ? {} : { publishConfig: options.publishConfig }),
        ...(options.entriesOnly === undefined ? {} : { entriesOnly: options.entriesOnly }),
        ...(options.uniqueNames === undefined ? {} : { uniqueNames: options.uniqueNames }),
      });
    } catch (error) {
      results.push({ folder: shown, file: shownFile, status: "error", error: error instanceof Error ? error.message : String(error) });
      continue;
    }
    // A committed report of the form 1 is current when its text is the same without the sections of the form 2
    const oldForm = options.mode === "check" && current !== undefined && reportForm(current) === 1 && documented.text !== documented.firstForm;
    const text = oldForm ? documented.firstForm : documented.text;
    const ownPages = (options.pages ?? []).filter((entry) => resolve(root, entry.package) === folder);
    const written = options.mode === "update" ? ownPages.flatMap((entry) => writeReference(root, entry, documented, manifest.name ?? "")) : [];
    const found = options.mode === "check" ? ownPages.flatMap((entry) => faultsOfPages(root, entry, documented, manifest.name ?? "")) : [];
    const limit = limits.get(folder);
    const docs = options.mode === "check" && limit !== undefined ? faultsOfDocs(limit.folder, limit.count, documented, manifest.name ?? "") : [];
    const failing = (list: readonly PageFault[]): string[] => list.filter((fault) => warnsUntil(fault.id, options) === undefined).map((fault) => fault.text);
    const faults = failing(found);
    const docFaults = failing(docs);
    const warnings = [...found, ...docs].flatMap((fault) => {
      const day = warnsUntil(fault.id, options);
      return day === undefined ? [] : [warningText(fault.text, day)];
    });
    const onPages = {
      ...(oldForm ? { oldForm: 1 } : {}),
      ...(faults.length > 0 ? { pageFaults: faults } : {}),
      ...(docFaults.length > 0 ? { docFaults } : {}),
      ...(warnings.length > 0 ? { warnings } : {}),
      ...(written.length > 0 ? { writtenPages: written } : {}),
    };
    // The command update writes the new heading, and the command check accepts the old one
    if (current === text || (options.mode === "check" && current !== undefined && withoutCount(current) === text)) {
      results.push({ folder: shown, file: shownFile, status: "same", ...onPages });
      continue;
    }
    if (options.mode === "update") {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, text);
    }
    const diff = unifiedDiff(current ?? "", text, { from: current === undefined ? "/dev/null" : `a/${shownFile}`, to: `b/${shownFile}` });
    results.push({ folder: shown, file: shownFile, status: current === undefined ? "new" : "changed", diff, ...onPages });
  }
  if (!named) {
    const read = new Set(folders);
    for (const entry of options.pages ?? []) {
      const pageFolder = resolve(root, entry.package);
      if (read.has(pageFolder) && !skipped.has(pageFolder)) continue;
      results.push({ folder: entry.package, file: entry.pages[0] ?? entry.reference ?? "", status: "error", error: "the field pages names a package that the command does not read" });
    }
    for (const [folder, limit] of limits) {
      if (read.has(folder) && !skipped.has(folder)) continue;
      results.push({ folder: limit.folder, file: join(limit.folder, report).replaceAll("\\", "/"), status: "error", error: "the field undocumented names a package that the command does not read" });
    }
    for (const folder of globbedFolders(root, options.packages)) {
      const file = join(folder, report);
      if (read.has(folder) || !existsSync(file)) continue;
      if (options.mode === "update") rmSync(file);
      results.push({ folder: relativePath(root, folder), file: relativePath(root, file), status: "stale" });
    }
    if (results.every((result) => result.status === "stale")) {
      results.push({ folder: ".", file: report, status: "error", error: "no package. The command read the globs of the workspace, or a package.json file in the root." });
    }
  }
  let failed = false;
  const packages = results.map((result): PackageResult => {
    if ((result.pageFaults?.length ?? 0) + (result.docFaults?.length ?? 0) > 0) failed = true;
    const id = failureOf(result.status, options.mode);
    if (id === undefined) return result;
    const day = warnsUntil(id, options);
    if (day === undefined) failed = true;
    return day === undefined ? result : { ...result, warnings: [warningText((options.kinds ?? FAILURE_KINDS)[id].title, day), ...(result.warnings ?? [])] };
  });
  return { mode: options.mode, packages, failed };
}

/** The options of `writeModel`. */
export interface ModelOptions extends Pick<ApiReportConfig, "packages" | "includePrivate" | "publishConfig"> {
  /** The root of the repository. */
  readonly root: string;
  /** The file to write, relative to `root`. */
  readonly out: string;
  /** The package folders. Without folders, the function reads each public package of the globs. */
  readonly folders?: readonly string[];
}

/**
 * This function writes the model of each package into one JSON file, with the format tag `api-model/1`, and
 * gives the file. A site build reads this file. A named folder gets a model, also when its package is private.
 */
export function writeModel(options: ModelOptions): ApiModelFile {
  const root = resolve(options.root);
  const named = options.folders !== undefined && options.folders.length > 0;
  const folders = named ? (options.folders ?? []).map((folder) => resolve(root, folder)) : reportFolders(root, options.packages);
  const packages: ApiModel[] = [];
  for (const folder of folders) {
    const manifest = JSON.parse(readFileSync(join(folder, "package.json"), "utf8")) as Manifest;
    if (manifest.private === true && !named && options.includePrivate !== true) continue;
    try {
      packages.push(packageModel(folder, options.publishConfig === undefined ? {} : { publishConfig: options.publishConfig }));
    } catch (error) {
      throw new Error(`${relativePath(root, folder) || "."}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
    }
  }
  if (packages.length === 0) throw new Error("no package for the model. Name a package folder, or check the globs of the workspace.");
  const file: ApiModelFile = { format: MODEL_FORMAT, packages };
  const out = resolve(root, options.out);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, `${JSON.stringify(file, null, 2)}\n`);
  return file;
}

/** The most lines of the diff of one package in the output. */
const MAX_DIFF_LINES = 400;

/** This function shortens a diff to `MAX_DIFF_LINES` lines. */
function shortDiff(diff: string): string {
  const lines = diff.replace(/\n$/, "").split("\n");
  if (lines.length <= MAX_DIFF_LINES) return `${lines.join("\n")}\n`;
  return `${lines.slice(0, MAX_DIFF_LINES).join("\n")}\n... ${lines.length - MAX_DIFF_LINES} more lines. Start the command update and read the diff in git.\n`;
}

/** This function gives the text of a result for a terminal or a CI log. */
export function formatResult(result: RunResult, tool: string = DEFAULT_TOOL): string {
  const by = (status: PackageResult["status"]): PackageResult[] => result.packages.filter((item) => item.status === status);
  const reports = result.packages.filter((item) => item.status !== "private" && item.status !== "stale" && item.status !== "error").length;
  const out: string[] = [`${reports} public packages with a report of the API, ${by("private").length} private packages without a report.`];
  const list = (title: string, items: readonly PackageResult[], line: (item: PackageResult) => string): void => {
    if (items.length === 0) return;
    out.push(`${title}:`);
    for (const item of items) out.push(`  ${line(item)}`);
  };
  const update = result.mode === "update";
  list(update ? "Written" : "The report differs from the built .d.ts files", by("changed"), (item) => item.file);
  list(update ? "Written (new)" : "No report", by("new"), (item) => (update ? item.file : `${item.folder} (${item.file})`));
  list(update ? "Removed (the command does not read the package)" : "A report of a package that the command does not read", by("stale"), (item) => item.file);
  list("Written (the page of each export)", result.packages.filter((item) => (item.writtenPages?.length ?? 0) > 0), (item) => (item.writtenPages ?? []).join(", "));
  list("Errors", by("error"), (item) => `${item.folder}: ${item.error ?? "unknown error"}`);
  for (const item of result.packages) {
    if ((item.pageFaults?.length ?? 0) > 0) out.push(`The page of the API of ${item.folder} differs from its report:`, ...(item.pageFaults ?? []).map((fault) => `  ${fault}`));
  }
  for (const item of result.packages) {
    if ((item.docFaults?.length ?? 0) > 0) out.push(`The doc comments of ${item.folder}:`, ...(item.docFaults ?? []).map((fault) => `  ${fault}`));
  }
  list("Warnings", result.packages.filter((item) => (item.warnings?.length ?? 0) > 0), (item) => `${item.folder}: ${(item.warnings ?? []).join(" ")}`);
  const old = result.packages.filter((item) => item.oldForm !== undefined).length;
  if (old > 0) out.push(`${old} reports have an old form. The command check accepts them. ${tool} update writes the form ${REPORT_FORM}, and the semver gate then sees more changes.`);
  let text = `${out.join("\n")}\n`;
  if (!update) {
    for (const item of by("changed")) text += `\n${shortDiff(item.diff ?? "")}`;
    if (by("changed").length + by("new").length + by("stale").length > 0) {
      text += `\nTo accept a change of the API, start the build, then \`${tool} update\`, review the diff, and commit the reports.\n`;
    }
  }
  return text;
}

/** This function gives the result as Markdown for the summary of a GitHub Actions run. It gives an empty string when all reports are current. */
export function summaryMarkdown(result: RunResult): string {
  const changed = result.packages.filter((item) => item.status === "changed" || item.status === "new");
  const other = result.packages.filter((item) => item.status === "stale" || item.status === "error");
  const pages = result.packages.flatMap((item) => [...(item.pageFaults ?? []), ...(item.docFaults ?? [])].map((fault) => `- \`${item.folder}\`: ${fault}`));
  const warnings = result.packages.flatMap((item) => (item.warnings ?? []).map((warning) => `- Warning: \`${item.folder}\`: ${warning}`));
  if (changed.length === 0 && other.length === 0 && pages.length === 0 && warnings.length === 0) return "";
  const out = ["### Public API reports", ""];
  for (const item of changed) out.push(`<details><summary><code>${item.file}</code> (${item.status})</summary>`, "", "```diff", shortDiff(item.diff ?? "").replace(/\n$/, ""), "```", "", "</details>", "");
  for (const item of other) out.push(`- \`${item.file}\`: ${item.status === "stale" ? "a report of a package that the command does not read" : (item.error ?? "error")}`);
  out.push(...pages, ...warnings);
  return `${out.join("\n")}\n`;
}

/** The input and output of `runCli`. */
export interface CliIo {
  readonly cwd: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
}

/** The help text of the bin. */
export const USAGE: string = `Usage: api-report <check | update | model> [options] [<package folder>...]
       api-report semver [--base <commit>] [options] [<package folder>...]
       api-report semver --self [options] [<package folder>...]

  check                  Compare each report with the built .d.ts files. Exit code 1 when a report differs, is missing or has no
                         package that the command reads, or when the command finds no package.
  update                 Write each report again, and each page of the field reference. Remove each report of a package that the
                         command does not read.
  semver                 Check that the version bump of each package fits the change of its API. Refer to api-report semver --help.
  model                  Write the model of each package, with its doc comments, into the JSON file of --out. A site build
                         reads this file.

  --out <file>           The file of the command model, relative to the current folder.
  --root <folder>        The root of the repository. The default is the current folder.
  --packages <glob>      A glob of package folders. Use it again for more globs. The default is the globs of the workspace and a public root package.
  --report <path>        The path of the report in each package folder. The default is ${REPORT_FILE}.
  --include-private      Also make a report for each private package.
  --no-publish-config    Read the fields of package.json without publishConfig.
  --entries-only         Fail for a package with a declaration in a file that is not the declaration file of an entry,
                         for example a chunk of a bundler.
  --unique-names         Fail for a package with a declaration that the bundler renamed with $ and a number,
                         for example Pick$1.
  -h, --help             Show this text.

The field "apiReport" of the root package.json can set packages, report, includePrivate, publishConfig, entriesOnly,
uniqueNames, tool, pages and undocumented (the count of exports with no doc comment of each package folder).
`;

/** An error of the arguments: exit code 2 and the help text. */
class UsageError extends Error {}

/** This function writes the file of the command `model`, and gives the exit code of the bin. */
function modelCli(
  io: CliIo,
  root: string,
  out: string | undefined,
  packages: readonly string[],
  folders: readonly string[],
  flags: { readonly includePrivate?: boolean; readonly publishConfig?: boolean },
): number {
  if (out === undefined) {
    io.stderr(`api-report: the command model needs --out <file>.\n\n${USAGE}`);
    return 2;
  }
  try {
    const config = readConfig(root);
    const includePrivate = flags.includePrivate ?? config.includePrivate;
    const publishConfig = flags.publishConfig ?? config.publishConfig;
    const listed = packages.length > 0 ? packages : config.packages;
    const file = writeModel({
      ...(listed === undefined ? {} : { packages: listed }),
      ...(includePrivate === undefined ? {} : { includePrivate }),
      ...(publishConfig === undefined ? {} : { publishConfig }),
      root,
      out,
      folders: folders.map((folder) => resolve(io.cwd, folder)),
    });
    const names = file.packages.map((model) => model.packageName).join(", ");
    io.stdout(`api-report: wrote the model of ${names} to ${relativePath(io.cwd, out) || out}.\n`);
    return 0;
  } catch (error) {
    io.stderr(`api-report: ${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  }
}

/** This function starts the bin with the arguments `args`, and gives its exit code. */
export function runCli(args: readonly string[], io: CliIo): number {
  if (args[0] === "semver") return runSemverCli(args.slice(1), io, readConfig);
  let mode: Mode | "model" | undefined;
  let out: string | undefined;
  let root = io.cwd;
  const packages: string[] = [];
  const folders: string[] = [];
  const flags: { report?: string; includePrivate?: boolean; publishConfig?: boolean; entriesOnly?: boolean; uniqueNames?: boolean } = {};
  for (let index = 0; index < args.length; index++) {
    const arg = args[index] ?? "";
    const value = (): string => {
      const next = args[++index];
      if (next === undefined || next.startsWith("-")) throw new UsageError(`The option ${arg} needs a value.`);
      return next;
    };
    try {
      if (arg === "check" || arg === "--check") mode = "check";
      else if (arg === "update" || arg === "--update") mode = "update";
      else if (arg === "model") mode = "model";
      else if (arg === "--out") out = resolve(io.cwd, value());
      else if (arg === "--root") root = resolve(io.cwd, value());
      else if (arg === "--packages") packages.push(value());
      else if (arg === "--report") flags.report = value();
      else if (arg === "--include-private") flags.includePrivate = true;
      else if (arg === "--no-publish-config") flags.publishConfig = false;
      else if (arg === "--entries-only") flags.entriesOnly = true;
      else if (arg === "--unique-names") flags.uniqueNames = true;
      else if (arg === "--help" || arg === "-h") {
        io.stdout(USAGE);
        return 0;
      } else if (arg.startsWith("-")) throw new UsageError(`An unknown option: ${arg}`);
      else folders.push(arg);
    } catch (error) {
      if (!(error instanceof UsageError)) throw error;
      io.stderr(`api-report: ${error.message}\n\n${USAGE}`);
      return 2;
    }
  }
  if (mode === undefined) {
    io.stderr(`api-report: give the command check, update or model.\n\n${USAGE}`);
    return 2;
  }
  if (mode !== "model" && out !== undefined) {
    io.stderr(`api-report: the option --out is only for the command model.\n\n${USAGE}`);
    return 2;
  }
  if (mode === "model") {
    const unused = [flags.report !== undefined && "--report", flags.entriesOnly === true && "--entries-only", flags.uniqueNames === true && "--unique-names"].find((option) => option !== false);
    if (unused !== undefined) {
      io.stderr(`api-report: The command model does not use ${unused}.\n\n${USAGE}`);
      return 2;
    }
    return modelCli(io, root, out, packages, folders, flags);
  }
  let result: RunResult;
  let tool: string;
  try {
    const config = readConfig(root);
    tool = config.tool ?? DEFAULT_TOOL;
    result = runReports({
      ...config,
      ...flags,
      ...(packages.length > 0 ? { packages } : {}),
      mode,
      root,
      folders: folders.map((folder) => resolve(io.cwd, folder)),
    });
  } catch (error) {
    io.stderr(`api-report: ${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  }
  io.stdout(formatResult(result, tool));
  const summary = io.env["GITHUB_STEP_SUMMARY"];
  if (summary && mode === "check") {
    const markdown = summaryMarkdown(result);
    if (markdown !== "") appendFileSync(summary, markdown);
  }
  return result.failed ? 1 : 0;
}
