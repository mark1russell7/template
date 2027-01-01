/**
 * The report of the public API of a package, from its built `.d.ts` files.
 *
 * The report lists the names that each entry of the `exports` field gives, and the declaration of
 * each name. It follows `export *`, `export { a as b } from`, `export * as ns` and the imports that
 * a module exports again. It also lists the ambient declarations of each file that an entry reaches,
 * and the bins. An entry without a declaration file (for example a JSON file) lists its files. The
 * report has no comments and no private members. Thus a change of a comment or of a private field
 * does not change it.
 *
 * A bundler decides which file holds a declaration, and a new private module can change each such file.
 * So the key of a declaration is its first export path, and not its file: `.#grid`, `./svg#render`. A
 * declaration that moves to a different chunk does not change the report. A changed declaration in a chunk
 * still changes the report. With the option `entriesOnly`, a declaration in a chunk is an error. With the
 * option `uniqueNames`, a declaration that the bundler renamed with `$` and a number is an error.
 *
 * The heading of an entry does not give a count of names, and the heading of the commands does not give a count of
 * commands. Thus two pull requests that each add a name do not conflict on a count. Two new names at the same place of
 * the list still conflict on their own lines.
 *
 * The declaration files give each name its meaning through their imports, and the text of a declaration has no
 * imports. So the report also gives the target of each name that its text does not tell, and each private
 * declaration that an export uses (`links.ts`).
 *
 * The text is the same on Windows and on Linux. The line ends
 * are LF, the paths use `/`, and the sort does not use the locale.
 */
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { declarationKinds, parseDeclarations, type DeclarationInfo } from "./declarations.ts";
import { binsOf, byCode, declarationPathOf, entriesOf, patternMatch, publishedManifest, relativePath, targetOf, type Entry, type Manifest } from "./entries.ts";
import { GLOBAL, linkSections, outerUses, type FoundLink } from "./links.ts";

/** The command that the header of a report names, when the options give no other command. */
export const DEFAULT_TOOL = "api-report";

/** The options of a report. */
export interface ReportOptions {
  /** The manifest of the package: the report reads its `imports` and `bin` fields. */
  readonly manifest?: Manifest;
  /** The command that the header names, for example `api-report` or `node scripts/api-report.mjs`. */
  readonly tool?: string;
  /**
   * When true, each declaration of the report is in the declaration file of an entry. A declaration in a
   * different file, for example a chunk of a bundler, is an error. The default is false.
   */
  readonly entriesOnly?: boolean;
  /**
   * When true, a declaration that the bundler renamed with `$` and a number, for example `Pick$1`, is an
   * error. The bundler adds the number when a different declaration or a global name in the same file
   * has the same name. The default is false.
   */
  readonly uniqueNames?: boolean;
}

/** The most names of one file in an error of the options `entriesOnly` and `uniqueNames`. */
const SHOWN_NAMES = 3;

/** A name that the bundler changed: the name, `$` and a number. */
const NUMBERED_NAME = /\$\d+$/;

/** This function gives the list of the files of an error, each with its first names, by the label of the file. */
function filesWithNames(files: ReadonlyMap<string, ReadonlySet<string>>): string {
  return [...files]
    .sort(([a], [b]) => byCode(a, b))
    .map(([file, names]) => {
      const sorted = [...names].sort(byCode);
      const more = sorted.length - SHOWN_NAMES;
      return `${file} (${sorted.slice(0, SHOWN_NAMES).join(", ")}${more > 0 ? ` and ${more} more` : ""})`;
    })
    .join(", ");
}

/**
 * This function gives the text of the error of the option `entriesOnly`. `outside` has the names of each
 * file that is not the declaration file of an entry, by the label of the file.
 */
function entriesOnlyText(packageName: string, outside: ReadonlyMap<string, ReadonlySet<string>>): string {
  return (
    `The report of ${packageName} has declarations in files that are not the declaration file of an entry (the option entriesOnly): ${filesWithNames(outside)}. ` +
    "Export each name from an entry of the exports field, or change the config of the bundler."
  );
}

