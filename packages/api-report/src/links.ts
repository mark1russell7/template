/**
 * The links of a report: the target of each name in the text of a declaration.
 *
 * A name has its meaning from the module that declares it. The text of a report is one page, so two entries can
 * use one name for two types, and a type of a different package has only its name. The form 2 of a report has two
 * more sections, before the section of the declarations:
 *
 * ```text
 * ## Names: form 2
 *
 * Node: unist#Node
 * Lens in ./lens#LensStage: ./lens#Lens
 *
 * ## Private declarations
 *
 * ### ~#Slots
 * interface Slots { ... }
 * ```
 *
 * A line gives the target of a name: a key of the report, a module with a name (`unist#Node`) or `global`. A
 * line with `in` is for one declaration. A name with no line has its usual target: the one declaration of the
 * report with that name, or else a global name. So the section has only the names that the text does not tell.
 *
 * A reader of the form 1 ignores the two sections. This module reads the two forms.
 */
import { byCode } from "./entries.ts";
import { apiModel } from "./model.ts";
import { declaredNames, innerTypeParameters, nameUses, typeParametersOf, type NameUse } from "./names.ts";

/** The form of the reports that this version writes. A report with no section of the names has the form 1. */
export const REPORT_FORM = 2;

/** The heading of the section of the names, without the number of the form. */
const NAMES_HEADING = "## Names: form ";

/** The heading of the section of the private declarations. */
const PRIVATE_HEADING = "## Private declarations";

/** The target of a name that no module declares. */
export const GLOBAL = "global";

/** This function gives the form of a report: 1, or the number in the heading of its names. */
export function reportForm(report: string): number {
  const at = report.indexOf(`\n${NAMES_HEADING}`);
  return at < 0 ? 1 : Number.parseInt(report.slice(at + 1 + NAMES_HEADING.length), 10);
}

/** This function gives the name of the declaration of a key: the part after the last `#`. */
export const localOf = (key: string): string => key.slice(key.lastIndexOf("#") + 1);

/** This function is true for the key of a private declaration: `~#Slots`, or `~2#Slots` for the second one with that name. */
export const isPrivateKey = (key: string): boolean => /^~\d*#/.test(key);

