/// <reference lib="dom" />
/**
 * The width rules of a page on a phone: the measure that operates in the page, and the problems of a measure. A page that is wider than
 * the screen moves sideways under the finger. Also, iOS Safari zooms into a text box whose text is smaller than 16 px.
 *
 * The site check has a measure of its own for the built pages (`site-pages check`). These rules are for the browser tests of an app: they
 * read the open shadow roots and the text boxes, and they need only `page.evaluate`.
 */

/** The widths of a phone, in CSS px, the narrowest first. */
export const PHONE_WIDTHS: readonly number[] = [320, 360, 390, 430];

/** The smallest text of a text box, in px. iOS Safari zooms into a text box with a smaller text at a tap. */
export const MIN_BOX_TEXT: number = 16;

/** The types of an input with no text. A tap on one of them does not zoom the page. */
export const NO_TEXT_TYPES: readonly string[] = ["checkbox", "radio", "range", "color", "file", "button", "submit", "reset", "image", "hidden"];

/** The screens of the phone rules: a narrow screen, or a screen that a finger operates. */
const PHONE_MEDIA = "@media (max-width:720px),(pointer:coarse)";

/**
 * The rule of the text boxes of a page on a phone. A frame has a document of its own, so it needs the rule too. The rule is
 * `!important`, because a page sets the text of its boxes with a class. A desktop keeps the text of the page. `1em` is the text size of
 * the parent, so a box in a larger text keeps the larger size.
 */
export const PHONE_BOX_CSS: string = `${PHONE_MEDIA}{${[`input${NO_TEXT_TYPES.map((type) => `:not([type=${type}])`).join("")}`, "textarea", "select"].join(",")}{font-size:max(${MIN_BOX_TEXT}px,1em)!important}}`;

/**
 * The rules that let the parts of a page shrink to the screen of a phone. Each rule is in `:where`, so each rule of the page itself wins.
 * - A part of a page in a grid or a flex row keeps `min-width: auto`, so one wide table widens the page. With 0 the part stays in its track.
 *   A `div` and an `li` are not in the list, because in a strip that scrolls they must keep their width.
 * - An image and a text box are not wider than their box.
 * - A word that is longer than its line breaks. `break-word` keeps the columns of a table, and `anywhere` makes them one letter wide.
 */
const PHONE_FLOW_CSS =
  `${PHONE_MEDIA}{:where(main,section,article,header,footer,figure,form,fieldset,details){min-width:0}` +
  ":where(img,video,input,textarea,select){max-width:100%}:where(body){overflow-wrap:break-word}}" +
  // A rule of its own: a browser with no ::details-content drops only this rule.
  `${PHONE_MEDIA}{:where(details)::details-content{min-width:0}}`;

/** The style of a page on a phone. A site puts it into the head, before the style of the page. */
export const PHONE_CSS: string = PHONE_BOX_CSS + PHONE_FLOW_CSS;

/** One element whose right edge is past the screen. */
export interface PastElement {
  readonly element: string;
  readonly right: number;
}

/** One text box with its text size in px. */
export interface TextBox {
  readonly element: string;
  readonly size: number;
}

/** One box with a scroll to the side: the width of its content and its own width, in px. */
export interface ScrollBox {
  readonly element: string;
  readonly content: number;
  readonly box: number;
}

/** The measure of a page at one width. */
export interface WidthMeasure {
  /** The width of the content of the page: `document.documentElement.scrollWidth`. */
  readonly scrollWidth: number;
  /** The width of the layout: `document.documentElement.clientWidth`. A page with no viewport meta has a layout of 980 px. */
  readonly clientWidth: number;
  readonly past: readonly PastElement[];
  readonly boxes: readonly TextBox[];
  /** The boxes that scroll to the side. The measure has them when its rules have `wide`. */
  readonly scrolls?: readonly ScrollBox[];
}

/** The parameters of a measure. `widthRules` gives them for a width. */
export interface WidthRules {
  readonly width: number;
  readonly minText: number;
  readonly noText: readonly string[];
  /** The selectors of the boxes that scroll to the side by design. With no list, the measure does not read the scrolling boxes. */
  readonly wide?: readonly string[];
}

/**
 * This function gives the parameters of `measureWidth` for a width: `page.evaluate(measureWidth, widthRules(390))`. With `wide`, the
 * measure also has each box that scrolls to the side and matches no selector of the list. An empty list asks for each such box.
 */
export function widthRules(width: number, wide?: readonly string[]): WidthRules {
  return { width, minText: MIN_BOX_TEXT, noText: NO_TEXT_TYPES, ...(wide === undefined ? {} : { wide }) };
}

/**
 * This function measures the page in the browser at `width`. Give it to `page.evaluate` of Playwright. It uses no name from outside,
 * because Playwright sends only its text to the page.
 * - An element counts only when no box between it and the page scrolls or clips its content. The root and the body do not count as
 *   such a box: `overflow-x: hidden` on the root hides the fault, and it does not repair it.
 * - Only the outermost element of a chain counts, so one fault gives one line.
 * - A text box counts also in a closed view, because a person can open the view.
 * - A box scrolls to the side when its content is wider than the box and a finger can move it. A box that only clips has no scroll. A
 *   text box is no such box, because its text moves with the cursor.
 */
