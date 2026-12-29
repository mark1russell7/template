/**
 * The slash rules of the paths that the commands read: the base path of a site, and a page from the site home.
 *
 * The functions of the package `@mark1russell7/files` do the work. This file has only the two joins that more than one
 * command uses.
 */

import { joinUrlPath } from "@mark1russell7/files/url-path";

/**
 * This function gives a base path with one slash at its start and one slash at its end. For example, `repository`,
 * `/repository` and `repository/` give `/repository/`. An empty text gives `/`. The function does not read a full URL.
 */
export function sitePathOf(base: string): string {
  return joinUrlPath("/", base, "/");
}

/** This function gives the path of a page from the site home, with no slash at its start. The home gives an empty text. */
export function pathFromHome(page: string): string {
  return joinUrlPath("/", page).slice(1);
}
