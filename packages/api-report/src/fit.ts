/**
 * The fit of a changed export: each old use of it still compiles, or not.
 *
 * The check is a program of the TypeScript checker. Each declaration of a report gets a module of its own, and
 * that module imports each name that the declaration uses. The import is from the module of a different
 * declaration, or from the package that the report names. So two entries can have one name for two types, and a name of a package has the
 * type of that package. The program has only the declarations that a changed export uses.
 *
 * A declaration that is the same in the two reports, with each declaration that it uses, has one module for the
 * two sides (`same`). The checker compares some types by their declaration and not by their members: a
 * `unique symbol`, and a type that depends on a type parameter. Two copies of such a type do not fit.
 *
 * The functions of this module do no I/O. The type check is a parameter: `tscTypecheck` of `semver-run.ts`
 * starts `tsc` on the files of `fitProgram`.
 */
import { getAncestors } from "@mark1russell7/collections/dag";
import { afterGroup, declarationKinds } from "./declarations.ts";
import { byCode } from "./entries.ts";
import { findingRole, NOTE_CODES } from "./findings.ts";
import { isPrivateKey, reportGraph, type ReportGraph, type ReportNode } from "./links.ts";
import { apiModel } from "./model.ts";
import { nameUses, typeParametersOf } from "./names.ts";
import { classifyReports, type ApiChange, type ApiExport } from "./semver.ts";

/** The result of the fit of one changed export. */
export type FitVerdict = "fits" | "breaks" | "unchecked";

/** The fit of one change `changed`: each old use of the export still compiles (`fits`), or not (`breaks`), or the gate cannot tell (`unchecked`). */
export interface FitResult {
  readonly change: ApiChange;
  readonly verdict: FitVerdict;
  /** The reason of a verdict `breaks` or `unchecked`, for example the error of the checker. A verdict `fits` has an empty reason. */
  readonly reason: string;
  /**
   * The findings of the checker that change no type (`NOTE_CODES`), in the declarations that this export uses. Each
   * package that the checker does not find is also here. Each is one sentence. They do not change the
   * verdict. A result with no note has no field.
   */
  readonly notes?: readonly string[];
}

/** One error of the type check: the file of `fitProgram`, the line (1 is the first line), the code `TS2322` as 2322, and the text. */
export interface TypeDiagnostic {
  readonly file: string;
  readonly line: number;
  readonly code: number;
  readonly text: string;
}

/** A type check of a set of files, by name. The result has each error. */
export type Typecheck = (files: Readonly<Record<string, string>>) => readonly TypeDiagnostic[];

/** The file of a fit program with the stubs. */
export const STUBS_FILE = "stubs.d.ts";

/** The names that the checker does not find. Each stub has the type `any` in the two versions, and so has each member of it that a declaration uses. */
export interface FitStubs {
  /** The global names, for example `Buffer`. */
  readonly names: readonly string[];
  /** The modules of other packages. */
  readonly modules: readonly string[];
}

/** One check of a fit program: a function that assigns one version of an export to the other version. */
export interface FitCheck {
  readonly file: string;
  /** The line of the check in the file. The first line is 1. */
  readonly line: number;
  /** The changes that the check decides. Two exports can have one declaration. */
  readonly changes: readonly ApiChange[];
}

/** The program of a fit: its files and the place of each check. */
export interface FitProgram {
  readonly files: Readonly<Record<string, string>>;
  readonly checks: readonly FitCheck[];
  /** The changes that the program does not check, with the verdict and the reason. */
  readonly decided: readonly FitResult[];
}

const IDENTIFIER = /^[\p{ID_Start}$_][\p{ID_Continue}$\u200C\u200D]*$/u;

/** The empty set of stubs. */
const NO_STUBS: FitStubs = { names: [], modules: [] };

/** The pairs of an old declaration and a new declaration that are the same, by the old key. */
type SamePairs = ReadonlyMap<string, string>;

/**
 * This function gives the text of a declaration in a module. A top-level `export` becomes `declare`. A `protected`
 * member becomes public: the checker compares the `protected` members of two classes by their declaration, not by
 * their type. The result is undefined for a declaration that a module cannot import: an ambient declaration, or a
 * default export with no name.
 */
