/**
 * The text form of the rows of the home-shape index (`home-shapes.ts`). Each function is one line, for example
 * `isRecord 16 7 1x2y3z /read`. As JavaScript arrays, the index of the homes was 20% bigger, and it did not fit in its limit.
 */

/**
 * One function of the index. It has the exported name, the count of the tokens of the body, the weight of the body and
 * the hash of the tokens. A function that the root does not export also has the path of its entry, for example `/read`.
 */
export type HomeShapeRow = readonly [name: string, length: number, weight: number, hash: string, entry?: string];

/**
 * The tokens that a name, a literal, a bracket or a separator fills. They are in almost all code, so the weight of a shape
 * does not count them.
 */
const FILLER_TOKENS: ReadonlySet<string> = new Set(["$id", "$str", "$num", "$re", "$bool", "$big", "(", ")", "[", "]", "{", "}", ".", ",", ";", ":", "=>", "?.", "...", "`", "${"]);

/**
 * This function gives the weight of a shape: the count of its keywords and operators. A shape of names and brackets only,
 * for example `a.b.find((x) => x.c === d)`, has the weight 1, and it matches almost any code.
 */
export function shapeWeight(tokens: readonly string[]): number {
  return tokens.filter((token) => !FILLER_TOKENS.has(token)).length;
}

/** This function gives the text of some rows: one line for each row, with a space between two fields. */
export function textOfRows(rows: readonly HomeShapeRow[]): string {
  return rows.map((row) => row.join(" ")).join("\n");
}

/** This function gives the rows of a text of `textOfRows`. An empty text has no row. A line that is not a row is an error. */
export function rowsOfText(text: string): HomeShapeRow[] {
  if (text === "") return [];
  return text.split("\n").map((line) => {
    const match = /^(\S+) (\d+) (\d+) ([0-9a-z]+)(?: (\/\S+))?$/.exec(line);
    if (match === null) throw new Error(`The line ${JSON.stringify(line)} is not a row of the home-shape index.`);
    const [, name = "", length, weight, hash = "", entry] = match;
    return entry === undefined ? [name, Number(length), Number(weight), hash] : [name, Number(length), Number(weight), hash, entry];
  });
}