/**
 * This function gives the text of the error of the option `uniqueNames`. `numbered` has each renamed
 * declaration and its export, by the label of the file.
 */
function uniqueNamesText(packageName: string, numbered: ReadonlyMap<string, ReadonlySet<string>>): string {
  return (
    `The report of ${packageName} has declarations that the bundler renamed with $ and a number (the option uniqueNames): ${filesWithNames(numbered)}. ` +
    "A different declaration or a global name in the same file has the same name. Give each declaration a name of its own."
  );
}

/**
 * The name of a chunk of a bundler: a stem, a hyphen, a hash of 8 characters and the extension of a
 * declaration file. For example `html-o5bDHjNi.d.mts`.
 */
const CHUNK_NAME = /^(.+)-([A-Za-z0-9_-]{8})(\.d\.[cm]?ts)$/;

/** A hash of a module path in a text, before its extension. It only sorts chunks that have one stem. */
const HASH_IN_TEXT = /-[A-Za-z0-9_-]{8}(?=\.(?:d\.)?[cm]?[jt]s\b)/g;

/**
 * This function gives the stem and the extension of the name of a chunk, or null. A tail of small
 * letters and hyphens is a word (`route-resolver.d.ts`), so the name stays. The hash of a chunk has only
 * such characters in approximately 1 of 1,000 builds: then the report shows that hash until the next build.
 */
function chunkOf(name: string): { readonly stem: string; readonly extension: string } | null {
  const match = CHUNK_NAME.exec(name);
  if (match === null || /^[a-z-]+$/.test(match[2] ?? "")) return null;
  return { stem: match[1] ?? "", extension: match[3] ?? "" };
}

/** The name of each chunk in the text of a declaration, for example in `import("./chunk.mjs")`. */
const CHUNK_IN_TEXT = "chunk";

/** This function gives the name of a declaration file without its extension: a module path holds that part. */
const chunkStem = (file: string): string => basename(file).replace(/\.d\.[cm]?ts$/, "");

/**
 * This function gives the label of each chunk in `files` for an error: `html.chunk.d.mts`, and then
 * `html.chunk2.d.mts` for a second chunk of that stem. Chunks of one stem sort by their text without
 * hashes, so the order does not depend on a hash. A file in `kept` is an entry, and keeps its name. A
 * label does not take the name of a file that exists.
 */
function chunkLabels(files: readonly string[], kept: ReadonlySet<string>): ReadonlyMap<string, string> {
  const groups = new Map<string, { readonly file: string; readonly stem: string; readonly extension: string; readonly text: string }[]>();
  for (const file of files) {
    const chunk = kept.has(file) ? null : chunkOf(basename(file));
    if (chunk === null) continue;
    const key = join(dirname(file), `${chunk.stem}${chunk.extension}`);
    const text = readFileSync(file, "utf8").replace(HASH_IN_TEXT, "");
    groups.set(key, [...(groups.get(key) ?? []), { file, ...chunk, text }]);
  }
  const labels = new Map<string, string>();
  for (const [, group] of [...groups].sort(([a], [b]) => byCode(a, b))) {
    let number = 1;
    for (const { file, stem, extension } of group.sort((a, b) => byCode(a.text, b.text) || byCode(a.file, b.file))) {
      let label: string;
      do {
        label = join(dirname(file), `${stem}.chunk${number === 1 ? "" : number}${extension}`);
        number += 1;
      } while (existsSync(label));
      labels.set(file, label);
    }
  }
  return labels;
}

/** The binding of an exported name. */
type Binding =
  | { readonly kind: "declaration"; readonly file: string; readonly local: string; readonly typeOnly: boolean }
  | { readonly kind: "namespace"; readonly file: string; readonly typeOnly: boolean }
  | { readonly kind: "external"; readonly module: string; readonly name: string; readonly typeOnly: boolean };

/** One name of an entry: its export path, for example `grid` or `ns.grid`, and its binding. */
interface NamedBinding {
  readonly name: string;
  /** The number of namespaces above the name. */
  readonly depth: number;
  readonly typeOnly: boolean;
  readonly binding: Binding;
}

