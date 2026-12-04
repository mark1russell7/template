/**
 * The first-screen budget of the site check. The first screen of a view is the part of the page that a visitor sees before a
 * scroll. It has the width of the view and a height of 900 px, at the top of the page. The check counts four things in it:
 *
 * - `words`: the visible words, also the value or the placeholder of a field.
 * - `controls`: the buttons, fields, summaries and other elements that a visitor operates, but not the links.
 * - `links`: the links.
 * - `labels`: the words that a screen reader reads but a visitor does not see. These are the words of `aria-label`, `title`
 *   and `alt`, and the text of a box of 1 px or less, for example `.sr-only`.
 *
 * A budget gives the largest count of each kind for one page. A count over its limit at a width fails the check. With
 * `exact`, a count under its limit also fails, so the budget goes down with each gain. The budgets come from the field
 * `sitePages.screenBudget` of the package.json in the working folder, or from `--screen-budget`.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

/** The kinds of a count of a first screen, in the order of the log and the summary. */
export const SCREEN_KINDS = ["words", "controls", "links", "labels"] as const;

/** One kind of a count of a first screen. */
export type ScreenKind = (typeof SCREEN_KINDS)[number];

/** The counts of a first screen, by kind. */
export type ScreenCounts = Record<ScreenKind, number>;

/** The first screen of one view: the counts, and the first items of each count, for the text of a problem. */
export interface ScreenMeasure {
  counts: ScreenCounts;
  /** The first items of each kind: the words, the names of the controls, the targets of the links and the label words. */
  items: Record<ScreenKind, string[]>;
}

/** The budget of the first screen of one page. */
export interface ScreenBudget {
  /** The page, as the pages of the check give it, for example `/`. */
  page: string;
  /** The largest count of each kind. The check holds only the kinds that have a limit. */
  limits: Partial<ScreenCounts>;
  /** When true, a count under its limit also fails. Then the budget goes down with each gain. */
  exact: boolean;
}

/** The result of one budget of a first screen. */
export interface ScreenResult {
  page: string;
  limits: Partial<ScreenCounts>;
  exact: boolean;
  /** The largest count of each kind over the widths. It is undefined when no view of the page has a measure. */
  largest?: ScreenCounts | undefined;
  /** The counts of the first screen at each width. */
  widths: { width: number; counts: ScreenCounts }[];
  ok: boolean;
  problems: string[];
}

/** The largest number of items of each kind that the page expression gives. */
export const SCREEN_ITEM_LIMIT = 50;

/**
 * The source of a page function that gives the words of a text, each as its index and its text. A word is a segment of
 * `Intl.Segmenter` that is like a word. It is a run of letters or digits, with no space and no punctuation at its ends. Without
 * `Intl.Segmenter`, a word is a part between spaces with a letter or a digit.
 */
export const SCREEN_WORDS = `(text) => {
  const out = [];
  if (typeof Intl === "object" && typeof Intl.Segmenter === "function") {
    for (const part of new Intl.Segmenter(undefined, { granularity: "word" }).segment(text)) if (part.isWordLike) out.push([part.index, part.segment]);
    return out;
  }
  for (const match of text.matchAll(/\\S+/g)) if (/[\\p{L}\\p{N}]/u.test(match[0])) out.push([match.index, match[0]]);
  return out;
}`;

/** The elements that a visitor operates, apart from the links. */
const CONTROLS =
  'button,input:not([type="hidden"]),select,textarea,summary,[contenteditable]:not([contenteditable="false"]),[tabindex]:not([tabindex^="-"]),' +
  '[role="button"],[role="checkbox"],[role="radio"],[role="switch"],[role="tab"],[role="menuitem"],[role="menuitemcheckbox"],' +
  '[role="menuitemradio"],[role="option"],[role="slider"],[role="spinbutton"],[role="combobox"],[role="textbox"],[role="searchbox"]';

/** The links. */
const LINKS = 'a[href],area[href],[role="link"]';

