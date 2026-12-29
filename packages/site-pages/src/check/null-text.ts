/**
 * The probe of the text "null" and the text "undefined" of the site check. A write of a null value into a page shows that word, and
 * the page still opens, fits and logs nothing. This probe finds the word in the text that a person reads. The rule of the word is
 * `NULL_WORD` of the page probes (`../page-probes/null-text.ts`), so this check and a browser test of an app agree.
 *
 * The word is also correct in many texts, for example "the null hypothesis". So the mode `off` is the default. A site turns the probe
 * on with the field `sitePages.nullText` of its package.json, or with `--null-text`. The mode `report` gives the texts in `nullText`
 * of the view, and `fail` also fails the view.
 */
import { NULL_WORD, nullTexts } from "../page-probes/null-text.ts";
import { ELEMENT_NAME } from "./measure.ts";
import { readModeField } from "./mode-field.ts";

/** What the word null or undefined on a page does: `fail` fails the view, `report` gives it only, and `off` skips the probe. */
export type NullTextMode = "fail" | "report" | "off";

/** The modes, for the CLI and package.json. */
export const NULL_TEXT_MODES: readonly NullTextMode[] = ["fail", "report", "off"];

/** The most texts that one view gives. */
export const NULL_TEXT_LIMIT = 20;

/** The elements whose text is an example or no text of the page, and the elements that a site marks with `data-null-ok`. */
export const NULL_TEXT_SKIP: string = "pre, code, kbd, samp, script, style, template, noscript, [data-null-ok]";

/** One text of a page with the word null or undefined. */
export interface NullText {
  /** The name of the element: its tag, its id and its classes. */
  readonly element: string;
  /** The text of the element without the text of its child elements, or the value or the placeholder of a field. */
  readonly text: string;
}

/**
 * This page expression gives each `NullText` of the page, at most `NULL_TEXT_LIMIT`. It also reads each open shadow root, and the value
 * and the placeholder of each text field. It does not read a hidden element, a hidden field, a password or an element of
 * `NULL_TEXT_SKIP`. An element with `opacity: 0` is hidden too.
 */
export const NULL_TEXT: string = `(() => {
  const word = new RegExp(${JSON.stringify(NULL_WORD.source)});
  const skip = ${JSON.stringify(NULL_TEXT_SKIP)};
  const name = ${ELEMENT_NAME};
  const found = [];
  const look = (e, text) => {
    const line = text.replace(/\\s+/g, " ").trim();
    if (found.length < ${String(NULL_TEXT_LIMIT)} && word.test(line)) found.push({ element: name(e), text: line });
  };
  const visit = (e) => {
    if (e.matches(skip)) return;
    const seen = e.checkVisibility({ visibilityProperty: true, opacityProperty: true });
    if (e.localName === "input" || e.localName === "textarea") {
      if (seen && e.type !== "hidden" && e.type !== "password") for (const text of [e.value, e.placeholder]) look(e, text);
      return;
    }
    if (seen) look(e, [...e.childNodes].map((node) => (node.nodeType === 3 ? node.data : " ")).join(""));
    if (e.shadowRoot) for (const child of e.shadowRoot.children) visit(child);
    for (const child of e.children) visit(child);
  };
  visit(document.body);
  return found;
})()`;

/** This function gives the problem of each text, with the way to correct it. */
export function nullTextProblems(found: readonly NullText[]): string[] {
  return found.map(({ element, text }) => `the page shows the word null or undefined: ${element} "${nullTexts(text).join(" ")}". Give a text for the empty value, or add data-null-ok to the element.`);
}

/**
 * This function reads the mode from the field `sitePages.nullText` of the package.json in `cwd`. No file or no field gives `off`.
 * A field with another value gives an Error.
 */
export function readNullTextMode(cwd: string): NullTextMode | Error {
  return readModeField(cwd, "nullText", NULL_TEXT_MODES, "off");
}
