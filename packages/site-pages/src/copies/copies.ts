/**
 * The query of the copies. A docs site gets its shared parts from this package. This module finds the style rules and the
 * components that a site still has as a copy of a shared part, with their size in bytes.
 *
 * A rule or a component is a copy for one of two reasons:
 *
 * - Its name has the role of a shared part: a `SiteHeader`, a `.docs-sidebar`, a `.visually-hidden`.
 * - Its declarations are those of a shared rule: at least three equal declarations, and at least three quarters of its own.
 *
 * The second reason finds a copy with a new name. Two equal declarations are not a copy: a muted color and a small font size
 * are in many rules.
 */
import { readdirSync, readFileSync } from "node:fs";
import { basename, join, relative, sep } from "node:path";
import { ROLES } from "./roles.ts";

/** One style rule. */
export interface StyleRule {
  readonly selector: string;
  /** The at-rules around the rule, for example `@media (min-width: 48rem)`. A cascade layer does not count. */
  readonly context: string;
  /** The declarations in one form: one space, no fallback in `var()`, and only the name of a custom property. */
  readonly declarations: readonly string[];
  /** The size of the rule in its file, in bytes. */
  readonly bytes: number;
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
}

/** The least number of equal declarations that make a copy. */
const LEAST_EQUAL = 3;
/** The least part of the declarations of a rule that are equal in a copy. */
const LEAST_SHARE = 0.75;

/** This function gives a declaration in one form. `var(--radius, 6px)` and `var(--radius)` are equal. */
function normalDeclaration(text: string): string {
  const flat = text.trim().replace(/\s+/g, " ").replace(/\s*:\s*/, ":");
  const custom = /^(--[\w-]+):/.exec(flat)?.[1];
  return custom ?? flat.replace(/var\((--[\w-]+),[^()]*(?:\([^()]*\)[^()]*)*\)/g, "var($1)");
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
          rules.push({ selector: block.prelude, context, declarations: block.declarations, bytes: Buffer.byteLength(css.slice(block.start, index + 1)) });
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
    const equal = new Set(candidate.declarations.filter((declaration) => own.has(declaration))).size;
    if (equal <= most) continue;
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

/** This function gives the copies in one stylesheet. */
function rulesOf(file: string, css: string, shared: readonly SharedRule[]): Copy[] {
  const module = /^(.+)\.module\.css$/.exec(basename(file))?.[1];
  const ofModule = module === undefined ? undefined : ROLES.find((role) => role.components?.test(module))?.part;
  return styleRules(css).flatMap((rule): Copy[] => {
    const named = ofModule ?? ROLES.find((role) => role.classes?.test(rule.selector))?.part;
    const part = named ?? partByDeclarations(rule, shared);
    if (part === undefined) return [];
    const name = `${rule.context} ${rule.selector}`.trim();
    return [{ kind: "rule", by: named === undefined ? "declarations" : "name", file, name, part, bytes: rule.bytes }];
  });
}

/** This function gives the copies of a site: the style rules and the components of each file, in the order of the file names. */
export function siteCopies(folder: string, shared: readonly SharedRule[]): Copy[] {
  return filesOf(folder).flatMap((path): Copy[] => {
    const file = relative(folder, path).split(sep).join("/");
    if (path.endsWith(".css")) return rulesOf(file, readFileSync(path, "utf8"), shared);
    const name = /^(.+)\.tsx?$/.exec(basename(path))?.[1];
    const part = name === undefined ? undefined : ROLES.find((role) => role.components?.test(name))?.part;
    if (name === undefined || part === undefined) return [];
    return [{ kind: "component", by: "name", file, name, part, bytes: readFileSync(path).length }];
  });
}

/** This function gives the Markdown table of the copies of a site, with one line for each part and file. */
export function copiesTable(site: string, copies: readonly Copy[]): string {
  const bytesOf = (list: readonly Copy[]): number => list.reduce((total, copy) => total + copy.bytes, 0);
  const groups = Map.groupBy(copies, (copy) => [copy.part, copy.file, copy.kind, copy.by].join(" | "));
  const lines = [...groups].map(([key, group]) => {
    const names = group.map((copy) => `\`${copy.name}\``).join(", ");
    return `| ${key} | ${names} | ${String(bytesOf(group))} |`;
  });
  return [
    `### ${site}: ${String(copies.length)} copies, ${String(bytesOf(copies))} bytes`,
    "",
    "| Part | File | Kind | Found by | Names | Bytes |",
    "| --- | --- | --- | --- | --- | ---: |",
    ...lines.toSorted(),
    "",
  ].join("\n");
}