/**
 * This page expression gives the `ScreenMeasure` of the first screen of the page, after the
 * load. It walks the body and each open shadow root. The check evaluates it at the top of the page.
 *
 * - The visible box of a text or an element is the screen, cut by each box that clips it. The clips are the overflow of an
 *   ancestor, `clip`, `clip-path: inset()` and `contain: paint`. An absolute box escapes the clips of its static ancestors. A fixed box
 *   escapes all of them.
 * - A hidden element does not count: `display: none`, `visibility: hidden`, `opacity: 0` or the content of a closed `details`.
 * - A text node that is all in its visible box gives each word. A text node that crosses an edge gives each word whose center
 *   is in the box.
 * - A text whose clip is a box of 1 px or less gives label words, when the box is in the first screen.
 */
export const SCREEN_COUNTS: string = `(() => {
  const words = ${SCREEN_WORDS};
  const counts = { words: 0, controls: 0, links: 0, labels: 0 };
  const items = { words: [], controls: [], links: [], labels: [] };
  const root = document.documentElement;
  const body = document.body;
  if (!body) return { counts, items };
  const view = { left: 0, top: 0, right: root.clientWidth || innerWidth, bottom: innerHeight };
  const add = (kind, item) => {
    counts[kind] += 1;
    if (items[kind].length < ${String(SCREEN_ITEM_LIMIT)}) items[kind].push(item);
  };
  const cut = (a, b) => ({ left: Math.max(a.left, b.left), top: Math.max(a.top, b.top), right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom) });
  const shows = (box) => box.right - box.left > 1 && box.bottom - box.top > 1;
  // A box of 1 px or less, for example .sr-only. A box with a negative side is the cut of two clips that do not meet: no label.
  const thin = (box) => box.right >= box.left && box.bottom >= box.top && (box.right - box.left <= 1 || box.bottom - box.top <= 1);
  const touches = (box) => box.left <= view.right && box.right >= view.left && box.top <= view.bottom && box.bottom >= view.top;
  const parentOf = (node) => node.assignedSlot ?? node.parentElement ?? (node.parentNode instanceof ShadowRoot ? node.parentNode.host : null);
  const px = (value, size) => (value.endsWith("%") ? (parseFloat(value) / 100) * size : parseFloat(value) || 0);
  const edge = (r) => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
  // The box that an element cuts from itself and its content: clip and clip-path. A shape that is not inset() cuts at the border box.
  const selfClip = (style, r) => {
    let box;
    if (style.clip && style.clip !== "auto" && (style.position === "absolute" || style.position === "fixed")) {
      const parts = style.clip.replace(/^rect\\(|\\)$/g, "").split(/[\\s,]+/).filter(Boolean);
      if (parts.length === 4) {
        const at = (value, auto, start) => (value === "auto" ? auto : start + (parseFloat(value) || 0));
        box = { top: at(parts[0], r.top, r.top), right: at(parts[1], r.right, r.left), bottom: at(parts[2], r.bottom, r.top), left: at(parts[3], r.left, r.left) };
      }
    }
    if (style.clipPath && style.clipPath !== "none") {
      let shape = edge(r);
      const inset = /^inset\\(([^)]*)\\)/.exec(style.clipPath);
      if (inset) {
        const [top = "0", right = top, bottom = top, left = right] = inset[1].split(/\\s+round\\s+/)[0].trim().split(/\\s+/);
        const width = r.right - r.left;
        const height = r.bottom - r.top;
        shape = { top: r.top + px(top, height), right: r.right - px(right, width), bottom: r.bottom - px(bottom, height), left: r.left + px(left, width) };
      }
      box = box ? cut(box, shape) : shape;
    }
    return box;
  };
  // The box that an element cuts from its content: its border box, on each axis that does not show overflow.
  const contentClip = (style, r) => {
    const paint = /paint|strict|content/.test(style.contain || "");
    const x = paint || style.overflowX !== "visible";
    const y = paint || style.overflowY !== "visible";
    if (!x && !y) return undefined;
    return { left: x ? r.left : -Infinity, right: x ? r.right : Infinity, top: y ? r.top : -Infinity, bottom: y ? r.bottom : Infinity };
  };
  // The part of the page where the content of an element can show: the cut of its own clips and of the clips of each ancestor.
  const chains = new Map();
  const contentBox = (element) => {
    const known = chains.get(element);
    if (known) return known;
    let box = { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity };
    let escape = false;
    for (let e = element; e && e !== body && e !== root; e = parentOf(e)) {
      const style = getComputedStyle(e);
      if (escape && style.position === "static") continue;
      const r = e.getBoundingClientRect();
      const own = selfClip(style, r);
      if (own) box = cut(box, own);
      const content = contentClip(style, r);
      if (content) box = cut(box, content);
      if (style.position === "fixed") break;
      escape = style.position === "absolute";
    }
    chains.set(element, box);
    return box;
  };
  // The visible box of an element: its border box, cut by its own clips and by the content box of the ancestor that clips it.
  const boxOf = (element) => {
    const style = getComputedStyle(element);
    const r = element.getBoundingClientRect();
    let box = edge(r);
    const own = selfClip(style, r);
    if (own) box = cut(box, own);
    if (style.position === "fixed") return box;
    let parent = parentOf(element);
    if (style.position === "absolute") while (parent && parent !== body && parent !== root && getComputedStyle(parent).position === "static") parent = parentOf(parent);
    return parent && parent !== body && parent !== root ? cut(box, contentBox(parent)) : box;
  };
  // An element with display: contents has no box, so the check reads the visibility of the first ancestor with a box.
  const visible = (element) => {
    let e = element;
    while (e && getComputedStyle(e).display === "contents") e = parentOf(e);
    if (!e || getComputedStyle(element).visibility !== "visible") return false;
    return typeof e.checkVisibility !== "function" || e.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  };
  const name = (e) => e.localName + (e.id ? "#" + e.id : "");
  const TEXT_FIELD = /^(text|search|email|url|tel|number|date|datetime-local|month|week|time)$/;
  const fieldText = (e) => {
    if (e.localName === "select") return [...e.selectedOptions].map((option) => option.text).join(" ");
    if (e.localName === "textarea") return e.value || e.placeholder || "";
    if (e.localName !== "input") return "";
    if (/^(button|submit|reset)$/.test(e.type)) return e.value;
    return TEXT_FIELD.test(e.type) ? e.value || e.placeholder || "" : "";
  };
  const element = (e) => {
    const link = e.matches(${JSON.stringify(LINKS)});
    const control = !link && e.matches(${JSON.stringify(CONTROLS)});
    const labelled = e.hasAttribute("aria-label") || e.hasAttribute("title") || e.hasAttribute("alt");
    if (!link && !control && !labelled) return;
    if (!visible(e)) return;
    const box = boxOf(e);
    const seen = shows(cut(box, view));
    if (seen) {
      if (link) add("links", e.getAttribute("href") ?? name(e));
      if (control) add("controls", name(e));
      for (const [, word] of words(fieldText(e))) add("words", word);
    }
    if (seen || (thin(box) && touches(box))) {
      for (const attribute of ["aria-label", "title", "alt"]) for (const [, word] of words(e.getAttribute(attribute) ?? "")) add("labels", word);
    }
  };
  const SKIP = new Set(["script", "style", "template", "noscript", "textarea", "option", "optgroup", "select", "title", "desc"]);
  const range = document.createRange();
  const centerIn = (r, box) => {
    const x = (r.left + r.right) / 2;
    const y = (r.top + r.bottom) / 2;
    return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
  };
  const text = (node) => {
    const parent = parentOf(node);
    if (!parent || SKIP.has(parent.localName) || !/\\S/.test(node.data)) return;
    const list = words(node.data);
    if (list.length === 0 || !visible(parent)) return;
    const chain = contentBox(parent);
    if (thin(chain)) {
      if (touches(chain)) for (const [, word] of list) add("labels", word);
      return;
    }
    const box = cut(chain, view);
    if (!shows(box)) return;
    range.selectNodeContents(node);
    const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
    const meets = (r) => r.right > box.left && r.left < box.right && r.bottom > box.top && r.top < box.bottom;
    if (!rects.some(meets)) return;
    const inside = (r) => r.left >= box.left - 0.5 && r.right <= box.right + 0.5 && r.top >= box.top - 0.5 && r.bottom <= box.bottom + 0.5;
    if (rects.every(inside)) {
      for (const [, word] of list) add("words", word);
      return;
    }
    for (const [index, word] of list) {
      range.setStart(node, index);
      range.setEnd(node, index + word.length);
      const first = [...range.getClientRects()].find((r) => r.width > 0 && r.height > 0);
      if (first && centerIn(first, box)) add("words", word);
    }
  };
  const walk = (start) => {
    const walker = document.createTreeWalker(start, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.nodeType === Node.TEXT_NODE) {
        text(node);
        continue;
      }
      element(node);
      if (node.shadowRoot) walk(node.shadowRoot);
    }
  };
  walk(body);
  return { counts, items };
})()`;

