/**
 * The wide-font pass of the site check. A page can fit a phone in the fonts of one computer and not in the fonts of another.
 * On 2026-12-03 a site fitted 360 px on Windows. The Linux fonts of CI made it 373 px wide, because of long words in its cards.
 * After the measure of a view, the check gives each element of text a wide font. Then it measures the view again. A width
 * problem that shows only in the wide font is a page that fits by the width of its font, not by its layout. Each computer
 * finds it: the page fails before a computer with wider fonts shows it.
 *
 * The mode `report` gives the problems in `wideFont` of the view, and the view does not fail. The mode `fail` fails the view, and
 * the mode `off` skips the pass. The command has the default `report` before the day `WIDE_FONT_FAILS_FROM`, and `fail` from that
 * day. A site chooses its mode with the field `sitePages.wideFont` of its package.json, or with `--wide-font`.
 */
import { readModeField } from "./mode-field.ts";

/** What a width problem in the wide font does: `fail` fails the view, `report` gives it only, and `off` skips the pass. */
export type WideFontMode = "fail" | "report" | "off";

/** The modes, for the CLI and package.json. */
export const WIDE_FONT_MODES: readonly WideFontMode[] = ["fail", "report", "off"];

/**
 * The first day, in UTC, on which the command fails a page that fits only by the width of its fonts. It applies to a site that
 * gives no mode.
 *
 * On 2026-12-30, the site check read 64 public sites, and 4 sites had such a page. The day gives each of them time for its repair.
 */
export const WIDE_FONT_FAILS_FROM = "2027-01-25";

/**
 * The wide fonts, in order. Verdana is on Windows and macOS. DejaVu Sans, of almost the same width, is on most Linux systems,
 * also on the runners of GitHub. Both are approximately 10 % wider than Arial.
 */
export const WIDE_FONT_FAMILY = 'Verdana, "DejaVu Sans", "Bitstream Vera Sans", sans-serif';

/**
 * The fonts that the pass keeps, as a pattern of their names: monospace fonts and icon fonts. A code block keeps its columns,
 * and an icon font keeps its ligatures: in a text font, the icon `arrow_forward` is a long word.
 */
export const WIDE_FONT_KEEP = "mono|courier|consolas|menlo|icon|symbol|awesome|emoji|glyph";

/**
 * This page expression gives each HTML element of the body the wide font, with `!important`, in place of its own font. It keeps
 * each element whose computed font matches `WIDE_FONT_KEEP`. It reads each computed font before it changes one. Then it waits
 * for the fonts and two frames, and gives the count of the changed elements.
 */
export const WIDE_FONT: string = `(async () => {
  const keep = new RegExp(${JSON.stringify(WIDE_FONT_KEEP)}, "i");
  const body = document.body;
  if (!body) return 0;
  const changed = [body, ...body.querySelectorAll("*")].filter((element) => element instanceof HTMLElement && !keep.test(getComputedStyle(element).fontFamily));
  for (const element of changed) element.style.setProperty("font-family", ${JSON.stringify(WIDE_FONT_FAMILY)}, "important");
  if (document.fonts) await document.fonts.ready;
  await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  return changed.length;
})()`;

/** The problem of one width problem in the wide font. */
export function wideFontProblem(problem: string): string {
  return `in a wide font: ${problem}`;
}

/**
 * This function reads the mode from the field `sitePages.wideFont` of the package.json in `cwd`. No file or no field gives
 * `report` before the day `WIDE_FONT_FAILS_FROM`, and `fail` from that day. A field with another value gives an Error.
 */
export function readWideFontMode(cwd: string, now: Date = new Date()): WideFontMode | Error {
  return readModeField(cwd, "wideFont", WIDE_FONT_MODES, now.toISOString().slice(0, 10) < WIDE_FONT_FAILS_FROM ? "report" : "fail");
}
