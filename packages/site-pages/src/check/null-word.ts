/**
 * The rule of the words null and undefined in a visible text. The null probe of the site check (`null-text.ts`) and the page probes
 * (`../page-probes/null-text.ts`) use this one rule. The file is in this folder, because some workflows get only the folder
 * `check` of the package. It has no import, so a browser can load it too.
 */

/** The words that a DOM write of null or undefined shows. A word inside a name (`nullable`, `a.null`, `un-defined`) is not a hit. */
export const NULL_WORD: RegExp = /(?<![\w.$-])(null|undefined)(?![\w-])/;

/** The most characters of the text around a hit in a report. */
const SNIPPET = 60;

/**
 * This function gives each line of a visible text that shows the word null or undefined, as a short snippet around the word.
 * `allow` lists texts that a page can show, for example a page that explains the class. A line that holds one of them is not a hit.
 */
export function nullTexts(text: string, allow: readonly string[] = []): string[] {
  const hits: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\s+/g, " ").trim();
    const match = NULL_WORD.exec(line);
    if (match === null || allow.some((part) => line.includes(part))) continue;
    const from = Math.max(0, match.index - SNIPPET / 2);
    hits.push(`${from > 0 ? "…" : ""}${line.slice(from, from + SNIPPET)}${from + SNIPPET < line.length ? "…" : ""}`);
  }
  return hits;
}
