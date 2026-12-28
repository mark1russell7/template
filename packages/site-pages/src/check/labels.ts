/**
 * The label probe of the site check. It finds a control whose accessible name leaves out its visible text. A visitor who
 * speaks the visible words to voice control gets no match for such a control (WCAG 2.5.3, "Label in Name").
 *
 * The probe is a copy of the rule `label-content-name-mismatch` of axe-core 4.14, because the site check starts with no
 * install. A test compares the copy with the real axe-core on the same page.
 *
 * The mode `report` gives the problems in `labels` of the view, and the view does not fail. The mode `fail` fails the view, and
 * the mode `off` skips the probe. The command has the default `report` before the day `LABELS_FAILS_FROM`, and `fail` from that
 * day. A site chooses its mode with the field `sitePages.labels` of its package.json, or with `--labels`.
 * A control of a package that the site cannot change goes to the accepted list `sitePages.labelsAccept`.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ELEMENT_NAME } from "./measure.ts";
import { readModeField } from "./mode-field.ts";

/** What a fault of the label probe does: `fail` fails the view, `report` gives it only, and `off` skips the probe. */
export type LabelMode = "fail" | "report" | "off";

/** The modes, for the CLI and package.json. */
export const LABEL_MODES: readonly LabelMode[] = ["fail", "report", "off"];

/**
 * The first day, in UTC, on which the command fails a page with such a control. It applies to a site that gives no mode.
 *
 * On 2026-12-28, a read of the 65 public sites at 360 and 1280 px found 21 sites with such a control. The read had at most 6
 * pages of each site. The day gives each of them four weeks for its repair.
 */
export const LABELS_FAILS_FROM = "2027-01-25";

/** A control with an accessible name that leaves out its visible text. */
export interface Label {
  /** The element: its tag, its id and its classes. */
  element: string;
  /** The accessible name, from `aria-labelledby` or `aria-label`. */
  label: string;
  /** The visible text. Text nodes join with no space between elements. */
  text: string;
}

/** An entry of the accepted list: a control that the site cannot change, with the reason. */
export interface AcceptedLabel {
  /** A CSS selector that matches the control. */
  readonly selector: string;
  /** Why the site accepts the control, for example a link to the issue of its package. */
  readonly reason: string;
}

/** The largest number of controls that the page expression gives. */
export const LABEL_LIMIT = 8;

/**
 * This function gives a page expression with the `Label` of each control that fails, without the accepted controls.
 *
 * A control counts when its role takes the name from its content and it has a label. It fails when the words of its
 * visible text are not together and in order in the label. A child with `aria-hidden` still counts as visible text.
 * These controls do not count, because axe cannot decide them:
 * - a control with a check role, for example `switch` or `checkbox`,
 * - a control with a text or a label of one letter, or of symbols only.
 *
 * The copy does not read an icon font, so the name of an icon in the text can give a false problem. `labelsAccept`
 * takes such a control.
 */
