// Tests of the text probe (text-layout.ts). The page expression runs here on a small false DOM with given boxes, so each rule
// has a test on a computer with no browser. The browser tests of the probe are in check.test.ts.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runCheckCli } from "./check.ts";
import { readTextLayoutMode, TEXT_LAYOUT, textLayoutProblems, type TextLayout } from "./text-layout.ts";

/** A box of the false DOM, from its left side, top, width and height. */
const at = (left: number, top: number, width: number, height = 20) => ({ left, top, width, height, right: left + width, bottom: top + height });
type Box = ReturnType<typeof at>;

/** A text node of the false DOM, with the boxes of its lines. */
interface Text {
  nodeType: 3;
  data: string;
  lines: Box[];
  parentElement?: Element;
}

/** The style, the box and the attributes of an element of the false DOM. */
interface ElementOptions {
  style?: Record<string, string>;
  box?: Box;
  data?: string[];
  type?: string;
  placeholder?: string;
}

/** An element of the false DOM. `tag` is the name with its classes, for example `span.badge`. */
class Element {
  readonly nodeType = 1;
  readonly localName: string;
  readonly tagName: string;
  readonly className: string;
  readonly id = "";
  readonly assignedSlot = null;
  readonly shadowRoot = null;
  parentElement: Element | null = null;
  scrollLeft = 0;
  readonly type: string;
  readonly placeholder: string;
  readonly children: (Element | Text)[];
  readonly options: ElementOptions;
  constructor(tag: string, children: (Element | Text)[], options: ElementOptions = {}) {
    this.children = children;
    this.options = options;
    this.type = options.type ?? "text";
    this.placeholder = options.placeholder ?? "";
    const [name = "", ...classes] = tag.split(".");
    this.localName = name;
    this.tagName = name.toUpperCase();
    this.className = classes.join(" ");
    for (const child of children) child.parentElement = this;
  }
  matches(selector: string): boolean {
    return selector.split(",").some((part) => {
      if (part.startsWith(".")) return this.className.split(" ").includes(part.slice(1));
      if (part.startsWith("[")) return this.hasAttribute(part.slice(1, -1));
      return part === this.localName;
    });
  }
  hasAttribute(name: string): boolean {
    return this.options.data?.includes(name) === true;
  }
  get clientWidth(): number {
    return this.getBoundingClientRect().width;
  }
  getBoundingClientRect(): Box {
    return this.options.box ?? at(0, 0, 390, 800);
  }
}

const el = (tag: string, children: (Element | Text)[], options?: ElementOptions) => new Element(tag, children, options);
const words = (data: string, ...lines: Box[]): Text => ({ nodeType: 3, data, lines });
/** A span with one line of text in the given box. */
const span = (tag: string, data: string, box: Box, options?: ElementOptions) => el(tag, [words(data, box)], { box, ...options });

const DEFAULTS = { display: "block", visibility: "visible", position: "static", overflowX: "visible", overflowY: "visible", clip: "auto", clipPath: "none", contain: "none", transform: "none", translate: "none", fontSize: "20px", textOverflow: "clip", paddingLeft: "10px", paddingRight: "10px", letterSpacing: "normal" };

/** This function runs `TEXT_LAYOUT` on a body with the given elements. */
function probe(...children: (Element | Text)[]): TextLayout {
  const body = el("body", children);
  const root = el("html", [body]);
  const below = (start: Element): (Element | Text)[] => start.children.flatMap((child) => [child, ...(child instanceof Element ? below(child) : [])]);
  const document = {
    documentElement: root,
    body,
    // Each letter of the canvas is 10 px wide
    createElement: () => ({ getContext: () => ({ font: "", measureText: (text: string) => ({ width: text.length * 10 }) }) }),
    createTreeWalker: (start: Element) => {
      const rest = below(start);
      return { nextNode: () => rest.shift() ?? null };
    },
    createRange: () => {
      let node: Text | undefined;
      return { selectNodeContents: (text: Text) => (node = text), getClientRects: () => node?.lines ?? [] };
    },
  };
  const run = new Function("document", "getComputedStyle", "NodeFilter", "Node", "ShadowRoot", `return ${TEXT_LAYOUT}`);
  return run(document, (element: Element) => ({ ...DEFAULTS, ...element.options.style }), { SHOW_ELEMENT: 1, SHOW_TEXT: 4 }, { TEXT_NODE: 3 }, class {}) as TextLayout;
}

