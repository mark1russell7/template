/**
 * The small text operations on the built `index.html` of a site. They use `indexOf` and not a regular expression
 * with `\s*`, because such an expression backtracks on a long run of spaces.
 */

/** This function tells if a character is a space, a tab or a line break. */
function isSpace(character: string | undefined): boolean {
  return character === " " || character === "\t" || character === "\n" || character === "\r" || character === "\f";
}

/**
 * This function gives the indentation of the line that holds `index`: the spaces and the tabs before it on its line.
 * It gives an empty text when other characters come before `index` on the line.
 */
export function lineIndent(html: string, index: number): string {
  const start = html.lastIndexOf("\n", index - 1) + 1;
  const before = html.slice(start, index);
  return /^[ \t]*$/.test(before) ? before : "";
}

/** This function gives the index of the first space before `index` in a run of spaces that ends at `index`. */
export function spaceStart(html: string, index: number): number {
  let start = index;
  while (start > 0 && isSpace(html[start - 1])) start--;
  return start;
}

/** This function gives the index after a run of spaces that starts at `index`. */
export function spaceEnd(text: string, index: number): number {
  let end = index;
  while (end < text.length && isSpace(text[end])) end++;
  return end;
}

/** This function gives the indentation of the child lines of the head: the indentation of the line of `<title>`. */
export function headIndent(html: string): string {
  const title = html.indexOf("<title>");
  return title < 0 ? "" : lineIndent(html, title);
}

/** This function gives the indentation of the line of `</head>`. */
export function headCloseIndent(html: string): string {
  const close = html.indexOf("</head>");
  return close < 0 ? "" : lineIndent(html, close);
}

/** This function puts `indent` before each line of `text` that is not empty. */
export function indentLines(text: string, indent: string): string {
  return text
    .split("\n")
    .map((line) => (line === "" ? line : `${indent}${line}`))
    .join("\n");
}

/** The place of an element in an HTML text: the index of its start tag, the index after its end tag and its content. */
export interface ElementPlace {
  readonly start: number;
  readonly end: number;
  readonly content: string;
}

/**
 * This function finds the first element `<name>` that has an end tag `</name>` after it. It gives `undefined` when
 * the text has no such element. The search uses `indexOf`, so its time is linear in the length of the text.
 */
export function findElement(html: string, name: string): ElementPlace | undefined {
  const open = `<${name}>`;
  const close = `</${name}>`;
  const start = html.indexOf(open);
  if (start < 0) return undefined;
  const closeAt = html.indexOf(close, start + open.length);
  if (closeAt < 0) return undefined;
  return { start, end: closeAt + close.length, content: html.slice(start + open.length, closeAt) };
}

/** This function puts `text` in the place of the first element `<name>`. A text with no such element stays the same. */
export function replaceElement(html: string, name: string, text: string): string {
  const place = findElement(html, name);
  return place === undefined ? html : `${html.slice(0, place.start)}${text}${html.slice(place.end)}`;
}
