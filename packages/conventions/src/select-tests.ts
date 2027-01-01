/**
 * The test selection of precise CI (CI.md, "The test selection"). It gives the test files that a change can affect, each
 * with the changed file that selects it. A repository turns it on with the input `selection-tests` of `reusable-ci.yml`.
 *
 * The graph is a graph of names, not only of imports. A loader of a file holds its name or its path: it can import it,
 * start it or read it. A name of two or more files is a reference in code only with a path that comes to the file. A
 * walker of a file lists a folder that holds it, and reads it as data. A test file is selected when a changed file is in
 * the closure of its loaders.
 *
 * The rules fail open: the record selects each test file when the selector cannot see the effect of a change.
 * - A changed file that is not code, not a test and not inert selects everything. A deleted page and a page with no
 *   route (`TestRules.routes`) do the same.
 * - A changed page with a route selects only its readers. These tests name its path or its address, or walk its folder.
 *   A test that loads a module or a page that reads the changed page is also a reader.
 * - A changed config of a test runner or a package (`TEST_GLOBAL_FILES`) selects everything.
 * - A closure that comes to a loader that the graph cannot follow selects everything. Such a loader is a config of a
 *   test runner (a setup file) or the field `imports` of a `package.json`.
 * - A page goes on to the tests that name its path. A page with a route (`TestRules.routes`) also goes on to the tests
 *   that load its address. A file of an unknown kind (a shell script) goes on as code.
 * - A data file (`DATA_FILE`) only mentions a name, and an inert file only holds words.
 * - The output of a walker changes when a file of its folder changes, but its code does not. A change selects each test
 *   that walks, and each test that loads a walker. The closure does not go further from a walker. Code that names a file
 *   that is not code reads it as data in the same way.
 * - A scan gate is a test that reads files as text and gives their globs in a mark (`SCANS_MARK`). The graph cannot see
 *   such a read when the test makes the paths. A changed file that a glob matches selects the test, also an inert file.
 *
 * Tenet 3: the first pilot cuts the tests with this selection before the shadow period. The reason is the cost of
 * private CI (item Q15). The shortcut ends with the items d41-shadow, d41-zero-miss-gate and d41-enforce. Until then,
 * a free full run of main finds each miss, and a miss turns the cut off.
 */
import { posix } from "node:path";
import { globToRegExp } from "@mark1russell7/files/glob";
import { byCode, trimEndSlashes } from "./workspace.ts";
import { nameTokens, withoutComments, withoutQuery, withoutTypeImports } from "./select-text.ts";
import { type TracedInputs, changedLists } from "./select-traced.ts";

/** A code file: TypeScript or JavaScript. */
export const CODE_FILE: RegExp = /\.(?:[cm]?[jt]s|[jt]sx)$/;

/** The default globs of the test files. */
export const DEFAULT_TEST_GLOBS: readonly string[] = ["**/*.{test,spec}.{ts,tsx,mts,cts,js,jsx,mjs,cjs}"];

/** The default globs of the inert files: a name in such a file is text, not a load. */
export const DEFAULT_INERT_GLOBS: readonly string[] = ["**/*.md"];

/** The globs of the configs that each test reads. A change to one selects each test file, at each depth of the tree. */
export const TEST_GLOBAL_FILES: readonly string[] = [
  "**/package.json",
  "**/tsconfig*.json",
  "**/jsconfig*.json",
  "**/vitest.config.*",
  "**/vitest.workspace.*",
  "**/vite.config.*",
  "**/.npmrc",
];

/**
 * A data file: a name in it is a mention, not a load. A change to the named file does not change the data file. A
 * `package.json` is a data file, but the fields `PACKAGE_LOAD_FIELDS` of it load code.
 */
export const DATA_FILE: RegExp = /(?:\.(?:jsonc?|jsonl|ndjson|ya?ml|toml|txt|csv|tsv|svg|css|map|xml|lock)|(?:^|\/)\.(?:\w+ignore|gitattributes|editorconfig|gitmodules))$/;

/**
 * The fields of `package.json` that load a file with no import of the package name: the `#name` imports. A command of
 * the field `bin` loads its file for each code reader that names the command.
 */
export const PACKAGE_LOAD_FIELDS: readonly string[] = ["imports"];

/** The fields of `package.json` that give the files of an import of the package name. */
export const PACKAGE_ENTRY_FIELDS: readonly string[] = ["main", "module", "exports", "browser", "types"];

/** A page: its text loads a file only by an attribute, an import, a fetch or a worker. Other names in it are words. */
export const PAGE_FILE: RegExp = /\.(?:html?|xhtml)$/;

/** The rules of a test selection: the globs of the test files, of the inert files and of the global files. */
export interface TestRules {
  readonly tests: readonly string[];
  /** The inert files load no code: a name in them is text. A change to one selects the tests that read it. */
  readonly inert: readonly string[];
  /** More global globs: a change to such a file selects everything. */
  readonly global: readonly string[];
  /**
   * The routes of the pages of a site, each as `<glob> <address>`. CI.md, "The test selection", has an example. Each `*`
   * of the address takes the segment of a `*` of the glob, in order. The graph can follow a page with a route. The tests
   * that name its address, a start of it or a path under it load it.
   */
  readonly routes?: readonly string[];
}

/** A route of a page: the glob of its file and the template of its address. */
export interface PageRoute {
  readonly pattern: RegExp;
  readonly address: string;
}

/** This function reads the routes of the rules. A line with no address is an error. */
export function parseRoutes(lines: readonly string[]): PageRoute[] {
  return lines.map((line) => {
    const [glob, address, extra] = line.trim().split(/\s+/);
    if (glob === undefined || address === undefined || extra !== undefined || !address.startsWith("/")) {
      throw new Error(`select-tests: a route is "<glob> <address>", with an address from "/": ${line}`);
    }
    const source = glob
      .split("*")
      .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
      .join("([^/]+)");
    return { pattern: new RegExp(`^${source}$`), address };
  });
}

