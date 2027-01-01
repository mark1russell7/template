/**
 * The navigation crawl of a site with too many pages for a browser. A browser needs approximately 2 seconds for one page
 * at the two widths, so a site with 4000 pages needs more than 2 hours. This module reads the built HTML of each page with no browser. The
 * browser then opens a part of the pages.
 *
 * - The HTML gives the links of a page and its site bar. Thus the crawl finds each page with no bar and each link to a missing
 *   page. It also finds a page that no link reaches and a page too far from home.
 * - The browser opens at least one page of each kind (`kindsOf`), then pages at equal steps of the list. Only a browser shows a hidden
 *   link, a bar that is too wide, and a header that shows a link of the bar again.
 * - A kind with no page in the browser is a no-read, and it fails the crawl.
 *
 * The HTML does not have the links that a script makes. A page that only such a link reaches is found only from a page that
 * the browser opened.
 */

import { decodeReferences } from "@mark1russell7/text/references";
import { scanHtml } from "@mark1russell7/text/html";
import { BAR_ATTRIBUTE } from "../bar/bar.ts";
import type { NavLink, NavPage } from "./nav.ts";

/** What the HTML of a page gives. */
export interface HtmlPage {
  /** True when a start tag of the page has the attribute of the site bar. */
  readonly bar: boolean;
  /** The links of the page, in the order of the HTML. */
  readonly links: readonly NavLink[];
}

/** This function reads the links and the bar of a page from its HTML. `url` is the address of the page, for its relative links. */
export function readHtmlPage(html: string, url: URL): HtmlPage {
  const { elements } = scanHtml(html);
  const links: NavLink[] = [];
  for (const { name, attributes } of elements) {
    const raw = name === "a" ? attributes["href"] : undefined;
    if (raw === undefined) continue;
    const address = decodeReferences(raw).trim();
    if (!URL.canParse(address, url)) continue;
    const target = new URL(address, url);
    target.hash = "";
    const text = decodeReferences(attributes["aria-label"] ?? attributes["title"] ?? raw);
    links.push({ href: target.href, text, target: attributes["target"] ?? "", visible: !("hidden" in attributes) });
  }
  return { bar: elements.some((element) => BAR_ATTRIBUTE in element.attributes), links };
}

/** The part of a path that names its kind: its first folder and its depth, or only its depth. */
const kindOf = (path: string, coarse: boolean): string => {
  const parts = path.split("/").filter(Boolean);
  return coarse ? String(parts.length) : `${parts[0] ?? ""} ${String(parts.length)}`;
};

/**
 * This function puts the paths of a site in groups of one kind. The pages of one folder at one depth are one kind, for example
 * each `docs/<name>/`. A page at the first level is a kind of its own. With more than `most` such kinds, the depth alone makes the kind.
 */
export function kindsOf(paths: Iterable<string>, most: number): string[][] {
  const all = [...paths];
  const group = (coarse: boolean): string[][] => [...Map.groupBy(all, (path) => kindOf(path, coarse)).values()];
  const fine = group(false);
  return fine.length <= most ? fine : group(true);
}

/** This function gives `count` paths at equal steps of the sorted list. With fewer paths, it gives each of them. */
export function spreadOf(paths: Iterable<string>, count: number): string[] {
  const sorted = [...paths].sort();
  if (sorted.length <= count) return sorted;
  return Array.from({ length: Math.max(0, count) }, (_, index) => sorted[Math.floor(((index + 0.5) * sorted.length) / count)] as string);
}

/** The input of `crawlLarge`. Its functions do all I/O. */
export interface LargeSite {
  /** The number of pages that the browser opens. Only the first page of a kind that the crawl finds late goes past it. */
  readonly browserPages: number;
  /** This function gives the HTML and the address of a path from the site home, or undefined for a path with no file. */
  readonly read: (path: string) => { readonly html: string; readonly url: URL } | undefined;
  /** This function opens a page in the browser at the two widths. */
  readonly open: (path: string, clicks: number, from: string | undefined) => Promise<NavPage>;
  /** This function gives the links of a page, each with the other site of the host that it goes to. */
  readonly mark: (links: readonly NavLink[]) => readonly NavLink[];
  /** This function gives the paths of the pages of the site that the addresses name, one time each. */
  readonly own: (hrefs: readonly string[]) => string[];
}

