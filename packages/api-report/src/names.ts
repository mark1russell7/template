/**
 * The names in the text of a declaration: the types and the values that the declaration uses. A declaration
 * file resolves such a name through its imports, and the text of a report has no imports. So the report keeps
 * the target of a name (`links.ts`), and the writer and the reader of the report find the names with this module.
 *
 * TypeScript 7 has no stable compiler API, so the module reads the text. It can give a name that is not a use,
 * for example a word in a pattern of a parameter. It does not lose a use.
 */
import { afterGroup, splitTopLevel, statementsOf } from "./declarations.ts";

/** One use of a name in a text: `ns.Part` has the root `ns` and the path `["Part"]`. */
export interface NameUse {
  /** The first identifier, or the text of an inline import: `import("./part.js")`. */
  readonly root: string;
  /** The module of an inline import. A plain name has no module. */
  readonly module?: string;
  /** The identifiers after the root, in their order. */
  readonly path: readonly string[];
  /** The index of the first character of the root in the text. */
  readonly start: number;
  /** The index after the last character of the root. */
  readonly end: number;
  /** True when the text can use the root as a value: after `typeof`, `extends`, `=` or `default`, or in the brackets of a computed name. A name in the list of an `export { a, b }` is also such a use. */
  readonly value: boolean;
}

/** The words of a declaration that are not a name of a type or a value. */
const RESERVED: ReadonlySet<string> = new Set(
  (
    "abstract any asserts bigint boolean break case catch class const constructor continue declare default delete do else enum export extends false finally for " +
    "function if implements import in infer instanceof interface keyof let never new null number object private protected public readonly return static string super " +
    "switch symbol this throw true try typeof undefined unique unknown var void while with yield"
  ).split(" "),
);

