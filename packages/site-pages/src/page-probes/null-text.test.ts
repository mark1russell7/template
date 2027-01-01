import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { argumentsAt, canBeNull, nullInserts, nullReturners, nullTexts, topLevel, visibleText } from "./null-text.ts";

/** The code of a page with the fault: `sourcesPart` gives null when there is no document. */
const PAGE_BEFORE = `
function sourcesPart() {
  if (!state.meta) return null;
  return h("section", null, "Sources");
}
function footer() {
  return h("footer", null, "x");
}
function render() {
  root.replaceChildren(header(rows), doNext(rows), sourcesPart(), footer());
}`;

describe("the static probe: a call of a function that can return null", () => {
  it("finds the call of a part that gives null with no document", () => {
    expect(nullInserts(PAGE_BEFORE)).toEqual(["10: .replaceChildren(… sourcesPart() …)"]);
  });

  it("finds a function that returns null with braces, undefined or a bare return", () => {
    expect([...nullReturners(`function a(x) { if (x) { return null; } return h("p"); }`)]).toEqual(["a"]);
    expect([...nullReturners(`function b(x) { if (!x) return undefined; return h("p"); }`)]).toEqual(["b"]);
    expect([...nullReturners(`function c(x) {\n  if (!x) return;\n  return h("p"); }`)]).toEqual(["c"]);
  });

  it("passes a function that always gives a node, also with a null return inside a function in it", () => {
    expect(nullInserts(`function box() { return h("div"); }\nel.append(box());`)).toEqual([]);
    expect([...nullReturners(`function box(list) { const f = list.find((x) => { if (!x) return null; return x; }); return h("div", null, f); }`)]).toEqual([]);
    expect([...nullReturners(`function box(list) { list.forEach(function (x) { return null; }); return h("div"); }`)]).toEqual([]);
  });

  it("passes the filter that the fix uses, and a call that is only part of a larger argument", () => {
    expect(nullInserts(`${PAGE_BEFORE}\nroot.replaceChildren(...[sourcesPart()].filter((p) => p !== null));`)).toHaveLength(1);
    expect(nullInserts(`function s() { return null; }\nel.append(h("div", null, s()));`)).toEqual([]);
    expect(nullInserts(`function s() { return null; }\nel.append(wrap(s()));`)).toEqual([]);
  });

  it("finds the call only for the names of its own file", () => {
    expect(canBeNull("other()", new Set(["s"]))).toBe(false);
    expect(canBeNull("s()", new Set(["s"]))).toBe(true);
    expect(canBeNull("s(1, (2))", new Set(["s"]))).toBe(true);
    expect(canBeNull("s().x", new Set(["s"]))).toBe(false);
  });
});

describe("the visible probe: the word null or undefined in the text of a page", () => {
  it("finds each word as a line of its own and inside a sentence", () => {
    expect(nullTexts("Versions\nnull\nSources")).toEqual(["null"]);
    expect(nullTexts("undefined")).toEqual(["undefined"]);
    expect(nullTexts("Read undefined ago")).toEqual(["Read undefined ago"]);
    expect(nullTexts("The title is null.")).toEqual(["The title is null."]);
    expect(nullTexts("Done (null)")).toHaveLength(1);
  });

  it("passes a name that holds the word, and the text of a page with no hit", () => {
    expect(nullTexts("nullable undefinedBehavior foo.null the-null un-defined\nNo priority has this state.")).toEqual([]);
    expect(nullTexts("")).toEqual([]);
  });

  it("passes a line that holds a text that the page may show", () => {
    expect(nullTexts("A null child shows the text null.", ["A null child"])).toEqual([]);
    expect(nullTexts("A null child shows the text null.\nnull", ["A null child"])).toEqual(["null"]);
  });

  it("cuts a long line to a short snippet around the word", () => {
    const line = `${"a ".repeat(100)}null${" b".repeat(100)}`;
    const [hit] = nullTexts(line);
    expect(hit!.length).toBeLessThan(70);
    expect(hit).toContain("null");
  });

  it("finds the word between spaces for each text around it, and a permitted part of the line removes the hit", () => {
    for (const before of ["", "a", "The state", "x y z "]) for (const word of ["null", "undefined"]) for (const after of ["", "b", "of the run "]) {
      const line = `${before} ${word} ${after}`;
      expect(nullTexts(line), line).toHaveLength(1);
      expect(nullTexts(line, [word]), line).toEqual([]);
    }
  });
});

describe("the read of the arguments of a call", () => {
  it("does not end at a bracket or split at a comma in a string, a template or a comment", () => {
    const code = "f(a, ')', `,${b})`, /* ) , */ g(1, 2), // ) it's\n c)";
    expect(argumentsAt(code, 1)).toBe(code.slice(2, -1));
    expect(topLevel("a, g(1, 2), 'x,y', [3, 4]")).toEqual(["a", "g(1, 2)", "'x,y'", "[3, 4]"]);
    expect(argumentsAt("f(a", 1)).toBe("");
    expect(argumentsAt("f(a /* open )", 1)).toBe("");
  });
});

describe("the text that a person reads", () => {
  it("has the text of the body and of each text field, with no hidden field and no password, and uses no name from outside", () => {
    const field = (type: string, value: string, placeholder = "") => ({ type, value, placeholder });
    const document = { body: { innerText: "The page" }, querySelectorAll: () => [field("text", "undefined", "A name"), field("hidden", "null"), field("password", "null"), field("textarea", "", "null")] };
    const text = runInNewContext(`(${visibleText.toString()})()`, { document }) as string;
    expect(text).toBe("The page\nundefined\nA name\n\nnull");
    expect(nullTexts(text)).toEqual(["undefined", "null"]);
  });
});
