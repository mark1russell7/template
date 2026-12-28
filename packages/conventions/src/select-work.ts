/**
 * The whole choice of a change (CI.md, "The choice of a change"). It has the jobs, the scripts and the test files that a
 * list of changed files can affect, each with the change that selects it. It is a plain function over data. It joins `select`,
 * `selectScripts`, and `selectTests` or `selectReach`, so the three choices have one rule for a file that nobody knows.
 *
 * - A file has a place when it is in a package, or when it is a global file or a file of a tool. It also has a place when a
 *   rule of a job, of a script or of the tests names it. The folder of the root package gives no place.
 * - A file with no place selects everything: each job, each script and each test.
 * - Each part also fails open for itself. A file with a place that no script rule names selects each script. A file whose
 *   effect the test graph cannot see selects each test. The caller names the files that no script reads (`unread`).
 *
 * The order of the files has no effect, and one more file does not take a job, a script or a test out.
 */
import { globToRegExp } from "@mark1russell7/files/glob";
import { type ChangedFile, type FileReason, type JobChoice, select, type Selection, type SelectInput, SHARED_JOBS, testFacts } from "./select.ts";
import { type ReachChange, type ReachInput, type ReachWay, selectReach } from "./select-reach.ts";
import { type ScriptChoice, type SelectScriptsInput, selectScripts } from "./select-scripts.ts";
import { CODE_FILE, globTest, PAGE_FILE, pageAddress, parseRoutes, selectTests, TEST_GLOBAL_FILES, type TestCause, type TestRules, type TestSelectInput } from "./select-tests.ts";
import { byCode, trimEndSlashes } from "./workspace.ts";

/** The scripts of a repository, and the globs of the files that no script reads. The globs start at the repository root. */
export interface WorkScripts extends Pick<SelectScriptsInput, "scripts" | "packageScripts"> {
  readonly unread?: readonly string[];
}

/** The tree of the head for `selectTests`. The paths start at the workspace root. `select` gives the changes and the packages. */
export type WorkTree = Pick<TestSelectInput, "paths" | "texts" | "rules" | "traced" | "refs">;

/** The import graph of the caller for `selectReach`. The paths start at the workspace root. */
export interface WorkReach extends Omit<ReachInput, "changes"> {
  /** The facts of the changed files that the caller knows (`configFacts`, or a graph of the exports). */
  readonly facts?: readonly ReachChange[];
}

/** The input of `selectWork`: the input of `select`, and the rules of the scripts and of the tests. */
export interface WorkInput extends Omit<SelectInput, "unplaced"> {
  readonly scripts?: WorkScripts;
  /** The test files with the graph of the names, or with the import graph of the caller. With no value, the choice has no test. */
  readonly tests?: { readonly tree: WorkTree } | { readonly reach: WorkReach };
}

/** The reason of a script: the reason of the whole choice, the changed files that it reads, or none. */
export type ScriptCause = ScriptChoice["because"] | { readonly kind: "global" | "unplaced"; readonly files: readonly string[] };

/** The choice of one script of a change. */
export interface ScriptPick extends Omit<ScriptChoice, "because"> {
  /** The reason why the script runs, or why it does not run. */
  readonly because: ScriptCause;
}

/**
 * A test file that a change selects. The value `everything` of `way` tells that the change selects each test. The value
 * `graph` tells that the graph of the names comes from the change to the test.
 */
export interface TestPick {
  /** The path of the test file. It starts at the workspace root, as in the tree and in the graph. */
  readonly path: string;
  /** The changed file that selects the test. It starts at the repository root, as in the input. */
  readonly via: string;
  /** The way from the changed file to the test. */
  readonly way: ReachWay | "graph" | "everything";
  /** The glob or the word of the way. */
  readonly match?: string;
}

/** The whole choice of a change. It is plain JSON data. */
export interface WorkChoice {
  /** The value `true` tells that a global file or a file with no place selects everything. */
  readonly everything: boolean;
  /** The files that no rule places. */
  readonly unplaced: readonly FileReason[];
  /** Each job of the rules, with its reason. */
  readonly jobs: readonly JobChoice[];
  /** Each script of the rules, with its reason. */
  readonly scripts: readonly ScriptPick[];
  /** The selected test files, in the order of the tree. */
  readonly tests: readonly TestPick[];
  /** The count of the test files of the input. */
  readonly testCount: number;
  /** The record of `select`: the packages, the global files and the files of the tools. */
  readonly selection: Selection;
}