/** This function gives the address of a page from the routes, or `undefined` for a page with no route. */
export function pageAddress(page: string, routes: readonly PageRoute[]): string | undefined {
  for (const route of routes) {
    const match = route.pattern.exec(page);
    if (match === null) continue;
    let at = 1;
    return route.address.replace(/\*/g, () => match[at++] ?? "");
  }
  return undefined;
}

/** The cause of the test choice. */
export type TestCause =
  | { readonly kind: "global"; readonly files: readonly string[] }
  | { readonly kind: "unplaced"; readonly files: readonly string[] }
  | { readonly kind: "not-code"; readonly files: readonly string[] }
  /** A loader that the graph cannot follow. `chain` goes from the change to the file that the loader loads. */
  | { readonly kind: "loader"; readonly file: string; readonly chain: readonly string[] }
  | { readonly kind: "files" };

/** A selected test file, and the changed file that selects it. */
export interface SelectedTest {
  readonly path: string;
  readonly via: string;
}

/** The globs of the marks of one test file, from the repository root. */
export interface ScanGlobs {
  readonly globs: readonly string[];
  /** The globs of the files that the test does not read. In the mark, each one starts with `!`. */
  readonly excludes: readonly string[];
}

/** A scan gate that a change selects: the test file, the first changed file that it reads, and the glob that matches it. */
export interface ScanPick extends SelectedTest {
  readonly glob: string;
}

/** The test choice of a change. With `everything`, each test file runs, and `selected` is empty. */
export interface TestChoice {
  readonly everything: boolean;
  readonly because: TestCause;
  /** The count of the test files of the tree. */
  readonly count: number;
  /** The count of the test files with traced inputs. With no value, the selection has no trace. */
  readonly traced?: number;
  readonly selected: readonly SelectedTest[];
  /** Each scan gate of the change with its reason, also with `everything`. Each of them is also in `selected`, but not with `everything`. */
  readonly scans: readonly ScanPick[];
}

/** A changed file: its path from the repository root, and its letter of `git diff --name-status`. */
export interface TestChange {
  readonly path: string;
  readonly status: string;
  /** The changed file that the record names for the tests of this change. The default is `path`. */
  readonly via?: string;
}

/** A package whose resolved dependencies changed, and the changed file that shows it. */
export interface BumpedPackage {
  readonly folder: string;
  readonly deps: readonly string[];
  readonly via: string;
}

/** A package of the workspace: its folder from the repository root, and its name. */
export interface TestPackage {
  readonly folder: string;
  readonly name: string;
}

/** The input of `selectTests`. */
export interface TestSelectInput {
  readonly changes: readonly TestChange[];
  /** Each path of the tree, from the repository root. */
  readonly paths: readonly string[];
  /** The text of each file that is not inert. A file with no text here (a binary file) names no file. */
  readonly texts: ReadonlyMap<string, string>;
  readonly packages: readonly TestPackage[];
  readonly rules: TestRules;
  /**
   * The changed files whose effect the caller knows: the lockfile, a manifest with new versions, and a workflow of another
   * run. Such a file selects only the tests that read it.
   */
  readonly data?: readonly string[];
  /** The packages whose resolved dependencies changed. Each test of such a package runs, and each test that loads a file with a changed dependency. */
  readonly bumped?: readonly BumpedPackage[];
  /** The files that each test file reads at run time, from a full run. They only add tests to the selection. */
  readonly traced?: ReadonlyMap<string, TracedInputs>;
  /** The references of `referencesOf`, for a caller that asks for more than one change of the same tree. */
  readonly refs?: References;
}

/** The names of a file in the text of a reader. A file `a.ts` is also `a.js`: the import of TypeScript source names it so. */
export function namesOf(path: string): string[] {
  const base = posix.basename(path);
  const swap: Record<string, string[]> = { ".ts": [".js"], ".tsx": [".jsx", ".js"], ".mts": [".mjs"], ".cts": [".cjs"] };
  const ext = posix.extname(base);
  const stem = base.slice(0, base.length - ext.length);
  return [base, ...(swap[ext] ?? []).map((other) => stem + other)];
}

/**
 * The mark of a scan gate: a line `// @scans <glob> ... !<glob>`. The mark can have the name of a project before `scans`, as in
 * `// @site-scans`. The mark `// @scans none: <reason>` tells that the test reads no file of the repository.
 */
export const SCANS_MARK: RegExp = /^\/\/ @(?:[\w-]+-)?scans[ \t]+(\S.*)$/gm;

/**
 * The mark of the inputs of a test: a line `// @inputs <glob> @<set>`, also with the name of a project. Its globs are scan
 * globs too. A token `@<set>` stands for code that the graph follows, so it is not a glob.
 */
export const INPUTS_MARK: RegExp = /^\/\/ @(?:[\w-]+-)?inputs[ \t]+(\S.*)$/gm;

/** This function gives the globs of the marks in the text of a test file, or `undefined` for a test with no glob. */
export function scanGlobs(text: string): ScanGlobs | undefined {
  const globs: string[] = [];
  const excludes: string[] = [];
  const tokens = (mark: RegExp): string[][] => [...text.matchAll(mark)].map((match) => (match[1] ?? "").trim().split(/\s+/));
  for (const line of tokens(SCANS_MARK)) {
    if (/^none(?::|$)/.test(line[0] ?? "")) continue;
    for (const token of line) (token.startsWith("!") ? excludes : globs).push(token.replace(/^!/, ""));
  }
  for (const line of tokens(INPUTS_MARK)) globs.push(...line.filter((token) => !token.startsWith("@")));
  return globs.length === 0 ? undefined : { globs, excludes };
}

