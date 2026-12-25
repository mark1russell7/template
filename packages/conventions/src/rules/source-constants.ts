/**
 * The read of the texts that a package gives to a call or to an attribute. The rules that compare the code with a
 * table of the README use it. The read parses each source file of the package. It follows a constant of the same file, a
 * constant of another file of the package, and a field of a constant object (`METRICS.rounds`).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { markdownTables } from "@mark1russell7/site-pages";
import type { AnyNode, Program } from "acorn";
import { inFolder, matchesAny, type Break, type Options, type PackageInfo, type RuleContext } from "../rule.ts";
import { nameOf, nodesOf, programOf } from "../syntax-tree.ts";
import { packageKey } from "./known-packages.ts";
import { NOT_SOURCE } from "./no-console.ts";

/** The files of JavaScript and TypeScript. */
const CODE = /\.(?:[cm]?[jt]s|[jt]sx)$/;

/** The most steps from a name to its text. A longer chain of constants has no text. */
const MAX_STEPS = 8;

/** The most texts of one expression: a chain of many conditions gives more texts than a table has rows. */
const MAX_TEXTS = 100;

/** One source file of a package. A file that the parser does not read (JSX, an `enum`) has no program. The first read of `program` parses the file. */
export interface PackageSource {
  readonly file: string;
  readonly text: string;
  readonly program: Program | undefined;
}

/** An import of a name: the specifier of the module and the exported name. */
export interface ImportedName {
  readonly from: string;
  readonly name: string;
}

/** The texts of an expression. `whole` is false when a part of the expression has a text that the read does not find. */
export interface Texts {
  readonly texts: readonly string[];
  readonly whole: boolean;
}

/** An expression and the file that holds it. */
interface Place {
  readonly node: AnyNode;
  readonly file: string;
}

/** This function gives the source files of a package, by name. It leaves out tests, scripts, fixtures and the packages inside its folder. */
export function sourcesOf(context: RuleContext, info: PackageInfo, all: readonly PackageInfo[], files: readonly string[]): readonly PackageSource[] {
  const prefix = info.folder === "" ? "" : `${info.folder}/`;
  const nested = all.filter((other) => other.folder !== info.folder && other.folder.startsWith(prefix)).map((other) => `${other.folder}/`);
  const own = files.filter((path) => path.startsWith(prefix) && CODE.test(path) && !matchesAny(path.slice(prefix.length), NOT_SOURCE) && !nested.some((folder) => path.startsWith(folder)));
  return own.sort().flatMap((file) => {
    const text = fileText(context.root, file);
    return text === undefined ? [] : [new SourceFile(file, text)];
  });
}

/** This function gives the text of a file, or undefined when the work tree does not have it. */
export function fileText(root: string, file: string): string | undefined {
  try {
    return readFileSync(join(root, file), "utf8");
  } catch {
    return undefined;
  }
}

/** A source file that parses its text one time, at the first read of its program. */
class SourceFile implements PackageSource {
  readonly file: string;
  readonly text: string;
  #parsed: { readonly program: Program | undefined } | undefined;

  constructor(file: string, text: string) {
    this.file = file;
    this.text = text;
  }

  get program(): Program | undefined {
    this.#parsed ??= { program: this.#parse() };
    return this.#parsed.program;
  }

  #parse(): Program | undefined {
    try {
      return programOf(this.text, this.file);
    } catch {
      return undefined;
    }
  }
}

/** The constants and the imports of the source files of one package. */
export class SourceConstants {
  readonly #constants = new Map<string, Map<string, AnyNode>>();
  readonly #imports = new Map<string, Map<string, ImportedName>>();
  /** The places of each constant of the package, by its name. A name with two places has no value in a third file. */
  readonly #byName = new Map<string, Place[]>();

  constructor(sources: readonly PackageSource[]) {
    for (const { file, program } of sources) if (program !== undefined) this.#read(file, program);
  }

