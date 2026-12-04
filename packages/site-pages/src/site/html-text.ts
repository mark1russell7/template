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