/** The noun of a kind, for one item and for more items. */
const NOUNS: Record<ScreenKind, [string, string]> = {
  words: ["word", "words"],
  controls: ["control", "controls"],
  links: ["link", "links"],
  labels: ["label word", "label words"],
};

/** This function gives a count with the noun of its kind, for example `1 word` or `3 label words`. */
export function screenCount(kind: ScreenKind, count: number): string {
  return `${count} ${NOUNS[kind][count === 1 ? 0 : 1]}`;
}

/** The kinds as the CLI and package.json write them, with the field `exact`. */
const FIELDS = new Set<string>([...SCREEN_KINDS, "exact"]);

/**
 * This function makes a budget from a page and an object of limits. A limit is a whole number from 0. The field `exact` is a
 * boolean. Another field, no limit or a bad value gives an Error. `where` names the source in the text of an Error.
 */
export function screenBudget(page: string, value: unknown, where: string): ScreenBudget | Error {
  if (!page.startsWith("/") || page.includes(":") || page.includes("\\")) return new Error(`${where}: a page is a path from the site home that starts with /, not ${JSON.stringify(page)}`);
  if (typeof value !== "object" || value === null || Array.isArray(value)) return new Error(`${where}: the budget of ${page} must be an object of limits, not ${JSON.stringify(value)}`);
  const limits: Partial<ScreenCounts> = {};
  let exact = false;
  for (const [key, limit] of Object.entries(value)) {
    if (!FIELDS.has(key)) return new Error(`${where}: the budget of ${page} has the field ${JSON.stringify(key)}. The fields are ${[...FIELDS].join(", ")}`);
    if (key === "exact") {
      if (typeof limit !== "boolean") return new Error(`${where}: the field exact of the budget of ${page} must be true or false, not ${JSON.stringify(limit)}`);
      exact = limit;
      continue;
    }
    if (typeof limit !== "number" || !Number.isSafeInteger(limit) || limit < 0) return new Error(`${where}: the limit ${key} of the budget of ${page} must be a whole number from 0, not ${JSON.stringify(limit)}`);
    limits[key as ScreenKind] = limit;
  }
  if (Object.keys(limits).length === 0) return new Error(`${where}: the budget of ${page} has no limit. Give one or more of ${SCREEN_KINDS.join(", ")}`);
  return { page, limits, exact };
}