describe("TEXT_LAYOUT: text past the left edge", () => {
  const badge = (options?: ElementOptions) => span("span.badge", "New", at(-14, 40, 60), options);

  it("finds a text that starts left of the screen, with its element and its left side", () => {
    expect(probe(badge()).under).toEqual([`span.badge "New" from -14`]);
    expect(probe(span("span", "Home", at(-1, 40, 60))).under).toEqual([]);
  });

  it("finds it when a clip at the edge of the screen cuts it", () => {
    expect(probe(el("div", [badge()], { style: { overflowX: "hidden" } })).under).toEqual([`span.badge "New" from -14`]);
  });

  it("does not count a text that a person or a clip hides, or a text for a screen reader", () => {
    expect(probe(el("div", [badge()], { data: ["data-overflow-ok"] })).under).toEqual([]);
    expect(probe(span("a.sr-only", "Skip to the text", at(-9999, 0, 100))).under).toEqual([]);
    expect(probe(badge({ style: { visibility: "hidden" } })).under).toEqual([]);
    // The slide before the view of a carousel: all of it is left of the box that clips it.
    expect(probe(el("div", [span("span", "Slide 1", at(-300, 0, 200))], { style: { overflowX: "hidden" }, box: at(0, 0, 390, 200) })).under).toEqual([]);
  });

  it("does not count a closed drawer, but counts a text in the flow that is fully left of the screen", () => {
    expect(probe(el("nav", [span("span", "Menu", at(-260, 0, 100))], { style: { position: "fixed" }, box: at(-280, 0, 280, 800) })).under).toEqual([]);
    expect(probe(el("nav", [span("span", "Menu", at(-260, 0, 100))], { style: { transform: "matrix(1, 0, 0, 1, -280, 0)" }, box: at(-280, 0, 280, 800) })).under).toEqual([]);
    expect(probe(span("span", "Menu", at(-260, 0, 100))).under).toEqual([`span "Menu" from -260`]);
  });
});

describe("TEXT_LAYOUT: two texts that overlap", () => {
  const badge = (options?: ElementOptions) => span("span.badge", "blocked", at(300, 160, 60), options);
  const next = () => span("p", "The next column", at(340, 160, 120));

  it("finds a badge on the text of the next column, and passes the two side by side", () => {
    expect(probe(badge(), next()).overlap).toEqual([`span.badge "blocked" on p "The next column" at 340,160`]);
    expect(probe(badge(), span("p", "The next column", at(360, 160, 120))).overlap).toEqual([]);
  });

  it("does not count two layers, a box that a person marked, a hidden text, or an element and its own part", () => {
    expect(probe(el("header", [badge()], { style: { position: "sticky" } }), next()).overlap).toEqual([]);
    expect(probe(el("dialog", [badge()]), next()).overlap).toEqual([]);
    expect(probe(el("div", [badge()], { data: ["data-overlap-ok"] }), next()).overlap).toEqual([]);
    expect(probe(badge({ style: { visibility: "hidden" } }), next()).overlap).toEqual([]);
    expect(probe(el("p", [words("A line", at(0, 0, 200)), span("em", "with a part", at(100, 0, 100))])).overlap).toEqual([]);
  });

  it("does not count two lines with a small line height, which share only the room around their letters", () => {
    const style = { fontSize: "48px" };
    const title = (top: number) => span("h1", "Title", at(0, top, 200, 58), { style, box: at(0, top, 200, 58) });
    expect(probe(title(0), title(48)).overlap).toEqual([]);
    expect(probe(title(0), title(30)).overlap).toHaveLength(1);
  });

  it("does not count the part of a text that a clip cuts off", () => {
    const column = el("div", [span("span", "a long name that does not fit", at(0, 0, 500))], { style: { overflowX: "hidden" }, box: at(0, 0, 100) });
    expect(probe(column, span("p", "The next column", at(120, 0, 120))).overlap).toEqual([]);
  });

  it("gives at most 5 pairs", () => {
    expect(probe(...Array.from({ length: 8 }, (_, index) => span("p", `text ${index}`, at(0, 0, 100)))).overlap).toHaveLength(5);
  });
});

