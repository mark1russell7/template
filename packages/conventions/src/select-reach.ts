/**
 * The test selection over an import graph of the caller (CI.md, "The choice of a change"). `selectTests` makes its own
 * graph from the names in the texts. A caller with a more exact graph gives it here as data. The data are the files that
 * each test loads, or the tests that use the changed part of a file. The result has each test that a change can affect,
 * with the change and the reason.
 *
 * The rules fail open: a changed file that no rule places selects each test. A file has a place when a test loads it or
 * declares it as an input. It also has a place when the caller gives a fact of it, or when a glob of `known` names it. A
 * scan gate reads each file as text, so its glob gives no place.
 *
 * `reachTable` holds the same rules turned around, as plain JSON data. A process can save it, and the next process asks for
 * one path without the graph.
 */
import { posix } from "node:path";
import { isRecord } from "@mark1russell7/optional/read";
import { namesWord } from "./select-text.ts";
import type { ScanGlobs } from "./select-tests.ts";
import { byCode } from "./workspace.ts";

/**
 * A test file, and the files that can change its result. The paths and the globs start at the repository root. A glob has the
 * match of Node.js (`posix.matchesGlob`), as the marks of the tests. A star does not match a name with a dot at its start.
 */
export interface ReachTest {
  readonly path: string;
  /** The import closure of the test: each file that it loads. */
  readonly loads: ReadonlySet<string>;
  /** The globs of the declared inputs of the test. */
  readonly inputs?: readonly string[];
  /** The globs of the files that the test scans as text (`scanGlobs`). */
  readonly scans?: ScanGlobs;
  /** The text of the test. Only the words of a change (`ReachChange.words`) read it. */
  readonly text?: string;
}

/** A changed file with the facts that the caller knows about the change. */
export interface ReachChange {
  readonly path: string;
  /**
   * The tests that use the changed part of the file, from a graph of the exports. With a value, the import closures have no
   * effect for this change. Give it only for a file that the graph can read.
   */
  readonly users?: ReadonlySet<string>;
  /** The names that the change touches: a package, a program, a script. A test whose text has one as a whole word is selected. */
  readonly words?: readonly string[];
  /** A folder whose module resolution changed. Each test that loads a file of the folder is selected. The value `""` is the root. */
  readonly folder?: string;
  /**
   * The dependencies that the change gives a new version (`configFacts`). The import closures do not show their tests, and a
   * test can start a dependency as a tool. So with one dependency and no `users`, the change selects each test.
   */
  readonly dependencies?: readonly string[];
  /** The reason why the change selects each test. */
  readonly every?: string;
}

/** The input of `selectReach`. */
export interface ReachInput {
  readonly tests: readonly ReachTest[];
  readonly changes: readonly ReachChange[];
  /** The globs of the files that each test reads. A change to such a file selects each test. */
  readonly always?: readonly string[];
  /** The globs of the files that no test reads, except a test with a mark. Such a file has a place, and it selects nothing. */
  readonly known?: readonly string[];
}

/**
 * The way from a change to a test. The values `test` and `snapshot` are the test file and its snapshot file. The value
 * `import` is the import closure, `user` a user of the changed part, and `folder` a loader of a file of the folder. The
 * value `input` is a declared input, `scan` a scan gate, and `word` a word in the text of the test.
 */
export type ReachWay = "test" | "snapshot" | "import" | "user" | "folder" | "input" | "scan" | "word";

/** A test that a change selects, with the change and the way. */
export interface ReachPick {
  /** The path of the test file. */
  readonly path: string;
  /** The changed file that selects the test. */
  readonly via: string;
  /** The way from the changed file to the test. */
  readonly way: ReachWay;
  /** The glob or the word of the way. */
  readonly match?: string;
}