/** A word that is a word of the language before a name, and else a name: `type Part`, `get size()`, `<out T>`. */
const WORD_AT = /(?:type|namespace|module|get|set|accessor|override|out|as)\s+(?=[\p{ID_Start}$_"'{*])/uy;

const IDENTIFIER_AT = /[\p{ID_Start}$_][\p{ID_Continue}$\u200C\u200D]*/uy;
const MEMBER_AT = /\s*\.\s*([\p{ID_Start}$_][\p{ID_Continue}$\u200C\u200D]*)/uy;
const IMPORT_AT = /import\(\s*(["'])([^"']+)\1\s*(?=[,)])/y;
const NUMBER_AT = /[0-9][\p{ID_Continue}.]*/uy;

/** This function gives the match of the sticky pattern `pattern` at `index`, or null. */
function matchAt(pattern: RegExp, text: string, index: number): RegExpExecArray | null {
  pattern.lastIndex = index;
  return pattern.exec(text);
}

/** This function gives the index after the string that starts at `start`. */
function afterString(text: string, start: number): number {
  const quote = text.charAt(start);
  let end = start + 1;
  while (end < text.length && text.charAt(end) !== quote) end += text.charAt(end) === "\\" ? 2 : 1;
  return end + 1;
}

/**
 * This function gives each use of a name in the text of a declaration, in the order of the text. It leaves out
 * the words of the language and the names of members and of parameters. It also leaves out the members of a path
 * and the text of a string.
 */
export function nameUses(text: string): NameUse[] {
  const uses: NameUse[] = [];
  // The depth of the braces at the start of each `${` of a template literal
  const parts: number[] = [];
  let depth = 0;
  let index = 0;
  let inTemplate = false;
  // The last character that is not a space, and the last word when no character is between
  let before = "";
  let word = "";
  // The depth of the braces in the list of an `export { a, b as c }`, as the namespace of a bundler has it
  let list = -1;
  while (index < text.length) {
    const char = text.charAt(index);
    if (inTemplate) {
      if (char === "\\") index += 2;
      else if (char === "`") {
        inTemplate = false;
        before = char;
        index++;
      } else if (char === "$" && text.charAt(index + 1) === "{") {
        parts.push(depth);
        inTemplate = false;
        before = "{";
        word = "";
        index += 2;
      } else index++;
      continue;
    }
    if (/\s/.test(char)) {
      index++;
      continue;
    }
    if (char === '"' || char === "'") {
      index = afterString(text, index);
      before = char;
      word = "";
      continue;
    }
    if (char === "`") {
      inTemplate = true;
      index++;
      continue;
    }
    const inline = before === "." ? null : matchAt(IMPORT_AT, text, index);
    if (inline !== null) {
      const end = afterGroup(text, index + "import".length);
      const stop = end < 0 ? text.length : end;
      const path = pathAt(text, stop);
      uses.push({ root: text.slice(index, stop), module: inline[2] ?? "", path: path.names, start: index, end: stop, value: word === "typeof" });
      index = path.end;
      before = "a";
      word = "";
      continue;
    }
    const contextual = before === "." ? null : matchAt(WORD_AT, text, index);
    if (contextual !== null) {
      index += contextual[0].length;
      // The name after `as` in a list is the name outside, and not a use
      if (list >= 0 && contextual[0].startsWith("as")) index += matchAt(IDENTIFIER_AT, text, index)?.[0].length ?? 0;
      before = "a";
      word = "";
      continue;
    }
    const name = matchAt(IDENTIFIER_AT, text, index)?.[0];
    if (name === undefined) {
      const number = matchAt(NUMBER_AT, text, index)?.[0];
      if (number !== undefined) {
        index += number.length;
        before = "0";
        word = "";
        continue;
      }
      // The three dots of a rest element are not the dot of a member
      const rest = text.startsWith("...", index);
      if (char === "{") {
        depth++;
        if (word === "export") list = depth;
      } else if (char === "}") {
        if (depth === list) list = -1;
        if (parts.length > 0 && parts.at(-1) === depth) {
          parts.pop();
          inTemplate = true;
        } else depth--;
      }
      index += rest ? 3 : 1;
      before = rest ? "" : char;
      word = "";
      continue;
    }
    const end = index + name.length;
    const next = text.charAt(end);
    const path = pathAt(text, end);
    // `name:`, `name?:`, `name(` and `name?(` are the names of a member or of a parameter
    const label = next === ":" || next === "(" || (next === "?" && (text.charAt(end + 1) === ":" || text.charAt(end + 1) === "("));
    const isParameter = /^ is\s/.test(text.slice(end, end + 4));
    if (before !== "." && !label && !isParameter && !RESERVED.has(name)) {
      const computed = before === "[" && text.charAt(path.end) === "]";
      uses.push({ root: name, path: path.names, start: index, end, value: computed || list >= 0 || before === "=" || ["typeof", "extends", "default"].includes(word) });
    }
    // The word after the parameter of a type predicate, `value is Part`, is a word of the language
    index = path.end + (isParameter ? 3 : 0);
    before = "a";
    word = name;
  }
  return uses;
}

/** This function gives the identifiers after the index `start` of a path, `.a.b`, and the index after them. */
function pathAt(text: string, start: number): { readonly names: string[]; readonly end: number } {
  const names: string[] = [];
  let end = start;
  for (let match = matchAt(MEMBER_AT, text, end); match !== null; match = matchAt(MEMBER_AT, text, end)) {
    names.push(match[1] ?? "");
    end += match[0].length;
  }
  return { names, end };
}

/** The name of a type parameter in its list: `const T extends X = Y` gives `T`. */
const parameterName = (part: string): string => /^(?:const\s+)?(?:in\s+)?(?:out\s+)?([\p{ID_Start}$_][\p{ID_Continue}$]*)/u.exec(part.trim())?.[1] ?? "";

/** This function gives the type parameters of the interface, type or class `name` in `text`: the list as text and the names. */
export function typeParametersOf(text: string, name: string): { readonly list: string; readonly names: readonly string[] } {
  for (const statement of statementsOf(text)) {
    const flat = statement.replace(/\s+/g, " ");
    const head = /^(?:export )?(?:default )?(?:declare )?(?:abstract )?(?:interface|type|class) ([^\s<{=]+)\s*(<|\{|=|extends|implements|$)/u.exec(flat);
    if (head?.[1] !== name) continue;
    if (head[2] !== "<") return { list: "", names: [] };
    const start = flat.indexOf("<", (head.index ?? 0) + head[0].length - 1);
    const end = afterGroup(flat, start);
    if (start < 0 || end < 0) return { list: "", names: [] };
    const list = flat.slice(start + 1, end - 1).trim();
    return { list, names: splitTopLevel(list).map(parameterName) };
  }
  return { list: "", names: [] };
}

/**
 * This function gives the type parameters of the functions and the methods in `text`, and the names after `infer`
 * and of a mapped type. Each name hides a name outside only in a part of the text.
 */
export function innerTypeParameters(text: string): Set<string> {
  const names = new Set<string>();
  for (const match of text.matchAll(/\binfer\s+([\p{ID_Start}$_][\p{ID_Continue}$]*)|\[\s*([\p{ID_Start}$_][\p{ID_Continue}$]*)\s+in\s/gu)) names.add(match[1] ?? match[2] ?? "");
  for (let start = text.indexOf("<"); start >= 0; start = text.indexOf("<", start + 1)) {
    const end = afterGroup(text, start);
    if (end > 0 && text.charAt(end) === "(") for (const part of splitTopLevel(text.slice(start + 1, end - 1))) names.add(parameterName(part));
  }
  names.delete("");
  return names;
}

/** This function gives the names that the text of a declaration declares: `const a: A, b: B` declares two names. */
export function declaredNames(text: string, local: string): Set<string> {
  const names = new Set([local]);
  if (!/^(?:export )?(?:declare )?(?:const|let|var) /m.test(text)) return names;
  for (const statement of statementsOf(text)) {
    const list = /^(?:export )?(?:declare )?(?:const|let|var) (?!enum\b)([\s\S]*?);?$/.exec(statement)?.[1];
    if (list !== undefined) for (const part of splitTopLevel(list)) names.add(parameterName(part));
  }
  return names;
}
