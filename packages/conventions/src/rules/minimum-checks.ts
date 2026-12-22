/**
 * The minimum checks of each kind of package. A check that is not there gives no red run. The
 * shared CI starts the test script of each package that has one, and it skips the others with no sign. Three rules find
 * a missing check:
 *
 * - `package-tested`: a package with source files has a test file, and a test script starts a test runner on it.
 * - `library-mutated`: a repository with a public library has mutation tests: a lane, and a workflow that starts it.
 * - `app-browser-test`: an app with a page has a test in a browser: Playwright, or the site check of the template.
 *
 * The coverage has its own rule (`coverage-provider`), and so has a runner that passes with no test (`tests-required`).
 * The three rules are ratchets (the option `known`): each package that breaks them today names the item that fixes it.
 * The rule `library-mutated` has one entry for the repository, with the name of its root package.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isObject } from "../config.ts";
import { codePackages, DEPENDENCY_FIELDS, inFolder, specifiersOf, type Break, type Options, type PackageInfo, type Rule, type RuleContext, type RuleOutcome } from "../rule.ts";
import { applyKnown, KNOWN_OPTION, packageKey } from "./known-packages.ts";
import { isTestFile } from "./tsconfig-test.ts";

/** A source file of JavaScript or TypeScript. */
const CODE = /\.(?:[cm]?[jt]s|[jt]sx)$/;

/** A file that holds no behavior of its package: a declaration, or the config of a tool. */
const NO_BEHAVIOR = /\.d\.[cm]?ts$|\.config\.[cm]?[jt]s$/;

/** A folder of tests, fixtures, scripts, benches or examples. */
const SIDE_FOLDER = /(?:^|\/)(?:test|tests|__tests__|fixtures?|__fixtures__|scripts|bench|benches|benchmarks|examples?|e2e)\//;

/** A folder of tests: each code file in it is a test or a helper of one. */
const TEST_FOLDER = /(?:^|\/)(?:test|tests|e2e)\//;

/** A command that starts a test runner. */
const RUNNER = /\b(?:vitest|jest|playwright)\b|\bnode\b[^&|;]*\s--test\b|\btsx\b[^&|;]*\s--test\b/;

/** A lane file of `@mark1russell7/rigor-mutation`: `mutation.json`, or `mutation-<name>.json`, but not the list of the disables. */
const LANE_FILE = /(?:^|\/)mutation(?!-disables|-test-counts)(?:-[\w-]+)?\.json$/;

/** A config of Stryker. */
const STRYKER_CONFIG = /(?:^|\/)\.?stryker\.(?:conf|config)\.(?:json|[cm]?[jt]s)$/;

/** A config of Playwright. */
const PLAYWRIGHT_CONFIG = /(?:^|\/)playwright(?:\.[\w-]+)*\.config\.[cm]?[jt]s$/;

/** A line of a workflow that starts mutation tests: a shared workflow or an action, the CLI of the lane, Stryker, or a script `mutation`. */
const STARTS_MUTATION = /\buses:.*\bmutation\b|\brigor-mutation\b|\bstryker\s+run\b|\b(?:pnpm|npm)\b.*\smutation\b/;

/** A line of a workflow that checks the site of a repository in a browser. */
const STARTS_SITE_CHECK = /uses:\s*\S*(?:reusable-pages-check\.ya?ml|reusable-pages\.ya?ml|actions\/site-check)(?:@|\s|$)/;

/** The dependencies that make a private package a desktop app. */
const APP_DEPENDENCIES: ReadonlySet<string> = new Set(["electron"]);

/** This function gives the scripts of a package, as text. */
function scriptsOf(info: PackageInfo): readonly (readonly [string, string])[] {
  const scripts = info.manifest["scripts"];
  if (!isObject(scripts)) return [];
  return Object.entries(scripts).filter((entry): entry is [string, string] => typeof entry[1] === "string");
}

/** This function gives the test scripts of a package: `test`, and each script `test:<name>`. */
const testScripts = (info: PackageInfo): readonly string[] =>
  scriptsOf(info)
    .filter(([name]) => name === "test" || name.startsWith("test:"))
    .map(([, command]) => command);