/** The result of `crawlLarge`. */
export interface LargeCrawl {
  /** Each page that a link reaches from home. `read` is `html` for a page that the browser did not open. */
  readonly pages: readonly NavPage[];
  /** The first page that the browser opened of each kind, in the order of their clicks from home. */
  readonly kinds: readonly string[];
  /** One path of each kind that the browser did not open, because it stopped at its limit. */
  readonly unread: readonly string[];
}

/** One page of the graph of links: its clicks from home and the page that linked to it first. */
interface Reached {
  readonly clicks: number;
  readonly from: string | undefined;
}

/** This function crawls a large site. It reads the HTML of each page, and the browser opens a part of them. */
export async function crawlLarge(site: LargeSite): Promise<LargeCrawl> {
  const html = new Map<string, NavPage>();
  const opened = new Map<string, NavPage>();
  const htmlPage = (path: string): NavPage => {
    const known = html.get(path);
    if (known !== undefined) return known;
    const file = site.read(path);
    const { bar, links: all } = file === undefined ? { bar: false, links: [] } : readHtmlPage(file.html, file.url);
    const links = site.mark(all);
    const opens = site.own(links.map((link) => link.href));
    const back = links.find((link) => link.visible && site.own([link.href])[0] === "");
    // A site can have 4000 pages with 4000 links each. A rule needs only the link back to home and the links to a new tab
    const kept = links.filter((link) => link === back || (link.target !== "" && link.target !== "_self"));
    const page: NavPage = { path, clicks: 0, status: file === undefined ? 404 : 200, from: undefined, links: kept, homeAtPhone: back !== undefined, bar, opens: { desktop: opens, phone: opens }, barPast: { desktop: 0, phone: 0 }, read: "html" };
    html.set(path, page);
    return page;
  };
  const nextOf = (path: string): readonly string[] => {
    const page = opened.get(path);
    if (page !== undefined && page.status >= 400) return [];
    return page === undefined ? htmlPage(path).opens.desktop : [...site.own(page.links.map((link) => link.href)), ...page.opens.desktop, ...page.opens.phone];
  };
  const reach = (): Map<string, Reached> => {
    const graph = new Map<string, Reached>([["", { clicks: 0, from: undefined }]]);
    // A Map gives also the entries that the loop adds, in the order of the clicks
    for (const [path, { clicks }] of graph) for (const next of nextOf(path)) if (!graph.has(next)) graph.set(next, { clicks: clicks + 1, from: path });
    return graph;
  };
  let graph = reach();
  const open = async (path: string): Promise<void> => {
    const at = graph.get(path);
    opened.set(path, await site.open(path, at?.clicks ?? 0, at?.from));
    // The browser can show a link that the HTML does not have, so the graph can get more pages
    if (nextOf(path).some((next) => !graph.has(next))) graph = reach();
  };
  const closedKinds = (): string[] =>
    kindsOf(graph.keys(), Math.floor(site.browserPages / 2))
      .filter((kind) => !kind.some((path) => opened.has(path)))
      .map((kind) => kind[0] as string);
  // The last pages can show a new kind. Its page goes past the limit, because the owner of a site cannot always change the limit
  const openKinds = async (): Promise<void> => {
    for (let [path] = closedKinds(); path !== undefined && opened.size < 2 * site.browserPages; [path] = closedKinds()) await open(path);
  };
  await openKinds();
  const kinds = [...opened.keys()];
  // Half of the other pages come first, so a kind that only the browser finds still has space
  for (const share of [2, 1]) {
    const closed = [...graph.keys()].filter((path) => !opened.has(path));
    for (const path of spreadOf(closed, Math.floor((site.browserPages - opened.size) / share))) await open(path);
    await openKinds();
  }
  // A page that the browser opened can change the first way to another page, so the last graph gives the clicks of each page
  graph = reach();
  const pages = [...graph].map(([path, at]) => ({ ...(opened.get(path) ?? htmlPage(path)), ...at }));
  return { pages, kinds, unread: closedKinds() };
}