function moduleText({ local, text }: ReportNode): string | undefined {
  if (!IDENTIFIER.test(local) || local === "default") return undefined;
  return text
    .split("\n")
    .map((line) => {
      if (!line.startsWith("export ")) return line.replace(/^(\s+)protected (?=\S)/, "$1");
      const rest = line.replace(/^export (?:default )?(?:declare )?/, "");
      return rest.startsWith("import ") ? rest : `declare ${rest}`;
    })
    .join("\n");
}

/** This function gives the text of a declaration without the words `export`, `default` and `declare` of each statement: the type does not depend on them. */
const plainText = (text: string): string => text.replace(/^(?:export )?(?:default )?(?:declare )?(?=\S)/gm, "");

/**
 * This function gives the pairs of declarations that are the same in the two graphs. The text is the same, and
 * each name has the same target or a target that is also the same. The search starts at the pairs of `changes`,
 * because the key of an export can change. Then it takes each key of the two graphs. It takes a pair as the same until
 * it finds a difference, so a circle of declarations is no problem. One declaration is in one pair at most.
 */
function samePairs(old: ReportGraph, current: ReportGraph, changes: readonly ApiChange[]): SamePairs {
  const pairs = new Map<string, string>();
  const newOf = new Map<string, string>();
  const users = new Map<string, string[]>();
  const wrong: string[] = [];
  const starts: [string, string][] = changes.flatMap(({ before, after }): [string, string][] => (before === undefined || after === undefined ? [] : [[before.key, after.key]]));
  for (const key of old.nodes.keys()) if (!isPrivateKey(key) && current.nodes.has(key)) starts.push([key, key]);
  for (const [first, second] of starts) {
    if (pairs.has(first) || newOf.has(second)) continue;
    const pending: { readonly a: string; readonly b: string; readonly user?: string }[] = [{ a: first, b: second }];
    for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
      const { a, b, user } = next;
      if (pairs.get(a) === b) continue;
      if (pairs.has(a) || newOf.has(b)) {
        if (user !== undefined) wrong.push(user);
        continue;
      }
      pairs.set(a, b);
      newOf.set(b, a);
      const before = old.nodes.get(a);
      const after = current.nodes.get(b);
      if (before === undefined || after === undefined || before.local !== after.local || plainText(before.text) !== plainText(after.text) || before.links.size !== after.links.size) {
        wrong.push(a);
        continue;
      }
      for (const [name, target] of before.links) {
        const other = after.links.get(name);
        const declared = old.nodes.has(target);
        if (other === undefined || declared !== current.nodes.has(other) || (!declared && target !== other)) {
          wrong.push(a);
          break;
        }
        if (!declared) continue;
        users.set(target, [...(users.get(target) ?? []), a]);
        pending.push({ a: target, b: other, user: a });
      }
    }
  }
  const seen = new Set<string>();
  for (let key = wrong.pop(); key !== undefined; key = wrong.pop()) {
    if (seen.has(key)) continue;
    seen.add(key);
    pairs.delete(key);
    wrong.push(...(users.get(key) ?? []));
  }
  return pairs;
}

/** One import line of a file, as the text and, for a module of a different package, its specifier. */
interface ImportLine {
  readonly text: string;
  readonly module?: string;
}

/** One declaration in a file of the program. */
interface DeclarationFile {
  readonly node: ReportNode;
  /** The side of the report that holds the line of the declaration. */
  readonly side: "base" | "head";
  /** The first line of the declaration in the file. */
  readonly first: number;
  /** The first line after the declaration and its export. */
  readonly end: number;
}

/** The program of a fit, with the facts that find the declaration of each error. */
interface PlacedProgram extends FitProgram {
  readonly sources: ReadonlyMap<string, DeclarationFile>;
  /** The files that each file imports. */
  readonly imports: ReadonlyMap<string, readonly string[]>;
  /** The module of a different package on each line `file(line)`. */
  readonly moduleLines: ReadonlyMap<string, string>;
  /** The files of the old and the new declaration of each change. */
  readonly filesOf: ReadonlyMap<ApiChange, readonly string[]>;
}

