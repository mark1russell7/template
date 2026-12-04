/**
 * The routes of a static site: the pages that the build writes as HTML files. Each route gets the built `index.html`
 * of the app with its own title and description.
 */

import { escapeAttribute, escapeHtml } from "@mark1russell7/text";
import { decodeReferences } from "@mark1russell7/text/references";
import { headIndent, spaceStart } from "./html-text.ts";

/** The kind of a route. The head tags use it: a home page, an article of the documentation, or another page. */
export type RouteKind = "home" | "article" | "page";

/** One page that the build writes as its own HTML file. A site can add its own fields. */
export interface StaticRoute {
  /** The path after the base URL, with no slash at the two ends, for example `docs/concepts/marks`. The home page is `""`. */
  readonly path: string;
  /** The document title, for example `Marks – my-library`. */
  readonly title: string;
  /** The title of the page without the site name, for example `Marks`. */
  readonly heading: string;
  /** The description of the page. Without it, the head tags use the fallback description. */
  readonly description?: string | undefined;
  /** The kind of the page. Without it, the route `""` is the home page, and each other route is an article. */
  readonly kind?: RouteKind | undefined;
  /** The group of the page, for example `Concepts`. The head tags give it as `article:section`. */
  readonly section?: string | undefined;
  /** The name of the page in the breadcrumbs, when it is not the heading. */
  readonly crumb?: string | undefined;
  /** True for a page that search engines must not keep, for example a draft. The sitemap does not list it. */
  readonly noindex?: boolean | undefined;
}

/** This function gives the kind of a route: its field `kind`, else `home` for the path `""` and `article` for the others. */
export function routeKind(route: Pick<StaticRoute, "path" | "kind">): RouteKind {
  return route.kind ?? (route.path === "" ? "home" : "article");
}

const TITLE = /<title>[\s\S]*?<\/title>/;
const DESCRIPTION = /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/;

/**
 * This function gives the HTML of one route: the HTML of the app with the title and the description of the route.
 * The app sets the two again when it starts. A search engine and a link preview read them before that.
 * A route with no description keeps the description of the template.
 */
export function routeHtml(template: string, route: Pick<StaticRoute, "title" | "description">): string {
  const html = template.replace(TITLE, () => `<title>${escapeHtml(route.title)}</title>`);
  const description = route.description;
  if (description === undefined) return html;
  return html.replace(DESCRIPTION, () => `<meta name="description" content="${escapeAttribute(description)}" />`);
}

/**
 * This function gives the HTML of `404.html`: the app with the title `title`, a `noindex` rule and no description.
 * The `noindex` rule tells search engines not to keep the address. The rule has the indentation of the title.
 */
export function notFoundHtml(template: string, title: string): string {
  const indent = headIndent(template);
  const html = template.replace(TITLE, () => `<title>${escapeHtml(title)}</title>\n${indent}<meta name="robots" content="noindex" />`);
  const match = DESCRIPTION.exec(html);
  if (match === null) return html;
  return html.slice(0, spaceStart(html, match.index)) + html.slice(match.index + match[0].length);
}

/**
 * This function gives the files of one route. GitHub Pages serves `marks.html` for the path `marks`. A route that is
 * also a folder, for example `docs/concepts`, also gets `docs/concepts/index.html`, for the path with a slash at the
 * end. The home page is `index.html`.
 */
export function routeFiles(route: Pick<StaticRoute, "path">): string[] {
  return route.path === "" ? ["index.html"] : [`${route.path}.html`, `${route.path}/index.html`];
}

/** The options of `homeRoute`. */
export interface HomeRouteOptions {
  /** The title when the template has no title element. The default is an empty text. */
  readonly fallbackTitle?: string;
  /** The heading of the home page. The default is the text after the first `": "` of the title, else the full title. */
  readonly heading?: string;
}

/**
 * This function gives the route of the home page. The title and the description come from `index.html`, because the
 * home page uses them too. The function decodes each character reference of the two texts.
 */
export function homeRoute(template: string, options: HomeRouteOptions = {}): StaticRoute {
  const title = decodeReferences(/<title>([\s\S]*?)<\/title>/.exec(template)?.[1]?.trim() ?? options.fallbackTitle ?? "");
  const description = /<meta\s+name="description"\s+content="([^"]*)"/.exec(template)?.[1];
  const colon = title.indexOf(": ");
  return {
    path: "",
    title,
    heading: options.heading ?? (colon < 0 ? title : title.slice(colon + 2)),
    ...(description === undefined ? {} : { description: decodeReferences(description) }),
  };
}

/** This function gives the label of a path segment, as a navigation shows it: `getting-started` gives `Getting started`. */
export function sectionLabel(segment: string): string {
  const words = segment.replace(/[-_]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