/** This function gives the changed files in the order of their paths, each path one time. */
function sorted(files: readonly ChangedFile[]): ChangedFile[] {
  const byPath = new Map<string, ChangedFile>();
  for (const file of files) {
    const seen = byPath.get(file.path);
    // The smaller letter wins, so the order of two entries of one path has no effect.
    if (seen === undefined || byCode(file.status, seen.status) < 0) byPath.set(file.path, file);
  }
  return [...byPath.values()].sort((a, b) => byCode(a.path, b.path));
}

/** This function tells which paths the rules of the graph of the names know. */
function knownToTree(rules: TestRules): (path: string) => boolean {
  const named = globTest([...rules.tests, ...rules.inert, ...rules.global, ...TEST_GLOBAL_FILES]);
  const routes = parseRoutes(rules.routes ?? []);
  return (path) => named(path) || CODE_FILE.test(path) || (PAGE_FILE.test(path) && pageAddress(path, routes) !== undefined);
}

/**
 * This function gives the changes of a selection for `selectReach`. A fact of the caller wins. A file that only some jobs
 * read changes no test. The lockfile and a manifest have an effect that the import closures do not show, so with no fact
 * they select each test.
 */
function reachChanges(selection: Selection, prefix: string, facts: readonly ReachChange[]): ReachChange[] {
  const byPath = new Map(facts.map((fact) => [fact.path, fact]));
  const tools = new Set(selection.tools.map((item) => item.path));
  return testFacts(selection, [], prefix).changes.map(({ path }): ReachChange => {
    const fact = byPath.get(path);
    if (fact !== undefined) return fact;
    if (/(?:^|\/)(?:package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml)$/.test(path)) return { path, every: "the caller gives no fact of the config" };
    return tools.has(prefix + path) ? { path, words: [] } : { path };
  });
}

/**
 * This function gives the choices of `selectScripts`. Its paths start at the repository root, and the ids of the packages
 * start at the workspace root. So the function gives it the folder of each package, and puts the id back.
 */
function scriptChoices(input: WorkInput, files: readonly string[]): ScriptChoice[] {
  const { scripts = [], packageScripts = [] } = input.scripts ?? {};
  const root = trimEndSlashes(input.root);
  const folderOf = (id: string): string => (root === "" ? id : id === "." ? root : `${root}/${id}`);
  const ids = new Map(input.packages.map((pkg) => [folderOf(pkg.id), pkg.id]));
  const rules = packageScripts.map((rule) => (rule.reads === undefined ? rule : { ...rule, reads: Object.fromEntries(Object.entries(rule.reads).map(([id, globs]) => [folderOf(id), globs])) }));
  return selectScripts({ files, scripts, packageScripts: rules, packages: [...ids.keys()] }).map((choice) => ({ ...choice, package: choice.package === null ? null : (ids.get(choice.package) ?? choice.package) }));
}

/** This function gives the paths that a choice of a script names. */
const readBy = (choices: readonly ScriptChoice[]): Set<string> => new Set(choices.flatMap((choice) => (choice.because.kind === "paths" ? choice.because.files : [])));

/** This function gives the scripts of a selection. A file that no rule names selects each script. */
function scriptPicks(input: WorkInput, selection: Selection, choices: readonly ScriptChoice[]): ScriptPick[] {
  const each = (kind: "global" | "unplaced", files: readonly string[]): ScriptPick[] => choices.map((choice) => ({ ...choice, run: true, because: { kind, files } }));
  if (selection.global.length > 0) return each("global", selection.global.map((item) => item.path));
  if (selection.unplaced.length > 0) return each("unplaced", selection.unplaced.map((item) => item.path));
  const read = readBy(choices);
  const isUnread = globTest(input.scripts?.unread ?? []);
  const lost = selection.files.map((item) => item.path).filter((path) => !read.has(path) && !isUnread(path));
  return lost.length > 0 ? each("unplaced", lost) : [...choices];
}

/** The tests of a selection, and the count of the test files. */
interface WorkTests {
  readonly picks: readonly TestPick[];
  readonly count: number;
}

/** This function gives each test with one cause. */
const everyTest = (paths: readonly string[], via: string): WorkTests => ({ picks: paths.map((path) => ({ path, via, way: "everything" })), count: paths.length });

