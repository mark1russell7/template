/**
 * The redirect pages of a static site. A folder of routes can have no page of its own, for example `docs/concepts` when the
 * site has only `docs/concepts/marks`. GitHub Pages then sends the reader to `docs/concepts/`, and that path has no file.
 * A redirect page of the folder sends the reader to the first page below it.
 */

import { escapeAttribute, escapeHtml } from "@mark1russell7/text";
import type { StaticRoute } from "./routes.ts";

/** One redirect: a path with no page of its own, and the page that the reader goes to. */
export interface RouteRedirect {
  /** The path after the base URL, with no slash at the two ends, for example `docs/concepts`. */
  readonly path: string;
  readonly target: Pick<StaticRoute, "path" | "title" | "heading">;
}

/** The two addresses of the target of a redirect. */
export interface RedirectAddresses {
  /** The link below the base of the site (refer to `routeHref`). */
  readonly href: string;
  /** The absolute URL (refer to `routeUrl`). */
  readonly canonical: string;
}

/**
 * This function gives a redirect for each folder of the routes that has no route of its own. The target is the first route
 * below the folder, in the order of `routes`. Thus give the routes in reading order. A route with `noindex`, for example
 * a draft, is the target only when the folder has no other route. The redirects are in the order of their paths.
 */
export function folderRedirects(routes: readonly StaticRoute[]): RouteRedirect[] {
  const paths = new Set(routes.map((route) => route.path));
  const targets = new Map<string, StaticRoute>();
  for (const route of routes) {
    const segments = route.path.split("/");
    for (let count = 1; count < segments.length; count += 1) {
      const folder = segments.slice(0, count).join("/");
      if (paths.has(folder)) continue;
      const found = targets.get(folder);
      if (found === undefined || (found.noindex === true && route.noindex !== true)) targets.set(folder, route);
    }
  }
  return [...targets].map(([path, target]) => ({ path, target })).sort((a, b) => (a.path < b.path ? -1 : 1));
}

/**
 * This function gives the HTML of a redirect page. The browser goes to the target at once, with no script. Search engines
 * get the target as the canonical URL and do not keep the address of the folder.
 */
export function redirectHtml(target: RouteRedirect["target"], addresses: RedirectAddresses): string {
  const href = escapeAttribute(addresses.href);
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(target.title)}</title>
    <meta name="robots" content="noindex" />
    <link rel="canonical" href="${escapeAttribute(addresses.canonical)}" />
    <meta http-equiv="refresh" content="0; url=${href}" />
  </head>
  <body>
    <p>Go to <a href="${href}">${escapeHtml(target.heading)}</a>.</p>
  </body>
</html>
`;
}
