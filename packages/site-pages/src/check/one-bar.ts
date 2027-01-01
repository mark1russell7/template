/**
 * The bar probe of the site check. Each page has one bar at its top: the site bar, the head of the kit or a head of the site. Two
 * bars take the first screen of a phone, and a page with none gives no way to the rest of the site. Two bars come when a site
 * keeps its own head and the build adds the site bar.
 *
 * The mode `report`, the default, gives the problem in `oneBar` of the view, and the view does not fail. A site turns the
 * failure on with the field `sitePages.oneBar` of its package.json, or with `--one-bar fail`. The mode `off` skips the probe.
 */
import { ELEMENT_NAME } from "./measure.ts";
import { readModeField } from "./mode-field.ts";

/** What a wrong number of bars does: `fail` fails the view, `report` gives the problem only, and `off` skips the probe. */
export type OneBarMode = "fail" | "report" | "off";

/** The modes, for the CLI and package.json. */
export const ONE_BAR_MODES: readonly OneBarMode[] = ["fail", "report", "off"];

/**
 * This page expression gives the name of each bar that shows. A bar is the site bar (`data-site-bar`), or a `header` element of
 * the page. A `header` in an article, a section, an aside or the main part is not a bar. A bar in a bar is one bar.
 */
export const BARS: string = `(() => {
  const name = ${ELEMENT_NAME};
  const all = [...document.querySelectorAll('[data-site-bar], header, [role="banner"]')].filter((e) =>
    (e.hasAttribute("data-site-bar") || e.closest("main, article, section, aside, dialog, [role=main], [role=dialog]") === null) &&
    e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && e.getBoundingClientRect().height > 1);
  return all.filter((e) => !all.some((other) => other !== e && other.contains(e))).map(name);
})()`;

/** This function gives the problem of the bars of a page, or an empty list for one bar. */
export function oneBarProblems(bars: readonly string[]): string[] {
  if (bars.length === 1) return [];
  if (bars.length === 0) return ["the page has no bar at its top: no site bar and no header element. Use SiteHead of the React kit, or the site bar."];
  return [`the page has ${String(bars.length)} bars at its top: ${bars.join(", ")}. Keep one: the site bar or the head of the site.`];
}

/**
 * This function reads the mode from the field `sitePages.oneBar` of the package.json in `cwd`. No file or no field gives
 * `report`. A field with another value gives an Error.
 */
export function readOneBarMode(cwd: string): OneBarMode | Error {
  return readModeField(cwd, "oneBar", ONE_BAR_MODES, "report");
}