export function labelsExpression(accepted: readonly AcceptedLabel[] = []): string {
  return `(() => {
  const accepted = ${JSON.stringify(accepted.map((entry) => entry.selector))};
  const root = document.documentElement;
  const name = ${ELEMENT_NAME};
  const NAMED_BY_CONTENT = new Set(["button", "checkbox", "gridcell", "link", "menuitem", "menuitemcheckbox", "menuitemradio", "option", "radio", "switch", "tab", "treeitem"]);
  const VALUE_ROLES = new Set(["switch", "checkbox", "radio", "menuitemcheckbox", "menuitemradio"]);
  const roleOf = (e) => {
    const own = (e.getAttribute("role") ?? "").trim().split(/\\s+/)[0].toLowerCase();
    if (own !== "") return own;
    if (e.localName === "button") return "button";
    return (e.localName === "a" || e.localName === "area") && e.hasAttribute("href") ? "link" : "";
  };
  const onScreen = (e) => {
    if (getComputedStyle(e).visibility !== "visible") return false;
    for (let p = e; p && p !== root; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (s.display === "contents") continue;
      if (s.display === "none") return false;
      const r = p.getBoundingClientRect();
      if (r.width <= 1 || r.height <= 1) return false;
    }
    return true;
  };
  const visibleText = (e) => [...e.childNodes].map((c) => {
    if (c.nodeType === 3) return onScreen(e) ? c.nodeValue : "";
    if (c.nodeType !== 1) return "";
    return c.localName === "br" ? " " : visibleText(c);
  }).join("");
  const labelOf = (e) => {
    const ids = (e.getAttribute("aria-labelledby") ?? "").trim().split(/\\s+/).filter((id) => id !== "");
    const named = ids.map((id) => document.getElementById(id)?.textContent ?? "").join(" ").trim();
    return named !== "" ? named : (e.getAttribute("aria-label") ?? "").trim();
  };
  const SYMBOLS = /[\\u1D00-\\u1DFF\\u20A0-\\u20FF\\u2100-\\u27BF\\uE000-\\uF8FF\\p{Extended_Pictographic}\\p{P}]/gu;
  const readable = (text) => {
    const s = text.trim().toLowerCase();
    if (s === "" || s === "aa" || s === "abc" || (s.length === 1 && !/\\d/.test(s))) return false;
    return s.replace(SYMBOLS, " ").trim() !== "";
  };
  const words = (text) => {
    let s = text.toLowerCase().normalize("NFKD");
    for (let last; last !== s;) { last = s; s = s.replace(/\\([^()]*\\)/g, ""); }
    s = s.replace(/[^\\p{L}\\p{N}]/gu, " ").replace(/\\s+/g, " ").trim();
    return [...new Intl.Segmenter(undefined, { granularity: "word" }).segment(s)].map((part) => part.segment.trim()).filter((part) => part !== "");
  };
  const together = (all, some) => {
    for (let i = 0; i + some.length <= all.length; i += 1) if (some.every((word, j) => word === all[i + j])) return true;
    return false;
  };
  const labels = [];
  for (const e of document.querySelectorAll("[aria-label],[aria-labelledby]")) {
    const role = roleOf(e);
    if (!NAMED_BY_CONTENT.has(role) || VALUE_ROLES.has(role) || e.closest("[aria-hidden=true]") || !onScreen(e)) continue;
    const label = labelOf(e);
    const text = visibleText(e).replace(/\\s+/g, " ").trim();
    if (!readable(label) || !readable(text)) continue;
    const textWords = words(text);
    if (textWords.length === 0 || together(words(label), textWords)) continue;
    if (accepted.some((selector) => e.matches(selector))) continue;
    labels.push({ element: name(e), label: label.slice(0, 80), text: text.slice(0, 80) });
  }
  return labels.slice(0, ${String(LABEL_LIMIT)});
})()`;
}

/** This function gives the text of the problem of one control. */
export function labelProblem(label: Label): string {
  return `a label leaves out the visible text: ${label.element} has the label "${label.label}" and shows "${label.text}". Start the label with the visible text, and put a space between elements.`;
}

/**
 * This function reads the mode from the field `sitePages.labels` of the package.json in `cwd`. No file or no field gives the
 * default of the day `now`. A field with another value gives an Error.
 */
export function readLabelMode(cwd: string, now: Date = new Date()): LabelMode | Error {
  return readModeField(cwd, "labels", LABEL_MODES, now.toISOString().slice(0, 10) < LABELS_FAILS_FROM ? "report" : "fail");
}

/**
 * This function reads the accepted list from the field `sitePages.labelsAccept` of the package.json in `cwd`. No file or
 * no field gives an empty list. An entry with no selector or with no reason gives an Error.
 */
export function readAcceptedLabels(cwd: string): AcceptedLabel[] | Error {
  let manifest: { sitePages?: { labelsAccept?: unknown } | null } | null;
  try {
    manifest = JSON.parse(readFileSync(join(cwd, "package.json"), "utf8")) as typeof manifest;
  } catch {
    return [];
  }
  const value = manifest?.sitePages?.labelsAccept;
  if (value === undefined) return [];
  const filled = (entry: unknown): entry is string => typeof entry === "string" && entry.trim() !== "";
  if (!Array.isArray(value) || !value.every((entry: Partial<AcceptedLabel> | null) => filled(entry?.selector) && filled(entry?.reason))) {
    return new Error('the field sitePages.labelsAccept of package.json must be a list of { "selector": "...", "reason": "..." }');
  }
  return value.map(({ selector, reason }: AcceptedLabel) => ({ selector, reason }));
}
