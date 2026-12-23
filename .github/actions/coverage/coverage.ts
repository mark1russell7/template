// The script of the action coverage. It has four commands:
//
//   node coverage.ts packages <file>     reads the JSON of "pnpm ls -r --json --depth -1" from the file and gives the
//                                        folder of each package whose test script starts Vitest, one on each line
//   node coverage.ts command <dir>       gives the command of pnpm that starts the tests of the folder: "exec vitest run", or
//                                        "run test" when the test script does work before Vitest
//   node coverage.ts summary <floor> <dir>...
//                                        reads <dir>/coverage/coverage-summary.json of each folder, gives a Markdown
//                                        table, and exits with 1 when a folder has no summary or a value under the floor
//   node coverage.ts collect <folder> <dir>...
//                                        copies the two JSON reports of each folder into <folder>/<dir>/coverage, for the
//                                        upload. The upload action opens each folder below a glob, also node_modules, and
//                                        that search took 15 to 18 minutes in a workspace of 103 packages.
//
// The folders are relative to the current folder. The floor is a percent, and 0 is no floor.
import { copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

/** The four measures of the summary of Vitest (the reporter json-summary of istanbul). */
export const MEASURES = ["statements", "branches", "functions", "lines"] as const;
export type Measure = (typeof MEASURES)[number];
export type Totals = Readonly<Record<Measure, { readonly total: number; readonly covered: number; readonly pct: number | "Unknown" }>>;

/** One row of the table: a package and its totals, or no totals when the summary is missing. */
export interface Row {
  readonly dir: string;
  readonly totals: Totals | undefined;
}

/**
 * This function gives the folders of the packages whose test script starts Vitest, from the JSON of
 * `pnpm ls -r --json --depth -1`. The list has the root of a workspace with packages, except when its Vitest config
 * declares projects. A run of that root starts the tests of the packages again.
 */
export function vitestDirs(
  list: unknown,
  root: string,
  testScriptOf: (dir: string) => string | undefined,
  declaresProjects: (dir: string) => boolean,
): string[] {
  if (!Array.isArray(list)) throw new Error("The list of pnpm is not a JSON array.");
  const dirs = list.map((p) => String((p as { path?: unknown }).path ?? "")).filter((path) => path !== "");
  // A root whose test script only starts the scripts of the packages (pnpm -r test) does not start Vitest, so the
  // filter of the test script below removes it. A root that is a package with its own tests stays.
  const packages = dirs.length > 1 && declaresProjects(root) ? dirs.filter((path) => resolve(path) !== resolve(root)) : dirs;
  return packages
    .filter((path) => /\bvitest\b/.test(testScriptOf(path) ?? ""))
    .map((path) => relative(root, path).replaceAll("\\", "/") || ".")
    .toSorted();
}

/**
 * This function gives the arguments of pnpm that start the tests of a package. A test script can do work before its last
 * command `vitest run`, for example write a file that the tests read. The action then starts the script itself, because
 * pnpm adds the arguments of the coverage at its end. A script of a different form gives `vitest run` alone.
 */
export function testCommand(script: string | undefined): readonly string[] {
  const parts = (script ?? "").split("&&").map((part) => part.trim());
  const last = parts.pop() ?? "";
  const chain = parts.length > 0 && !/[;|&]/.test([...parts, last].join(" "));
  const work = chain && /^vitest run(?:\s|$)/.test(last) && !parts.some((part) => /\bvitest\b/.test(part));
  return work ? ["run", "test"] : ["exec", "vitest", "run"];
}

/** This function gives the test script of the package in a folder, or undefined. */
function testScriptOf(dir: string): string | undefined {
  const file = resolve(dir, "package.json");
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as { scripts?: { test?: string } }).scripts?.test : undefined;
}

const EXTENSIONS = ["ts", "mts", "cts", "js", "mjs", "cjs"];
/** The configs that Vitest reads, in its order: the first `vitest.config` file, else the first `vite.config` file. */
const CONFIGS = ["vitest.config", "vite.config"].flatMap((name) => EXTENSIONS.map((ext) => `${name}.${ext}`));
/** The workspace files of Vitest 3. Vitest 4 removed them, and a config declares `projects` in their place. */
const WORKSPACES = [...EXTENSIONS, "json"].map((ext) => `vitest.workspace.${ext}`);

/**
 * This function tells if the folder declares Vitest projects. It finds a workspace file of Vitest, or the key
 * `projects` or `workspace` in the config that Vitest reads. The argument `read` gives the text of a file, or undefined.
 */