/** The entry of a key: its label and its names. */
interface EntryNames {
  readonly label: string;
  readonly names: readonly NamedBinding[];
}

/** This function gives the identity of a declaration or a namespace of the package, or null for an external name. */
function identityOf(binding: Binding): string | null {
  if (binding.kind === "external") return null;
  return `${binding.file}#${binding.kind === "namespace" ? "*" : binding.local}`;
}

/**
 * This function gives the key of each declaration and each namespace, by its identity. The key is an export
 * path, so it does not name a file: `.#grid`. When the export has a name that is not the name of the
 * declaration, the key has the two names: `.:renamed#grid`. A namespace has the key `.:ns#*`.
 *
 * A declaration can have many export paths. The first entry gives the key. In that entry, a name outside a
 * namespace wins, then the name of the declaration, then the sort order.
 */
function exportKeys(entries: readonly EntryNames[]): ReadonlyMap<string, string> {
  const keys = new Map<string, string>();
  for (const { label, names } of entries) {
    const first = new Map<string, { readonly name: string; readonly local: string; readonly rank: readonly [number, number] }>();
    for (const { name, depth, binding } of names) {
      const identity = identityOf(binding);
      if (identity === null || keys.has(identity)) continue;
      const local = binding.kind === "declaration" ? binding.local : "*";
      const rank = [depth, local.replace(NUMBERED_NAME, "") === name ? 0 : 1] as const;
      const known = first.get(identity);
      if (known !== undefined && (known.rank[0] - rank[0] || known.rank[1] - rank[1] || byCode(known.name, name)) <= 0) continue;
      first.set(identity, { name, local, rank });
    }
    for (const [identity, { name, local }] of first) keys.set(identity, local === name ? `${label}#${local}` : `${label}:${name}#${local}`);
  }
  return keys;
}

/** The reader of the declaration files of one package. */
class Reader {
  readonly #infos = new Map<string, DeclarationInfo>();
  readonly #bindings = new Map<string, Map<string, Binding>>();
  readonly #visiting = new Set<string>();
  readonly #root: string;
  readonly #manifest: Manifest;

  constructor(root: string, manifest: Manifest) {
    this.#root = root;
    this.#manifest = manifest;
  }

