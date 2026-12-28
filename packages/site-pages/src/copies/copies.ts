/**
 * The query of the copies. A docs site gets its shared parts from this package. This module finds the
 * style rules and the components that a site still has as a copy of a shared part. It gives the lines and the size of each one.
 *
 * A rule or a component is a copy for one of two reasons:
 *
 * - Its name has the role of a shared part: a `SiteHeader`, a `.docs-sidebar`, a `.visually-hidden`.
 * - Its declarations are those of a shared rule: three or more equal declarations, and three quarters or more of its own.
 *
 * The second reason finds a copy with a new name. Two equal declarations are not a copy: a muted color and a small font size
 * are in many rules.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { basename, dirname, join, relative, sep } from "node:path";
import { ROLES, type Role } from "./roles.ts";

/** The first and the last line of a part of a file. The number of the first line of a file is 1. */
export type Lines = readonly [first: number, last: number];

/** One style rule. */
export interface StyleRule {
  readonly selector: string;
  /** The at-rules around the rule, for example `@media (min-width: 48rem)`. A cascade layer does not count. */
  readonly context: string;
  /** The declarations in one form: one space, no fallback in `var()`, and only the name of a custom property. */
  readonly declarations: readonly string[];
  /** The size of the rule in its file, in bytes. */
  readonly bytes: number;
  /** The first and the last line of the rule in its file. */
  readonly lines: Lines;
}

/** One rule of a shared stylesheet with the name of its part. */
export interface SharedRule extends StyleRule {
  readonly part: string;
}

/** A style rule or a component of a site that is a copy of a shared part. */
export interface Copy {
  readonly kind: "rule" | "component";
  /** The reason: the name of the role, or equal declarations. */
  readonly by: "name" | "declarations";
  /** The file, from the folder of the site. */
  readonly file: string;
  /** The selector of the rule, or the name of the component. */
  readonly name: string;
  /** The shared part, for example `sidebar`, `tokens` or `base`. */
  readonly part: string;
  readonly bytes: number;
  /** The first and the last line in the file. */
  readonly lines: Lines;
}

/** The least number of equal declarations that make a copy. */
const LEAST_EQUAL = 3;
/** The least part of the declarations of a rule that are equal in a copy. */
const LEAST_SHARE = 0.75;
/** The least part of the tokens of a shared rule that a copy of the tokens sets. A site that sets fewer has its own colors. */
const LEAST_TOKENS = 0.5;

/** This function gives a declaration in one form. `var(--radius, 6px)` and `var(--radius)` are equal. */
function normalDeclaration(text: string): string {
  const flat = text.trim().replace(/\s+/g, " ").replace(/\s*:\s*/, ":");
  const custom = /^(--[\w-]+):/.exec(flat)?.[1];
  return custom ?? flat.replace(/var\((--[\w-]+),[^()]*(?:\([^()]*\)[^()]*)*\)/g, "var($1)");
}

/** This function gives the line of a position in a text. */
function lineAt(text: string, position: number): number {
  return text.slice(0, position).split("\n").length;
}

/** This function gives each rule of a stylesheet, also the rules in an at-rule. A nested rule is not part of its parent. */
export function styleRules(css: string): StyleRule[] {
  // Each comment gets spaces in its place, so the positions in the text do not change
  const text = css.replace(/\/\*[\s\S]*?\*\//g, (comment) => " ".repeat(comment.length));
  const rules: StyleRule[] = [];
  const open: { prelude: string; start: number; declarations: string[] }[] = [];
  let from = 0;
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (char !== "{" && char !== "}" && char !== ";") continue;
    const part = text.slice(from, index);
    const block = open.at(-1);
    if (char === "{") {
      open.push({ prelude: part.trim().replace(/\s+/g, " "), start: from + part.length - part.trimStart().length, declarations: [] });
    } else {
      if (part.trim() !== "") block?.declarations.push(normalDeclaration(part));
      if (char === "}" && block !== undefined) {
        open.pop();
        const context = open.map((entry) => entry.prelude).filter((prelude) => !prelude.startsWith("@layer")).join(" ");
        const inKeyframes = open.some((entry) => /^@(?:-\w+-)?keyframes/.test(entry.prelude));
        if (!block.prelude.startsWith("@") && !inKeyframes && block.declarations.length > 0) {
          const lines: Lines = [lineAt(css, block.start), lineAt(css, index)];
          rules.push({ selector: block.prelude, context, declarations: block.declarations, bytes: Buffer.byteLength(css.slice(block.start, index + 1)), lines });
        }
      }
    }
    from = index + 1;
  }
  return rules;
}

/** This function gives the rules of the shared stylesheets. A key of `sheets` is the name of a stylesheet, for example `base`. */
export function sharedRules(sheets: Readonly<Record<string, string>>): SharedRule[] {
  return Object.entries(sheets).flatMap(([sheet, css]) =>
    styleRules(css).map((rule) => ({ ...rule, part: /^\.sp-([a-z]+(?:-[a-z]+)*)/.exec(rule.selector)?.[1] ?? sheet })),
  );
}

