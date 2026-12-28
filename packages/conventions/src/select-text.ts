/**
 * The text scans of the test selection. The texts are the files of any repository, so each scan takes a time in
 * proportion to the length of its text. A regular expression with two repeats that can share a character does not:
 * its time grows with the square of the length on some texts.
 */

/** A run of the characters of a name. It has one repeat, so a scan reads each character one time. */
const NAME_RUN = /[\w.@$+-]+/g;

/** The start of a type import or a type export, up to the first space after the word `type`. */
const TYPE_HEAD = /^[ \t]*(?:import|export)[ \t]+type[ \t]/gm;

/** A character that ends an extension. */
const NOT_EXTENSION = /[^A-Za-z0-9]/;

/** This function gives the name token of a run: from its first character that is not a dot to the end of its last extension. */
function tokenOf(run: string): string | undefined {
  let from = 0;
  while (run.charAt(from) === ".") from += 1;
  for (let dot = run.lastIndexOf("."); dot > from; dot = run.lastIndexOf(".", dot - 1)) {
    const next = run.charAt(dot + 1);
    if (next === "" || NOT_EXTENSION.test(next)) continue;
    const size = run.slice(dot + 1).search(NOT_EXTENSION);
    return run.slice(from, size < 0 ? run.length : dot + 1 + size);
  }
  return undefined;
}

/** This function gives the name tokens of a text: each token is one segment of a path with an extension, for example `a.test.ts`. */
export function nameTokens(text: string): string[] {
  const out: string[] = [];
  for (const [run] of text.matchAll(NAME_RUN)) {
    const token = tokenOf(run);
    if (token !== undefined) out.push(token);
  }
  return out;
}

/** This function gives the end of the statement whose module name starts at the quote, or -1 when the name has no end. */
function endOfModule(text: string, quote: number): number {
  let end = quote + 1;
  while (end < text.length && !"\"'\n".includes(text.charAt(end))) end += 1;
  if (end === quote + 1 || end === text.length || text.charAt(end) === "\n") return -1;
  return text.charAt(end + 1) === ";" ? end + 2 : end + 1;
}

/**
 * This function removes the type imports and the type exports from a code text: `import type { A } from "./a.js"`.
 * The first quote after the start of the statement opens the name of the module, and the word `from` is before it.
 */
export function withoutTypeImports(text: string): string {
  let out = "";
  let kept = 0;
  const head = new RegExp(TYPE_HEAD);
  for (let match = head.exec(text); match !== null; match = head.exec(text)) {
    const body = head.lastIndex;
    const size = text.slice(body).search(/[;'"]/);
    if (size < 0) break;
    const stop = body + size;
    // Each other start before this stop has the same stop, so the scan continues from the stop
    head.lastIndex = stop;
    if (text.charAt(stop) === ";") continue;
    let word = stop;
    while (word > body && " \t".includes(text.charAt(word - 1))) word -= 1;
    if (word - 4 < body || !text.startsWith("from", word - 4)) continue;
    const end = endOfModule(text, stop);
    if (end < 0) continue;
    out += text.slice(kept, match.index);
    kept = end;
    head.lastIndex = end;
  }
  return out + text.slice(kept);
}

/** This function removes the comments from a code text with no strings, for example the list of an import. A block with no end stays. */
export function withoutComments(text: string): string {
  let out = "";
  let kept = 0;
  let blocks = true;
  const start = /\/[/*]/g;
  for (let match = start.exec(text); match !== null; match = start.exec(text)) {
    const line = match[0] === "//";
    if (!line && !blocks) continue;
    const at = text.indexOf(line ? "\n" : "*/", start.lastIndex);
    if (at < 0 && !line) {
      // Each later block also has no end
      blocks = false;
      continue;
    }
    const end = at < 0 ? text.length : line ? at : at + 2;
    out += text.slice(kept, match.index);
    kept = end;
    start.lastIndex = end;
  }
  return out + text.slice(kept);
}

/** This function gives an address without its query and its fragment. */
export function withoutQuery(address: string): string {
  const at = address.search(/[?#]/);
  return at < 0 ? address : address.slice(0, at);
}

/** The characters that can be before a whole word of `namesWord`, and the characters that can be after it. */
const BEFORE_WORD = "\"'`/(";
const AFTER_WORD = "\"'`/)";

/**
 * This function tells if a text has a name as a whole word: a package, a program or a script. A quote, a space, a slash, a
 * bracket or an end of the text is on each side. Thus `lint` is not a word of `"lint:ste"` or of `eslint`.
 */
export function namesWord(text: string, word: string): boolean {
  if (word === "") return false;
  const free = (char: string, set: string): boolean => char === "" || set.includes(char) || /\s/.test(char);
  for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + 1)) {
    if (free(text.charAt(at - 1), BEFORE_WORD) && free(text.charAt(at + word.length), AFTER_WORD)) return true;
  }
  return false;
}
