/**
 * The import closure of a file: the set of the files of a repository that the file can read when it operates. A check or a test
 * with the closure tells which changes can affect the file. The entry is `@mark1russell7/conventions/import-closure`.
 *
 * The walk starts at the file. It follows each edge to a file of the repository, then the edges of that file. It knows three kinds of edges.
 * - An import: a static, bare or dynamic import, a `<script src>` or `<link href>` of a page, or an `@import` of a style.
 *   An `import type` is an edge too, because a checker of the types reads the file.
 * - An address of a site in quoted text (`routes`). A page loads such a module by its address at run time, so a module graph does not have it.
 * - A quoted file name that names a file next to the module (`literals`), for example `"plan.html"`. A server reads such files at run time.
 *
 * The walk does not see a read through a computed path. A module of `node_modules` is not part of a closure.
 */
import { readFileSync, statSync } from "node:fs";
import { join, posix } from "node:path";

/** A reader of the files of a tree, by their path from the root with "/". */
export interface TreeReader {
  /** This function gives the text of a file, or null when there is no file. */
  readonly text: (path: string) => string | null;
  /** This function gives the size of a file in bytes, or null when the path is no file. */
  readonly size: (path: string) => number | null;
}

/** The files of a prefix of the addresses of a site. */
export interface AddressRoute {
  /** The start of the addresses, for example `/shared/`. */
  readonly prefix: string;
  /** The folder of the files from the root. A null folder is outside the repository. */
  readonly folder: string | null;
  /** True when an address with a "/" at its end is a page: the `index.html` of the folder. It is an edge only from the start file, because a link to a page is not a load. */
  readonly pages?: boolean | undefined;
}

/** A package of the workspace: its folder from the root, and the file that its name imports. */
export interface WorkspaceEntry {
  readonly folder: string;
  readonly entry: string;
}

/** The edges that a walk follows. Imports are always edges. */
export interface ClosureOptions {
  /** The addresses of the site, in the order of the match: the first route with the prefix of an address counts. With none, an address is no edge. */
  readonly routes?: readonly AddressRoute[] | undefined;
  /** False to follow an address of the routes only in an import, and not in quoted text. The default is true. */
  readonly addresses?: boolean | undefined;
  /** The packages of the workspace by their name. An import of a different package is no edge. */
  readonly packages?: Readonly<Record<string, WorkspaceEntry>> | undefined;
  /** True to follow the address of a page in the start file. The default is true. */
  readonly pages?: boolean | undefined;
  /** True to follow a quoted file name that names a file next to the module. The default is false. */
  readonly literals?: boolean | undefined;
  /** The edges of the files of earlier walks with the same reader and options. Walks of many files share it, so a file is read one time. */
  readonly cache?: Map<string, FileEdges> | undefined;
}

/** An import that names a file of the repository that is not there. A closure with such an import is not complete. */
export interface UnresolvedImport {
  readonly from: string;
  readonly specifier: string;
}

/** The edges of one file: the files that it reads, and its imports with no file. */
export interface FileEdges {
  readonly to: readonly string[];
  readonly unresolved: readonly UnresolvedImport[];
}

/** The closure of a file: the files with the start file, from the root with "/", and the imports with no file. */
export interface Closure {
  readonly files: ReadonlySet<string>;
  readonly unresolved: readonly UnresolvedImport[];
}

/** The files with code. */
const CODE = /\.(?:[cm]?[jt]sx?|html)$/;
const STYLE = /\.css$/;
const DATA = /\.json$/;
/** A test file. An address or a file name is no edge to a test file, because a module reads no test file at run time. */
export const TEST_FILE: RegExp = /\.(?:test|spec)\.[cm]?[jt]sx?$/;
/** A file over this size is a leaf: such a file is data. */
const MAX_BYTES = 2 * 1024 * 1024;