/**
 * This function parses one value of `--screen-budget`: `<page>=<kind>:<count>,...`, with `exact` as an optional last part.
 * An example is `/=words:1,controls:1,links:1,labels:15,exact`. A bad value gives an Error.
 */
export function parseScreenBudget(entry: string): ScreenBudget | Error {
  const where = "--screen-budget";
  const split = entry.indexOf("=");
  if (split <= 0) return new Error(`${where} must be <page>=<kind>:<count>,..., not ${JSON.stringify(entry)}`);
  const page = entry.slice(0, split).trim();
  const value: Record<string, number | boolean> = {};
  for (const part of entry.slice(split + 1).split(",").map((text) => text.trim())) {
    if (part === "exact") {
      value["exact"] = true;
      continue;
    }
    const match = /^([a-z]+):(\d+)$/.exec(part);
    if (match === null) return new Error(`${where}: the part ${JSON.stringify(part)} of ${JSON.stringify(entry)} must be <kind>:<count> or exact`);
    const [, key = "", count = ""] = match;
    if (Object.hasOwn(value, key)) return new Error(`${where}: ${JSON.stringify(entry)} gives the limit ${key} two times`);
    value[key] = Number(count);
  }
  return screenBudget(page, value, where);
}

/**
 * This function reads the budgets from the field `sitePages.screenBudget` of the package.json in `cwd`: an object from a page to
 * its limits, for example `{ "/": { "words": 1, "links": 1, "exact": true } }`. No file, no JSON or no field gives no budget.
 * A bad field gives an Error.
 */