export function measureWidth({ width, minText, noText, wide }: WidthRules): WidthMeasure {
  const root = document.documentElement;
  /** Each element of the page, also in the open shadow roots. */
  const all: Element[] = [];
  const walk = (from: ParentNode): void => {
    for (const e of from.querySelectorAll("*")) {
      all.push(e);
      if (e.shadowRoot) walk(e.shadowRoot);
    }
  };
  walk(document);
  const parentOf = (e: Element): Element | null => e.parentElement ?? ((e.getRootNode() as ShadowRoot).host ?? null);
  const name = (e: Element): string => {
    const one = (x: Element): string => {
      const classes = (x.getAttribute("class") ?? "").trim().split(/\s+/).filter(Boolean).slice(0, 2);
      return x.tagName.toLowerCase() + (x.id ? `#${x.id}` : "") + classes.map((c) => `.${c}`).join("");
    };
    const parent = parentOf(e);
    const own = parent && parent !== document.body && parent !== root ? `${one(parent)} > ${one(e)}` : one(e);
    // An element of a shadow root has the name of its host first, so the name tells which component has the fault.
    const host = (e.getRootNode() as ShadowRoot).host;
    return host && host !== parent ? `${one(host)} >> ${own}` : own;
  };
  const held = (e: Element): boolean => {
    const fixed = getComputedStyle(e).position === "fixed";
    for (let p = parentOf(e); !fixed && p && p !== document.body && p !== root; p = parentOf(p)) {
      const style = getComputedStyle(p);
      if (style.overflowX !== "visible") return true;
      if (style.position === "fixed") return false;
    }
    return false;
  };
  const out = new Set<Element>();
  const past: { element: string; right: number }[] = [];
  for (const e of all) {
    const box = e.getBoundingClientRect();
    if (box.width === 0 || box.height === 0 || box.right <= width + 1) continue;
    const style = getComputedStyle(e);
    if (style.visibility === "hidden" || style.display === "none" || held(e)) continue;
    out.add(e);
    const parent = parentOf(e);
    if (parent && out.has(parent)) continue;
    past.push({ element: name(e), right: Math.round(box.right) });
  }
  const boxes = all
    .filter((e) => /^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName) && !(e.tagName === "INPUT" && noText.includes((e as HTMLInputElement).type)))
    .map((e) => ({ element: name(e), size: Number.parseFloat(getComputedStyle(e).fontSize) }))
    .filter((box) => box.size < minText);
  const measure = { scrollWidth: root.scrollWidth, clientWidth: root.clientWidth, past, boxes };
  if (wide === undefined) return measure;
  const scrolls = all
    // The browser rounds the two widths, so a difference of 1 px is no scroll.
    .filter((e) => e !== root && e !== document.body && e.clientWidth > 0 && e.clientHeight > 0 && e.scrollWidth > e.clientWidth + 1)
    .filter((e) => {
      const style = getComputedStyle(e);
      return /^(auto|scroll)$/.test(style.overflowX) && style.visibility !== "hidden" && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName) && !wide.some((selector) => e.matches(selector));
    })
    .map((e) => ({ element: name(e), content: e.scrollWidth, box: e.clientWidth }));
  return { ...measure, scrolls };
}

/** This function gives the problems of a measure at `width`: one line for each kind of element, in a fixed order. An empty list is a pass. */
export function widthProblems(measure: WidthMeasure, width: number): string[] {
  const problems: string[] = [];
  if (measure.clientWidth !== width) problems.push(`the layout is ${measure.clientWidth} px wide, not ${width} px`);
  if (measure.scrollWidth > width) problems.push(`the page is ${measure.scrollWidth} px wide`);
  const edges = new Map<string, number>();
  for (const one of measure.past) edges.set(one.element, Math.max(one.right, edges.get(one.element) ?? 0));
  for (const [element, right] of edges) problems.push(`past the right edge: ${element}, right ${right}`);
  for (const line of new Set(measure.boxes.map((box) => `a text box under ${MIN_BOX_TEXT} px: ${box.element}, ${box.size} px`))) problems.push(line);
  return problems;
}

/**
 * This function gives the problems of the boxes that scroll to the side: one line for each kind of element, with its widest content. A
 * person on a phone does not see the hidden part of such a box. A box of `known` is a known fault, and it gives no line.
 */
export function scrollProblems(measure: WidthMeasure, known: readonly string[] = []): string[] {
  const kinds = new Map<string, ScrollBox>();
  for (const one of measure.scrolls ?? []) {
    const last = kinds.get(one.element);
    if (!known.includes(one.element) && (last === undefined || one.content - one.box > last.content - last.box)) kinds.set(one.element, one);
  }
  return [...kinds.values()].map(({ element, content, box }) => `a box scrolls to the side: ${element}, ${content} px in a box of ${box} px`);
}