/** This function gives the entry of a key, for example `./svg` of `./svg:ns.render#render`. */
const labelOf = (key: string): string => /^([^#:]*)/.exec(key)?.[1] ?? "";

/** This function gives the number of characters that two labels have in common at their start. Two equal labels have the most. */
function commonStart(a: string, b: string): number {
  if (a === b) return Number.POSITIVE_INFINITY;
  let index = 0;
  while (index < a.length && a.charAt(index) === b.charAt(index)) index++;
  return index;
}

/** A declaration of a report, with the target of each name that it uses. */
export interface ReportNode {
  readonly key: string;
  /** The name of the declaration in its module. */
  readonly local: string;
  readonly text: string;
  /** The target of each name in the text: a key of the graph, or a module and a name. A global name has no item. A member of a namespace has its path: `ns.Part`. */
  readonly links: ReadonlyMap<string, string>;
}

/** The declarations of a report, exported and private, by their key. */
export interface ReportGraph {
  readonly form: number;
  readonly nodes: ReadonlyMap<string, ReportNode>;
  /** The target of a name in each declaration, from the section of the names. */
  readonly lines: ReadonlyMap<string, string>;
}

/** This function gives the name of a use, as a line of the section of the names has it. The path has the first `count` identifiers. */
const nameOf = (use: NameUse, count: number): string => [use.root, ...use.path.slice(0, count)].join(".");

/** The names of one text that can have a target outside the text. */
export interface OuterUses {
  readonly uses: readonly NameUse[];
  /** The names of type parameters of a part of the text. Such a name has a target only when a line gives it. */
  readonly inner: ReadonlySet<string>;
}

/** This function gives the uses of the text of the declaration `local`. It leaves out the names that the declaration declares, and its type parameters. */
export function outerUses(text: string, local: string): OuterUses {
  const own = declaredNames(text, local);
  for (const name of typeParametersOf(text, local).names) own.add(name);
  return { uses: nameUses(text).filter((use) => !own.has(use.root)), inner: innerTypeParameters(text) };
}

/** The lines of the section of the names: the target of a name in each declaration, and in one declaration. */
interface NameLines {
  readonly all: ReadonlyMap<string, string>;
  /** The target of a name in one declaration, by the key of the declaration and then the name. */
  readonly inKey: ReadonlyMap<string, ReadonlyMap<string, string>>;
}

/** The declarations with one name: the usual target of the name is the only one of them. */
function usualTargets(keys: Iterable<string>): ReadonlyMap<string, readonly string[]> {
  const locals = new Map<string, string[]>();
  for (const key of keys) {
    const local = localOf(key);
    const known = locals.get(local);
    if (known === undefined) locals.set(local, [key]);
    else known.push(key);
  }
  return locals;
}

/** The target of one name in one declaration, as the writer of a report finds it. */
export interface FoundLink {
  /** The key of the declaration that uses the name. */
  readonly key: string;
  readonly name: string;
  /** A key, a module and a name, or `GLOBAL`. */
  readonly target: string;
  /** True when the name is also a type parameter of a part of the text. */
  readonly inner: boolean;
}

/**
 * This function gives the two sections of the form 2. `keys` has each key of the report, `links` has the target
 * of each name in each declaration, and `texts` has the private declarations. A name gets a line only when its
 * usual target is not its target.
 */
export function linkSections(keys: readonly string[], links: readonly FoundLink[], texts: ReadonlyMap<string, string>): string[] {
  const usual = usualTargets(keys);
  const byName = new Map<string, FoundLink[]>();
  for (const link of links) {
    const known = byName.get(link.name);
    if (known === undefined) byName.set(link.name, [link]);
    else known.push(link);
  }
  const rows: { readonly name: string; readonly key: string; readonly target: string }[] = [];
  for (const [name, all] of byName) {
    const found = usual.get(name) ?? [];
    const target = found.length === 0 ? GLOBAL : found.length === 1 ? found[0] : undefined;
    for (const link of all) if (link.inner && link.target !== GLOBAL) rows.push({ name, key: link.key, target: link.target });
    const outer = all.filter((link) => !link.inner);
    const [first] = outer;
    if (first === undefined) continue;
    if (outer.every((link) => link.target === first.target)) {
      if (first.target !== target) rows.push({ name, key: "", target: first.target });
      continue;
    }
    for (const link of outer) if (link.target !== target) rows.push({ name, key: link.key, target: link.target });
  }
  rows.sort((a, b) => byCode(a.name, b.name) || byCode(a.key, b.key));
  const lines = ["", `${NAMES_HEADING}${REPORT_FORM}`];
  if (rows.length > 0) lines.push("", ...rows.map(({ name, key, target }) => `${name}${key === "" ? "" : ` in ${key}`}: ${target}`));
  if (texts.size > 0) {
    lines.push("", PRIVATE_HEADING);
    for (const key of [...texts.keys()].sort(byCode)) lines.push("", `### ${key}`, texts.get(key) ?? "");
  }
  return lines;
}

/** This function gives the lines and the private declarations of the sections of a report. A report of the form 1 has none. */
function readSections(report: string): { readonly names: NameLines; readonly texts: ReadonlyMap<string, string> } {
  const all = new Map<string, string>();
  const inKey = new Map<string, Map<string, string>>();
  const texts = new Map<string, string>();
  let section: "names" | "private" | undefined;
  let key: string | undefined;
  let body: string[] = [];
  const close = (): void => {
    if (key !== undefined) texts.set(key, body.join("\n").trimEnd());
    key = undefined;
    body = [];
  };
  for (const line of report.split("\n")) {
    if (line.startsWith("## ")) {
      close();
      if (line === "## Declarations") break;
      section = line.startsWith(NAMES_HEADING) ? "names" : line === PRIVATE_HEADING ? "private" : undefined;
    } else if (section === "names") {
      const match = /^(.+?)(?: in (\S.*))?: (\S+)$/.exec(line);
      if (match === null) continue;
      const [, name = "", owner, target = ""] = match;
      if (owner === undefined) all.set(name, target);
      else inKey.set(owner, (inKey.get(owner) ?? new Map<string, string>()).set(name, target));
    } else if (section === "private") {
      if (line.startsWith("### ")) {
        close();
        key = line.slice(4);
      } else body.push(line);
    }
  }
  return { names: { all, inKey }, texts };
}

/**
 * This function gives the declarations of a report with the targets of their names. A report of the form 1 has no
 * lines. There a name goes to the declaration with that name in the same entry, or else in the entry with the most similar name.
 *
 * `other` is the report on the other side of a comparison. When only one of the two has the form 2, the report of
 * the form 1 takes the lines and the private declarations of the other one: the change of the form is not a change
 * of the API.
 */
export function reportGraph(report: string, other?: string): ReportGraph {
  const text = report.replace(/\r\n/g, "\n");
  const form = reportForm(text);
  const lender = other === undefined || form > 1 || reportForm(other.replace(/\r\n/g, "\n")) === 1 ? undefined : reportGraph(other);
  const { names, texts } = readSections(text);
  const all = new Map(Object.entries(apiModel(text, "").declarations).map(([key, { text: body }]) => [key, body]));
  for (const [key, body] of texts) all.set(key, body);
  if (lender !== undefined) for (const { key, text: body } of lender.nodes.values()) if (isPrivateKey(key)) all.set(key, body);
  const usual = usualTargets([...all.keys()].sort(byCode));

  /** This function gives the target of a name with no line. */
  const guess = (key: string, name: string): string | undefined => {
    const found = usual.get(name) ?? [];
    if (found.length < 2 || form > 1) return found.length === 1 ? found[0] : undefined;
    let best = "";
    let length = -1;
    for (const item of found) {
      const common = commonStart(labelOf(item), labelOf(key));
      if (common > length) [best, length] = [item, common];
    }
    return best;
  };
  /** The target of a name in the declaration `key`, or undefined for a global name. */
  const targetOf = (key: string, name: string, inner: boolean): string | undefined => {
    const peer = lender?.nodes.get(key);
    const lent = peer?.links.get(name);
    if (lent !== undefined && (all.has(lent) || !lender?.nodes.has(lent))) return lent;
    // The same text has the same names: a name with no link there is a global name
    if (lent === undefined && peer !== undefined && peer.text === all.get(key)) return undefined;
    const line = names.inKey.get(key)?.get(name) ?? (inner ? undefined : (names.all.get(name) ?? lender?.lines.get(name) ?? guess(key, name)));
    return line === GLOBAL ? undefined : line;
  };
  /** The lines of the members of a namespace, by the name of the namespace. */
  const members = new Map<string, [string, string][]>();
  for (const line of names.all) {
    const root = /^(import\(.*\)|[^.]+)\./.exec(line[0])?.[1];
    if (root !== undefined) members.set(root, [...(members.get(root) ?? []), line]);
  }
  const nodes = new Map<string, ReportNode>();
  for (const [key, body] of all) {
    const local = localOf(key);
    const { uses, inner } = outerUses(body, local);
    const links = new Map<string, string>();
    for (const use of uses) {
      // The longest path with a line wins: `ns.Part` before `ns`
      for (let count = use.path.length; count >= 0; count--) {
        const target = targetOf(key, nameOf(use, count), inner.has(use.root));
        if (target === undefined) continue;
        links.set(nameOf(use, count), target);
        break;
      }
      // A namespace that the text uses as a whole has a line for each member
      if (use.path.length > 0) continue;
      for (const [name, target] of [...(members.get(use.root) ?? []), ...(names.inKey.get(key) ?? [])]) if (name.startsWith(`${use.root}.`)) links.set(name, target);
    }
    nodes.set(key, { key, local, text: body, links });
  }
  return { form, nodes, lines: names.all };
}