  /** This function reads the constants of the top level of a file, and its imports. */
  #read(file: string, program: Program): void {
    const constants = new Map<string, AnyNode>();
    const imports = new Map<string, ImportedName>();
    for (const statement of program.body) {
      if (statement.type === "ImportDeclaration") {
        for (const item of statement.specifiers) {
          if (item.type === "ImportSpecifier") imports.set(item.local.name, { from: String(statement.source.value), name: nameOf(item.imported) ?? "" });
        }
        continue;
      }
      const declaration = statement.type === "ExportNamedDeclaration" ? statement.declaration : statement;
      if (declaration?.type !== "VariableDeclaration" || declaration.kind !== "const") continue;
      for (const { id, init } of declaration.declarations) {
        if (id.type !== "Identifier" || !init) continue;
        constants.set(id.name, init);
        this.#byName.set(id.name, [...(this.#byName.get(id.name) ?? []), { node: init, file }]);
      }
    }
    this.#constants.set(file, constants);
    this.#imports.set(file, imports);
  }

  /** This function gives the import that a name of a file comes from, or undefined for a name of the file itself. */
  importOf(name: string, file: string): ImportedName | undefined {
    return this.#imports.get(file)?.get(name);
  }

  /** This function gives the expression that a name or a field of a constant stands for, or undefined when the package does not have it. */
  #valueOf({ node, file }: Place, steps: number): Place | undefined {
    if (steps <= 0) return undefined;
    if (node.type === "CallExpression") {
      // Object.freeze(value) gives its value.
      const { callee } = node;
      const frozen = callee.type === "MemberExpression" && nameOf(callee.object) === "Object" && nameOf(callee.property) === "freeze" ? node.arguments[0] : undefined;
      return frozen === undefined ? { node, file } : this.#valueOf({ node: frozen, file }, steps - 1);
    }
    if (node.type === "Identifier") {
      const own = this.#constants.get(file)?.get(node.name);
      if (own !== undefined) return this.#valueOf({ node: own, file }, steps - 1);
      const imported = this.importOf(node.name, file);
      if (imported === undefined || !imported.from.startsWith(".")) return undefined;
      const places = this.#byName.get(imported.name) ?? [];
      const [only] = places;
      return only === undefined || places.length > 1 ? undefined : this.#valueOf(only, steps - 1);
    }
    if (node.type === "MemberExpression") {
      const key = node.computed && node.property.type !== "Literal" ? undefined : nameOf(node.property);
      const object = this.#valueOf({ node: node.object, file }, steps - 1);
      if (key === undefined || object?.node.type !== "ObjectExpression") return undefined;
      const field = object.node.properties.findLast((item) => item.type === "Property" && !item.computed && nameOf(item.key) === key);
      return field?.type === "Property" ? this.#valueOf({ node: field.value, file: object.file }, steps - 1) : undefined;
    }
    return { node, file };
  }

  /** This function gives the texts that an expression of a file can have. Each side of a condition gives its texts. */
  textsOf(node: AnyNode, file: string, steps: number = MAX_STEPS): Texts {
    const none: Texts = { texts: [], whole: false };
    const place = this.#valueOf({ node, file }, steps);
    if (place === undefined) return none;
    const value = place.node;
    if (value.type === "Literal") return typeof value.value === "string" ? { texts: [value.value], whole: true } : none;
    if (value.type === "ConditionalExpression") return this.#both(value.consequent, value.alternate, place.file, steps);
    if (value.type === "LogicalExpression") return this.#both(value.left, value.right, place.file, steps);
    if (value.type !== "TemplateLiteral") return none;
    let text = "";
    for (const [index, quasi] of value.quasis.entries()) {
      text += quasi.value.cooked ?? "";
      const part = value.expressions[index];
      if (part === undefined) continue;
      const inner = steps <= 1 ? none : this.textsOf(part, place.file, steps - 1);
      if (!inner.whole || inner.texts.length !== 1) return none;
      text += inner.texts[0] ?? "";
    }
    return { texts: [text], whole: true };
  }

  /** This function gives the texts of the two sides of a condition. */
  #both(left: AnyNode, right: AnyNode, file: string, steps: number): Texts {
    if (steps <= 1) return { texts: [], whole: false };
    const [one, two] = [this.textsOf(left, file, steps - 1), this.textsOf(right, file, steps - 1)];
    const texts = [...new Set([...one.texts, ...two.texts])];
    return { texts: texts.slice(0, MAX_TEXTS), whole: one.whole && two.whole && texts.length <= MAX_TEXTS };
  }

  /** This function gives the text of the key of a property, also of a key in brackets (`[ERROR_TYPE]: value`), or undefined. */
  keyOf(property: AnyNode, file: string): string | undefined {
    if (property.type !== "Property") return undefined;
    if (!property.computed) return nameOf(property.key);
    const { texts, whole } = this.textsOf(property.key, file);
    return whole && texts.length === 1 ? texts[0] : undefined;
  }
}

