/**
 * The floor of text for a reader with no script. A search robot, a link preview and a reader app read the HTML of a page,
 * and many of them start no script. An app that writes all its text with a script gives them an empty page.
 *
 * The site check reads the HTML of each page and finds a page with no `h1` or with less than `NO_SCRIPT_MIN_CHARS` characters of text.
 *
 * The mode `report` gives the problems in `noScript` of the view, and the view does not fail. The mode `fail` fails the view, and
 * the mode `off` skips the read. The command has the default `report` before the day `NO_SCRIPT_FAILS_FROM`, and `fail` from that
 * day. A site chooses its mode with the field `sitePages.noScript` of its package.json, or with `--no-script`.
 *
 * The functions of the measure have no I/O, so the tests call them with no browser. The scan of the HTML is `scanHtml` of `@mark1russell7/text`.
 * It is linear in the length of the HTML. Thus a page with many starts of a comment and no end does not stop the check.
 */
import { scanHtml } from "@mark1russell7/text/html";
import { readModeField } from "./mode-field.ts";

/** What a page with too little text in its HTML does: `fail` fails the view, `report` gives it only, and `off` skips the read. */
export type NoScriptMode = "fail" | "report" | "off";

/** The modes, for the CLI and package.json. */
export const NO_SCRIPT_MODES: readonly NoScriptMode[] = ["fail", "report", "off"];

/** The first day, in UTC, on which the command fails a page with too little text in its HTML, for a site that gives no mode. */
export const NO_SCRIPT_FAILS_FROM = "2027-01-15";

/** This function reads the field `sitePages.noScript` of the package.json in `cwd`. No field gives the default of the day `now`. */
export function readNoScriptMode(cwd: string, now: Date = new Date()): NoScriptMode | Error {
  return readModeField(cwd, "noScript", NO_SCRIPT_MODES, now.toISOString().slice(0, 10) < NO_SCRIPT_FAILS_FROM ? "report" : "fail");
}

/**
 * The least number of characters of text in the HTML of a page, with no script.
 *
 * The value comes from a dry run over the live HTML of 185 pages of 54 sites on 2026-11-16. The site check examines 179 of
 * them. Of those 179 pages, the least has 209 characters, the 5th percentile has 297 and the median has 2065. Thus the floor
 * of 200 fails no page of the check on that date, but it fails an empty shell with only a root element. A floor near the 5th
 * percentile fails good short pages, for example the Releases page of a new package (292 characters).
 */
export const NO_SCRIPT_MIN_CHARS = 200;

/** The text that the HTML of a page gives to a reader with no script. */
export interface NoScriptText {
  /** True when the HTML has an `h1` element outside the parts that do not count. */
  readonly h1: boolean;
  /** The number of characters of text. Each run of white space and each character reference counts as one character. */
  readonly chars: number;
}

/**
 * The elements whose content does not count. The head is not on the page. A script and a template show no text. The text in
 * `noscript` is often only "Turn on JavaScript", so it does not count either.
 */
const NOT_TEXT: readonly string[] = ["head", "script", "style", "template", "noscript"];

/**
 * This function gives the `h1` and the number of characters of text of an HTML document, with no script. The scan of the
 * HTML is `scanHtml` of `@mark1russell7/text`, with the elements of `NOT_TEXT` skipped. Thus a ">" in a quoted value of
 * an attribute does not end its tag.
 */
export function noScriptText(html: string): NoScriptText {
  const { text, elements } = scanHtml(html, { skip: NOT_TEXT });
  const plain = text
    .replace(/&(?:#\d+|#x[\da-f]+|[a-z][a-z\d]*);/gi, "x")
    .replace(/\s+/g, " ")
    .trim();
  return { h1: elements.some((element) => element.name === "h1"), chars: [...plain].length };
}

/** This function gives the problems of the floor of text of an HTML document. An empty list means that the document passes. */
export function noScriptProblems(html: string, minChars: number = NO_SCRIPT_MIN_CHARS): string[] {
  const { h1, chars } = noScriptText(html);
  const problems: string[] = [];
  if (!h1) problems.push("with no script, the HTML of the page has no h1. Put the title of the page in an h1 of the HTML.");
  if (chars < minChars) {
    problems.push(`with no script, the HTML of the page has ${String(chars)} characters of text, less than ${String(minChars)}. Put the main text of the page in its HTML.`);
  }
  return problems;
}