/** This function gives the files of git in the folder of a package, relative to it. A file of a nested package is not one. */
function ownFiles(info: PackageInfo, all: readonly PackageInfo[], files: readonly string[]): string[] {
  const prefix = info.folder === "" ? "" : `${info.folder}/`;
  const nested = all.filter((other) => other.folder !== info.folder && other.folder.startsWith(prefix)).map((other) => `${other.folder}/`);
  return files.filter((path) => path.startsWith(prefix) && !nested.some((folder) => path.startsWith(folder))).map((path) => path.slice(prefix.length));
}

/** This function tells if a file, relative to its package, is a source file with behavior: no test, declaration or config. */
export const isBehaviorFile = (path: string): boolean => CODE.test(path) && !NO_BEHAVIOR.test(path) && !isTestFile(path) && !SIDE_FOLDER.test(path);

/** This function gives the text of a file of the repository, or an empty text when the disk does not have it. */
function diskText(context: RuleContext, path: string): string {
  try {
    return readFileSync(join(context.root, path), "utf8");
  } catch {
    return "";
  }
}

/** This function gives the lines of the workflows of a repository, without the comment lines. */
function workflowCode(context: RuleContext, files: readonly string[]): string[] {
  return files
    .filter((path) => /^\.github\/workflows\/[^/]+\.ya?ml$/.test(path))
    .flatMap((path) => diskText(context, path).split(/\r?\n/))
    .filter((line) => !line.trimStart().startsWith("#"));
}

/** This function tells if the text of a lane file names one or more packages. A file that is not JSON names none. */
export function namesLanes(text: string): boolean {
  try {
    const lane: unknown = JSON.parse(text);
    return isObject(lane) && isObject(lane["packages"]) && Object.keys(lane["packages"]).length > 0;
  } catch {
    return false;
  }
}

/** This function tells if a package is a public library: it goes to npm, and a program can import it. */
export function isPublicLibrary(info: PackageInfo): boolean {
  const { manifest } = info;
  return manifest["private"] !== true && typeof manifest["name"] === "string" && (manifest["main"] !== undefined || manifest["exports"] !== undefined || manifest["module"] !== undefined);
}

/** This function tells if a package is an app with a page: a private package with an `index.html` in its folder, or on Electron. */
export function isPageApp(info: PackageInfo, own: readonly string[]): boolean {
  if (info.manifest["private"] !== true) return false;
  if (own.includes("index.html")) return true;
  return DEPENDENCY_FIELDS.some((field) => specifiersOf(info.manifest, field).some(([name]) => APP_DEPENDENCIES.has(name)));
}

/**
 * The check of one package with its own files. It gives the words of the break after the name of the package. An empty text
 * is a pass. The value undefined is a package that the rule does not examine.
 */
type PackageCheck = (info: PackageInfo, own: readonly string[]) => string | undefined;

/** This function applies the check of `prepare` to each code package, and then the ratchet of the rule. */
function eachPackage(id: string, context: RuleContext, options: Options, prepare: (files: readonly string[]) => PackageCheck): RuleOutcome {
  const files = context.gitFiles();
  if (files === undefined) return { skipped: "the root is not in a git repository" };
  const check = prepare(files);
  const all = codePackages(context);
  const byPackage = new Map<string, Break[]>();
  for (const info of all) {
    const words = check(info, ownFiles(info, all, files));
    if (words === undefined) continue;
    byPackage.set(packageKey(info), words === "" ? [] : [{ file: inFolder(info.folder, "package.json"), line: 1, message: `${packageKey(info)} ${words}` }]);
  }
  return applyKnown(id, options, context.rootPackage.text, byPackage);
}

/** The sources of the three rules. */
const SOURCES = [
  { repo: "private", rule: "quality-bar", doc: "a decision of 2026-10-30 (gates fail closed) and the minimum checks of each kind of repository" },
  { repo: "template", rule: "minimum-checks", doc: "reusable-ci.yml: pnpm -r --if-present run test skips a package with no test script" },
] as const;

/** The end of each fix: the ratchet. */
const UNTIL_THEN = "Until then, add the package to the option known with the id of the tracker item that adds it.";

