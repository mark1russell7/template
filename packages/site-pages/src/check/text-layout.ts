/**
 * The text probe of the site check. It finds three faults that the width of a page does not show, because the page does not
 * scroll for them:
 *
 * - a text that starts past the left edge of the screen: a page does not scroll to the left,
 * - two texts that overlap: for example a badge that goes out of its column onto the text of the next column,
 * - a placeholder that its field cuts: the visitor sees only the start of the hint.
 *
 * The mode `report`, the default, gives the problems in `textLayout` of the view, and the view does not fail. A site turns the
 * failure on with the field `sitePages.textLayout` of its package.json, or with `--text-layout fail`. The mode `off` skips the
 * probe. A screenshot gate of another package can also evaluate `TEXT_LAYOUT` in its own page.
 */
import { PAGE_CLIPS } from "./clips.ts";
import { ELEMENT_NAME } from "./measure.ts";
import { readModeField } from "./mode-field.ts";

/** What a fault of the text probe does: `fail` fails the view, `report` gives it only, and `off` skips the probe. */
export type TextLayoutMode = "fail" | "report" | "off";

/** The modes, for the CLI and package.json. */
export const TEXT_LAYOUT_MODES: readonly TextLayoutMode[] = ["fail", "report", "off"];

/** The result of `TEXT_LAYOUT`. */
export interface TextLayout {
  /** The texts that start past the left edge of the screen, each with its element and its left side, at most 5. */
  under: string[];
  /** The pairs of texts that overlap, each with the two elements and the place, at most 5. */
  overlap: string[];
  /** The placeholders that are wider than their field, each with the field and the two widths, at most 5. */
  placeholder?: string[];
}

/** The largest number of texts of each kind that the page expression gives. */
export const TEXT_LAYOUT_LIMIT = 5;

/**
 * This page expression gives the `TextLayout` of the page. It reads the boxes of the lines of each text node, also in each open
 * shadow root. It cuts each box to the clips of its ancestors (`PAGE_CLIPS`), so the hidden part of a text does not count.
 * A hidden text and a text for a screen reader (`.sr`, `.sr-only`, `.visually-hidden`, `.skip`) do not count.
 *
 * A text counts as past the left edge when a line starts more than 1 px left of the screen. These texts do not count:
 * - a text in an element with `data-overflow-ok`, or in a box that a visitor scrolled to the right,
 * - a text fully left of the screen, in an absolute, fixed or moved box. A closed drawer and a skip link hide this way.
 *
 * Two texts overlap when their boxes share more than 2 px on each axis. A box of a line is cut to the height of its font, so
 * lines with a small line height do not count. These pairs do not count:
 * - two texts of one element, or of an element and an element in it,
 * - two texts of different layers. A fixed or sticky box, a dialog and a popover are layers that cover the page on purpose,
 * - a text in an element with `data-overlap-ok`,
 * - a box fully left of the page or above it.
 *
 * A placeholder of an `input` counts when its text is more than 1 px wider than the field without its padding. A canvas gives
 * the width of the text in the font of the placeholder. The field also counts when it has a value, because the visitor can
 * delete the value. These fields do not count:
 * - a hidden field, and a type with no placeholder, for example a checkbox,
 * - a field with `text-overflow` other than `clip`, or in an element with `data-overflow-ok`.
 */
