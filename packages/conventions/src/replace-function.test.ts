// The rule replace-function: the fault of each pattern of a replacement text, the calls that the finder gives, the calls
// that pass, and the rule on a fixture repository.
import { gitFixtures } from "@mark1russell7/rigor-testkit/git-fixture";
import { afterAll, describe, expect, it } from "vitest";
import { maskText, replaceCalls, runChecks, type RuleResult } from "./index.ts";

const repos = gitFixtures("conventions-replace-");
afterAll(() => repos.remove());

/** This function gives the second argument of each call that the rule finds in the lines. */
const found = (...lines: string[]): string[] => replaceCalls(lines.join("\n")).map((each) => each.argument);

/** This function runs the rule on a new repository with the files. */
function check(files: Readonly<Record<string, string>>, today = "2027-02-01"): RuleResult {
  const root = repos.folder();
  repos.write(root, { "package.json": "{}\n", ...files });
  repos.stageAll(root);
  const result = runChecks({ root, only: ["replace-function"], today }).rules[0];
  if (result === undefined) throw new Error("no result");
  return result;
}

describe("the patterns of a replacement text", () => {
  const page = "<head>MARK</head>";
  it.each([
    ["$`", "the text before the match", "<head><head></head>"],
    ["$'", "the text after the match", "<head></head></head>"],
    ["$&", "the match", "<head>MARK</head>"],
    ["$$", "one dollar sign", "<head>$</head>"],
  ])("reads %s of a data value as %s, and a function keeps the value", (value, _means, wrong) => {
    expect(page.replace("MARK", value)).toBe(wrong);
    expect(page.replace("MARK", () => value)).toBe(`<head>${value}</head>`);
    // The rule asks for the function in each form of the call
    for (const method of ["replace", "replaceAll"]) {
      expect(found(`page.${method}("MARK", value);`)).toEqual(["value"]);
      expect(found(`page.${method}("MARK", () => value);`)).toEqual([]);
    }
  });
});

describe("replaceCalls", () => {
  it("gives the line, the method and the argument of a data value", () => {
    expect(replaceCalls("const a = 1;\nout = text\n  .replaceAll(\n    /a,b/g,\n    row.name,\n  );\n")).toEqual([{ line: 3, method: "replaceAll", argument: "row.name" }]);
  });

  it.each([
    ["a parameter", "const f = (v: string) => t.replace(a, v);", "v"],
    ["an imported name", 'import { v } from "./v.ts";\nt.replace(a, v);', "v"],
    ["the result of a call", "t.replace(a, String(n));", "String(n)"],
    ["a method of a literal", 't.replace(a, "x".repeat(n));', '"x".repeat(n)'],
    ["a template with data", "t.replace(a, `${v}</head>`);", "`${v}</head>`"],
    ["a group next to data", "t.replace(a, `$1${v}`);", "`$1${v}`"],
    ["a sum with data", 't.replace(a, "x" + v);', '"x" + v'],
    ["one result of a condition", 't.replace(a, b ? "x" : v);', 'b ? "x" : v'],
    ["a fallback", 't.replace(a, v ?? "");', 'v ?? ""'],
    ["a const with data", "const s = `<b>${v}</b>`;\nt.replace(a, s);", "s"],
    ["a variable", 'let s = "x";\nt.replace(a, s);', "s"],
    ["a name that is also a parameter", 'const s = "x";\nconst f = (s: string) => t.replace(a, s);', "s"],
    ["a call in a template", "const u = `${t.replace(a, v)}`;", "v"],
    ["a call in a template of a template", "const u = `<ul>${rows.map((r) => `<li>${t.replace(a, r.name)}</li>`)}</ul>`;", "r.name"],
    ["an optional call", "t?.replace(a, v);", "v"],
    ["a const that names itself", "const s = s;\nt.replace(a, s);", "s"],
  ])("finds %s", (_name, text, argument) => {
    expect(found(text)).toEqual([argument]);
  });

  it.each([
    ["a string", "t.replace(a, \"x, y\"); t.replace(a, 'x');"],
    ["a string with a group", 't.replace(a, "$1x");'],
    ["a template with no data", "t.replace(a, `x`); t.replace(a, String.raw`\\$`);"],
    ["an arrow function", "t.replace(a, () => v); t.replace(a, (_all, b: string): string => b + v); t.replace(a, m => v);"],
    ["a function", "t.replace(a, function (m) { return v; });"],
    ["a condition of two literals", 't.replace(a, b === c ? "x" : "y");'],
    ["a nested condition", 't.replace(a, b ? (c ? "x" : "y") : d?.e ? "z" : "");'],
    ["a literal with a type", 't.replace(a, "x" as string);'],
    ["a name of a function", "function swap(m: string): string { return v; }\nt.replace(a, swap);"],
    ["a name of an arrow function", "const swap = (m: string): string => v;\nt.replace(a, swap);"],
    ["a const of a literal", 'const MARK = "[cut]";\nconst BOTH: string = `${MARK}!`;\nt.replace(a, BOTH);'],
    ["a const with no semicolon", 'const MARK = "[cut]"\nt.replace(a, MARK)'],
    ["a call with one argument", "router.replace(url); t.replace(change(a, b));"],
    ["a call with an object", 'history.replace("/a", { state });'],
    ["a call with three arguments", "edits.replace(from, to, text);"],
    ["a comment and a string", '// t.replace(a, v)\nconst s = "t.replace(a, v)";'],
    ["a regular expression with a comma, a quote and a bracket", "t.replace(/[,\"'(]/g, \"\");"],
  ])("passes %s", (_name, text) => {
    expect(found(text)).toEqual([]);
  });
});

