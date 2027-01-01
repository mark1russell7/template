// The text scans of the test selection: the same result as the regular expressions that they replace, in a linear time.
import { describe, expect, it } from "vitest";
import { namesWord, nameTokens, withoutComments, withoutQuery, withoutTypeImports } from "./select-text.ts";

/** The regular expressions of before. They are right, but their time grows with the square of the length on some texts. */
const NAME_TOKEN = /[\w@$+-][\w.@$+-]*\.[A-Za-z0-9]+/g;
const TYPE_IMPORT = /^[ \t]*(?:import|export)[ \t]+type[ \t]+[^;'"]*?from[ \t]*["'][^"'\n]+["'];?/gm;
const COMMENT = /\/\/[^\n]*|\/\*[\s\S]*?\*\//g;

/** This function gives each text of up to `count` pieces. */
function* textsOf(pieces: readonly string[], count: number): Generator<string> {
  yield "";
  if (count === 0) return;
  for (const text of textsOf(pieces, count - 1)) for (const piece of pieces) yield text + piece;
}

const LENGTH = 300_000;

describe("nameTokens", () => {
  it("gives the tokens of the regular expression for each text of up to 6 pieces", () => {
    const wrong = [...textsOf(["a", "B1", ".", "-", "@", "/", " "], 6)].filter((text) => nameTokens(text).join("\n") !== [...text.matchAll(NAME_TOKEN)].join("\n"));
    expect(wrong).toEqual([]);
  });

  it("reads a long run of name characters with no extension in a linear time", () => {
    expect(nameTokens("a".repeat(LENGTH))).toEqual([]);
    expect(nameTokens(`a${".".repeat(LENGTH)}`)).toEqual([]);
    expect(nameTokens(`${"a".repeat(LENGTH)}.ts`)).toHaveLength(1);
  });
});

describe("withoutTypeImports", () => {
  it("removes the text of the regular expression for each text of up to 6 pieces", () => {
    const pieces = ["import type ", "export\ttype\t", " ", "from", "{ A } from ", '"./a.js"', "'", ";", "\n"];
    const wrong = [...textsOf(pieces, 6)].filter((text) => withoutTypeImports(text) !== text.replace(TYPE_IMPORT, ""));
    expect(wrong).toEqual([]);
  });

  it("keeps the code round the statements", () => {
    const text = 'import { a } from "./a.ts";\nimport type {\n  B,\n} from "./b.ts";\nexport type C = "c";\nexport type { D } from \'./d.ts\'\nconst e = 1;\n';
    expect(withoutTypeImports(text)).toBe('import { a } from "./a.ts";\n\nexport type C = "c";\n\nconst e = 1;\n');
  });

  it("reads many starts with no module, and a long run of spaces, in a linear time", () => {
    for (const text of ["import type a\n".repeat(LENGTH / 2), `import type${" ".repeat(LENGTH)}`, `import type a ${"from ".repeat(LENGTH / 5)}`]) {
      expect(withoutTypeImports(text)).toBe(text);
      expect(withoutTypeImports(`${text};`)).toBe(`${text};`);
    }
  });
});

describe("withoutComments", () => {
  it("removes the text of the regular expression for each text of up to 7 pieces", () => {
    const wrong = [...textsOf(["/", "*", "a", " ", "\n", "//"], 7)].filter((text) => withoutComments(text) !== text.replace(COMMENT, ""));
    expect(wrong).toEqual([]);
  });

  it("reads many starts of a block with no end in a linear time", () => {
    const text = "a/*".repeat(LENGTH);
    expect(withoutComments(text)).toBe(text);
  });
});

describe("withoutQuery", () => {
  it("cuts an address at the first query or fragment", () => {
    expect(["/a/?b=1#c", "./a.ts?raw", "/a/#b?c", "/a/", ""].map(withoutQuery)).toEqual(["/a/", "./a.ts", "/a/", "/a/", ""]);
  });
});

describe("namesWord", () => {
  it("finds a name only as a whole word", () => {
    expect(['"lint"', "run lint now", "bin/lint)", "lint", "a\nlint\n", "`lint`"].filter((text) => !namesWord(text, "lint"))).toEqual([]);
    expect(['"lint:text"', "eslint", "lint-staged", "a.lint", "", "lin"].filter((text) => namesWord(text, "lint"))).toEqual([]);
    expect(namesWord("eslint lint", "lint")).toBe(true);
    expect(namesWord("a + b", "")).toBe(false);
  });

  it("reads many parts of a name in a linear time", () => {
    expect(namesWord("lint".repeat(LENGTH), "lint")).toBe(false);
  });
});
