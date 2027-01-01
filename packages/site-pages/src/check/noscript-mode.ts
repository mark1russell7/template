/**
 * The modes and the floor of the text for a reader with no script (`noscript.ts`). The measure needs the package
 * `@mark1russell7/text`, and the site audit starts the check from its source with no install. Thus `check.ts` imports only
 * this file, and the command `site-pages` gives it the measure.
 *
 * The mode `report` gives the problems in `noScript` of the view, and the view does not fail. The mode `fail` fails the view, and
 * the mode `off` skips the read. The command has the default `report` before the day `NO_SCRIPT_FAILS_FROM`, and `fail` from that
 * day. A site chooses its mode with the field `sitePages.noScript` of its package.json, or with `--no-script`.
 */
import { readModeField } from "./mode-field.ts";

/** The measure of the HTML of a page (`noScriptProblems` of `noscript.ts`): an empty list means that the HTML passes. */
export type NoScriptMeasure = (html: string, minChars: number) => string[];

/** What a page with too little text in its HTML does: `fail` fails the view, `report` gives it only, and `off` skips the read. */
export type NoScriptMode = "fail" | "report" | "off";

/** The modes, for the CLI and package.json. */
export const NO_SCRIPT_MODES: readonly NoScriptMode[] = ["fail", "report", "off"];

/** The first day, in UTC, on which the command fails such a page. It applies to a site that gives no mode. */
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