/** This function gives the import of `name` from a module. The imported name can be `default`, `*` or `export=`. */
function importText(alias: string, module: string, name: string): string {
  const from = JSON.stringify(module);
  if (name === "*") return `import * as ${alias} from ${from};`;
  if (name === "default") return `import ${alias} from ${from};`;
  if (name === "export=") return `import ${alias} = require(${from});`;
  return `import { ${name} as ${alias} } from ${from};`;
}

/** A place in a report: the module and the name of an external target `unist#Node`. */
function externalOf(target: string): { readonly module: string; readonly name: string } {
  const at = target.lastIndexOf("#");
  return { module: target.slice(0, at), name: target.slice(at + 1) };
}

/** The members of a namespace in a program: a target, or a namespace in it. */
interface Members {
  target?: string;
  readonly inside: Map<string, Members>;
}

/** This function splits a name of a link in its root and its path: `import("./x.js").A.B` has an inline import as its root. */
function rootAndPath(name: string): { readonly root: string; readonly path: readonly string[] } {
  const end = name.startsWith("import(") ? afterGroup(name, "import".length) : name.indexOf(".");
  if (end < 0 || end >= name.length) return { root: name, path: [] };
  return { root: name.slice(0, end), path: name.slice(end + 1).split(".") };
}

/** The writer of the files of one program. */
class ProgramWriter {
  readonly files = new Map<string, string>();
  readonly sources = new Map<string, DeclarationFile>();
  readonly imports = new Map<string, string[]>();
  readonly moduleLines = new Map<string, string>();
  readonly #graphs: { readonly base: ReportGraph; readonly head: ReportGraph };
  readonly #same: SamePairs;
  readonly #oldOf: ReadonlyMap<string, string>;
  readonly #names = new Map<string, string>();
  #spaces = 0;

  constructor(base: ReportGraph, head: ReportGraph, same: SamePairs) {
    this.#graphs = { base, head };
    this.#same = same;
    this.#oldOf = new Map([...same].map(([a, b]) => [b, a]));
  }

  /** This method gives the file of the declaration `key` of a side, with no `.ts`. It writes the file and each file that the declaration uses. */
  fileOf(start: string, from: "base" | "head"): string {
    const nameOf = (key: string, side: "base" | "head"): { readonly id: string; readonly isNew: boolean; readonly key: string; readonly side: "base" | "head" } => {
      const shared = side === "base" ? (this.#same.has(key) ? key : undefined) : this.#oldOf.get(key);
      const id = shared === undefined ? `${side} ${key}` : `same ${shared}`;
      const known = this.#names.get(id);
      const name = known ?? `${shared !== undefined ? "same" : side === "base" ? "old" : "new"}${this.#names.size}`;
      if (known === undefined) this.#names.set(id, name);
      // A shared declaration has one text and the places of the head: a person reads the report of the head
      return { id: name, isNew: known === undefined, key: shared === undefined ? key : (this.#same.get(shared) ?? key), side: shared === undefined ? side : "head" };
    };
    const first = nameOf(start, from);
    const pending = first.isNew ? [first] : [];
    for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
      const { side, id } = next;
      const node = this.#graphs[side].nodes.get(next.key);
      if (node === undefined) continue;
      this.#write(id, side, node, (key) => {
        const used = nameOf(key, side);
        if (used.isNew) pending.push(used);
        return used.id;
      });
    }
    return first.id;
  }