/** The cause of a choice: a file that each test reads, a file with no place, or the files. */
export type ReachCause =
  | { readonly kind: "global"; readonly files: readonly { readonly path: string; readonly reason: string }[] }
  | { readonly kind: "unplaced"; readonly files: readonly string[] }
  | { readonly kind: "files" };

/** The choice of `selectReach`. With `everything`, each test runs, and `selected` still has each test that has its own reason. */
export interface ReachChoice {
  /** The value `true` tells that each test runs. */
  readonly everything: boolean;
  /** The cause of the choice. */
  readonly because: ReachCause;
  /** Each file with no place, also when another file is the cause. */
  readonly unplaced: readonly string[];
  /** The count of the tests of the input. */
  readonly count: number;
  /** The selected tests, in the order of the input. */
  readonly selected: readonly ReachPick[];
}

/** This function gives the test file of a snapshot file, or `undefined` for a path that is not a snapshot. */
export function testOfSnapshot(path: string): string | undefined {
  const folder = posix.dirname(path);
  if (posix.basename(folder) !== "__snapshots__" || !path.endsWith(".snap")) return undefined;
  return posix.join(posix.dirname(folder), posix.basename(path, ".snap"));
}

/** This function gives the match of one path with globs. It keeps each answer, because many tests declare the same glob. */
function globsOn(path: string): (glob: string) => boolean {
  const known = new Map<string, boolean>();
  return (glob) => {
    let match = known.get(glob);
    if (match === undefined) known.set(glob, (match = posix.matchesGlob(path, glob)));
    return match;
  };
}

/** This function gives the way from a change to a test, or `undefined` when the change does not come to the test. */
function wayOf(test: ReachTest, change: ReachChange, matches: (glob: string) => boolean): Pick<ReachPick, "way" | "match"> | undefined {
  const { path } = change;
  if (test.path === path) return { way: "test" };
  if (testOfSnapshot(path) === test.path) return { way: "snapshot" };
  if (change.users === undefined ? test.loads.has(path) : change.users.has(test.path)) return { way: change.users === undefined ? "import" : "user" };
  const input = test.inputs?.find(matches);
  if (input !== undefined) return { way: "input", match: input };
  if (change.folder !== undefined && loadsFrom(test, change.folder)) return { way: "folder", match: change.folder };
  const { text } = test;
  const word = text === undefined ? undefined : change.words?.find((item) => namesWord(text, item));
  if (word !== undefined) return { way: "word", match: word };
  const scan = test.scans?.excludes.some(matches) ? undefined : test.scans?.globs.find(matches);
  return scan === undefined ? undefined : { way: "scan", match: scan };
}

/** This function tells if a test is in a folder or loads a file of it. */
function loadsFrom(test: ReachTest, folder: string): boolean {
  if (folder === "") return true;
  const prefix = `${folder}/`;
  if (test.path.startsWith(prefix)) return true;
  for (const file of test.loads) if (file.startsWith(prefix)) return true;
  return false;
}

/** This function tells if the caller gives a fact of the change, so the file has a place without a test. */
const hasFact = (change: ReachChange): boolean => change.users !== undefined || change.words !== undefined || change.folder !== undefined;

/** This function gives a text for the facts of a change. It sets the order of two changes of one path. */
const factsText = (change: ReachChange): string => JSON.stringify([change.every, change.folder, change.words, change.dependencies, change.users === undefined ? undefined : [...change.users].sort(byCode)]);

/**
 * This function gives the tests that the changes can affect. It is a pure function. The order of the changes has no effect:
 * the change of a pick is the first one in the order of the paths. One more change does not take a test out.
 */