describe("maskText with expressions", () => {
  it("keeps the code of a template, and the default removes it", () => {
    const text = "a(`x${b(`y${c}`)}z`); d();";
    expect(maskText(text, { expressions: true })).toBe("a(` ${b(` ${c}`)} `); d();");
    expect(maskText(text)).toBe(`a(\`${" ".repeat(15)}\`); d();`);
  });

  it("keeps the length and the line breaks of each text of up to four parts", () => {
    const parts = ["`", "${", "}", "{", "'", '"', "/", "*", "\\", "\n", "a", " ", "("];
    const wrong: string[] = [];
    const examine = (text: string, more: number): void => {
      for (const expressions of [true, false]) {
        const masked = maskText(text, { expressions });
        if (masked.length !== text.length || [...text].some((char, index) => (char === "\n") !== (masked[index] === "\n"))) wrong.push(text);
      }
      if (more > 0) for (const part of parts) examine(text + part, more - 1);
    };
    examine("", 4);
    expect(wrong).toEqual([]);
  });
});

describe("the rule replace-function", () => {
  it("breaks a source, a script and a page with a data value, and does not read tests, fixtures and the code of others", () => {
    const call = "out = page.replace(mark, value);\n";
    const result = check({
      "src/page.ts": `let out;\n${call}`,
      "scripts/build.mjs": call,
      "site/index.html": `<p>page.replace(mark, text)</p>\n<script>\n${call}</script>\n`,
      "src/page.test.ts": call,
      "test/fixtures/a.ts": call,
      "site/vendor/lib.js": call,
      "README.md": call,
    });
    expect(result.status).toBe("break");
    expect(result.breaks.map((each) => [each.file, each.line])).toEqual([
      ["scripts/build.mjs", 1],
      ["site/index.html", 3],
      ["src/page.ts", 2],
    ]);
    expect(result.breaks[2]?.message).toBe("src/page.ts gives replace the data value value as the replacement text. Give a function, for example () => value.");
  });

  it("is a warning before its day failsFrom, and passes with functions", () => {
    expect(check({ "src/page.ts": "out = page.replace(mark, value);\n" }, "2026-12-22").status).toBe("warn");
    expect(check({ "src/page.ts": "out = page.replace(mark, () => value);\n" }).status).toBe("pass");
  });
});