  /** This method writes the file `id` of one declaration. */
  #write(id: string, side: "base" | "head", node: ReportNode, use: (key: string) => string): void {
    const graph = this.#graphs[side];
    const lines: ImportLine[] = [];
    const used = new Set<string>();
    const spaces = new Map<string, Members>();
    /** This function gives the import of one target as `alias`. */
    const importOf = (alias: string, target: string): ImportLine => {
      const source = graph.nodes.get(target);
      if (source === undefined) {
        const { module, name } = externalOf(target);
        return { text: importText(alias, module, name), module };
      }
      const file = use(target);
      used.add(file);
      return { text: `import { ${source.local} as ${alias} } from "./${file}.ts";` };
    };
    for (const [name, target] of node.links) {
      const { root, path } = rootAndPath(name);
      if (path.length === 0 && !root.startsWith("import(")) {
        lines.push(importOf(root, target));
        continue;
      }
      const space: Members = spaces.get(root) ?? { inside: new Map() };
      spaces.set(root, space);
      let members = space;
      for (const part of path) {
        const inner: Members = members.inside.get(part) ?? { inside: new Map() };
        members.inside.set(part, inner);
        members = inner;
      }
      members.target = target;
    }
    /** This function writes the file of a namespace: it exports each member. */
    const spaceOf = ({ inside }: Members): string => {
      const file = `space${this.#spaces++}`;
      const parts: string[] = [];
      for (const [name, member] of inside) {
        if (member.target !== undefined) {
          const line = importOf(`__${name}`, member.target);
          parts.push(line.text, `export { __${name} as ${name} };`);
          if (line.module !== undefined) this.moduleLines.set(`${file}.ts(${parts.length - 1})`, line.module);
        } else {
          const inner = spaceOf(member);
          used.add(inner);
          parts.push(`export * as ${name} from "./${inner}.ts";`);
        }
      }
      this.files.set(`${file}.ts`, `${parts.join("\n")}\n`);
      // The declaration that uses the namespace has each of these imports too
      this.imports.set(`${file}.ts`, []);
      return file;
    };
    let text = moduleText(node) ?? "";
    for (const [root, members] of spaces) {
      const file = spaceOf(members);
      used.add(file);
      if (root.startsWith("import(")) text = text.replaceAll(root, () => `import("./${file}.ts")`);
      else lines.push({ text: `import * as ${root} from "./${file}.ts";` });
    }
    // A relative path that the report does not explain gets a name that a stub can declare
    text = text.replace(/import\((["'])\.{1,2}\/([^"']*)\1/g, (found, _quote: string, path: string) => (/^(?:space\d+)\.ts$/.test(path) ? found : `import("unknown/${path}"`));
    for (const [index, { module }] of lines.entries()) if (module !== undefined) this.moduleLines.set(`${id}.ts(${index + 1})`, module);
    const first = lines.length + 1;
    const body = [...lines.map((line) => line.text), text, `export { ${node.local} };`].join("\n");
    this.files.set(`${id}.ts`, `${body}\n`);
    this.sources.set(`${id}.ts`, { node, side, first, end: body.split("\n").length + 1 });
    this.imports.set(`${id}.ts`, [...used].map((file) => `${file}.ts`));
  }
}

/** The members of the stub of a name, each with its own members. */
interface StubTree extends Map<string, StubTree> {}

/** This function adds the path `path` to a tree of stubs. */
function addPath(tree: StubTree, path: readonly string[]): void {
  let at = tree;
  for (const part of path) {
    let inner = at.get(part);
    if (inner === undefined) at.set(part, (inner = new Map()));
    at = inner;
  }
}

/** The type parameters of a stub: a type of a package can have some, and each has a default. */
const STUB_PARAMETERS = "<A0 = any, A1 = any, A2 = any, A3 = any, A4 = any, A5 = any, A6 = any, A7 = any>";

/** This function gives the lines of one stub: a type, a namespace of its members and, with `value`, a value. Each has the type `any`. */
function stubLines(name: string, tree: StubTree, start: string, value: boolean): string[] {
  const lines = [`${start}type ${name}${STUB_PARAMETERS} = any;`, ...(value ? [`${start}const ${name}: any;`] : [])];
  // The members are types only: a namespace with a value cannot have the name of a constant
  if (tree.size > 0) lines.push(`${start}namespace ${name} {`, ...[...tree].flatMap(([member, inner]) => stubLines(member, inner, "export ", false)), "}");
  return lines;
}

/** This function gives the text of the stubs, with each member that the declarations `nodes` use. */
function stubText(stubs: FitStubs, nodes: Iterable<ReportNode>): string {
  const names = new Map<string, StubTree>(stubs.names.map((name) => [name, new Map()]));
  const modules = new Map<string, StubTree>(stubs.modules.map((name) => [name, new Map()]));
  for (const node of nodes) {
    for (const { root, module, path } of nameUses(node.text)) {
      const target = module === undefined ? node.links.get(root) : `${module.replace(/^\.{1,2}\//, "unknown/")}#*`;
      if (target === undefined) {
        const tree = names.get(root);
        if (tree !== undefined) addPath(tree, path);
        continue;
      }
      const external = externalOf(target);
      const tree = modules.get(external.module);
      if (tree !== undefined) addPath(tree, external.name === "*" ? path : [external.name, ...path]);
    }
    for (const target of node.links.values()) {
      const external = externalOf(target);
      const tree = modules.get(external.module);
      if (tree !== undefined && external.name !== "*") addPath(tree, [external.name]);
    }
  }
  const lines = ["// The names that the checker does not find. Each has the type any."];
  for (const [name, tree] of names) lines.push(...stubLines(name, tree, "declare ", true));
  for (const [name, tree] of modules) {
    lines.push(`declare module ${JSON.stringify(name)} {`);
    for (const [member, inner] of tree) {
      if (member !== "default" && member !== "export=") lines.push(...stubLines(member, inner, "export ", true));
      else lines.push(...stubLines("__default", inner, "", true), member === "default" ? "export { __default as default };" : "export = __default;");
    }
    lines.push("export {};", "}");
  }
  return `${lines.join("\n")}\n`;
}

/** This function gives the verdict of a change that needs no type check, or undefined. */
function decide(change: ApiChange, before: ApiExport, after: ApiExport): FitResult | undefined {
  const what = change.subpath === "." ? change.name : `${change.name} of ${change.subpath}`;
  if (!before.isType && after.isType) return { change, verdict: "breaks", reason: `The export ${what} is now a type only: a use as a value does not compile.` };
  if (before.kind !== "declaration" || after.kind !== "declaration") {
    if (before.key === after.key && before.text === after.text) return { change, verdict: "fits", reason: "" };
    return { change, verdict: "unchecked", reason: `The gate checks only declarations of the report. The export ${what} is a ${before.kind} before and a ${after.kind} after the change.` };
  }
  return undefined;
}

/**
 * This function gives the program that checks each change `changed`. Each declaration that a change uses has a
 * file: `old<number>.ts` for the base and `new<number>.ts` for the head. A declaration that is the same in the two
 * reports has the file `same<number>.ts`. For each change, the file of the old declaration has a
 * function that assigns the new export to the old type. Thus each use of the old value still compiles. An interface or a type alias is also an
 * input, so a second function assigns the old type to the new type. A class has a value and an instance type: the
 * gate checks the two in the direction from new to old.
 */
export function fitProgram(base: string, head: string, changes: readonly ApiChange[], stubs: FitStubs = NO_STUBS): FitProgram {
  const { files, checks, decided } = placedProgram(reportGraph(base, head), reportGraph(head, base), changes, stubs);
  return { files, checks, decided };
}

/** This function gives the program of `fitProgram` for the graphs of the two reports, with the places of its declarations. */
function placedProgram(base: ReportGraph, head: ReportGraph, changes: readonly ApiChange[], stubs: FitStubs): PlacedProgram {
  const same = samePairs(base, head, changes);
  const writer = new ProgramWriter(base, head, same);
  const decided: FitResult[] = [];
  const checked = new Map<string, { readonly old: string; readonly current: string; readonly before: ReportNode; readonly after: ReportNode; readonly changes: ApiChange[] }>();
  const filesOf = new Map<ApiChange, readonly string[]>();
  for (const change of changes) {
    if (change.change !== "changed" || change.before === undefined || change.after === undefined) continue;
    const known = decide(change, change.before, change.after);
    if (known !== undefined) {
      decided.push(known);
      continue;
    }
    const pairs = pairsOf(base, head, same, change.before.key, change.after.key);
    if (!Array.isArray(pairs)) {
      decided.push({ change, ...pairs });
      continue;
    }
    if (pairs.length === 0) decided.push({ change, verdict: "fits", reason: "" });
    for (const { before, after } of pairs) {
      const id = `${before.key} ${after.key}`;
      const pair = checked.get(id) ?? { old: writer.fileOf(before.key, "base"), current: writer.fileOf(after.key, "head"), before, after, changes: [] };
      checked.set(id, pair);
      pair.changes.push(change);
      filesOf.set(change, [...(filesOf.get(change) ?? []), `${pair.old}.ts`, `${pair.current}.ts`]);
    }
  }
  const checks: FitCheck[] = [];
  for (const { old, current, before, after, changes: own } of checked.values()) {
    const file = `${old}.ts`;
    const text = writer.files.get(file) ?? "";
    const lines = checkText(before, after, current);
    const first = text.split("\n").length;
    // The first line is the import of the new declaration
    for (let index = 1; index < lines.length; index++) checks.push({ file, line: first + index, changes: own });
    writer.files.set(file, `${text}${lines.join("\n")}\n`);
  }
  const files = { ...Object.fromEntries(writer.files), [STUBS_FILE]: stubText(stubs, [...writer.sources.values()].map(({ node }) => node)), "package.json": '{ "type": "module" }\n' };
  return { files, checks, decided, sources: writer.sources, imports: writer.imports, moduleLines: writer.moduleLines, filesOf };
}

/** An old declaration and the new declaration that it goes with. */
interface NodePair {
  readonly before: ReportNode;
  readonly after: ReportNode;
}

/**
 * This function gives the pairs of declarations that decide the change from the key `first` to the key `second`. A
 * bundler writes the namespace of `export * as ns` as a list of names, and each name of it is a pair. The result is a
 * verdict when the gate knows it with no check, or when it cannot check a declaration.
 */
function pairsOf(base: ReportGraph, head: ReportGraph, same: SamePairs, first: string, second: string): NodePair[] | Pick<FitResult, "verdict" | "reason"> {
  const pairs: NodePair[] = [];
  const seen = new Set<string>();
  const pending: [string, string][] = [[first, second]];
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    const [a, b] = next;
    if (seen.has(`${a} ${b}`)) continue;
    seen.add(`${a} ${b}`);
    const before = base.nodes.get(a);
    const after = head.nodes.get(b);
    const isSame = before !== undefined && same.get(a) === b;
    /** The verdict of a declaration that the gate cannot check: it fits only when it is the same. */
    let reason: string | undefined;
    if (before === undefined || after === undefined) {
      reason = `The report has no declaration of ${before === undefined ? a : b}.`;
    } else {
      const nameless = [before, after].find((node) => moduleText(node) === undefined);
      const { value, type, other } = checkedKinds(before.text);
      if (nameless !== undefined) reason = `The declaration ${nameless.key} has no name: an ambient declaration or a default export with no name.`;
      else if (other !== undefined || (!value && !type)) reason = `The gate does not check a declaration of the kind ${other ?? "unknown"}: ${before.key}.`;
      else pairs.push({ before, after });
    }
    if (reason === undefined || isSame) continue;
    const [old, current] = [before, after].map((node) => (node === undefined ? undefined : namespaceNames(node)));
    if (old === undefined || current === undefined) return { verdict: "unchecked", reason };
    for (const [name, target] of old) {
      const other = current.get(name);
      if (other === undefined) return { verdict: "breaks", reason: `The namespace ${b} has no ${name}.` };
      pending.push([target, other]);
    }
  }
  return pairs;
}

/** This function gives the target of each name in a namespace that has only a list of names: `declare namespace ns { export { a, b as c }; }`. A different declaration, or a name with no target in the report, gives undefined. */
function namespaceNames({ text, links }: ReportNode): Map<string, string> | undefined {
  const list = /^(?:export )?(?:declare )?namespace [^\s{]+ \{\s*export \{([^{}]*)\};?\s*\}$/.exec(text.trim())?.[1];
  if (list === undefined) return undefined;
  const names = new Map<string, string>();
  for (const part of list.split(",").map((item) => item.trim().replace(/^type\s+/, "")).filter((item) => item !== "")) {
    const [local = "", name = local] = part.split(/\s+as\s+/);
    const target = links.get(local);
    if (target === undefined) return undefined;
    names.set(name, target);
  }
  return names;
}

/** This function tells what the gate checks in a declaration: its value, its type, or a kind that it does not check. */
function checkedKinds(text: string): { readonly value: boolean; readonly type: boolean; readonly other: string | undefined } {
  const kinds = declarationKinds(text);
  const value = kinds.some((kind) => kind === "function" || kind === "variable" || kind === "class");
  const type = kinds.some((kind) => kind === "interface" || kind === "type" || kind === "class");
  return { value, type, other: kinds.find((kind) => kind === "enum" || kind === "alias" || kind === "other" || (kind === "namespace" && !value)) };
}

/** This function gives the lines of the checks of one pair of declarations. The lines go to the file of the old declaration, where the names of its type parameters have their meaning. */
function checkText(before: ReportNode, after: ReportNode, current: string): string[] {
  const { value, type } = checkedKinds(before.text);
  // The module of the new declaration has its own name, so that no name of the old declaration hides it
  const lines = [`import type * as __New from "./${current}.ts";`];
  if (value) lines.push(`function __fitV(__n: typeof __New.${after.local}): typeof ${before.local} { return __n; }`);
  if (type) {
    const { list, names } = typeParametersOf(before.text, before.local);
    const generic = list === "" ? "" : `<${list}>`;
    const args = names.length === 0 ? "" : `<${names.join(", ")}>`;
    lines.push(`function __fitO${generic}(__n: __New.${after.local}${args}): ${before.local}${args} { return __n; }`);
    if (!declarationKinds(before.text).includes("class")) lines.push(`function __fitI${generic}(__o: ${before.local}${args}): __New.${after.local}${args} { return __o; }`);
  }
  return lines;
}

/** This function gives the line of the first text line of each declaration of a report, by its key. The private declarations are in it. */
function reportLinesOf(report: string): Map<string, number> {
  const lines = new Map<string, number>();
  for (const [index, line] of report.split("\n").entries()) if (line.startsWith("### ")) lines.set(line.slice(4).trimEnd(), index + 2);
  return lines;
}

/** This function gives the stubs that the errors `diagnostics` ask for, added to `stubs`. */
function moreStubs(stubs: FitStubs, diagnostics: readonly TypeDiagnostic[], program: PlacedProgram): FitStubs {
  const names = new Set(stubs.names);
  const modules = new Set(stubs.modules);
  for (const { file, line, text } of diagnostics) {
    const name = /^Cannot find (?:name|namespace) '([^']+)'/.exec(text)?.[1];
    if (name !== undefined && IDENTIFIER.test(name)) names.add(name);
    // The line of an import has only one fault: the checker does not find the module, or the module does not have the name
    const module = program.moduleLines.get(`${file}(${line})`) ?? /^(?:Cannot find module|Could not find a declaration file for module) '([^']+)'/.exec(text)?.[1];
    if (module !== undefined) modules.add(module);
  }
  return { names: [...names].sort(byCode), modules: [...modules].sort(byCode) };
}

