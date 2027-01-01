/**
 * The probe of the main element of the site check. A page with a header and an empty `<main>` shows text, so the check of the text of
 * the page passes. This probe finds such a page, for example when the script of its content did not start.
 *
 * The mode `report`, the default, gives the problem in `mainText` of the view, and the view does not fail. A site turns the
 * failure on with the field `sitePages.mainText` of its package.json, or with `--main-text fail`. The mode `off` skips the probe.
 */
import { readModeField } from "./mode-field.ts";

/** What a page with no text in a main element does: `fail` fails the view, `report` gives it only, and `off` skips the probe. */
export type MainTextMode = "fail" | "report" | "off";

/** The modes, for the CLI and package.json. */
export const MAIN_TEXT_MODES: readonly MainTextMode[] = ["fail", "report", "off"];

/** The main elements that the page shows, and the characters of their text. */
export interface MainText {
  /** The number of the `main` elements and the elements with `role="main"` that the page shows. */
  readonly shown: number;
  /** The number of characters of the visible text of these elements. */
  readonly text: number;
}

/**
 * This expression counts the main elements of the page and the characters of their text. An element that the page hides does
 * not count, because the browser gives the text of a hidden element too.
 */
export const MAIN_TEXT: string = `(() => {
  const shown = [...document.querySelectorAll('main, [role="main"]')].filter((e) => e.checkVisibility());
  return { shown: shown.length, text: shown.reduce((sum, e) => sum + e.innerText.trim().length, 0) };
})()`;

/** This function gives the problem of the main element of a page: no such element, or one with no text. */
export function mainTextProblems({ shown, text }: MainText): string[] {
  if (shown === 0) return ["the page shows no main element"];
  return text === 0 ? ["the main element shows no text"] : [];
}

/** This function reads the field `sitePages.mainText` of the package.json in `cwd`. */
export function readMainTextMode(cwd: string): MainTextMode | Error {
  return readModeField(cwd, "mainText", MAIN_TEXT_MODES, "report");
}