/** This function gives the part of the shared rule that has the most equal declarations with `rule`, or undefined. */
function partByDeclarations(rule: StyleRule, shared: readonly SharedRule[]): string | undefined {
  const own = new Set(rule.declarations);
  let part: string | undefined;
  let most = Math.max(LEAST_EQUAL, Math.ceil(own.size * LEAST_SHARE)) - 1;
  for (const candidate of shared) {
    const same = new Set(candidate.declarations.filter((declaration) => own.has(declaration)));
    const equal = same.size;
    if (equal <= most) continue;
    if ([...same].every((name) => name.startsWith("--")) && equal < candidate.declarations.length * LEAST_TOKENS) continue;
    part = candidate.part;
    most = equal;
  }
  return part;
}

/** This function gives the files of a folder and of its folders, with no tests and no installed packages. */
function filesOf(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.name !== "node_modules" && entry.name !== "dist")
    .flatMap((entry) => (entry.isDirectory() ? filesOf(join(folder, entry.name)) : [join(folder, entry.name)]))
    .filter((file) => !/\.(?:test|spec)\.tsx?$/.test(file))
    .toSorted();
}

/** This function tells if a component of a site takes the component of the kit that has its role. */
function usesPart(source: string, role: Role): boolean {
  const imports = [...source.matchAll(/import\s*\{([^}]*)\}\s*from\s*["']@mark1russell7\/site-pages\/react["']/g)];
  return imports.some(([, names = ""]) => names.split(",").some((name) => name.trim().split(/\s+as\s+/)[0] === role.shared));
}

/** This function gives the role of a CSS module by its name. It gives none when the component next to it takes the part from the kit. */
function roleOfModule(path: string): string | undefined {
  const module = /^(.+)\.module\.css$/.exec(basename(path))?.[1];
  const role = module === undefined ? undefined : ROLES.find((entry) => entry.components?.test(module));
  if (module === undefined || role === undefined) return undefined;
  const component = join(dirname(path), `${module}.tsx`);
  return existsSync(component) && usesPart(readFileSync(component, "utf8"), role) ? undefined : role.part;
}

/** This function gives the copies in one stylesheet. */
function rulesOf(file: string, css: string, ofModule: string | undefined, shared: readonly SharedRule[]): Copy[] {
  return styleRules(css).flatMap((rule): Copy[] => {
    const named = ofModule ?? ROLES.find((role) => role.classes?.test(rule.selector))?.part;
    const part = named ?? partByDeclarations(rule, shared);
    if (part === undefined) return [];
    const name = `${rule.context} ${rule.selector}`.trim();
    return [{ kind: "rule", by: named === undefined ? "declarations" : "name", file, name, part, bytes: rule.bytes, lines: rule.lines }];
  });
}

/** This function gives the copies of a site: the style rules and the components of each file, in the order of the file names. */
export function siteCopies(folder: string, shared: readonly SharedRule[]): Copy[] {
  return filesOf(folder).flatMap((path): Copy[] => {
    const file = relative(folder, path).split(sep).join("/");
    if (path.endsWith(".css")) return rulesOf(file, readFileSync(path, "utf8"), roleOfModule(path), shared);
    const name = /^(.+)\.tsx?$/.exec(basename(path))?.[1];
    const role = name === undefined ? undefined : ROLES.find((entry) => entry.components?.test(name));
    if (name === undefined || role === undefined) return [];
    const source = readFileSync(path, "utf8");
    if (usesPart(source, role)) return [];
    return [{ kind: "component", by: "name", file, name, part: role.part, bytes: Buffer.byteLength(source), lines: [1, lineAt(source.trimEnd(), source.length)] }];
  });
}

/** This function gives the lines of a list of copies as a text. */
function linesText(copies: readonly Copy[]): string {
  const ranges: [number, number][] = [];
  for (const { lines: [first, last] } of copies.toSorted((a, b) => a.lines[0] - b.lines[0])) {
    const before = ranges.at(-1);
    // One empty line is between two rules
    if (before !== undefined && first <= before[1] + 2) before[1] = Math.max(before[1], last);
    else ranges.push([first, last]);
  }
  return ranges.map(([first, last]) => (first === last ? String(first) : `${String(first)}-${String(last)}`)).join(", ");
}

/** This function gives the Markdown table of the copies of a site, with one line for each part and file. */
export function copiesTable(site: string, copies: readonly Copy[]): string {
  const bytesOf = (list: readonly Copy[]): number => list.reduce((total, copy) => total + copy.bytes, 0);
  const groups = Map.groupBy(copies, (copy) => [copy.part, copy.file, copy.kind, copy.by].join(" | "));
  const lines = [...groups].map(([key, group]) => {
    const names = group.map((copy) => `\`${copy.name}\``).join(", ");
    return `| ${key} | ${names} | ${linesText(group)} | ${String(bytesOf(group))} |`;
  });
  return [
    `### ${site}: ${String(copies.length)} copies, ${String(bytesOf(copies))} bytes`,
    "",
    "| Part | File | Kind | Found by | Names | Lines | Bytes |",
    "| --- | --- | --- | --- | --- | --- | ---: |",
    ...lines.toSorted(),
    "",
  ].join("\n");
}