/**
 * This function gives the scan gates of the changed files, in the order of their paths. The texts are the texts of the test
 * files by path. A change to the test itself is no reason, because the selection has each changed test file.
 *
 * The match is the one of Node.js (`posix.matchesGlob`), because a mark can have an extended glob, as in `src/!(data)/**`. The
 * function `globToRegExp` reads such a glob as literal text, so it misses the file.
 */
export function scanPicks(changed: readonly string[], texts: ReadonlyMap<string, string>, isTest: (path: string) => boolean): ScanPick[] {
  const picks: ScanPick[] = [];
  const paths = [...changed].sort(byCode);
  for (const [path, text] of texts) {
    if (!isTest(path)) continue;
    const mark = scanGlobs(text);
    if (mark === undefined) continue;
    for (const via of paths) {
      if (via === path || mark.excludes.some((glob) => posix.matchesGlob(via, glob))) continue;
      const glob = mark.globs.find((item) => posix.matchesGlob(via, item));
      if (glob === undefined) continue;
      picks.push({ path, via, glob });
      break;
    }
  }
  return picks.sort((a, b) => byCode(a.path, b.path));
}

/** This function gives each name in a text. A token `a.b.ts` also gives `b.ts`, so a prefix does not hide a name. */
export function namesIn(text: string): Set<string> {
  const names = new Set<string>();
  for (const token of nameTokens(text)) {
    let at = 0;
    while (at >= 0) {
      const name = token.slice(at);
      if (name.includes(".")) names.add(name);
      const dot = token.indexOf(".", at);
      at = dot < 0 ? -1 : dot + 1;
    }
  }
  return names;
}

/** A string literal of code: in quotes, or the start of a template literal before its first `${`. */
const LITERAL = /"([^"\n\\]{1,300})"|'([^'\n\\]{1,300})'|`([^`\n\\$]{1,300})/g;

/** This function gives each string literal of a code text. */
export function literalsIn(text: string): string[] {
  const out: string[] = [];
  // A line of a comment (a line that starts with `//`, `/*` or `*`) holds words, not literals. A type import loads nothing:
  // the strip of the types removes it.
  const code = withoutTypeImports(text)
    .split("\n")
    .filter((line) => !/^\s*(?:\/\/|\/\*|\*)/.test(line))
    .join("\n");
  for (const match of code.matchAll(LITERAL)) {
    const value = match[1] ?? match[2] ?? match[3];
    if (value !== undefined) out.push(value);
  }
  return out;
}

/** A call that lists the files of a folder. */
export const WALKS: RegExp = /\b(?:readdirSync|readdir|opendirSync|opendir|globSync|glob|walk\w*|ls-files|ls-tree)\b/;