export const TEXT_LAYOUT: string = `(() => {
  const root = document.documentElement;
  const body = document.body;
  if (!body) return { under: [], overlap: [], placeholder: [] };
  const name = ${ELEMENT_NAME};
  ${PAGE_CLIPS}
  const some = (element, test) => {
    for (let e = element; e; e = parentOf(e)) if (test(e)) return true;
    return false;
  };
  const forReader = (e) => e.matches(".sr,.sr-only,.visually-hidden,.skip");
  const moved = (e) => {
    const style = getComputedStyle(e);
    return style.position === "absolute" || style.position === "fixed" || (style.transform || "none") !== "none" || (style.translate || "none") !== "none";
  };
  const scrolled = (e) => e !== body && e !== root && e.scrollLeft > 0 && /auto|scroll/.test(getComputedStyle(e).overflowX);
  const layerOf = (element) => {
    for (let e = element; e && e !== body && e !== root; e = parentOf(e)) {
      const position = getComputedStyle(e).position;
      if (position === "fixed" || position === "sticky" || e.matches("dialog,[popover]")) return e;
    }
    return null;
  };
  const under = new Map();
  const cutHints = [];
  const boxes = [];
  let ruler;
  const hint = (field) => {
    const words = (field.placeholder || "").trim();
    if (words === "" || !/^(text|search|url|tel|email|password|number)$/.test(field.type) || cutHints.length >= ${String(TEXT_LAYOUT_LIMIT)}) return;
    const style = getComputedStyle(field);
    if (!visible(field) || field.clientWidth === 0 || style.textOverflow !== "clip" || some(field, (e) => forReader(e) || e.hasAttribute("data-overflow-ok"))) return;
    ruler ??= document.createElement("canvas").getContext("2d");
    if (!ruler) return;
    const font = getComputedStyle(field, "::placeholder");
    ruler.font = [font.fontStyle, font.fontWeight, font.fontSize, font.fontFamily].join(" ");
    const width = ruler.measureText(words).width + (parseFloat(font.letterSpacing) || 0) * words.length;
    const room = field.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0);
    if (width > room + 1) cutHints.push(name(field) + " " + JSON.stringify(words.slice(0, 30)) + ": " + Math.round(width) + " px of text in " + Math.round(room) + " px");
  };
  const range = document.createRange();
  const text = (node) => {
    const parent = parentOf(node);
    if (!parent || !/\\S/.test(node.data) || /^(script|style|template|noscript)$/.test(parent.localName)) return;
    if (!visible(parent) || some(parent, forReader)) return;
    range.selectNodeContents(node);
    const lines = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
    if (lines.length === 0) return;
    const clip = contentBox(parent);
    const owner = node.parentElement ?? parent;
    const label = name(owner) + " " + JSON.stringify(node.data.trim().replace(/\\s+/g, " ").slice(0, 30));
    const past = lines.filter((r) => r.left < -1 && shows(cut(edge(r), clip)) && (r.right > 0 || !some(parent, moved)));
    if (past.length > 0 && !under.has(owner) && !some(parent, (e) => e.hasAttribute("data-overflow-ok") || scrolled(e))) {
      under.set(owner, label + " from " + Math.round(Math.min(...past.map((r) => r.left))));
    }
    if (some(parent, (e) => e.hasAttribute("data-overlap-ok"))) return;
    const size = parseFloat(getComputedStyle(parent).fontSize) || 0;
    const layer = layerOf(parent);
    for (const r of lines) {
      // The box of a line is taller than its letters. Two lines with a small line height share this room, but no letter.
      const trim = size > 0 ? Math.max(0, (r.bottom - r.top - size) / 2) : 0;
      const box = cut({ left: r.left, top: r.top + trim, right: r.right, bottom: r.bottom - trim }, clip);
      const onPage = box.right + (globalThis.scrollX || 0) > 0 && box.bottom + (globalThis.scrollY || 0) > 0;
      if (onPage && box.right - box.left > 2 && box.bottom - box.top > 2) boxes.push({ ...box, owner, layer, label });
    }
  };
  const walk = (start) => {
    const walker = document.createTreeWalker(start, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.nodeType === Node.TEXT_NODE) text(node);
      else if (node.localName === "input") hint(node);
      else if (node.shadowRoot) walk(node.shadowRoot);
    }
  };
  walk(body);
  boxes.sort((a, b) => a.top - b.top);
  const overlap = [];
  for (let i = 0; i < boxes.length && overlap.length < ${String(TEXT_LAYOUT_LIMIT)}; i++) {
    const a = boxes[i];
    for (let j = i + 1; j < boxes.length && boxes[j].top < a.bottom - 2 && overlap.length < ${String(TEXT_LAYOUT_LIMIT)}; j++) {
      const b = boxes[j];
      if (a.layer !== b.layer || Math.min(a.right, b.right) - Math.max(a.left, b.left) <= 2 || Math.min(a.bottom, b.bottom) - b.top <= 2) continue;
      if (some(a.owner, (e) => e === b.owner) || some(b.owner, (e) => e === a.owner)) continue;
      overlap.push(a.label + " on " + b.label + " at " + Math.round(Math.max(a.left, b.left)) + "," + Math.round(b.top));
    }
  }
  return { under: [...under.values()].slice(0, ${String(TEXT_LAYOUT_LIMIT)}), overlap, placeholder: cutHints };
})()`;

/** This function gives the problems of a `TextLayout`, each with the way to correct it. */
export function textLayoutProblems(layout: TextLayout): string[] {
  return [
    ...layout.under.map((entry) => `text starts past the left edge of the screen: ${entry}. Move the text into the screen, or add data-overflow-ok to its box.`),
    ...layout.overlap.map((entry) => `two texts overlap: ${entry}. Give each text its own space, or add data-overlap-ok to its box.`),
    ...(layout.placeholder ?? []).map((entry) => `a field cuts its placeholder: ${entry}. Make the field wider or the words shorter, or add data-overflow-ok to the field.`),
  ];
}

/**
 * This function reads the mode from the field `sitePages.textLayout` of the package.json in `cwd`. No file or no field gives
 * `report`. A field with another value gives an Error.
 */
export function readTextLayoutMode(cwd: string): TextLayoutMode | Error {
  return readModeField(cwd, "textLayout", TEXT_LAYOUT_MODES, "report");
}