export function selectReach(input: ReachInput): ReachChoice {
  const { tests, always = [], known = [] } = input;
  const changes = [...input.changes].sort((a, b) => byCode(a.path, b.path) || (a === b ? 0 : byCode(factsText(a), factsText(b))));
  const picks = new Map<string, ReachPick>();
  const global: { path: string; reason: string }[] = [];
  const unplaced: string[] = [];
  for (const change of changes) {
    const { path } = change;
    const matches = globsOn(path);
    let placed = hasFact(change) || known.some(matches);
    const glob = always.find(matches);
    const blind = change.users === undefined ? change.dependencies?.[0] : undefined;
    const reason = change.every ?? (glob === undefined ? undefined : `each test reads ${glob}`) ?? (blind === undefined ? undefined : `the caller gives no users of the dependency ${blind}`);
    if (reason !== undefined) {
      global.push({ path, reason });
      placed = true;
    }
    for (const test of tests) {
      const way = wayOf(test, change, matches);
      if (way === undefined) continue;
      if (way.way !== "scan") placed = true;
      if (!picks.has(test.path)) picks.set(test.path, { path: test.path, via: path, ...way });
    }
    if (!placed) unplaced.push(path);
  }
  const because: ReachCause = global.length > 0 ? { kind: "global", files: global } : unplaced.length > 0 ? { kind: "unplaced", files: unplaced } : { kind: "files" };
  const selected = tests.flatMap((test) => picks.get(test.path) ?? []);
  return { everything: because.kind !== "files", because, unplaced, count: tests.length, selected };
}

/** A scan gate of a table: the test file and its globs. */
export interface ReachGate extends ScanGlobs {
  readonly file: string;
}

/** The import closures and the globs of a list of tests turned around, as plain JSON data. */
export interface ReachTable {
  /** The test files, in their order. */
  readonly tests: readonly string[];
  /** Each distinct set of tests, one time: a bit for each test in base64. The lowest bit of the first byte is the first test. */
  readonly sets: readonly string[];
  /** The number of the set of each path: a test file itself, and each file of an import closure. */
  readonly files: Readonly<Record<string, number>>;
  /** The number of the set of each glob of the inputs. */
  readonly globs: Readonly<Record<string, number>>;
  readonly gates: readonly ReachGate[];
}

/** This function makes the table of a list of tests. The tests of the input can be an iterator that makes one test at a time. */
export function reachTable(tests: Iterable<ReachTest>, always: readonly string[] = []): ReachTable {
  const paths: string[] = [];
  // A set of tests grows with the count of the tests, so the size of the input is not necessary.
  const files = new Map<string, number[]>();
  const globs = new Map<string, number[]>();
  const gates: ReachGate[] = [];
  const add = (map: Map<string, number[]>, key: string, test: number): void => {
    const list = map.get(key);
    if (list === undefined) map.set(key, [test]);
    else if (list.at(-1) !== test) list.push(test);
  };
  for (const test of tests) {
    const at = paths.push(test.path) - 1;
    add(files, test.path, at);
    for (const file of test.loads) add(files, file, at);
    for (const glob of [...(test.inputs ?? []), ...always]) add(globs, glob, at);
    if (test.scans !== undefined) gates.push({ file: test.path, globs: test.scans.globs, excludes: test.scans.excludes });
  }
  const size = Math.ceil(paths.length / 8);
  const ids = new Map<string, number>();
  const idOf = (list: readonly number[]): number => {
    const bits = new Uint8Array(size);
    for (const test of list) bits[test >> 3] = (bits[test >> 3] ?? 0) | (1 << (test & 7));
    const text = Buffer.from(bits).toString("base64");
    const id = ids.get(text) ?? ids.size;
    ids.set(text, id);
    return id;
  };
  const byId = (map: Map<string, number[]>): Record<string, number> => Object.fromEntries([...map].map(([key, list]) => [key, idOf(list)]));
  const filesById = byId(files);
  const globsById = byId(globs);
  return { tests: paths, sets: [...ids.keys()], files: filesById, globs: globsById, gates };
}

/**
 * This function gives the text that each match of a glob starts with: its folders before the first glob character. A glob
 * with an escape, or with a part that is not in its short form, gives `""`. Each path then gets the full match. The function
 * `globBase` of the home `files` does not know the extended globs of Node.js, for example `src/!(data)/**`.
 */