export function readScreenBudgets(cwd: string): ScreenBudget[] | Error {
  let manifest: unknown;
  try {
    manifest = JSON.parse(readFileSync(join(cwd, "package.json"), "utf8"));
  } catch {
    return [];
  }
  const pages = typeof manifest === "object" && manifest !== null ? (manifest as { sitePages?: unknown }).sitePages : undefined;
  const value = typeof pages === "object" && pages !== null ? (pages as { screenBudget?: unknown }).screenBudget : undefined;
  if (value === undefined) return [];
  const where = "the field sitePages.screenBudget of package.json";
  if (typeof value !== "object" || value === null || Array.isArray(value)) return new Error(`${where} must be an object from a page to its limits, not ${JSON.stringify(value)}`);
  const budgets: ScreenBudget[] = [];
  for (const [page, limits] of Object.entries(value)) {
    const budget = screenBudget(page, limits, where);
    if (budget instanceof Error) return budget;
    budgets.push(budget);
  }
  return budgets;
}

/** The fields of a view that the budgets read. */
export interface ScreenView {
  page: string;
  width: number;
  screen?: ScreenMeasure | undefined;
}

/** This function gives the first items of a list as quoted text, with the count of the others. */
function quoted(items: readonly string[], count: number): string {
  const shown = items.slice(0, 8).map((item) => JSON.stringify(item.length > 60 ? `${item.slice(0, 59)}…` : item));
  return count > shown.length ? `${shown.join(", ")} and ${count - shown.length} more` : shown.join(", ");
}

/**
 * This function gives the result of each budget over the views of the check. The views of a page with a measure give the
 * counts of each width. A count over its limit at a width is a problem of that width. With `exact`, a largest count under its
 * limit is a problem too. A budget with no measured view of its page fails.
 */
export function screenResults(budgets: readonly ScreenBudget[], views: readonly ScreenView[]): ScreenResult[] {
  return budgets.map((budget) => {
    const measured = views.filter((view): view is ScreenView & { screen: ScreenMeasure } => view.page === budget.page && view.screen !== undefined);
    const widths = measured.map((view) => ({ width: view.width, counts: view.screen.counts }));
    const problems: string[] = [];
    if (measured.length === 0) {
      problems.push(`the check measured no first screen of ${budget.page}: each view of the page failed before the count`);
      return { page: budget.page, limits: budget.limits, exact: budget.exact, widths, ok: false, problems };
    }
    const largest = Object.fromEntries(SCREEN_KINDS.map((kind) => [kind, Math.max(...widths.map((entry) => entry.counts[kind]))])) as ScreenCounts;
    for (const kind of SCREEN_KINDS) {
      const limit = budget.limits[kind];
      if (limit === undefined) continue;
      for (const view of measured) {
        const count = view.screen.counts[kind];
        if (count > limit) problems.push(`the first screen of ${budget.page} at ${view.width} px has ${screenCount(kind, count)}, over the budget of ${limit}: ${quoted(view.screen.items[kind], count)}`);
      }
      if (budget.exact && largest[kind] < limit) {
        problems.push(`the first screen of ${budget.page} has at most ${screenCount(kind, largest[kind])}, under the budget of ${limit}: lower the budget to ${largest[kind]}, so the gain holds`);
      }
    }
    return { page: budget.page, limits: budget.limits, exact: budget.exact, largest, widths, ok: problems.length === 0, problems };
  });
}

/** This function gives a count and its limit, for example `3/5`, or the count alone when the kind has no limit. */
export function screenCell(result: ScreenResult, kind: ScreenKind): string {
  const count = result.largest === undefined ? "-" : String(result.largest[kind]);
  const limit = result.limits[kind];
  return limit === undefined ? count : `${count}/${limit}`;
}

/** This function gives the log line of the result of one budget. */
export function screenLine(result: ScreenResult): string {
  const counts = SCREEN_KINDS.map((kind) => `${kind} ${screenCell(result, kind)}`).join(", ");
  const problems = result.problems.length > 0 ? `\n  - ${result.problems.join("\n  - ")}` : "";
  return `${result.ok ? "PASS" : "FAIL"} first screen ${result.page}${result.exact ? " (exact)" : ""}: ${counts}${problems}`;
}