/** A static import or export at the start of a line, a bare import, or a dynamic import of a string. */
const IMPORT = /^[ \t]*(?:import|export)\b[^;"'`]*?\bfrom\s*["']([^"']+)["']|^[ \t]*import\s*["']([^"']+)["']|\bimport\s*\(\s*["']([^"']+)["']\s*\)/gm;
/** A script or a style of a page. */
const PAGE_LOAD = /<(?:script|link)\b[^>]*?\b(?:src|href)\s*=\s*["']([^"']+)["']/g;
/** An import of a style. */
const STYLE_IMPORT = /@import\s+(?:url\(\s*)?["']?([^"')\s;]+)/g;
/** A url() of a style: a font or a picture. Only one part of the pattern takes a space, so a text with many spaces stays fast. */
const STYLE_URL = /\burl\(\s*["']?([^"'()\s][^"'()]*)(?:["']\s*)?\)/g;
/** An address in quoted text, also after `${...}` of a template. A part `${...}` ends the address. */
const ADDRESS = /(?<=["'`(=}])\/[^"'`\s?#)<>\\${}]+/g;
/** A quoted file name with an extension: one or more segments, with no "/" at the start. */
const FILE_LITERAL = /["'`]((?:\.{1,2}\/)*[\w-][\w.-]*(?:\/[\w-][\w.-]*)*\.[A-Za-z][\w]{0,5})["'`]/g;

/** This function gives the reader of the work tree in a folder. */
export function workTreeReader(root: string): TreeReader {
  const size = (path: string): number | null => {
    try {
      const stat = statSync(join(root, path));
      return stat.isFile() ? stat.size : null;
    } catch {
      // No such path, or a path below a file
      return null;
    }
  };
  return { size, text: (path) => (size(path) === null ? null : readFileSync(join(root, path), "utf8")) };
}

/**
 * This function gives the path that a module name of the file `from` names, also when no file has that path. It gives null for a module
 * outside the repository and for a folder. `resolveImport` gives the file of the path.
 *
 * @example
 * ```ts
 * pathOf("src/a.ts", "../lib/b.js"); // "lib/b.js"
 * pathOf("src/a.ts", "zod"); // null
 * ```
 */
export function pathOf(from: string, specifier: string, { routes = [], packages = {} }: ClosureOptions = {}): string | null {
  const name = specifier.split(/[?#]/u, 1)[0] ?? "";
  if (name.startsWith("./") || name.startsWith("../")) return posix.join(posix.dirname(from), name);
  if (name.startsWith("/")) {
    const route = routes.find(({ prefix }) => name.startsWith(prefix));
    if (route === undefined || route.folder === null) return null;
    const rest = name.slice(route.prefix.length);
    // Below a route with pages, a name with no "/" is a folder. Below each other route, a name with a "/" at its end is one
    if (rest === "" || (route.pages === true ? !rest.includes("/") : rest.endsWith("/"))) return null;
    return `${route.folder}/${rest}`;
  }
  for (const [key, { folder, entry }] of Object.entries(packages)) {
    if (name === key) return `${folder}/${entry}`;
    if (name.startsWith(`${key}/`)) return `${folder}/${name.slice(key.length + 1)}`;
  }
  return null;
}

/**
 * This function gives the file of a path, or null. An import of `a.js` finds `a.ts`, and an import with no extension finds the module
 * or the index of the folder. A module with only a declaration file is a build that git does not keep, so its declaration takes its place.
 */
function fileOf(reader: TreeReader, path: string): string | null {
  const plain = posix.normalize(path);
  if (plain === ".." || plain.startsWith("../") || plain.split("/").includes("node_modules")) return null;
  const candidates = plain.endsWith("/") ? [`${plain}index.html`] : [plain];
  if (/\.[cm]?jsx?$/.test(plain)) candidates.push(plain.replace(/\.([cm]?)js(x?)$/, ".$1ts$2"));
  if (plain.endsWith(".js")) candidates.push(plain.replace(/\.js$/, ".d.ts"));
  if (!/\.\w+$/.test(plain) && !plain.endsWith("/")) candidates.push(`${plain}.ts`, `${plain}/index.ts`);
  return candidates.find((candidate) => reader.size(candidate) !== null) ?? null;
}

/**
 * This function gives the file of the repository that a module name of the file `from` names, or null.
 * It gives null for a module outside the repository and for a name with no file.
 */
export function resolveImport(reader: TreeReader, from: string, specifier: string, options: ClosureOptions = {}): string | null {
  const path = pathOf(from, specifier, options);
  return path === null ? null : fileOf(reader, path);
}

/** This function tells if the text before `index` on its line starts a comment. */
function inComment(text: string, index: number): boolean {
  return /^[ \t]*(?:\/\/|\/\*|\*)/.test(text.slice(text.lastIndexOf("\n", index - 1) + 1, index));
}

/** The module names of a text. */
export interface Specifiers {
  /** The imports, in the order of the text. Each one that is a path must name a file. */
  readonly must: readonly string[];
  /** The addresses and the quoted file names of the options, and the files of a style. Each one can name a file. */
  readonly can: readonly string[];
}

/**
 * This function gives the module names in the text of a file. The name of the file tells the kind of the text. The function reads no
 * file. With the option `pages: false`, the address of a page is not one of the names.
 *
 * @example
 * ```ts
 * specifiersOf("src/a.ts", 'import { b } from "./b.ts";').must; // ["./b.ts"]
 * ```
 */
export function specifiersOf(file: string, text: string, options: ClosureOptions = {}): Specifiers {
  const all = (pattern: RegExp): string[] => [...text.matchAll(pattern)].map((match) => match[1] ?? match[0]);
  const literals = options.literals === true ? all(FILE_LITERAL).map((name) => (name.startsWith(".") ? name : `./${name}`)) : [];
  if (DATA.test(file)) return { must: [], can: literals };
  const page = file.endsWith(".html");
  const must: string[] = [];
  const can = literals;
  if (CODE.test(file)) {
    for (const match of text.matchAll(IMPORT)) if (!inComment(text, match.index)) must.push(match[1] ?? match[2] ?? match[3] ?? "");
  }
  if (page) must.push(...all(PAGE_LOAD));
  if (page || STYLE.test(file)) {
    must.push(...all(STYLE_IMPORT).filter((name) => !/^[a-z]+:/i.test(name)).map((name) => (/^[./]/.test(name) ? name : `./${name}`)));
    can.push(...all(STYLE_URL).map((name) => name.trimEnd()));
  }
  const { routes = [], pages = true, addresses = true } = options;
  if (addresses && !STYLE.test(file) && routes.length > 0) {
    for (const address of all(ADDRESS)) {
      const route = routes.find(({ prefix }) => address.startsWith(prefix));
      if (route !== undefined && (pages || route.pages !== true || !address.endsWith("/"))) can.push(address);
    }
  }
  return { must, can };
}

/**
 * This function gives the edges of one file. A file that is not there, a large file and a file with no code have no edges. With the
 * option `pages: false`, a link to a page is no edge, as for each file of a walk after the first one.
 *
 * @example
 * ```ts
 * const { to } = edgesOf(workTreeReader("."), "src/index.ts", { pages: false });
 * ```
 */
export function edgesOf(reader: TreeReader, file: string, options: ClosureOptions = {}): FileEdges {
  const size = CODE.test(file) || STYLE.test(file) || DATA.test(file) ? reader.size(file) : null;
  const text = size === null || size > MAX_BYTES ? null : reader.text(file);
  if (text === null) return { to: [], unresolved: [] };
  const { must, can } = specifiersOf(file, text, options);
  const to = new Set<string>();
  const unresolved: UnresolvedImport[] = [];
  for (const specifier of must) {
    const path = pathOf(file, specifier, options);
    if (path === null) continue;
    const found = fileOf(reader, path);
    if (found === null) unresolved.push({ from: file, specifier });
    else to.add(found);
  }
  for (const name of can) {
    const found = resolveImport(reader, file, name, options);
    if (found !== null && !TEST_FILE.test(found)) to.add(found);
  }
  return { to: [...to].sort(), unresolved };
}

/**
 * This function gives the closure of the file `entry`. The closure has the entry, also when the entry is not there. `unresolved` names
 * each import of a file of the repository that is not there.
 *
 * @example
 * ```ts
 * const { files, unresolved } = importClosure(workTreeReader("."), "scripts/build.ts", { packages: { "@example/core": { folder: "packages/core", entry: "src/index.ts" } } });
 * ```
 */
export function importClosure(reader: TreeReader, entry: string, options: ClosureOptions = {}): Closure {
  const files = new Set([entry]);
  const unresolved: UnresolvedImport[] = [];
  const noPages: ClosureOptions = { ...options, pages: false };
  // A set gives the items that join it during the walk too
  for (const file of files) {
    const start = file === entry && options.pages !== false;
    // The pages of the start file make its edges different, so the cache has only the edges of the other files
    const cached = start ? undefined : options.cache?.get(file);
    const edges = cached ?? edgesOf(reader, file, start ? options : noPages);
    if (!start) options.cache?.set(file, edges);
    unresolved.push(...edges.unresolved);
    for (const next of edges.to) files.add(next);
  }
  return { files, unresolved };
}