export function declaresProjects(dir: string, read: (file: string) => string | undefined = readIfFile): boolean {
  if (WORKSPACES.some((name) => read(resolve(dir, name)) !== undefined)) return true;
  for (const name of CONFIGS) {
    const text = read(resolve(dir, name));
    if (text !== undefined) return /\b(?:projects|workspace)\s*:/.test(text);
  }
  return false;
}

function readIfFile(file: string): string | undefined {
  return existsSync(file) ? readFileSync(file, "utf8") : undefined;
}

const pct = (m: { readonly pct: number | "Unknown" }): number => (typeof m.pct === "number" ? m.pct : 100);

/** This function gives the Markdown table of the rows and the failures: a missing summary, or a measure under the floor. */
export function coverageTable(rows: readonly Row[], floor: number): { markdown: string; failures: string[] } {
  const failures: string[] = [];
  const lines = rows.map(({ dir, totals }) => {
    if (totals === undefined) {
      failures.push(`${dir}: no coverage summary. The tests failed, or the package has no @vitest/coverage-v8.`);
      return `| ${dir} | - | - | - | - | no summary |`;
    }
    const under = MEASURES.filter((m) => floor > 0 && pct(totals[m]) < floor);
    for (const m of under) failures.push(`${dir}: ${m} ${pct(totals[m]).toFixed(2)} % is under the floor ${String(floor)} %`);
    const cells = MEASURES.map((m) => `${pct(totals[m]).toFixed(2)} % (${String(totals[m].covered)}/${String(totals[m].total)})`);
    return `| ${dir} | ${cells.join(" | ")} | ${under.length > 0 ? `under the floor: ${under.join(", ")}` : "pass"} |`;
  });
  const title = floor > 0 ? `### Coverage (floor ${String(floor)} %)` : "### Coverage (no floor)";
  const markdown = [title, "", "| Package | Statements | Branches | Functions | Lines | Result |", "| --- | ---: | ---: | ---: | ---: | --- |", ...lines, ""].join("\n");
  return { markdown, failures };
}

/** The two JSON reports of a package that the artifact of the action holds. */
const REPORTS = ["coverage-summary.json", "coverage-final.json"] as const;

/** This function copies the reports of each folder into `target`, with the path of the folder. It removes an old `target` first. */
export function collectReports(target: string, dirs: readonly string[]): void {
  rmSync(target, { recursive: true, force: true });
  for (const dir of dirs) {
    for (const name of REPORTS) {
      const from = resolve(dir, "coverage", name);
      if (!existsSync(from)) continue;
      mkdirSync(join(target, dir, "coverage"), { recursive: true });
      copyFileSync(from, join(target, dir, "coverage", name));
    }
  }
}

function main(argv: readonly string[]): number {
  const [command, ...rest] = argv;
  if (command === "packages") {
    // The list comes from a file, not from stdin. A read of a pipe that is not blocking fails with EAGAIN on the runners.
    const [file] = rest;
    if (file === undefined) throw new Error('The command "packages" needs the file of the JSON of "pnpm ls".');
    const list: unknown = JSON.parse(readFileSync(file, "utf8"));
    for (const dir of vitestDirs(list, process.cwd(), testScriptOf, (dir) => declaresProjects(dir))) process.stdout.write(`${dir}\n`);
    return 0;
  }
  if (command === "command") {
    const [dir] = rest;
    if (dir === undefined) throw new Error('The command "command" needs the folder of a package.');
    process.stdout.write(`${testCommand(testScriptOf(dir)).join(" ")}\n`);
    return 0;
  }
  if (command === "summary") {
    const [floorText = "0", ...dirs] = rest;
    const floor = Number(floorText);
    if (!(floor >= 0 && floor <= 100)) throw new Error(`The floor "${floorText}" is not a percent from 0 to 100.`);
    const rows = dirs.map((dir): Row => {
      const file = resolve(dir, "coverage", "coverage-summary.json");
      return { dir, totals: existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as { total: Totals }).total : undefined };
    });
    const { markdown, failures } = coverageTable(rows, floor);
    process.stdout.write(markdown);
    for (const f of failures) process.stderr.write(`::error::${f}\n`);
    return failures.length > 0 ? 1 : 0;
  }
  if (command === "collect") {
    const [target, ...dirs] = rest;
    if (target === undefined) throw new Error('The command "collect" needs the folder for the reports.');
    collectReports(target, dirs);
    return 0;
  }
  throw new Error(`Unknown command "${command ?? ""}". Use "packages", "command", "summary" or "collect".`);
}

if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) process.exitCode = main(process.argv.slice(2));