/** This function gives the tests of a selection over the graph of the names. The paths start at the workspace root. */
function treeTests(tree: WorkTree, input: WorkInput, selection: Selection, prefix: string): WorkTests {
  const all = tree.paths.filter(globTest(tree.rules.tests));
  const { because, ...facts } = testFacts(selection, input.packages, prefix, input.versions);
  if (because !== undefined) return everyTest(all, firstOf(because));
  const choice = selectTests({ ...tree, ...facts });
  if (choice.everything) return everyTest(all, prefix + firstOf(choice.because));
  const scans = new Map(choice.scans.map((scan) => [scan.path, scan]));
  const picks = choice.selected.map(({ path, via }): TestPick => {
    const scan = scans.get(path);
    const from = prefix + via;
    if (path === via) return { path, via: from, way: "test" };
    return scan?.via === via ? { path, via: from, way: "scan", match: scan.glob } : { path, via: from, way: "graph" };
  });
  return { picks, count: all.length };
}

/** This function gives the first changed file of a cause that selects each test. */
function firstOf(because: TestCause): string {
  if (because.kind === "files") return "";
  return because.kind === "loader" ? (because.chain[0] ?? because.file) : (because.files[0] ?? "");
}

/** This function gives the tests of a selection over the import graph of the caller. The paths start at the workspace root. */
function reachTests(reach: WorkReach, selection: Selection, prefix: string): WorkTests {
  const { facts = [], ...rest } = reach;
  const all = reach.tests.map((test) => test.path);
  const first = selection.global[0]?.path ?? selection.unplaced[0]?.path;
  if (first !== undefined) return everyTest(all, first);
  const { because, selected } = selectReach({ ...rest, changes: reachChanges(selection, prefix, facts) });
  if (because.kind === "global") return everyTest(all, prefix + (because.files[0]?.path ?? ""));
  if (because.kind === "unplaced") return everyTest(all, prefix + (because.files[0] ?? ""));
  return { picks: selected.map((pick) => ({ ...pick, via: prefix + pick.via })), count: all.length };
}

/**
 * This function gives the files of a selection that no rule places. The folder of the root package gives no place. A file
 * of it needs a rule of a job, of a script or of the tests.
 */
function lostFiles(input: WorkInput, selection: Selection, choices: readonly ScriptChoice[], prefix: string): FileReason[] {
  const known = new Set([...selection.global, ...selection.unplaced, ...selection.tools].map((item) => item.path));
  const jobs = (input.jobs ?? SHARED_JOBS).flatMap((job) => job.paths).map((glob) => globToRegExp(glob));
  const read = readBy(choices);
  const isUnread = globTest(input.scripts?.unread ?? []);
  const versions = new Set(input.versions);
  const { tests } = input;
  const inTree = tests !== undefined && "tree" in tests ? knownToTree(tests.tree.rules) : undefined;
  const isLost = ({ path, package: id }: Selection["files"][number]): boolean => {
    if (known.has(path) || versions.has(path) || (id !== null && id !== ".")) return false;
    return !jobs.some((re) => re.test(path)) && !read.has(path) && !isUnread(path) && inTree?.(path.slice(prefix.length)) !== true;
  };
  const lost = selection.files.filter(isLost);
  let paths = lost.map((file) => file.path);
  if (tests !== undefined && "reach" in tests && paths.length > 0) {
    const { facts = [], ...rest } = tests.reach;
    paths = selectReach({ ...rest, changes: reachChanges({ ...selection, files: lost }, prefix, facts) }).unplaced.map((path) => prefix + path);
  }
  return paths.map((path) => ({ path, reason: "no rule of a job, a script or a test names the file" }));
}

/** This function gives the jobs, the scripts and the test files that a change can affect, each with its reason. */
export function selectWork(input: WorkInput): WorkChoice {
  const { scripts: _scripts, tests, ...rest } = input;
  const root = trimEndSlashes(input.root);
  const prefix = root === "" ? "" : `${root}/`;
  const files = sorted(input.files);
  const first = select({ ...rest, files });
  const choices = scriptChoices(input, files.map((file) => file.path));
  const lost = lostFiles(input, first, choices, prefix);
  const selection = lost.length === 0 ? first : select({ ...rest, files, unplaced: lost });
  const found = tests === undefined ? { picks: [], count: 0 } : "tree" in tests ? treeTests(tests.tree, input, selection, prefix) : reachTests(tests.reach, selection, prefix);
  return {
    everything: selection.everything,
    unplaced: selection.unplaced,
    jobs: selection.jobs,
    scripts: scriptPicks(input, selection, choices),
    tests: found.picks,
    testCount: found.count,
    selection,
  };
}
