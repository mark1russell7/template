/**
 * The check of the `404.html` of a built site. GitHub Pages serves this file for each unknown path. A copy of the
 * home page gives each wrong address the title of the home page. It also has no rule for search engines.
 *
 * The command has the default mode `report` before the day `NOT_FOUND_FAILS_FROM`, and `fail` from that day. A site chooses its
 * mode with the field `sitePages.notFound` of its package.json, or with `--not-found`.
 *
 * The code reads the files on disk. It needs no browser and no npm package.
 * The shared actions start the check with no install.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { readModeField } from "./mode-field.ts";

/** What a problem of `404.html` does: `fail` fails the check, `report` only reports it, and `off` skips the read. */
export type NotFoundMode = "fail" | "report" | "off";

/** The modes, for the CLI and package.json. */
export const NOT_FOUND_MODES: readonly NotFoundMode[] = ["fail", "report", "off"];

/**
 * The first day, in UTC, on which the command fails a site with such a `404.html`. It applies to a site that gives no mode.
 *
 * The page that `staticSitePlugin` writes by default has its own title and a `noindex` rule, so it passes on that day.
 */
export const NOT_FOUND_FAILS_FROM = "2027-01-25";

/** The result of the read of `404.html`. */
export interface NotFoundResult {
  /** The mode of the check. In the mode `report`, a problem does not fail the check. */
  mode: "fail" | "report";
  /** What is wrong with the file. The list is empty for a correct file. */
  problems: string[];
}

/** This function gives the value of an attribute of a tag, or undefined. The value has quotes, or it ends at a space. */
function attribute(tag: string, name: string): string | undefined {
  const match = new RegExp(`\\s${name}=(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, "i").exec(tag);
  return match?.[1] ?? match?.[2] ?? match?.[3];
}

/** This function tells if a page has a `robots` rule with the word `noindex` or `none`. */
export function hasNoindex(html: string): boolean {
  return (html.match(/<meta\s[^<>]*>/gi) ?? []).some((tag) => {
    const words = (attribute(tag, "content") ?? "").toLowerCase().split(",").map((word) => word.trim());
    return attribute(tag, "name")?.toLowerCase() === "robots" && (words.includes("noindex") || words.includes("none"));
  });
}

/** This function gives the text of the first title element of a page, or undefined. */
function titleOf(html: string): string | undefined {
  const open = /<title(?:\s[^<>]*)?>/i.exec(html);
  if (open === null) return undefined;
  const start = open.index + open[0].length;
  const end = html.toLowerCase().indexOf("</title", start);
  return end < 0 ? undefined : html.slice(start, end).trim();
}

/** This function gives the problems of a `404.html`: no `noindex` rule, or the title of the home page. */
export function notFoundProblems(html: string, home: string | undefined): string[] {
  const problems: string[] = [];
  if (!hasNoindex(html)) problems.push('404.html has no <meta name="robots" content="noindex" />. A search engine can keep a wrong address.');
  const title = titleOf(html);
  if (title === undefined || title === "") problems.push("404.html has no title.");
  else if (home !== undefined && title === titleOf(home)) problems.push(`404.html has the title of the home page: "${title}". Give it a title of its own.`);
  return problems;
}

/** This function reads a file, or gives undefined when the folder does not have it. */
function readPage(file: string): string | undefined {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return undefined;
  }
}

/**
 * This function examines the `404.html` of the site folder `out`. A site with no `404.html` gives undefined: GitHub Pages then
 * shows its own page. The mode `off` also gives undefined.
 */
export function checkNotFound(out: string, mode: NotFoundMode): NotFoundResult | undefined {
  if (mode === "off") return undefined;
  const html = readPage(join(out, "404.html"));
  return html === undefined ? undefined : { mode, problems: notFoundProblems(html, readPage(join(out, "index.html"))) };
}

/**
 * This function reads the mode from the field `sitePages.notFound` of the package.json in `cwd`. No file or no field gives the
 * default of the day `now`. A field with another value gives an Error.
 */
export function readNotFoundMode(cwd: string, now: Date = new Date()): NotFoundMode | Error {
  return readModeField(cwd, "notFound", NOT_FOUND_MODES, now.toISOString().slice(0, 10) < NOT_FOUND_FAILS_FROM ? "report" : "fail");
}