describe("TEXT_LAYOUT: a placeholder that its field cuts", () => {
  /** A field with a padding of 10 px on each side. The placeholder "Find a word" is 110 px wide. */
  const field = (width: number, options?: ElementOptions) => el("input.find", [], { placeholder: "Find a word", box: at(0, 0, width), ...options });

  it("finds a placeholder that is wider than the field without its padding, and passes one that fits", () => {
    expect(probe(field(120)).placeholder).toEqual([`input.find "Find a word": 110 px of text in 100 px`]);
    expect(probe(field(130)).placeholder).toEqual([]);
  });

  it("adds the space between the letters", () => {
    expect(probe(field(130, { style: { letterSpacing: "1px" } })).placeholder).toEqual([`input.find "Find a word": 121 px of text in 110 px`]);
  });

  it("does not count a hidden field, an ellipsis, a marked field, a type with no placeholder or a field with no hint", () => {
    const fields = [
      field(60, { style: { visibility: "hidden" } }),
      field(60, { style: { textOverflow: "ellipsis" } }),
      field(60, { data: ["data-overflow-ok"] }),
      field(60, { type: "checkbox" }),
      field(60, { placeholder: "" }),
    ];
    expect(probe(...fields).placeholder).toEqual([]);
  });

  it("gives at most 5 fields", () => {
    expect(probe(...Array.from({ length: 8 }, () => field(60))).placeholder).toHaveLength(5);
  });
});

describe("textLayoutProblems and the mode", () => {
  it("gives each text and each pair as a problem with the way to correct it", () => {
    expect(textLayoutProblems({ under: [`span "a" from -14`], overlap: [`p "b" on p "c" at 1,2`] })).toEqual([
      `text starts past the left edge of the screen: span "a" from -14. Move the text into the screen, or add data-overflow-ok to its box.`,
      `two texts overlap: p "b" on p "c" at 1,2. Give each text its own space, or add data-overlap-ok to its box.`,
    ]);
    expect(textLayoutProblems({ under: [], overlap: [] })).toEqual([]);
    expect(textLayoutProblems({ under: [], overlap: [], placeholder: ["input#find"] })).toEqual([
      "a field cuts its placeholder: input#find. Make the field wider or the words shorter, or add data-overflow-ok to the field.",
    ]);
  });

  it("reads the field sitePages.textLayout, and refuses a wrong mode of the field or of --text-layout with code 2", async () => {
    const folder = mkdtempSync(join(tmpdir(), "text-layout-"));
    try {
      expect(readTextLayoutMode(folder)).toBe("report");
      writeFileSync(join(folder, "package.json"), JSON.stringify({ sitePages: { textLayout: "fail" } }));
      expect(readTextLayoutMode(folder)).toBe("fail");
      const err: string[] = [];
      const run = (...argv: string[]) => runCheckCli(["--url", "http://127.0.0.1:9/", ...argv], { cwd: folder, env: {}, stdout: () => {}, stderr: (text) => err.push(text) });
      expect(await run("--text-layout", "warn")).toBe(2);
      expect(err.join("")).toContain(`--text-layout must be fail, report or off, not "warn"`);
      writeFileSync(join(folder, "package.json"), JSON.stringify({ sitePages: { textLayout: true } }));
      expect(await run()).toBe(2);
      expect(err.join("")).toContain("the field sitePages.textLayout of package.json must be fail, report or off, not true");
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