function globHead(glob: string): string {
  if (glob.includes("\\") || glob.includes("//") || glob.split("/").some((part) => part === "." || part === "..")) return "";
  const at = glob.search(/[*?[{(!]/);
  const head = at < 0 ? glob : glob.slice(0, at);
  return head.slice(0, head.lastIndexOf("/") + 1);
}

/**
 * This function gives a function from a changed path to the tests that it selects. They are the tests of `selectReach` for a
 * change with no facts and with a place. It reads each path one time, so the answer for thousands of paths is fast.
 *
 * The table has no rule of a place. So an empty set does not tell that the change is safe: the path can be a file that no
 * rule knows. A caller of the table selects each test for such a path, or it uses `selectReach`, which has that rule.
 */
export function reachOfTable(table: ReachTable): (path: string) => ReadonlySet<string> {
  const files = new Map(Object.entries(table.files));
  const inputs = Object.entries(table.globs);
  // Many tests name the same glob. Each distinct glob has one match for each path, and only with the start of the path.
  const heads = new Map([...inputs.map(([glob]) => glob), ...table.gates.flatMap((gate) => [...gate.globs, ...gate.excludes])].map((glob) => [glob, globHead(glob)]));
  const sets = new Map<number, ReadonlySet<string>>();
  const setOf = (id: number): ReadonlySet<string> => {
    let set = sets.get(id);
    if (set === undefined) {
      const bits = Buffer.from(table.sets[id] ?? "", "base64");
      set = new Set(table.tests.filter((_, test) => ((bits[test >> 3] ?? 0) & (1 << (test & 7))) !== 0));
      sets.set(id, set);
    }
    return set;
  };
  const tests = new Set(table.tests);
  const cache = new Map<string, ReadonlySet<string>>();
  return (path) => {
    const kept = cache.get(path);
    if (kept !== undefined) return kept;
    const on = globsOn(path);
    const matches = (glob: string): boolean => path.startsWith(heads.get(glob) ?? "") && on(glob);
    const own = files.get(path);
    const more = inputs.filter(([glob]) => matches(glob)).map(([, id]) => id);
    const scans = table.gates.filter((gate) => gate.globs.some(matches) && !gate.excludes.some(matches)).map((gate) => gate.file);
    const snapshot = testOfSnapshot(path);
    if (snapshot !== undefined && tests.has(snapshot)) scans.push(snapshot);
    // Most paths have one set. A copy of a set of thousands of tests for each path costs more than the match.
    const reached = own !== undefined && more.length === 0 && scans.length === 0 ? setOf(own) : new Set([...(own === undefined ? [] : setOf(own)), ...more.flatMap((id) => [...setOf(id)]), ...scans]);
    cache.set(path, reached);
    return reached;
  };
}

const isTexts = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === "string");

/**
 * This function tells if a value, for example of a saved file, is a complete reach table. Each number names a set, each set
 * has a bit for each test, and each gate has its globs. A cut table is not a table, so it cannot give fewer tests.
 */
export function isReachTable(value: unknown): value is ReachTable {
  if (!isRecord(value)) return false;
  const { tests, sets, gates, files, globs } = value;
  if (!isTexts(tests) || !isTexts(sets) || !Array.isArray(gates) || !isRecord(files) || !isRecord(globs)) return false;
  const size = Math.ceil(tests.length / 8);
  const isSet = (id: unknown): boolean => typeof id === "number" && Number.isInteger(id) && id >= 0 && id < sets.length;
  return (
    sets.every((set) => Buffer.from(set, "base64").length === size) &&
    [...Object.values(files), ...Object.values(globs)].every(isSet) &&
    gates.every((gate) => isRecord(gate) && typeof gate["file"] === "string" && isTexts(gate["globs"]) && isTexts(gate["excludes"]))
  );
}