/** This function gives each text that the source files write: a string, a key in quotes, or a template with no expression. */
export function writtenTexts(sources: readonly PackageSource[]): ReadonlySet<string> {
  const texts = new Set<string>();
  for (const { program } of sources) {
    if (program === undefined) continue;
    for (const node of nodesOf(program)) {
      // The walk leaves out the plain keys of an object, so the read takes them from the property.
      const literal = node.type === "Property" ? node.key : node;
      if (literal.type === "Literal" && typeof literal.value === "string") texts.add(literal.value);
      else if (node.type === "TemplateLiteral" && node.expressions.length === 0) texts.add(node.quasis[0]?.value.cooked ?? "");
    }
  }
  return texts;
}

/** One row of a table of a README: its line, and the plain text of each cell by the name of its column. */
export interface TableRow {
  readonly line: number;
  readonly cells: ReadonlyMap<string, string>;
}

/** The tables of the README of a package that have the columns of a rule. */
export interface ReadmeRows {
  readonly file: string;
  /** True when the README has one or more tables with the columns. */
  readonly found: boolean;
  readonly rows: readonly TableRow[];
}

/** This function gives the text of a cell with no marks of code. */
const cellText = (cell: string): string => cell.replaceAll("`", "").trim();

/**
 * This function gives the rows of the tables of a README. A table must have all the `columns`. A column is a list of
 * names, in lowercase. The first name is the key of the cell in each row.
 */
export function readmeRows(context: RuleContext, info: PackageInfo, columns: readonly (readonly [string, ...string[]])[], more: readonly string[] = []): ReadmeRows {
  const file = inFolder(info.folder, "README.md");
  const rows: TableRow[] = [];
  let found = false;
  for (const table of markdownTables(fileText(context.root, file) ?? "")) {
    const places = columns.map((names) => [names[0], table.header.findIndex((name) => names.includes(name))] as const);
    if (places.some(([, index]) => index < 0)) continue;
    found = true;
    const all = [...places, ...more.map((name) => [name, table.header.indexOf(name)] as const).filter(([, index]) => index >= 0)];
    for (const row of table.rows) rows.push({ line: row.line, cells: new Map(all.map(([name, index]) => [name, cellText(row.cells[index] ?? "")])) });
  }
  return { file, found, rows };
}

/** This function gives a break of `package.json` for each name of the option `packages` that no package has. */
export function unknownPackages(ruleId: string, options: Options, all: readonly PackageInfo[]): readonly Break[] {
  const names = new Set(all.map(packageKey));
  return (options["packages"] as readonly string[])
    .filter((name) => !names.has(name))
    .map((name) => ({ file: "package.json", line: 1, message: `${ruleId}.packages names ${name}, but the repository has no such package. Correct the name, or remove it.` }));
}
