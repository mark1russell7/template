// Tests of the null probe (null-text.ts). The page expression runs here on a small false DOM, so each rule has a test with no
// browser. The tests of checkSite (check.test.ts) run it in a browser.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { runCheckCli } from "./check.ts";
import { NULL_TEXT, NULL_TEXT_LIMIT, NULL_TEXT_SKIP, nullTextProblems, readNullTextMode, type NullText } from "./null-text.ts";

interface Fake {
  readonly localName: string;
  readonly childNodes: readonly unknown[];
}

const text = (data: string) => ({ nodeType: 3, data });

/** This function gives a false element. `more` replaces a field, for example `hidden`, `clear` (opacity 0), `shadowRoot` or `value`. */
function el(tag: string, children: readonly (string | Fake)[] = [], more: Record<string, unknown> = {}): Fake {
  const nodes = children.map((child) => (typeof child === "string" ? text(child) : child));
  return {
    nodeType: 1,
    localName: tag,
    tagName: tag.toUpperCase(),
    id: "",
    className: "",
    childNodes: nodes,
    children: nodes.filter((node) => "localName" in node),
    shadowRoot: null,
    matches: (selector: string) => selector.split(", ").some((part) => part === tag || (part === "[data-null-ok]" && more["ok"] === true)),
    checkVisibility: (rules: { opacityProperty?: boolean }) => more["hidden"] !== true && !(rules.opacityProperty === true && more["clear"] === true),
    ...more,
  } as Fake;
}

const probe = (...children: (string | Fake)[]): NullText[] => JSON.parse(JSON.stringify(runInNewContext(NULL_TEXT, { document: { body: el("body", children) } }))) as NullText[];

describe("NULL_TEXT", () => {
  it("finds the word in the text of an element, also in two text nodes and in a shadow root", () => {
    expect(probe(el("p", ["Owner: ", "null"], { id: "owner" }), el("div", [], { shadowRoot: { children: [el("b", ["undefined items"])] } }))).toEqual([
      { element: "p#owner", text: "Owner: null" },
      { element: "b", text: "undefined items" },
    ]);
  });

  it("gives a text one time, for the element that has it", () => {
    expect(probe(el("ul", [el("li", ["Owner: ", el("b", ["null"])])]))).toEqual([{ element: "b", text: "null" }]);
  });

  it("reads the value and the placeholder of a field, and no hidden field and no password", () => {
    const field = (type: string, value: string, placeholder = "") => el("input", [], { type, value, placeholder });
    expect(probe(field("text", "undefined"), field("search", "", "null"), field("hidden", "null"), field("password", "null"))).toEqual([
      { element: "input", text: "undefined" },
      { element: "input", text: "null" },
    ]);
  });

  it("skips code, a marked element, a hidden element and a word that only has null in it", () => {
    for (const tag of NULL_TEXT_SKIP.split(", ").filter((part) => !part.startsWith("["))) expect(probe(el(tag, ["null"])), tag).toEqual([]);
    expect(probe(el("p", ["The null hypothesis"], { ok: true }), el("p", ["null"], { hidden: true }), el("p", ["null"], { clear: true }), el("p", ["A nullable field, a.null and non-null"]))).toEqual([]);
  });

  it("reads a visible child of an element with visibility: hidden", () => {
    expect(probe(el("div", ["null", el("p", ["undefined"])], { hidden: true }))).toEqual([{ element: "p", text: "undefined" }]);
  });

  it("gives at most the limit", () => {
    expect(probe(...Array.from({ length: NULL_TEXT_LIMIT + 5 }, () => el("p", ["null"])))).toHaveLength(NULL_TEXT_LIMIT);
  });
});

describe("nullTextProblems and the mode", () => {
  it("gives the element, a short text and the way to correct it", () => {
    const [problem, ...rest] = nullTextProblems([{ element: "p#owner", text: `${"long ".repeat(30)}Owner: null` }]);
    expect(rest).toEqual([]);
    expect(problem).toMatch(/^the page shows the word null or undefined: p#owner "…[^"]*Owner: null"\. Give a text for the empty value, or add data-null-ok to the element\.$/);
    expect(problem!.length).toBeLessThan(220);
  });

  it("is off with no field, reads the field sitePages.nullText, and refuses a wrong mode with code 2", async () => {
    const folder = mkdtempSync(join(tmpdir(), "null-text-"));
    try {
      const manifest = (value: unknown) => writeFileSync(join(folder, "package.json"), JSON.stringify({ sitePages: { nullText: value } }));
      const err: string[] = [];
      const run = (...args: string[]) => runCheckCli(["--url", "http://x/", ...args], { cwd: folder, env: {}, stdout: () => {}, stderr: (line) => err.push(line) });
      expect(readNullTextMode(folder)).toBe("off");
      manifest("fail");
      expect(readNullTextMode(folder)).toBe("fail");
      expect(await run("--null-text", "warn")).toBe(2);
      expect(err.join("")).toContain(`--null-text must be fail, report or off, not "warn"`);
      manifest(true);
      expect(await run()).toBe(2);
      expect(err.join("")).toContain("the field sitePages.nullText of package.json must be fail, report or off, not true");
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