/** The most type checks of one fit: each check after the first one can add stubs. */
const MAX_ROUNDS = 6;

/**
 * This function gives the fit of each change `changed` between the reports `base` and `head`. It starts
 * `typecheck` on the program of `fitProgram`. A name that the checker does not find gets a stub of the type
 * `any`, and the check starts again.
 *
 * An error in the declarations has one of three roles (`findingRole`). A note changes no type, so it goes to
 * the field `notes` and the comparison continues. An error that can make a type unknown gives `unchecked` to
 * each change that uses its declaration, directly or through a different declaration. A syntax error or a
 * limit of the checker gives `unchecked` to each change of the check.
 */
export function fitChanges(base: string, head: string, typecheck: Typecheck, changes: readonly ApiChange[] = classifyReports(base, head)): FitResult[] {
  const graphs = [reportGraph(base, head), reportGraph(head, base)] as const;
  let stubs = NO_STUBS;
  let program = placedProgram(...graphs, changes, stubs);
  if (program.checks.length === 0) return [...program.decided];
  let diagnostics: readonly TypeDiagnostic[] = [];
  const checkAt = new Map(program.checks.map((check) => [`${check.file}(${check.line})`, check]));
  const inDeclarations = (item: TypeDiagnostic): boolean => !checkAt.has(`${item.file}(${item.line})`);
  for (let round = 0; round < MAX_ROUNDS; round++) {
    diagnostics = typecheck(program.files);
    const next = moreStubs(stubs, diagnostics.filter(inDeclarations), program);
    if (next.names.length + next.modules.length === stubs.names.length + stubs.modules.length) break;
    stubs = next;
    program = placedProgram(...graphs, changes, stubs);
  }
  const errors = new Map<ApiChange, string>();
  for (const item of diagnostics) {
    for (const change of checkAt.get(`${item.file}(${item.line})`)?.changes ?? []) if (!errors.has(change)) errors.set(change, `TS${item.code}: ${item.text}`);
  }
  const findings = diagnostics.filter(inDeclarations);
  const reportLines = { base: reportLinesOf(base), head: reportLinesOf(head) };
  /** This function gives the text of an error with its place: the file of the check, and the line and the key of the report. */
  const placedText = (item: TypeDiagnostic): string => {
    const where = `${item.file}(${item.line}): TS${item.code}: ${item.text}`;
    const source = program.sources.get(item.file);
    if (source === undefined) return where;
    const first = reportLines[source.side].get(source.node.key);
    const line = first === undefined ? "" : `line ${first + (item.line < source.first || item.line >= source.end - 1 ? 0 : item.line - source.first)} of `;
    return `${where} The place is ${line}the report at the ${source.side}, in ${source.node.key}.`;
  };
  const nodes = new Map([...program.imports].map(([id, dependencies]) => [id, { id, dependencies: [...dependencies] }]));
  const reached = new Map<string, ReadonlySet<string>>();
  /** This function gives the files that a file imports, directly or through a different file, and the file. */
  const reach = (file: string): ReadonlySet<string> => {
    const known = reached.get(file);
    if (known !== undefined) return known;
    const all = getAncestors(nodes, file).add(file);
    reached.set(file, all);
    return all;
  };
  /** The names and the modules with a stub, by the file that uses them. A report of the form 1 does not tell the module of a name. So each foreign name there has a stub, and no note tells it. */
  const stubbed = new Map<string, Set<string>>();
  const addStub = (file: string, text: string): void => void stubbed.set(file, (stubbed.get(file) ?? new Set<string>()).add(text));
  for (const [place, module] of program.moduleLines) if (stubs.modules.includes(module)) addStub(place.slice(0, place.indexOf("(")), `the module ${module} or a name of it`);
  if (stubs.names.length > 0 && graphs.some(({ form }) => form > 1)) {
    for (const [file, { node }] of program.sources) for (const { root } of nameUses(node.text)) if (!node.links.has(root) && stubs.names.includes(root)) addStub(file, `the global name ${root}`);
  }
  /** This function gives the names and the modules with a stub that the files use, directly or through a different file. */
  const missingOf = (files: readonly string[]): Set<string> => new Set(stubbed.size === 0 ? [] : files.flatMap((file) => [...reach(file)].flatMap((own) => [...(stubbed.get(own) ?? [])])));
  const results = [...program.filesOf].map(([change, files]): FitResult => {
    /** This function is true when the change uses the declaration of an error. An error in no declaration is an error of each change. */
    const uses = ({ file }: TypeDiagnostic): boolean => !program.imports.has(file) || files.some((own) => reach(own).has(file));
    const notes = findings.filter((item) => findingRole(item.code) === "note" && uses(item)).map((item) => `${placedText(item)} ${NOTE_CODES[item.code] ?? ""}`);
    for (const name of missingOf(files)) notes.push(`The checker does not find ${name}, so its type is any: the gate does not see a change of it.`);
    const noted = notes.length === 0 ? {} : { notes };
    const fault = findings.find((item) => {
      const role = findingRole(item.code);
      return role === "whole" || (role === "unknown" && uses(item));
    });
    if (fault !== undefined) return { change, verdict: "unchecked", reason: `The declarations do not compile in the check: ${placedText(fault)}`, ...noted };
    const error = errors.get(change);
    return error === undefined ? { change, verdict: "fits", reason: "", ...noted } : { change, verdict: "breaks", reason: error, ...noted };
  });
  return [...program.decided, ...results];
}

/**
 * This function compares a report with itself: the fit of each export with its own declaration. Each result is a
 * fit. A different result is a fault of the report or of the gate, and not a change of the API. The function finds a
 * name that the checker cannot read. It does not find a name with a wrong target that also compiles.
 */
export function fitSelf(report: string, typecheck: Typecheck): FitResult[] {
  const { entries, declarations } = apiModel(report, "");
  const changes = entries.flatMap(({ subpath, names }) =>
    names.map(({ name, key, isType, kind }): ApiChange => {
      const value: ApiExport = { key, isType, kind, text: declarations[key]?.text ?? "" };
      return { change: "changed", subpath, name, before: value, after: value };
    }),
  );
  return fitChanges(report, report, typecheck, changes);
}