  info(file: string): DeclarationInfo {
    let info = this.#infos.get(file);
    if (!info) {
      info = parseDeclarations(readFileSync(file, "utf8"), relativePath(this.#root, file));
      this.#infos.set(file, info);
    }
    return info;
  }

  /** This method gives the candidate declaration files of a module path. */
  #candidates(base: string): string[] {
    const declared = declarationPathOf(base);
    if (declared) return [declared];
    const source = /\.([mc]?)ts$/.exec(base);
    if (source) return [`${base.slice(0, -source[0].length)}.d.${source[1] ?? ""}ts`];
    return [`${base}.d.ts`, join(base, "index.d.ts")];
  }

  /**
   * This method gives the declaration file of a module specifier of `from`: a relative path, or a
   * `#` name of the `imports` field. The result is undefined for a module of a different package. A
   * missing file throws, or gives `null` when `soft` is true.
   */
  fileOf(from: string, specifier: string, soft = false): string | null | undefined {
    let base: string | undefined;
    if (specifier.startsWith(".")) base = resolve(dirname(from), specifier);
    else if (specifier.startsWith("#") && typeof this.#manifest.imports === "object" && this.#manifest.imports !== null) {
      for (const [pattern, value] of Object.entries(this.#manifest.imports)) {
        const part = patternMatch(pattern, specifier);
        const target = part === undefined ? undefined : targetOf(value);
        if (part !== undefined && typeof target === "string" && target.startsWith(".")) {
          base = resolve(this.#root, target.split("*").join(part));
          break;
        }
      }
      if (base === undefined) return undefined;
    } else return undefined;
    const file = this.#candidates(base).find((candidate) => existsSync(candidate));
    if (file) return file;
    if (soft) return null;
    throw new Error(`No declaration file for "${specifier}" from ${relativePath(this.#root, from)}`);
  }

  /** This method gives the binding of `imported` in the module `specifier` of `from`. */
  #bindingIn(from: string, specifier: string, imported: string, typeOnly: boolean): Binding {
    const file = this.fileOf(from, specifier);
    if (!file) return { kind: "external", module: specifier, name: imported, typeOnly };
    if (imported === "*") return { kind: "namespace", file, typeOnly };
    const binding = this.exportsOf(file).get(imported);
    if (!binding) throw new Error(`"${specifier}" from ${relativePath(this.#root, from)} does not export ${imported}`);
    return typeOnly ? { ...binding, typeOnly: true } : binding;
  }

  /** This method gives the names that a module exports, and their bindings. */
  exportsOf(file: string): Map<string, Binding> {
    const known = this.#bindings.get(file);
    if (known) return known;
    if (this.#visiting.has(file)) return new Map();
    this.#visiting.add(file);
    const info = this.info(file);
    const result = new Map<string, Binding>();
    for (const [name, { local, typeOnly }] of info.exported) {
      const imported = info.imports.get(local);
      if (info.locals.has(local)) result.set(name, { kind: "declaration", file, local, typeOnly });
      else if (imported) result.set(name, this.#bindingIn(file, imported.from, imported.imported, typeOnly || imported.typeOnly));
      else throw new Error(`${relativePath(this.#root, file)} exports ${local}, and has no declaration or import of it`);
    }
    for (const reexport of info.reexports) result.set(reexport.exported, this.#bindingIn(file, reexport.from, reexport.imported, reexport.typeOnly));
    for (const namespace of info.namespaces) result.set(namespace.name, this.#bindingIn(file, namespace.from, "*", namespace.typeOnly));
    // A name of `export *` never replaces an explicit export, and `default` does not pass
    const explicit = new Set(result.keys());
    for (const { from: star, typeOnly } of info.stars) {
      const target = this.fileOf(file, star);
      if (!target) {
        // The names of a different package are not in this package: the report names the package
        const name = `* from "${star}"`;
        if (!result.has(name)) result.set(name, { kind: "external", module: star, name: "*", typeOnly });
        continue;
      }
      // `export type *` gives each name as a type only
      for (const [name, binding] of this.exportsOf(target)) {
        if (name !== "default" && !explicit.has(name) && !result.has(name)) result.set(name, typeOnly ? { ...binding, typeOnly: true } : binding);
      }
    }
    this.#visiting.delete(file);
    this.#bindings.set(file, result);
    return result;
  }

  /** This method gives the binding of `imported` in the module `specifier` of `from`. A module that has no declaration file, or that does not export the name, is an external module. */
  #softBinding(from: string, specifier: string, imported: string): Binding {
    if (this.fileOf(from, specifier, true)) {
      const file = this.fileOf(from, specifier, true) ?? "";
      if (imported === "*") return { kind: "namespace", file, typeOnly: false };
      const binding = this.exportsOf(file).get(imported);
      if (binding !== undefined) return binding;
    }
    // A relative path has its meaning only in the package, so the name shows the path from the folder of the package
    const module = specifier.startsWith(".") ? relativePath(this.#root, resolve(dirname(from), specifier)) : specifier;
    return { kind: "external", module, name: imported, typeOnly: false };
  }

  /**
   * This method gives the binding of each name that the declaration `local` of `file` uses. The path is the
   * members of a namespace after the root. A name that the module does not declare or import has no binding: it is
   * a global name. An inline import of a different package tells its module in the text, so it is not in the result.
   */
  linksOf(file: string, local: string): { readonly name: string; readonly inner: boolean; readonly binding: Binding | undefined }[] {
    const info = this.info(file);
    const { uses, inner } = outerUses((info.locals.get(local) ?? []).join("\n"), local);
    const links = new Map<string, { readonly name: string; readonly inner: boolean; readonly binding: Binding | undefined }>();
    /** This function adds a name. A namespace gives the member that the text names, or each member. */
    const add = (name: string, path: readonly string[], binding: Binding | undefined, isInner: boolean, parents: ReadonlySet<string>): void => {
      if (binding?.kind !== "namespace") links.set(name, { name, inner: isInner, binding });
      else if (!parents.has(binding.file)) {
        const names = this.exportsOf(binding.file);
        const [member, ...rest] = path;
        const inside = new Set([...parents, binding.file]);
        for (const item of member === undefined ? names.keys() : [member]) add(`${name}.${item}`, rest, names.get(item), isInner, inside);
      }
    };
    for (const use of uses) {
      const isInner = inner.has(use.root);
      if (use.module !== undefined) {
        if (this.fileOf(file, use.module, true) !== undefined) add(use.root, use.path, this.#softBinding(file, use.module, "*"), isInner, new Set());
        continue;
      }
      const imported = info.imports.get(use.root);
      const own = info.locals.get(use.root);
      // A function or a variable is a use only as a value: else the word is the name of a parameter
      if (own !== undefined && !use.value && declarationKinds(own.join("\n")).every((kind) => kind === "function" || kind === "variable")) continue;
      const binding: Binding | undefined =
        own !== undefined ? { kind: "declaration", file, local: use.root, typeOnly: false }
        : imported !== undefined ? this.#softBinding(file, imported.from, imported.imported)
        : undefined;
      add(use.root, use.path, binding, isInner, new Set());
    }
    return [...links.values()];
  }

  /**
   * This method gives each declaration file of the package that `file` reaches through its module
   * specifiers, and `file`. A file outside the package folder or in `node_modules` is not part of it.
   */
  reached(file: string): string[] {
    const seen = new Set<string>();
    const pending = [file];
    for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
      if (seen.has(next)) continue;
      seen.add(next);
      for (const specifier of this.info(next).references) {
        const target = this.fileOf(next, specifier, true);
        if (!target) continue;
        const path = relativePath(this.#root, target);
        if (path.startsWith("../") || path.split("/").includes("node_modules")) continue;
        pending.push(target);
      }
    }
    return [...seen];
  }
}

/** This function gives the lines of the header of a report. */
function header(packageName: string, tool: string): string[] {
  return [
    `# The public API of ${packageName}`,
    "#",
    "# The names of each entry of the exports field, and the declaration of each name, without comments",
    `# and private members. The command \`${tool} check\` compares this file with the built .d.ts files.`,
    `# To accept a change of the API, start the build, then \`${tool} update\`, and review the diff.`,
  ];
}

/** The number of lines of the header of a report. */
export const HEADER_LINES = 5;

/**
 * This function gives the report of the public API of a package. `entries` gives the subpath and
 * the declaration file of each entry, relative to `root`. The report has the exported names of each
 * entry, the bins of the manifest, and then the declaration of each name.
 */
export function apiReport(packageName: string, root: string, entries: readonly Entry[], options: ReportOptions = {}): string {
  return documentedReport(packageName, root, entries, options).text;
}

/** The report of a package, and the doc comments that the report does not have. */
export interface DocumentedReport {
  /** The name of the package. */
  readonly packageName: string;
  /** The text of the report, as `apiReport` gives it. */
  readonly text: string;
  /** The text of the report in the form 1: with no targets of names and no private declarations. */
  readonly firstForm: string;
  /** The text of the doc comment of each declaration of the report, by its key. A declaration without a doc comment has no item. */
  readonly docs: ReadonlyMap<string, string>;
}

/**
 * This function gives the report of `apiReport`, and the doc comment of each declaration of the report.
 *
 * @throws Error when the option `entriesOnly` is true, and a declaration is not in the declaration file of an entry
 * @throws Error when the option `uniqueNames` is true, and the bundler renamed a declaration with `$` and a number
 */
export function documentedReport(packageName: string, root: string, entries: readonly Entry[], options: ReportOptions = {}): DocumentedReport {
  const manifest = options.manifest ?? {};
  const reader = new Reader(root, manifest);
  const entryFiles = entries.flatMap((entry) => (entry.types === undefined ? [] : [resolve(root, entry.types)])).filter((file) => existsSync(file));
  const entrySet = new Set(entryFiles);
  const labels = chunkLabels([...new Set(entryFiles.flatMap((file) => reader.reached(file)))], entrySet);
  const path = (file: string): string => relativePath(root, labels.get(file) ?? file);
  /** The names of the report in each file that is not the declaration file of an entry, by the label of the file. */
  const outside = new Map<string, Set<string>>();
  /** This function keeps a name of the report in `file` for the option `entriesOnly`. */
  const noteOutside = (file: string, name: string): void => {
    if (options.entriesOnly !== true || entrySet.has(file)) return;
    const shown = path(file);
    outside.set(shown, (outside.get(shown) ?? new Set()).add(name));
  };
  /** The declarations of the report that the bundler renamed with a number, by the label of the file. */
  const numbered = new Map<string, Set<string>>();
  /** This function keeps a renamed declaration and the name of its export, for the option `uniqueNames`. */
  const noteNumbered = (file: string, local: string, exported: string): void => {
    if (options.uniqueNames !== true || !NUMBERED_NAME.test(local)) return;
    const shown = path(file);
    numbered.set(shown, (numbered.get(shown) ?? new Set()).add(`${local} as ${exported}`));
  };
  /** This function replaces the name of each chunk in a text with one word: a declaration can name a chunk in `import("./x")`. */
  const plain = (text: string): string => {
    let result = text;
    for (const file of labels.keys()) result = result.replaceAll(chunkStem(file), CHUNK_IN_TEXT);
    return result;
  };
  const declarations = new Map<string, string>();
  /** The binding of each declaration of the report, by its key: the start of the search of the private declarations. */
  const starts = new Map<string, { readonly file: string; readonly local: string }>();
  const docs = new Map<string, string>();
  /** The key of each group of ambient declarations, by its label and its text. */
  const ambientKeys = new Map<string, string>();
  const lines = header(packageName, options.tool ?? DEFAULT_TOOL);
  if (entries.every((entry) => entry.types === undefined)) {
    lines.push("", "This package has no type declarations: no entry of its package.json gives a .d.ts file.");
  }

  /** This function gives the names of a module, and the names of each namespace in it, with `prefix`. */
  const namesOf = (bindings: ReadonlyMap<string, Binding>, prefix: string, parents: ReadonlySet<string>, typeOnly: boolean): NamedBinding[] =>
    [...bindings]
      .sort(([a], [b]) => byCode(a, b))
      .flatMap(([name, binding]) => {
        const item: NamedBinding = { name: `${prefix}${name}`, depth: parents.size - 1, typeOnly: typeOnly || binding.typeOnly, binding };
        if (binding.kind !== "namespace" || parents.has(binding.file)) return [item];
        // The names of a namespace are part of the API: `ns.name`
        return [item, ...namesOf(reader.exportsOf(binding.file), `${item.name}.`, new Set([...parents, binding.file]), item.typeOnly)];
      });

  // The keys need the names of each entry, so the names come before the first line
  const named = new Map<Entry, EntryNames>();
  const subpaths = new Map<string, number>();
  for (const entry of entries) {
    if (entry.types === undefined) continue;
    const file = resolve(root, entry.types);
    if (!existsSync(file)) throw new Error(`${entry.subpath}: ${entry.types} is missing. Build the package first.`);
    // A subpath and a pattern can give one subpath two times
    const count = (subpaths.get(entry.subpath) ?? 0) + 1;
    subpaths.set(entry.subpath, count);
    named.set(entry, { label: count === 1 ? entry.subpath : `${entry.subpath}~${count}`, names: namesOf(reader.exportsOf(file), "", new Set([file]), false) });
  }
  const keys = exportKeys([...named.values()]);
  const keyOf = (binding: Binding): string => (binding.kind === "external" ? `${binding.module}#${binding.name}` : (keys.get(identityOf(binding) ?? "") ?? ""));

  for (const entry of entries) {
    const own = named.get(entry);
    if (entry.types === undefined || own === undefined) {
      lines.push("", `## ${entry.subpath}: ${entry.note ?? "no declaration file"}`);
      // The files of an entry without declarations: a removed file changes the report
      const files = entry.files ?? [];
      if (files.length > 0) lines.push("", ...files.map((file) => `file ${file.subpath}: ${file.path.replace(/^\.\//, "")}`));
      continue;
    }
    const file = resolve(root, entry.types);
    lines.push("", `## ${entry.subpath} (${path(file)}): names`, "");
    for (const { name, typeOnly, binding } of own.names) {
      const key = keyOf(binding);
      lines.push(`${typeOnly ? "type " : ""}${name}: ${key}${binding.kind === "declaration" ? "" : ` (${binding.kind})`}`);
      if (binding.kind === "namespace") noteOutside(binding.file, `* as ${name}`);
      if (binding.kind !== "declaration") continue;
      noteOutside(binding.file, binding.local);
      noteNumbered(binding.file, binding.local, name);
      if (declarations.has(key)) continue;
      const info = reader.info(binding.file);
      declarations.set(key, plain((info.locals.get(binding.local) ?? []).join("\n")));
      starts.set(key, { file: binding.file, local: binding.local });
      const doc = info.docs.get(binding.local);
      if (doc !== undefined) docs.set(key, doc);
    }
    // The ambient declarations of each file that the entry reaches, by label: no file shows, and no file decides the order
    const ambient = new Map<string, Set<string>>();
    for (const reached of reader.reached(file)) {
      for (const [label, statements] of reader.info(reached).ambient) {
        noteOutside(reached, label);
        const shown = plain(label);
        const texts = ambient.get(shown) ?? new Set();
        for (const statement of statements) texts.add(plain(statement));
        ambient.set(shown, texts);
      }
    }
    for (const [label, texts] of [...ambient].sort(([a], [b]) => byCode(a, b))) {
      const text = [...texts].sort(byCode).join("\n");
      // An entry with the same ambient declarations as an entry before it names the key of that entry
      const known = ambientKeys.get(`${label}\n${text}`) ?? `${own.label}#${label}`;
      ambientKeys.set(`${label}\n${text}`, known);
      declarations.set(known, text);
      lines.push(`ambient: ${known}`);
    }
  }
  const bins = binsOf(manifest);
  if (bins.length > 0) {
    lines.push("", BIN_HEADING, "");
    for (const bin of bins) lines.push(`${bin.name}: ${bin.path}`);
  }
  const last: string[] = [];
  if (declarations.size > 0 || entries.some((entry) => entry.types !== undefined)) {
    last.push("", "## Declarations");
    for (const key of [...declarations.keys()].sort(byCode)) last.push("", `### ${key}`, declarations.get(key) ?? "");
  }
  // The two sections are before the declarations: a reader of the form 1 takes each line after that heading as a declaration
  const sections = last.length === 0 ? [] : linksOfReport(reader, starts, keys, plain);
  const faults = [...(outside.size > 0 ? [entriesOnlyText(packageName, outside)] : []), ...(numbered.size > 0 ? [uniqueNamesText(packageName, numbered)] : [])];
  if (faults.length > 0) throw new Error(faults.join(" "));
  return { packageName, text: `${[...lines, ...sections, ...last].join("\n")}\n`, firstForm: `${[...lines, ...last].join("\n")}\n`, docs };
}

/**
 * This function gives the sections of the names and of the private declarations. `starts` has each declaration of
 * the report, and `keys` has the key of each exported declaration by its identity. The search follows each name
 * to its declaration. A declaration that no entry exports gets the key `~#Name`. When two of them have one name,
 * the order of their texts gives the number, and then the order of the search. So no file name and no hash of a
 * chunk decides it.
 */
function linksOfReport(reader: Reader, starts: ReadonlyMap<string, { readonly file: string; readonly local: string }>, keys: ReadonlyMap<string, string>, plain: (text: string) => string): string[] {
  const found = new Map<string, { readonly file: string; readonly local: string; readonly links: ReturnType<Reader["linksOf"]> }>();
  // The search starts at the keys in their order, and it follows the names in the order of the text. So no file name decides its order
  const pending = [...starts].sort(([a], [b]) => byCode(b, a)).map(([, start]) => start);
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    const identity = `${next.file}#${next.local}`;
    if (found.has(identity)) continue;
    const links = reader.linksOf(next.file, next.local);
    found.set(identity, { ...next, links });
    for (const { binding } of links) if (binding?.kind === "declaration") pending.push(binding);
  }
  const names = new Map(keys);
  const texts = new Map<string, string>();
  const groups = new Map<string, { readonly identity: string; readonly text: string }[]>();
  for (const [identity, { file, local }] of found) {
    if (names.has(identity)) continue;
    const item = { identity, text: plain((reader.info(file).locals.get(local) ?? []).join("\n")) };
    const group = groups.get(local);
    if (group === undefined) groups.set(local, [item]);
    else group.push(item);
  }
  for (const [local, group] of groups) {
    // The sort is stable: two equal texts stay in the order of the search
    group.sort((a, b) => byCode(a.text, b.text));
    for (const [index, { identity, text }] of group.entries()) {
      const key = `~${index === 0 ? "" : index + 1}#${local}`;
      names.set(identity, key);
      texts.set(key, text);
    }
  }
  const links: FoundLink[] = [];
  for (const [identity, item] of found) {
    for (const { name, inner, binding } of item.links) {
      const target = binding === undefined ? GLOBAL : binding.kind === "external" ? `${binding.module}#${binding.name}` : (names.get(identityOf(binding) ?? "") ?? GLOBAL);
      links.push({ key: names.get(identity) ?? "", name: plain(name), target, inner });
    }
  }
  return linkSections([...starts.keys(), ...texts.keys()], links, texts);
}

/** The heading of the commands of a report. It has no count, as the heading of an entry has none. */
const BIN_HEADING = "## bin: commands";
/** The heading of the commands in a report of version 0.7.4 or earlier. */
const COUNTED_BIN_HEADING = /^## bin: \d+ commands$/m;

/**
 * This function gives a committed report in the form with no count. A report of version 0.7.4 or earlier has a count of
 * the commands. The check compares the names and the files of the commands, so a merged count that is wrong fails nothing.
 */
export function withoutCount(text: string): string {
  return text.replace(COUNTED_BIN_HEADING, BIN_HEADING);
}

/** The options of the report of a package folder. */
export interface PackageReportOptions {
  /** The command that the header names. */
  readonly tool?: string;
  /** When true (the default), the fields of `publishConfig` replace the fields of the source, as pnpm publishes them. */
  readonly publishConfig?: boolean;
  /** When true, each declaration of the report is in the declaration file of an entry. Refer to `ReportOptions`. The default is false. */
  readonly entriesOnly?: boolean;
  /** When true, a declaration that the bundler renamed with `$` and a number is an error. Refer to `ReportOptions`. The default is false. */
  readonly uniqueNames?: boolean;
}

/** This function gives the report of the package in the folder `dir`. */
export function packageReport(dir: string, options: PackageReportOptions = {}): string {
  return documentedPackageReport(dir, options).text;
}

/** This function gives the report of the package in the folder `dir`, and the doc comment of each declaration of the report. */
export function documentedPackageReport(dir: string, options: PackageReportOptions = {}): DocumentedReport {
  const source = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as Manifest;
  const manifest = options.publishConfig === false ? source : publishedManifest(source);
  const name = typeof manifest.name === "string" ? manifest.name : basename(dir);
  return documentedReport(name, dir, entriesOf(manifest, dir), {
    manifest,
    ...(options.tool === undefined ? {} : { tool: options.tool }),
    ...(options.entriesOnly === undefined ? {} : { entriesOnly: options.entriesOnly }),
    ...(options.uniqueNames === undefined ? {} : { uniqueNames: options.uniqueNames }),
  });
}