export const packageTested: Rule = {
  id: "package-tested",
  title: "Each package with source files has a test file, and a test script starts a test runner on it.",
  reason:
    "The shared CI starts the script `test` of each package that has one, and it skips the others with no sign. A package with no test, or with tests that no script starts, is then green and nobody sees it.",
  fix: `Add a test and the script "test": "vitest run" to the package. ${UNTIL_THEN}`,
  sources: SOURCES,
  options: { known: KNOWN_OPTION },
  failsFrom: "2027-01-12",
  check(context, options) {
    return eachPackage("package-tested", context, options, () => {
      // A script of the root that starts a runner itself reads the tests of each package. `pnpm -r run test` does not.
      const rootRuns = testScripts(context.rootPackage).some((command) => RUNNER.test(command));
      return (info, own) => {
        if (!own.some(isBehaviorFile)) return undefined;
        if (!own.some((path) => isTestFile(path) || (TEST_FOLDER.test(path) && CODE.test(path)))) return "has source files and no test file.";
        if (!rootRuns && testScripts(info).length === 0) return "has test files, and no test script starts them. The shared CI skips the package with no sign.";
        return "";
      };
    });
  },
};

export const libraryMutated: Rule = {
  id: "library-mutated",
  title: "A repository with a public library has mutation tests: a mutation lane, and a workflow that starts it.",
  reason:
    "The coverage tells which lines a test starts, not which faults a test finds. A mutation test changes the source and counts the changes that no test finds. A lane that no workflow starts gives no score, and nothing shows it.",
  fix: "Add mutation.json with one library, and call reusable-mutation.yml of the template from a scheduled workflow (CI.md, the mutation tests). Until then, add the name of the root package to the option known with the id of the tracker item that adds it.",
  sources: SOURCES,
  options: { known: KNOWN_OPTION },
  failsFrom: "2027-02-09",
  check(context, options) {
    const files = context.gitFiles();
    if (files === undefined) return { skipped: "the root is not in a git repository" };
    const all = codePackages(context);
    // The rule package-tested tells a library with no test.
    const libraries = all.filter((info) => {
      const own = ownFiles(info, all, files);
      return isPublicLibrary(info) && own.some(isBehaviorFile) && own.some(isTestFile);
    });
    const root = packageKey(context.rootPackage);
    if (libraries.length === 0) return applyKnown("library-mutated", options, context.rootPackage.text, new Map());
    const lane = files.some((path) => STRYKER_CONFIG.test(path) || (LANE_FILE.test(path) && namesLanes(diskText(context, path))));
    const started = workflowCode(context, files).some((line) => STARTS_MUTATION.test(line));
    const names = `${libraries.slice(0, 3).map(packageKey).join(", ")}${libraries.length > 3 ? ` and ${String(libraries.length - 3)} more` : ""}`;
    const message = !lane ? `The public libraries of the repository have no mutation tests: ${names}.` : !started ? `The repository has a mutation lane for its public libraries (${names}), and no workflow starts it.` : undefined;
    return applyKnown("library-mutated", options, context.rootPackage.text, new Map([[root, message === undefined ? [] : [{ file: "package.json", line: 1, message }]]]));
  },
};

export const appBrowserTest: Rule = {
  id: "app-browser-test",
  title: "Each app with a page has a test in a browser: a config of Playwright, or the site check of the template.",
  reason:
    "A unit test does not load the page. A page that does not start, a missing file of the build or an error of the browser passes each unit test, and the first user finds it.",
  fix: `Add playwright.config.ts with one test that opens the page, or check the site with reusable-pages-check.yml of the template. ${UNTIL_THEN}`,
  sources: SOURCES,
  options: { known: KNOWN_OPTION },
  failsFrom: "2027-02-09",
  check(context, options) {
    return eachPackage("app-browser-test", context, options, (files) => {
      const configs = files.filter((path) => PLAYWRIGHT_CONFIG.test(path));
      const siteChecked = workflowCode(context, files).some((line) => STARTS_SITE_CHECK.test(line));
      return (info, own) => {
        if (!isPageApp(info, own)) return undefined;
        // A config in the package, or at the root of the repository. The config of another package is not a test of this app.
        const tested = configs.some((path) => own.some((file) => inFolder(info.folder, file) === path) || !path.includes("/"));
        // The site check opens the pages of the site in a browser. An app on Electron has no such page.
        return tested || (siteChecked && own.includes("index.html")) ? "" : "is an app with a page, and no test opens it in a browser.";
      };
    });
  },
};