/** A call that starts a process. Only such a reader runs a command of the field `bin`: another reader names it as a word. */
export const SPAWNS: RegExp = /\b(?:spawn|spawnSync|exec|execSync|execFile|execFileSync|execa|execProgram\w*|fork)\s*\(/;

/** This function tells if a `package.json` text loads a file by `PACKAGE_LOAD_FIELDS`. A text that is not JSON loads each file. */
export function packageLoads(text: string, path: string): boolean {
  const record = jsonRecord(text);
  if (record === undefined) return true;
  const fields = namesIn(PACKAGE_LOAD_FIELDS.map((field) => JSON.stringify(record[field] ?? null)).join("\n"));
  return namesOf(path).some((name) => fields.has(name));
}

/** The places where a page loads a file: a `src` or `href` attribute, an import, a fetch or a worker. */
const PAGE_LOAD =
  /\b(?:src|href)\s*=\s*["']([^"']+)["']|\bfrom\s*["']([^"']+)["']|\bimport\s*(?:\(\s*)?["']([^"']+)["']|\b(?:fetch|Worker|SharedWorker|importScripts)\s*\(\s*["'`]([^"'`]+)["'`]/g;

/**
 * This function tells if a page loads a file. A relative address must come to the path of the file. An address from
 * the root of a site goes by a route that the graph does not see. So one of the names of the file is sufficient.
 */
export function pageLoads(text: string, page: string, path: string): boolean {
  const names = namesOf(path);
  const dir = posix.dirname(page);
  for (const match of text.matchAll(PAGE_LOAD)) {
    const address = withoutQuery(match[1] ?? match[2] ?? match[3] ?? match[4] ?? "");
    if (/^[a-z][\w+.-]*:/i.test(address) || address === "") continue;
    if (address.startsWith("/")) {
      if (names.some((name) => namesIn(address).has(name))) return true;
      continue;
    }
    const target = posix.normalize(posix.join(dir, address));
    if (posix.dirname(target) === posix.dirname(path) && names.includes(posix.basename(target))) return true;
  }
  return false;
}

/** The places where a page shows or reads another page: a `src` or `data` attribute (a frame, an object) and a fetch. */
const PAGE_SHOW = /\b(?:src|data)\s*=\s*["']([^"']+)["']|\bfetch\s*\(\s*["'`]([^"'`]+)["'`]/g;

/**
 * This function tells if a page shows the page of an address, for example in a frame. `own` is the address of the page
 * that holds the text, for its relative addresses. A link (`href`) shows nothing.
 */
export function pageShows(text: string, own: string | undefined, address: string): boolean {
  const base = new URL(own ?? "/", "http://site.invalid");
  const wanted = new Set([address, address.replace(/\/$/, ""), address.endsWith("/") ? `${address}index.html` : address]);
  for (const match of text.matchAll(PAGE_SHOW)) {
    const value = match[1] ?? match[2] ?? "";
    if (own === undefined && !value.startsWith("/")) continue;
    const target = URL.canParse(value, base) ? new URL(value, base) : undefined;
    if (target?.host === base.host && wanted.has(target.pathname)) return true;
  }
  return false;
}

/** This function gives the record of a JSON text, or `undefined` when the text is not a JSON record. */
function jsonRecord(text: string): Record<string, unknown> | undefined {
  try {
    const data: unknown = JSON.parse(text);
    return typeof data === "object" && data !== null && !Array.isArray(data) ? (data as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * This function gives the files of an import of a package name, from the fields `PACKAGE_ENTRY_FIELDS` of its
 * `package.json`. It gives `undefined` when it cannot place each entry (no JSON, a pattern with `*`, a missing file):
 * then each file of the package folder is an entry.
 */
export function packageEntries(text: string | undefined, folder: string, files: ReadonlySet<string>): string[] | undefined {
  const record = text === undefined ? undefined : jsonRecord(text);
  if (record === undefined) return undefined;
  const targets: string[] = [];
  const collect = (value: unknown): void => {
    if (typeof value === "string") targets.push(value);
    else if (Array.isArray(value)) for (const item of value) collect(item);
    else if (typeof value === "object" && value !== null) for (const item of Object.values(value)) collect(item);
  };
  for (const field of PACKAGE_ENTRY_FIELDS) collect(record[field]);
  if (targets.length === 0) targets.push("./index.js");
  const out: string[] = [];
  for (const target of targets) {
    if (target.includes("*")) return undefined;
    const joined = posix.normalize(posix.join(folder, target));
    const found = [joined, ...["ts", "tsx", "mts", "js", "mjs"].map((ext) => `${joined.replace(/\.[^./]+$/, "")}.${ext}`)].find((candidate) => files.has(candidate));
    if (found === undefined) {
      if (target.endsWith(".d.ts")) continue;
      return undefined;
    }
    out.push(found);
  }
  return out;
}

/** The extensions that an import with no extension can have. */
const IMPORT_EXTENSIONS = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs", ".json"];

/** A named import of a module: `import { a, b as c } from "./x.ts"`. A default or a namespace import is not in it. */
const NAMED_IMPORT = /\bimport\s*\{([^{}]*)\}\s*from\s*["']([^"'\n]+)["']/g;

/** A list of re-exports: `export { a, b as c } from "./x.ts"`. */
const REEXPORT_LIST = /\bexport\s*\{([^{}]*)\}\s*from\s*["']([^"'\n]+)["']/g;

/** A re-export of all the names of a module: `export * from "./x.ts"`. A namespace re-export (`export * as`) is a local name. */
const REEXPORT_ALL = /\bexport\s*\*\s*from\s*["']([^"'\n]+)["']/g;

/** A local export: a declaration, or a list with no source. */
const LOCAL_EXPORT =
  /\bexport\s+(?:declare\s+)?(?:default\s+)?(?:async\s+)?(?:function\*?|const|let|var|class|abstract\s+class|enum)\s+([\w$]+)|\bexport\s*\*\s*as\s+([\w$]+)|\bexport\s*\{([^{}]*)\}(?!\s*from)/g;

/** The names of a brace list of an import or an export: the imported name of `a as b` is `a`. A `type` name is not in it. */
function braceNames(list: string, side: "from" | "to"): string[] {
  const out: string[] = [];
  for (const raw of list.split(",")) {
    const item = withoutComments(raw).trim();
    if (item === "" || /^type\s/.test(item)) continue;
    const [from, to] = item.replace(/\s/g, " ").split(" as ");
    const name = side === "from" ? from : (to ?? from);
    if (name !== undefined && name !== "") out.push(name.trim());
  }
  return out;
}

/**
 * The exports of a barrel: a module that gives the names of other modules. `sources` holds the module of each re-exported
 * name, and `all` the modules of `export *`. `local` holds the names that the module itself makes.
 */
export interface Barrel {
  readonly sources: ReadonlyMap<string, string>;
  readonly all: readonly string[];
  readonly local: ReadonlySet<string>;
}

/** This function gives the re-exports of a module text, or `undefined` when the text re-exports nothing. */
export function barrelOf(text: string): Barrel | undefined {
  const code = withoutTypeImports(text);
  const sources = new Map<string, string>();
  const all: string[] = [];
  const local = new Set<string>();
  for (const match of code.matchAll(REEXPORT_LIST)) for (const name of braceNames(match[1] ?? "", "to")) sources.set(name, match[2] ?? "");
  for (const match of code.matchAll(REEXPORT_ALL)) all.push(match[1] ?? "");
  if (sources.size === 0 && all.length === 0) return undefined;
  for (const match of code.matchAll(LOCAL_EXPORT)) {
    if (match[1] !== undefined) local.add(match[1]);
    if (match[2] !== undefined) local.add(match[2]);
    if (match[3] !== undefined) for (const name of braceNames(match[3], "to")) local.add(name);
  }
  if (/\bexport\s+default\b/.test(code)) local.add("default");
  return { sources, all, local };
}

/** This function gives the named imports of a code text: the specifier and the imported names of each. */
export function namedImports(text: string): { spec: string; names: string[] }[] {
  const code = withoutTypeImports(text);
  return [...code.matchAll(NAMED_IMPORT)].map((match) => ({ spec: match[2] ?? "", names: braceNames(match[1] ?? "", "from") }));
}

/**
 * The references of the files of a tree. `names` (the names in a file that is not code) and `paths` hold loaders.
 * `trees` holds the loaders of each file of a folder (an import of a package with no place for each entry). `folders`
 * holds walkers, and its key "" is the whole tree. `mentions` holds the names in code with no path: data reads.
 */
export interface References {
  readonly names: ReadonlyMap<string, ReadonlySet<string>>;
  readonly mentions: ReadonlyMap<string, ReadonlySet<string>>;
  readonly paths: ReadonlyMap<string, ReadonlySet<string>>;
  readonly trees: ReadonlyMap<string, ReadonlySet<string>>;
  readonly folders: ReadonlyMap<string, ReadonlySet<string>>;
  /** The code readers of each address of a site: a literal that starts with "/". */
  readonly addresses: ReadonlyMap<string, ReadonlySet<string>>;
  /**
   * The loaders of each barrel that import only its re-exported names. Such a loader also loads the source of each name.
   * So a change that comes to the barrel from another module does not come to the loader through the barrel.
   */
  readonly through: ReadonlyMap<string, ReadonlySet<string>>;
}

/** This function gives the folder of a package that holds a path, or "" for no package. */
export function packageFolderOf(path: string, folders: readonly string[]): string {
  let best = "";
  for (const folder of folders) if (folder !== "" && path.startsWith(`${folder}/`) && folder.length > best.length) best = folder;
  return best;
}

/**
 * This function gives the references of each reader. A reader is a file with a text. Each reader refers to the names in its
 * text, except a config in code. A code reader also refers to the paths and the folders of its literals. It also refers
 * to the entries of each package that it names, and to the file of each command that it starts. A code reader that lists folders walks
 * its own folder. The `isInert` files are not readers.
 */
export function buildReferences(
  input: Pick<TestSelectInput, "paths" | "texts" | "packages">,
  isInert: (path: string) => boolean,
  isConfig: (path: string) => boolean = () => false,
): References {
  const files = new Set(input.paths);
  const folderSet = new Set<string>([""]);
  for (const path of input.paths) for (let dir = posix.dirname(path); dir !== "." && !folderSet.has(dir); dir = posix.dirname(dir)) folderSet.add(dir);
  const packageFolders = input.packages.map((pkg) => pkg.folder);
  const entries = new Map(input.packages.map((pkg) => [pkg.name, packageEntries(input.texts.get(posix.join(pkg.folder, "package.json")), pkg.folder, files)]));
  const names = new Map<string, Set<string>>();
  const mentions = new Map<string, Set<string>>();
  const paths = new Map<string, Set<string>>();
  const trees = new Map<string, Set<string>>();
  const folders = new Map<string, Set<string>>();
  const addresses = new Map<string, Set<string>>();
  const through = new Map<string, Set<string>>();
  // The paths that the literals of the current reader place.
  let hits: Set<string> | undefined;
  const add = (map: Map<string, Set<string>>, key: string, reader: string): void => {
    if (map === paths) hits?.add(key);
    const set = map.get(key);
    if (set === undefined) map.set(key, new Set([reader]));
    else set.add(reader);
  };
  // This places a candidate path: a file (with an extension that an import can omit), a folder, and the index file of a
  // folder of a relative import.
  const place = (candidate: string, reader: string, relative: boolean): void => {
    const clean = trimEndSlashes(withoutQuery(candidate));
    if (clean === "" || clean === ".") return;
    // An import of TypeScript source names its `.js` file.
    const source = clean.replace(/\.([cm]?)js(x?)$/,".$1ts$2");
    const file = [...["", ...IMPORT_EXTENSIONS].map((ext) => clean + ext), source].find((item) => files.has(item));
    if (file !== undefined) {
      add(paths, file, reader);
      return;
    }
    if (!folderSet.has(clean)) return;
    add(folders, clean, reader);
    if (!relative) return;
    const index = IMPORT_EXTENSIONS.map((ext) => `${clean}/index${ext}`).find((item) => files.has(item));
    if (index !== undefined) add(paths, index, reader);
  };
  // This gives the one file of an import specifier from a folder, or `undefined`.
  const fileOf = (spec: string, dir: string): string | undefined => {
    if (spec.startsWith("./") || spec.startsWith("../")) {
      const clean = posix.normalize(posix.join(dir, spec));
      const source = clean.replace(/\.([cm]?)js(x?)$/, ".$1ts$2");
      return [...["", ...IMPORT_EXTENSIONS].map((ext) => clean + ext), source, ...IMPORT_EXTENSIONS.map((ext) => `${clean}/index${ext}`)].find((item) => files.has(item));
    }
    const pkg = input.packages.find((item) => spec === item.name || spec.startsWith(`${item.name}/`));
    if (pkg === undefined) return undefined;
    if (spec !== pkg.name) return fileOf(`./${spec.slice(pkg.name.length + 1)}`, pkg.folder);
    const found = entries.get(pkg.name);
    return found?.length === 1 ? found[0] : undefined;
  };
  const barrels = new Map<string, Barrel | undefined>();
  const barrelAt = (file: string): Barrel | undefined => {
    if (!barrels.has(file)) barrels.set(file, CODE_FILE.test(file) ? barrelOf(input.texts.get(file) ?? "") : undefined);
    return barrels.get(file);
  };
  // This gives the sources of the names that a reader imports from a barrel, or `undefined` when one name has no place.
  const sourcesOf = (file: string, names: readonly string[]): string[] | undefined => {
    const barrel = barrelAt(file);
    if (barrel === undefined || names.length === 0) return undefined;
    const dir = posix.dirname(file);
    const out = new Set<string>();
    for (const name of names) {
      if (barrel.local.has(name)) return undefined;
      const specs = barrel.sources.has(name) ? [barrel.sources.get(name) ?? ""] : barrel.all;
      if (specs.length === 0) return undefined;
      for (const spec of specs) {
        const source = fileOf(spec, dir);
        if (source === undefined) return undefined;
        out.add(source);
      }
    }
    return [...out];
  };
  // The commands of the field `bin` of each `package.json`: a code reader that names a command loads its file.
  const commands = new Map<string, string[]>();
  for (const [path, text] of input.texts) {
    if (posix.basename(path) !== "package.json") continue;
    const bin = jsonRecord(text)?.["bin"];
    const folder = posix.dirname(path) === "." ? "" : posix.dirname(path);
    const list: [string, unknown][] = typeof bin === "string" ? [[String(jsonRecord(text)?.["name"] ?? "").replace(/^@[^/]+\//, ""), bin]] : typeof bin === "object" && bin !== null ? Object.entries(bin) : [];
    for (const [command, target] of list) {
      if (command === "" || typeof target !== "string") continue;
      const file = posix.normalize(posix.join(folder, target));
      if (files.has(file)) commands.set(command, [...(commands.get(command) ?? []), file]);
    }
  }
  // A name of more than one file of the tree: a code reader must give its path, and a bare name is no reference.
  const owners = new Map<string, number>();
  for (const path of input.paths) for (const name of namesOf(path)) owners.set(name, (owners.get(name) ?? 0) + 1);
  for (const [reader, text] of input.texts) {
    if (isInert(reader)) continue;
    const code = CODE_FILE.test(reader);
    // A config in code loads a file only by a path. A name in a comment of a config is a word.
    if (!code) for (const name of namesIn(text)) add(names, name, reader);
    // An import or a start of a file in code has a path. A bare name in a literal of code (a list) reads the file as data.
    // A name in a comment is a word.
    else if (!isConfig(reader)) for (const name of namesIn(literalsIn(text).join("\n"))) if ((owners.get(name) ?? 0) <= 1) add(mentions, name, reader);
    if (!code) continue;
    const dir = posix.dirname(reader) === "." ? "" : posix.dirname(reader);
    const own = packageFolderOf(reader, packageFolders);
    const walks = WALKS.test(text);
    const spawns = SPAWNS.test(text);
    if (walks) add(folders, dir, reader);
    // A named import of a barrel loads the barrel and the source of each name, not each module of the barrel.
    const narrow = new Map<string, Set<string>>();
    const wide = new Set<string>();
    for (const { spec, names } of namedImports(text)) {
      const file = fileOf(spec, dir);
      if (file === undefined) continue;
      const sources = sourcesOf(file, names);
      if (sources === undefined) wide.add(file);
      else narrow.set(file, new Set([...(narrow.get(file) ?? []), ...sources]));
    }
    for (const file of wide) narrow.delete(file);
    const rest =
      narrow.size === 0
        ? text
        : withoutTypeImports(text).replace(NAMED_IMPORT, (statement: string, _list: string, spec: string) => {
            const file = fileOf(spec, dir);
            return file !== undefined && narrow.has(file) ? "" : statement;
          });
    hits = new Set();
    for (const literal of literalsIn(rest)) {
      const value = literal.trim();
      if (value.startsWith("/") && value.length > 1 && !value.startsWith("//")) add(addresses, withoutQuery(value), reader);
      if (spawns) for (const file of commands.get(value) ?? []) add(paths, file, reader);
      if (/^\.{1,2}(?:\/\.{1,2})*\/?$/.test(value)) {
        // Only the own folder and parent folders: a join of more such paths can go higher. A walker with such a path can
        // read each file.
        // Another reader names the files that it reads, so their names or folders are in its text.
        if (walks) add(folders, "", reader);
        continue;
      }
      if (value.startsWith("./") || value.startsWith("../")) {
        const joined = posix.normalize(posix.join(dir, value));
        if (!joined.startsWith("..")) place(joined, reader, true);
        continue;
      }
      const pkg = input.packages.find((item) => value === item.name || value.startsWith(`${item.name}/`));
      if (pkg !== undefined) {
        const found = value === pkg.name ? entries.get(pkg.name) : undefined;
        if (found === undefined) add(trees, pkg.folder, reader);
        else for (const entry of found) add(paths, entry, reader);
        continue;
      }
      if (value === "." || !/^[\w@.+-][\w@.+/-]*$/.test(value)) continue;
      // A path from the repository root, from the folder of the reader or from the folder of its package (a test can start
      // there). Each place that holds it counts.
      for (const base of new Set(["", dir, own])) place(base === "" ? value : posix.join(base, value), reader, false);
    }
    const placed = hits;
    hits = undefined;
    for (const [file, sources] of narrow) {
      // Another literal of the reader loads the whole barrel.
      if (placed.has(file)) continue;
      add(paths, file, reader);
      add(through, file, reader);
      for (const source of sources) add(paths, source, reader);
    }
  }
  return { names, mentions, paths, trees, folders, addresses, through };
}

/** The readers of a path: each loader of it, and each walker of a folder that holds it. */
export interface Readers {
  readonly loaders: Set<string>;
  readonly walkers: Set<string>;
}

/** This function gives each reader of a path. A reader that loads the path is not also a walker of it. */
export function readersOf(path: string, refs: References): Readers {
  const loaders = new Set<string>();
  const walkers = new Set<string>();
  const take = (into: Set<string>, set: ReadonlySet<string> | undefined): void => {
    if (set !== undefined) for (const reader of set) if (reader !== path) into.add(reader);
  };
  for (const name of namesOf(path)) {
    take(loaders, refs.names.get(name));
    take(walkers, refs.mentions.get(name));
  }
  take(loaders, refs.paths.get(path));
  take(walkers, refs.folders.get(""));
  for (let dir = posix.dirname(path); dir !== "."; dir = posix.dirname(dir)) {
    take(loaders, refs.trees.get(dir));
    take(walkers, refs.folders.get(dir));
  }
  for (const reader of loaders) walkers.delete(reader);
  return { loaders, walkers };
}

/** This function gives each code reader of an address: a literal that starts it, or that is a path under it. */
export function addressReaders(address: string, refs: References): Set<string> {
  const out = new Set<string>();
  for (const [literal, readers] of refs.addresses) {
    if (address.startsWith(literal) || literal.startsWith(address)) for (const reader of readers) out.add(reader);
  }
  return out;
}

/** This function tells if a code text names a dependency: `dep` or `dep/entry` as a literal. */
function namesDependency(text: string, deps: readonly string[]): boolean {
  if (!deps.some((dep) => text.includes(dep))) return false;
  return literalsIn(text).some((literal) => deps.some((dep) => literal === dep || literal.startsWith(`${dep}/`)));
}

/** This function gives a test of a path from globs. */
export function globTest(globs: readonly string[]): (path: string) => boolean {
  const patterns = globs.map((glob) => globToRegExp(glob));
  return (path) => patterns.some((re) => re.test(path));
}

/**
 * This function gives the test choice of a change. It is a pure function: `readTestTree` reads git and gives it the data.
 * The caller gives each change that the package selection placed: a global or an unplaced file selects everything first.
 */
export function selectTests(input: TestSelectInput): TestChoice {
  const isTest = globTest(input.rules.tests);
  const isInert = globTest(input.rules.inert);
  const isGlobal = globTest([...TEST_GLOBAL_FILES, ...input.rules.global]);
  const isConfig = globTest(TEST_GLOBAL_FILES);
  const tree = new Set(input.paths);
  const count = input.paths.filter(isTest).length;
  const scans = scanPicks(input.changes.map((change) => change.path), input.texts, isTest);
  const everything = (because: TestCause): TestChoice => ({ everything: true, because, count, selected: [], scans });
  const data = new Set(input.data ?? []);
  const global = input.changes.filter((change) => isGlobal(change.path) && !data.has(change.path)).map((change) => change.path);
  if (global.length > 0) return everything({ kind: "global", files: global });
  const routes = parseRoutes(input.rules.routes ?? []);
  // The graph has each reader of a page with a route. A deleted page can have readers that the tree does not tell.
  const isRoutedPage = (change: TestChange): boolean => change.status !== "D" && PAGE_FILE.test(change.path) && pageAddress(change.path, routes) !== undefined;
  const notCode = input.changes
    .filter((change) => !isTest(change.path) && !CODE_FILE.test(change.path) && !isInert(change.path) && !data.has(change.path) && !isRoutedPage(change))
    .map((change) => change.path);
  if (notCode.length > 0) return everything({ kind: "not-code", files: notCode });
  const refs = input.refs ?? buildReferences(input, isInert, isConfig);
  const selected = new Map<string, string>();
  const select = (path: string, via: string): void => {
    if (!selected.has(path)) selected.set(path, via);
  };
  // A new version of a dependency changes each file that loads it, as a change of the file does.
  const bumps: TestChange[] = [];
  const packageFolders = input.packages.map((pkg) => pkg.folder);
  for (const { folder, deps, via } of input.bumped ?? []) {
    for (const path of input.paths) {
      if (packageFolderOf(path, packageFolders) !== folder) continue;
      if (isTest(path)) select(path, via);
      else if (CODE_FILE.test(path) && !isConfig(path) && namesDependency(input.texts.get(path) ?? "", deps)) bumps.push({ path, status: "M", via });
    }
  }
  for (const change of [...input.changes, ...bumps].sort((a, b) => byCode(a.path, b.path))) {
    const via = change.via ?? change.path;
    if (isTest(change.path) && change.status !== "D") select(change.path, via);
    // A node that the change reaches: as code (its code changes) or as data (its output on the tree changes).
    const reached = new Map<string, "code" | "data">([[change.path, "code"]]);
    const queue: { readonly path: string; readonly data: boolean }[] = [{ path: change.path, data: !CODE_FILE.test(change.path) }];
    const parents = new Map<string, string>();
    const chainTo = (path: string): string[] => {
      const chain = [path];
      for (let at = parents.get(path); at !== undefined; at = parents.get(at)) chain.unshift(at);
      return chain;
    };
    const reach = (path: string, data: boolean, parent: string): void => {
      const before = reached.get(path);
      if (before === "code" || (before === "data" && data)) return;
      reached.set(path, data ? "data" : "code");
      parents.set(path, parent);
      queue.push({ path, data });
    };
    while (queue.length > 0) {
      const node = queue.shift() as { readonly path: string; readonly data: boolean };
      const { loaders, walkers } = readersOf(node.path, refs);
      // A change that comes to a barrel from a module comes to the loaders of its re-exports directly from that module.
      if (node.path !== change.path) for (const reader of refs.through.get(node.path) ?? []) loaders.delete(reader);
      const address = PAGE_FILE.test(node.path) ? pageAddress(node.path, routes) : undefined;
      if (address !== undefined) {
        // A page with a route loads the changed code in a browser. Its text does not change. A test that names its address
        // or its path, or walks its folder, loads it. Other code that names it is a data node.
        for (const reader of [...loaders, ...walkers, ...addressReaders(address, refs)].sort(byCode)) {
          if (isTest(reader)) select(reader, via);
          else if (CODE_FILE.test(reader) && !isConfig(reader)) reach(reader, true, node.path);
        }
        if (node.path !== change.path) continue;
        // The text of a changed page changes. Code that reads its path is a data node, as for each file that is not code.
        for (const reader of [...loaders].sort(byCode)) {
          if (isTest(reader) || PAGE_FILE.test(reader)) continue;
          const code = CODE_FILE.test(reader);
          if (code && isConfig(reader)) return everything({ kind: "loader", file: reader, chain: chainTo(node.path) });
          // A script of an unknown kind (a shell script) reads the page: a test that runs the script reads it too.
          if (!code && !DATA_FILE.test(reader)) reach(reader, true, node.path);
        }
        // Another page that shows the page in a frame or loads it by its path
        for (const [page, text] of input.texts) {
          if (page === node.path || !PAGE_FILE.test(page) || isInert(page)) continue;
          if (pageShows(text, pageAddress(page, routes), address) || pageLoads(text, page, node.path)) reach(page, false, node.path);
        }
        continue;
      }
      if (node.data && node.path !== change.path) {
        // The output of a data node changes, not its code. Only a test that loads it runs it on the tree.
        for (const reader of loaders) if (isTest(reader)) select(reader, via);
        continue;
      }
      for (const reader of [...walkers].sort(byCode)) {
        if (isTest(reader)) select(reader, via);
        else if (CODE_FILE.test(reader)) reach(reader, true, node.path);
      }
      for (const reader of [...loaders].sort(byCode)) {
        if (isTest(reader)) {
          select(reader, via);
          reach(reader, false, node.path);
          continue;
        }
        const code = CODE_FILE.test(reader);
        if (code && !isConfig(reader)) {
          // Code that names a test file runs it or lists it: a change of the test does not change that code. A walker of
          // the folder of the test still selects its own tests.
          if (isTest(node.path)) continue;
          reach(reader, node.data, node.path);
          continue;
        }
        // A script of an unknown kind reads the lockfile or a manifest: a test that runs the script reads it too.
        if (data.has(node.path) && !code && !DATA_FILE.test(reader) && !PAGE_FILE.test(reader)) {
          reach(reader, true, node.path);
          continue;
        }
        // A test file is a leaf: the runner finds it by a glob. A config that names it does not load it for another test.
        if (isTest(node.path) || node.data) continue;
        const text = input.texts.get(reader) ?? "";
        if (PAGE_FILE.test(reader)) {
          // A page loads the node in a browser. A test that names its path or its address, or walks its folder, opens it.
          if (pageLoads(text, reader, node.path)) reach(reader, false, node.path);
          continue;
        }
        if (posix.basename(reader) === "package.json") {
          // A `#name` import loads the node by a way that the graph does not follow.
          if (packageLoads(text, node.path)) return everything({ kind: "loader", file: reader, chain: chainTo(node.path) });
          continue;
        }
        // A config of a test runner in code (a setup file) loads the node for each test of its package.
        if (code) return everything({ kind: "loader", file: reader, chain: chainTo(node.path) });
        // A script of an unknown kind (a shell script, a hook of git) runs the node. A test that runs it names it.
        if (!DATA_FILE.test(reader)) reach(reader, false, node.path);
      }
    }
  }
  // A test file that the tree does not have any more has an old trace.
  const traced = [...(input.traced ?? [])].filter(([path]) => isTest(path) && tree.has(path));
  const listsOfChange = traced.length === 0 ? () => [] : changedLists(input.changes, input.paths);
  for (const [path, inputs] of traced) {
    const change = input.changes.find((item) => inputs.files.has(item.path) || listsOfChange(item.path).some((folder) => inputs.folders.has(folder)));
    if (change !== undefined) select(path, change.via ?? change.path);
  }
  for (const scan of scans) select(scan.path, scan.via);
  const list = [...selected].map(([path, via]) => ({ path, via })).sort((a, b) => byCode(a.path, b.path));
  return { everything: false, because: { kind: "files" }, count, ...(traced.length === 0 ? {} : { traced: traced.length }), selected: list, scans };
}

/** This function gives the references between the files of a tree, for the input `refs` of `selectTests`. */
export function referencesOf(input: Pick<TestSelectInput, "paths" | "texts" | "packages" | "rules">): References {
  return buildReferences(input, globTest(input.rules.inert), globTest(TEST_GLOBAL_FILES));
}

/** This function gives the lines of the summary of a test choice, in Markdown: the test files, then the scan gates. */
export function testSummary(choice: TestChoice): string[] {
  const code = (text: string): string => `\`${text}\``;
  const scans = choice.scans.map((scan) => `- ${code(scan.path)} reads ${code(scan.via)} (glob ${code(scan.glob)})`);
  return [...causeLines(choice, code), ...(scans.length === 0 ? [] : ["", `Scan gates: ${String(scans.length)}. Each one reads a changed file as text.`, ...scans])];
}

/** This function gives the lines of the test files of a choice, with the cause. */
function causeLines(choice: TestChoice, code: (text: string) => string): string[] {
  const cause = choice.because;
  const all = `Tests: each of the ${String(choice.count)} test files`;
  if (cause.kind === "global") return [`${all}, because a global file changed: ${cause.files.map(code).join(", ")}.`];
  if (cause.kind === "unplaced") return [`${all}, because the selector cannot place ${cause.files.map(code).join(", ")}.`];
  if (cause.kind === "not-code") return [`${all}, because a changed file is not code: ${cause.files.map(code).join(", ")}.`];
  if (cause.kind === "loader") return [`${all}, because ${code(cause.file)} loads ${code(cause.chain.at(-1) ?? "")} by a way that the selector cannot follow. The chain: ${cause.chain.map(code).join(" < ")}.`];
  const trace = choice.traced === undefined ? "" : ` ${String(choice.traced)} of them have a trace of the files that they read.`;
  return [`Tests: ${String(choice.selected.length)} of ${String(choice.count)} test files.${trace}`, ...choice.selected.map((test) => `- ${code(test.path)} (by ${code(test.via)})`)];
}
