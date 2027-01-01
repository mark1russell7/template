/**
 * The navigation check of a site (`site-pages nav`). It opens the home page in a headless Chromium.
 * It follows the links that the browser shows, and counts the clicks from home to each page.
 * The check fails when a page of the sitemap is more than `maxClicks` clicks from home.
 * It also fails when a page has no visible link back to home, or when a link of the site opens a new tab.
 * A link to a missing page fails too.
 *
 * The crawl reads each page at `NAV_DESKTOP_WIDTH` and at `NAV_PHONE_WIDTH`. It counts the clicks at each of the two widths.
 * The count uses the links that a reader can open: a link that the page shows, or a link in a menu.
 * Each page of the crawl has the limit `maxClicks` at the two widths, also a page that the sitemap does not have.
 * The site bar of each page must fit in the screen at the two widths, and it must not cover a control of the page.
 *
 * The check clicks each link to the Releases page and the Status page.
 * A single-page application can catch such a click and show its own page in place of the page of site-pages.
 * A page with the site bar fails when its own header shows a link of the bar again.
 *
 * The site of an owner links to the other sites of its host. The home page names their paths in the meta tag
 * `site-check-other-paths`. The crawl gives these sites in `others`, and it does not open them.
 * The rules are functions with no I/O, so the tests call them with no browser.
 */

import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { withEndSlash } from "@mark1russell7/files/url-path";
import { BAR_PLACE_ATTRIBUTE, barHtml, htmlFiles, injectBar, parsePages, splitSites, type BarOptions } from "../bar/bar.ts";
import { otherPaths, otherSites, type OtherSite } from "../bar/other-sites.ts";
import { pathFromHome, sitePathOf } from "../bar/site-paths.ts";
import { findBrowser, launch, type Browser, type Page } from "./browser.ts";
import { cell, PHONE_WIDTH, pageSlug, type CheckIo } from "./check.ts";
import { splitFindings, type CheckDays, type CheckId, type Finding } from "./check-days.ts";
import { crawlLarge, type LargeSite } from "./nav-large.ts";
import { resolveFile, serve } from "./serve.ts";

/** One link of a page, as the browser shows it. */
export interface NavLink {
  /** The absolute URL of the link, with no fragment. */
  readonly href: string;
  /** The text of the link, or its label. */
  readonly text: string;
  /** The value of the attribute `target`, or an empty text. */
  readonly target: string;
  /** True when the link has a size and the page does not hide it. */
  readonly visible: boolean;
  /**
   * The part of the page that holds the link. `bar` is the shared site bar. `header` is a header or a navigation block
   * of the page, out of a footer. Undefined is the body.
   */
  readonly place?: "bar" | "header" | undefined;
  /** True when the link goes to a part of the current page, for example `#use`. */
  readonly inPage?: boolean | undefined;
  /** True when the link goes to a part of another page, for example `../#install`. */
  readonly part?: boolean | undefined;
  /** The path of the other site that the link goes to, from the site home. Undefined is a page of the site, or another host. */
  readonly site?: string | undefined;
}

/** One value for each width of the crawl. */
export interface NavWidths<T> {
  /** The value at `NAV_DESKTOP_WIDTH`. */
  readonly desktop: T;
  /** The value at `NAV_PHONE_WIDTH`. */
  readonly phone: T;
}

/** One page that the crawl opened. */
export interface NavPage {
  /** The path of the page from the site home, for example `releases/`. The home is an empty text. */
  readonly path: string;
  /** The number of clicks from home. */
  readonly clicks: number;
  /** The HTTP status of the document. */
  readonly status: number;
  /** The path of the page that linked to this page first, or undefined for the home. */
  readonly from: string | undefined;
  /** The links of the page at the desktop width. */
  readonly links: readonly NavLink[];
  /** True when the page shows a link to home at the phone width. */
  readonly homeAtPhone: boolean;
  /** True when the page has the shared site bar (`[data-site-bar]`). */
  readonly bar: boolean;
  /** The paths of the pages of the site that one link of this page opens. The link can be in a menu of the page. */
  readonly opens: NavWidths<readonly string[]>;
  /** The number of CSS pixels of the site bar past the right edge of the screen. It is 0 for a bar that fits, and for no bar. */
  readonly barPast: NavWidths<number>;
  /** The controls that the site bar covers, and the links of the bar that the page covers. */
  readonly barCover?: NavWidths<BarCover> | undefined;
  /** The widths at which a menu of the page stayed closed. Then `opens` can have no entry for a link in a menu. */
  readonly menusLeft?: readonly number[] | undefined;
  /**
   * `html` for a page of a large site that the browser did not open. Its bar and its links come from the built HTML.
   * Then `links` has only the link back to home and the links to a new tab. Undefined is a page that the browser opened.
   */
  readonly read?: "html" | undefined;
}

/** What the site bar and the page cover of each other. Each entry is the text of a control. */
export interface BarCover {
  /** The controls of the page under the bar, for example the search button of a header that is fixed to the top. */
  readonly under: readonly string[];
  /** The links of the bar under a part of the page. */
  readonly over: readonly string[];
}

/** The result of a click on a link to a page of site-pages. */
export interface NavClick {
  /** The page with the link. */
  readonly from: string;
  /** The path of the link. */
  readonly to: string;
  /** The path of the page after the click. */
  readonly landed: string;
  /** True when the page after the click has the header of site-pages (`.sp-header`) or the site bar. */
  readonly shown: boolean;
}

/** The options of `crawlSite`. */
export interface NavOptions extends CheckDays {
  /** The built site folder. The crawl serves it at `base`. */
  readonly out?: string | undefined;
  /** The URL of a live site home, in place of `out`. */
  readonly url?: string | undefined;
  /** The path of the site home, for `out`. */
  readonly base?: string | undefined;
  /** The largest number of clicks from home to a page. */
  readonly maxClicks: number;
  /** The largest number of pages to open. */
  readonly maxPages: number;
  /**
   * The largest number of pages that the browser opens on a large site. It needs `out`. When `out` has more HTML files, the crawl
   * reads the HTML of each page that a link reaches. The browser opens a part of them (`nav-large.ts`). Undefined: the
   * browser opens each page, to the limit `maxPages`. A crawl with `previewBar` does not use this option, because the built HTML has no bar.
   */
  readonly browserPages?: number | undefined;
  /** True: each page must have the shared site bar. */
  readonly requireBar: boolean;
  /** A folder for the screenshots, report.json and summary.md. */
  readonly shots?: string | undefined;
  /** The paths of the pages to take screenshots of, from the site home. */
  readonly shotPages: readonly string[];
  readonly browser?: string | undefined;
  readonly settleMs: number;
  readonly timeoutMs: number;
  readonly log?: ((line: string) => void) | undefined;
  /**
   * The content of a bar for a preview, or undefined for no preview. The browser writes this bar into each page of
   * the site as it loads, as the Pages workflow does after the build. Thus the crawl shows a live site with the bar.
   */
  readonly previewBar?: BarOptions | undefined;
}

/** The result of `crawlSite`. */
export interface NavResult {
  readonly ok: boolean;
  readonly home: string;
  readonly pages: readonly NavPage[];
  /** The paths of the sitemap, or an empty list when the site has no sitemap. */
  readonly sitemap: readonly string[];
  /** The other sites of the same host that a link or the sitemap names, each as a path from the site home. The crawl does not open them. */
  readonly others?: readonly string[] | undefined;
  readonly clicks: readonly NavClick[];
  readonly problems: readonly string[];
  /** The problems of a check before its day `failsFrom` (`check-days.ts`). They do not fail the crawl. */
  readonly warnings?: readonly string[] | undefined;
  /**
   * The paths that the crawl did not open, because it stopped at the limit `maxPages`. A path of this list is a no-read: the
   * crawl does not know its problems. A result with a no-read is not `ok`.
   */
  readonly unread: readonly string[];
}

/**
 * This function gives the no-reads of a crawl: the paths left in its queue, and each path of the sitemap that it did not
 * open. A crawl with an empty queue read each page that a link reaches, so it has no no-read.
 */
export function navUnread(queue: readonly string[], pages: readonly Pick<NavPage, "path">[], sitemap: readonly string[]): string[] {
  if (queue.length === 0) return [];
  const opened = new Set(pages.map((page) => page.path));
  return [...new Set([...queue, ...sitemap.filter((path) => !opened.has(path))])];
}

/** The phone width of the check of the way back. */
export const NAV_PHONE_WIDTH = 360;
/** The desktop width of the crawl. */
export const NAV_DESKTOP_WIDTH = 1280;

/**
 * This function gives the path of a URL from the site home, or undefined when the URL is not a page
 * of the site. A file with an extension other than `.html` is not a page. `index.html` is its folder.
 */
export function sitePath(href: string, home: URL): string | undefined {
  let url: URL;
  try {
    url = new URL(href, home);
  } catch {
    return undefined;
  }
  if (url.origin !== home.origin) return undefined;
  // GitHub Pages sends the home with no `/` at its end to the home
  if (`${url.pathname}/` === home.pathname) return "";
  if (!url.pathname.startsWith(home.pathname)) return undefined;
  const path = url.pathname.slice(home.pathname.length).replace(/(^|\/)index\.html$/, "$1");
  const last = path.split("/").at(-1) ?? "";
  if (last.includes(".") && !last.endsWith(".html")) return undefined;
  return path;
}

/** This function gives the paths of the `<loc>` entries of a sitemap that are pages of the site. */
export function sitemapPaths(xml: string, home: URL): string[] {
  const paths = [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((match) => sitePath(match[1] ?? "", home));
  return [...new Set(paths.filter((path): path is string => path !== undefined))];
}

/** This function gives the paths of the URLs that are pages of the site, one time each. A page of another site of the host is not one. */
export function ownPaths(hrefs: readonly string[], home: URL, other: OtherSite): string[] {
  const paths = hrefs.map((href) => sitePath(href, home));
  return [...new Set(paths.filter((path): path is string => path !== undefined && other(path) === undefined))];
}

/** This function gives the links of a page, each with the other site of the host that it goes to. */
export function markSites(links: readonly NavLink[], home: URL, other: OtherSite): NavLink[] {
  return links.map((link) => {
    const path = sitePath(link.href, home);
    const site = path === undefined ? undefined : other(path);
    return site === undefined ? link : { ...link, site };
  });
}

/** The name of a page in a message: its path, or "the home page". */
const named = (path: string) => (path === "" ? "the home page" : `/${path}`);

/**
 * This function gives the visible links of the header of a page that go to the same page as a link of the site bar.
 * Thus `/name`, `/name/` and `/name/index.html` are one page. A URL with a query is a page of its own.
 * A link to a part of a page is not a repeat, because no link of the bar goes there. A page with no bar has no repeat.
 */
export function barRepeats(page: Pick<NavPage, "bar" | "links">, home: URL): NavLink[] {
  if (!page.bar) return [];
  const target = (href: string): string => {
    const path = href.includes("?") ? undefined : sitePath(href, home);
    return path === undefined ? href : new URL(path, home).href;
  };
  // The skip link of the bar goes to a part of the current page, so the current page is not a target of the bar
  const bar = new Set(page.links.filter((link) => link.place === "bar" && link.inPage !== true).map((link) => target(link.href)));
  return page.links.filter((link) => link.place === "header" && link.visible && link.inPage !== true && link.part !== true && bar.has(target(link.href)));
}

/**
 * This function gives the smallest number of clicks from home to each page at one width. It follows only the links that a
 * reader can open at that width (`opens`). A page that no such link reaches is not in the result.
 */
export function clicksFromHome(pages: readonly Pick<NavPage, "path" | "opens">[], width: keyof NavWidths<unknown>): Map<string, number> {
  const opens = new Map(pages.map((page) => [page.path, page.opens[width]]));
  const clicks = new Map<string, number>([["", 0]]);
  // A Map gives also the entries that the loop adds, in the order of the clicks
  for (const [path, count] of clicks) {
    for (const next of opens.get(path) ?? []) if (!clicks.has(next)) clicks.set(next, count + 1);
  }
  return clicks;
}

/** The two widths of the crawl, with their number of CSS pixels. */
const WIDTHS: readonly (readonly [keyof NavWidths<unknown>, number])[] = [
  ["desktop", NAV_DESKTOP_WIDTH],
  ["phone", NAV_PHONE_WIDTH],
];

/** This function gives the problems of a crawl. It reads no file and opens no page. */
export function navProblems(...input: Parameters<typeof navFindings>): string[] {
  return [...new Set(navFindings(...input).map((finding) => finding.text))];
}

/** This function gives the problems of a crawl, each with the id of its check. */
export function navFindings(result: Pick<NavResult, "pages" | "sitemap" | "clicks"> & { readonly unread?: readonly string[] }, home: URL, options: Pick<NavOptions, "maxClicks" | "requireBar">): Finding[] {
  const problems: Finding[] = [];
  const add = (id: CheckId, text: string): void => void problems.push({ id, text });
  const byPath = new Map(result.pages.map((page) => [page.path, page]));
  const unread = new Set(result.unread ?? []);
  for (const path of result.sitemap) {
    const page = byPath.get(path);
    // A page that the crawl did not open is a no-read, not a problem (refer to `navUnread`)
    if (page === undefined && unread.has(path)) continue;
    if (page === undefined) add("nav-reach", `${named(path)} is in the sitemap, and no chain of links from home reaches it`);
    else if (page.clicks > options.maxClicks) add("nav-clicks", `${named(path)} is ${page.clicks} clicks from home, over the limit of ${options.maxClicks}`);
  }
  // A crawl with a no-read does not know each way to a page, and it fails by its no-read
  if (unread.size === 0) {
    const far = new Set(result.sitemap.filter((path) => (byPath.get(path)?.clicks ?? 0) > options.maxClicks));
    const counts = WIDTHS.map(([width, pixels]) => {
      const left = result.pages.filter((page) => page.menusLeft?.includes(pixels)).map((page) => named(page.path));
      const closed = `${left.slice(0, 3).join(", ")}${left.length > 3 ? ` and ${left.length - 3} more` : ""}`;
      return { pixels, clicks: clicksFromHome(result.pages, width), closed };
    });
    for (const page of result.pages) {
      if (page.path === "" || page.status >= 400 || far.has(page.path)) continue;
      for (const { pixels, clicks, closed } of counts) {
        const count = clicks.get(page.path);
        if (count !== undefined && count <= options.maxClicks) continue;
        // A menu that stayed closed can hold a shorter way. Then the crawl does not know the count, and it does not say that the site is wrong
        if (closed !== "") add("nav-depth", `no read of the clicks from home to ${named(page.path)} at ${pixels} px: the crawl did not open each menu of ${closed}, and it found ${count === undefined ? "no way" : `a way of ${count} clicks`}. The limit is ${options.maxClicks}`);
        else if (count === undefined) add("nav-depth", `no chain of links that a reader can open reaches ${named(page.path)} from home at ${pixels} px`);
        else add("nav-depth", `${named(page.path)} is ${count} clicks from home at ${pixels} px, over the limit of ${options.maxClicks}`);
      }
    }
  }
  for (const page of result.pages) {
    if (page.status >= 400) {
      add("nav-status", `a link of ${named(page.from ?? "")} goes to ${named(page.path)}, which gives HTTP ${page.status}`);
      continue;
    }
    if (page.path !== "") {
      const back = page.links.some((link) => link.visible && sitePath(link.href, home) === "");
      if (!back) add("nav-home", `${named(page.path)} shows no link back to home at ${NAV_DESKTOP_WIDTH} px`);
      else if (!page.homeAtPhone) add("nav-home", `${named(page.path)} shows no link back to home at ${NAV_PHONE_WIDTH} px`);
    }
    if (options.requireBar && !page.bar) add("nav-bar", `${named(page.path)} has no site bar`);
    for (const [width, pixels] of WIDTHS) {
      if (page.barPast[width] > 0) add("nav-bar-width", `the site bar of ${named(page.path)} goes ${page.barPast[width]} px past the right edge of the screen at ${pixels} px`);
    }
    for (const [width, pixels] of WIDTHS) {
      const { under, over } = page.barCover?.[width] ?? { under: [], over: [] };
      const texts = (names: readonly string[]): string => `${names.slice(0, 4).map((name) => `"${name}"`).join(", ")}${names.length > 4 ? ` and ${names.length - 4} more` : ""}`;
      if (under.length > 0) add("nav-bar-cover", `the site bar covers ${under.length === 1 ? "a control" : `${under.length} controls`} of ${named(page.path)} at ${pixels} px: ${texts(under)}. Give the bar a place below the fixed header (${BAR_PLACE_ATTRIBUTE})`);
      if (over.length > 0) add("nav-bar-cover", `${named(page.path)} covers ${over.length === 1 ? "a link" : `${over.length} links`} of the site bar at ${pixels} px: ${texts(over)}`);
    }
    const repeats = barRepeats(page, home);
    if (repeats.length > 0) {
      const texts = repeats.map((link) => `"${link.text}"`).join(", ");
      add("nav-bar-repeat", `the header of ${named(page.path)} shows ${repeats.length === 1 ? "a link" : `${repeats.length} links`} of the site bar again: ${texts}. Remove ${repeats.length === 1 ? "it" : "them"} from the header of the site`);
    }
    for (const link of page.links) {
      if (link.site === undefined && link.target !== "" && link.target !== "_self" && sitePath(link.href, home) !== undefined) {
        add("nav-new-tab", `the link "${link.text}" of ${named(page.path)} opens ${named(sitePath(link.href, home) ?? "")} in a new tab, so the back button of the browser does not go back`);
      }
    }
  }
  for (const click of result.clicks) {
    if (click.landed !== click.to) add("nav-click", `a click on the link to ${named(click.to)} of ${named(click.from)} shows ${named(click.landed)}`);
    else if (!click.shown) add("nav-click", `a click on the link to ${named(click.to)} of ${named(click.from)} does not show that page: the site shows its own page at that path`);
  }
  return problems;
}

/**
 * The function that clicks the first link of the page to the path in its argument, in the same tab. It gives true when
 * the page has such a link. The path is an argument of the call, so it is not a part of the code.
 */
const CLICK_LINK = `function (pathname) {
  const a = [...document.querySelectorAll("a[href]")].find((el) => new URL(el.getAttribute("href"), location.href).pathname === pathname);
  if (a) { a.removeAttribute("target"); a.click(); }
  return Boolean(a);
}`;

/**
 * The function that gives the links of the page and the marks of its header. Its argument is the width of the screen. The
 * script does not read that width from the page, because a phone makes `innerWidth` larger for a page that is too wide.
 */
const NAV_SCAN = `function (width) {
  const shown = (el) => {
    const box = el.getBoundingClientRect();
    if (box.width < 1 || box.height < 1) return false;
    for (let node = el; node; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.visibility === "hidden" || style.display === "none" || Number(style.opacity) === 0) return false;
    }
    return box.right > 0 && box.left < innerWidth;
  };
  const here = new URL(location.href);
  here.hash = "";
  const place = (a) => a.closest("[data-site-bar]") ? "bar" : !a.closest("footer, [role=contentinfo]") && a.closest("header, nav, [role=banner], [role=navigation]") ? "header" : undefined;
  const links = [...document.querySelectorAll("a[href]")].map((a) => {
    const url = new URL(a.getAttribute("href"), location.href);
    const full = url.href;
    url.hash = "";
    // A link with a fragment (also an empty one, "#") to the current page goes to a part of the page
    const inPage = full !== url.href && url.href === here.href;
    const part = !inPage && new URL(full).hash !== "";
    const text = (a.textContent || a.getAttribute("aria-label") || a.getAttribute("title") || "").replace(/\\s+/g, " ").trim().slice(0, 80);
    return { href: url.href, text, target: a.getAttribute("target") || "", visible: shown(a), place: place(a), inPage, part };
  });
  const bar = document.querySelector("[data-site-bar]");
  // A phone shows a page with no meta viewport at a larger width, and makes it smaller to fit in the screen
  const room = Math.max(width, document.documentElement.clientWidth);
  let barPast = 0;
  for (const el of bar ? [bar, ...bar.querySelectorAll("*:not(svg *)")] : []) {
    const box = el.getBoundingClientRect();
    if (box.width >= 1 && box.height >= 1 && getComputedStyle(el).visibility !== "hidden") barPast = Math.max(barPast, Math.round(box.right - room));
  }
  return { links, bar: bar !== null, barPast, spHeader: document.querySelector(".sp-header") !== null, path: location.pathname };
}`;

/**
 * The function that gives the controls under the site bar, and the links of the bar under the page. It asks the browser for the
 * top element at the center of each control. It reads the page at its top. Then it scrolls until the bar is in the middle of
 * the space above it, where a fixed header is. That header can correctly be over the bar, so only the controls under the bar
 * count there.
 *
 * A control with a clip is a skip link for the keyboard, so it does not count. A control in a closed `details` has a box, but the
 * browser does not draw it, so it does not count. A control also does not count when a parent with an `overflow` cuts its center away.
 */
const NAV_COVER = `function () {
  const bar = document.querySelector("[data-site-bar]");
  const under = new Map();
  const over = new Map();
  const name = (el) => [el.getAttribute("aria-label"), el.textContent, el.getAttribute("title"), el.getAttribute("placeholder"), el.localName].map((text) => (text ?? "").replace(/\\s+/g, " ").trim()).find((text) => text !== "").slice(0, 40);
  const seen = (el, x, y) => {
    if (!el.checkVisibility()) return false;
    let position = "static";
    for (let node = el; node; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.visibility !== "visible" || style.display === "none" || Number(style.opacity) === 0 || style.clip !== "auto" || style.clipPath !== "none") return false;
      if (node === document.body || node === document.documentElement || position === "fixed") continue;
      // An absolute box goes out of a parent with no position
      if (position === "absolute" && style.position === "static" && style.transform === "none") continue;
      const own = node.getBoundingClientRect();
      if (node !== el && style.overflowX !== "visible" && (x < own.left || x > own.right)) return false;
      if (node !== el && style.overflowY !== "visible" && (y < own.top || y > own.bottom)) return false;
      position = style.position;
    }
    return true;
  };
  const read = (all) => {
    for (const el of document.querySelectorAll("a[href], button, input, select, textarea, summary, [role=button]")) {
      const box = el.getBoundingClientRect();
      if (box.width < 2 || box.height < 2) continue;
      const x = box.x + box.width / 2;
      const y = box.y + box.height / 2;
      const top = document.elementFromPoint(x, y);
      if (top === null || el.contains(top) || !seen(el, x, y)) continue;
      if (!bar.contains(el) && bar.contains(top)) under.set(el, name(el));
      if (all && bar.contains(el) && !bar.contains(top)) over.set(el, name(el));
    }
  };
  if (bar !== null) {
    const { scrollX: x, scrollY: y } = window;
    scrollTo({ left: x, top: 0, behavior: "instant" });
    read(true);
    scrollTo({ left: x, top: bar.getBoundingClientRect().bottom / 2, behavior: "instant" });
    read(false);
    scrollTo({ left: x, top: y, behavior: "instant" });
  }
  return { under: [...under.values()], over: [...over.values()] };
}`;

/**
 * The function that gives the URLs of the links that a reader can open, with no fragment. A link counts when it has a box
 * on the page and no `visibility: hidden`. A box that an `overflow: hidden` cuts away does not count, and a box in an
 * area that scrolls counts. The opacity does not count, because a page can show a part only after a scroll.
 *
 * The function also opens each closed `details`. It clicks each shown control with `aria-expanded="false"`, one after the
 * other. Then it clicks each shown button of a closed popover that has a link or is empty.
 * A popover with a text and no link is a tip, so it stays closed. After each click it waits for the end of the transitions and adds the
 * links that then show. A control in a link stays closed, because its click leaves the page. The clicks stop at the time
 * `limit`, and `left` gives the controls that the function did not click.
 */
const NAV_OPENS = `async function (width, limit, most) {
  const has = (el) => {
    const box = el.getBoundingClientRect();
    if (box.width < 1 || box.height < 1) return false;
    let style = getComputedStyle(el);
    if (style.visibility === "hidden") return false;
    let { left, right, top, bottom } = box;
    let position = style.position;
    for (let node = el.parentElement; node && node !== document.body && node !== document.documentElement && position !== "fixed"; node = node.parentElement) {
      style = getComputedStyle(node);
      // An absolute box goes out of a parent with no position
      if (position === "absolute" && style.position === "static" && style.transform === "none") continue;
      position = style.position;
      const own = node.getBoundingClientRect();
      const cut = (value) => value === "hidden" || value === "clip";
      const scrolls = (value) => value === "auto" || value === "scroll";
      if (cut(style.overflowX)) { left = Math.max(left, own.left); right = Math.min(right, own.right); }
      if (cut(style.overflowY)) { top = Math.max(top, own.top); bottom = Math.min(bottom, own.bottom); }
      if (scrolls(style.overflowX)) { left = own.left; right = own.right; }
      if (scrolls(style.overflowY)) { top = own.top; bottom = own.bottom; }
      if (right - left < 1 || bottom - top < 1) return false;
    }
    // A fixed box does not move with a scroll, and no scroll shows a box over the top of the page
    if (position === "fixed" ? top >= innerHeight || bottom <= 0 : bottom + scrollY <= 0) return false;
    return right > 0 && left < Math.max(width, document.documentElement.clientWidth);
  };
  const wait = (ms) => new Promise((done) => setTimeout(done, ms));
  const found = new Set();
  const read = () => {
    for (const a of document.querySelectorAll("a[href]")) {
      if (!has(a) || !URL.canParse(a.getAttribute("href"), location.href)) continue;
      const url = new URL(a.getAttribute("href"), location.href);
      url.hash = "";
      found.add(url.href);
    }
  };
  const used = new Set();
  const closed = (what) => [...document.querySelectorAll(what)].filter((el) => !used.has(el) && has(el) && !el.closest("a[href]"));
  const parts = () => {
    for (let [el] = closed("details:not([open]) > summary"); el && used.size < most; [el] = closed("details:not([open]) > summary")) {
      used.add(el);
      el.parentElement.open = true;
      read();
    }
  };
  // The browser opens a popover, so its button has no aria-expanded
  const popover = (el) => {
    const menu = document.getElementById(el.getAttribute("popovertarget"));
    // An empty popover can get its links when it opens
    return menu !== null && menu.matches("[popover]:not(:popover-open)") && (menu.querySelector("a[href]") !== null || menu.textContent.trim() === "");
  };
  const menus = () => [...new Set([...closed("[aria-expanded=false]"), ...closed("[popovertarget]:not([popovertargetaction=hide])").filter(popover)])];
  read();
  parts();
  const start = performance.now();
  const end = start + limit;
  let [el] = menus();
  for (; el && used.size < most && performance.now() < end; [el] = menus()) {
    used.add(el);
    el.click();
    const last = performance.now() + 500;
    do await wait(50);
    while (performance.now() < last && document.getAnimations().some((one) => one.playState === "running" && one.effect?.getComputedTiming().endTime !== Infinity));
    read();
    parts();
  }
  return { hrefs: [...found], left: menus().length, spent: performance.now() - start };
}`;

/** The most menus that the crawl opens on one page. A page that makes a new control for each click thus has an end. */
const MENU_LIMIT = 100;

/** The most time in milliseconds for the clicks on the menus of one page at one width. A site with many menus thus stays in the time of its crawl. */
const MENU_TIME_MS = 2000;

/**
 * The most time in milliseconds for the clicks on the menus of one crawl. A site has 12 minutes for its two crawls. In the
 * runs of `site-audit.yml` of 2026-12-23, the longest site took 6.6 minutes. So two crawls with this time stay in the limit.
 */
const MENU_CRAWL_MS = 120_000;

interface Scan {
  links: NavLink[];
  bar: boolean;
  barPast: number;
  spHeader: boolean;
  path: string;
}

async function open(page: Page, target: string, width: number, options: NavOptions): Promise<{ status: number; scan: Scan }> {
  await page.send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width < PHONE_WIDTH });
  const loaded = page.once("Page.loadEventFired", options.timeoutMs);
  const navigation = (await page.send("Page.navigate", { url: target })) as { errorText?: string };
  if (navigation.errorText) {
    return { status: 0, scan: { links: [], bar: false, barPast: 0, spHeader: false, path: "" } };
  }
  await loaded;
  await new Promise((done) => setTimeout(done, options.settleMs));
  return { status: await documentStatus(target), scan: await page.call<Scan>(NAV_SCAN, width) };
}

/** The time that a crawl has for the clicks on the menus. Each page takes its part. */
interface MenuTime {
  leftMs: number;
}

/**
 * This function gives the paths of the pages of the site that a reader can open from the page of the browser. `all` is false
 * when a menu stayed closed. The scan of the page comes first, because this function opens the menus of the page.
 */
async function openedPaths(page: Page, scan: Scan, home: URL, other: OtherSite, width: number, time: MenuTime, log: (line: string) => void): Promise<{ paths: string[]; all: boolean }> {
  let hrefs: readonly string[];
  let all = false;
  const name = named(sitePath(new URL(scan.path, home).href, home) ?? scan.path);
  try {
    const opened = await page.call<{ hrefs: string[]; left: number; spent: number }>(NAV_OPENS, width, Math.min(MENU_TIME_MS, time.leftMs), MENU_LIMIT);
    hrefs = opened.hrefs;
    all = opened.left === 0;
    time.leftMs = Math.max(0, time.leftMs - opened.spent);
    if (opened.left > 0) log(`the crawl did not open ${opened.left} menus of ${name} at ${width} px: the time or the count has a limit`);
  } catch (error) {
    // For example, a control of the page went to another page. Then only the links that the page showed are known
    hrefs = scan.links.filter((link) => link.visible).map((link) => link.href);
    log(`the crawl could not open the menus of ${name} at ${width} px, so only the links that the page showed count: ${error instanceof Error ? error.message : String(error)}`);
  }
  return { paths: ownPaths(hrefs, home, other), all };
}

/**
 * This function gives the HTML of the home page. A home that it cannot read is an error. The home names the other sites of
 * the host, so a crawl with no home takes them as pages of the site.
 */
async function homeText(home: URL): Promise<string> {
  let cause: string;
  try {
    const response = await fetch(home);
    if (response.ok) return await response.text();
    await response.body?.cancel();
    cause = `HTTP ${response.status}`;
  } catch (error) {
    cause = error instanceof Error ? error.message : String(error);
  }
  throw new Error(`no read of the home page ${home.href}: ${cause}`);
}

/** This function gives the HTTP status of the document at the URL, or 0 when the request fails. */
async function documentStatus(target: string): Promise<number> {
  try {
    const response = await fetch(target, { redirect: "follow" });
    await response.body?.cancel();
    return response.status;
  } catch {
    return 0;
  }
}

async function shot(page: Page, file: string, width: number): Promise<void> {
  const height = Math.min(Math.max(await page.evaluate<number>("document.documentElement.scrollHeight"), 1), 3000);
  const data = (await page.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { x: 0, y: 0, width, height, scale: 1 } })) as { data: string };
  writeFileSync(file, Buffer.from(data.data, "base64"));
}

/** The fields of the event `Fetch.requestPaused` of a response. */
interface PausedResponse {
  requestId: string;
  request: { url: string };
  responseStatusCode?: number;
  responseHeaders?: { name: string; value: string }[];
}

/**
 * This function makes the browser write the bar into each HTML document of the site, at the response stage of the
 * request. A response that is not HTML, or a redirect, goes on with no change.
 */
async function previewBar(page: Page, home: URL, options: BarOptions, other: OtherSite): Promise<void> {
  const bar = splitSites(options, other);
  const fulfill = async (paused: PausedResponse) => {
    const status = paused.responseStatusCode ?? 200;
    const headers = paused.responseHeaders ?? [];
    const type = headers.find((header) => header.name.toLowerCase() === "content-type")?.value ?? "";
    if (!type.includes("text/html") || (status >= 300 && status < 400)) {
      await page.send("Fetch.continueRequest", { requestId: paused.requestId });
      return;
    }
    const body = (await page.send("Fetch.getResponseBody", { requestId: paused.requestId })) as { body: string; base64Encoded: boolean };
    const html = body.base64Encoded ? Buffer.from(body.body, "base64").toString("utf8") : body.body;
    const next = injectBar(html, barHtml(bar, sitePath(paused.request.url, home) ?? ""));
    await page.send("Fetch.fulfillRequest", {
      requestId: paused.requestId,
      responseCode: status,
      responseHeaders: headers.filter((header) => !/^(content-length|content-encoding)$/i.test(header.name)),
      body: Buffer.from(next, "utf8").toString("base64"),
    });
  };
  page.on("Fetch.requestPaused", (params) => {
    const paused = params as unknown as PausedResponse;
    fulfill(paused).catch(() => page.send("Fetch.continueRequest", { requestId: paused.requestId }).catch(() => {}));
  });
  await page.send("Fetch.enable", { patterns: [{ urlPattern: `${home.origin}${home.pathname}*`, resourceType: "Document", requestStage: "Response" }] });
}

/**
 * This function gives the repository of a site of GitHub Pages from the URL of its home, for example `owner/name`
 * for `https://owner.github.io/name/`. It gives undefined for a URL of another host.
 */
export function repositoryOfUrl(url: string): string | undefined {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return undefined;
  }
  const owner = /^([a-z0-9-]+)\.github\.io$/i.exec(parsed.hostname)?.[1];
  if (owner === undefined) return undefined;
  const name = parsed.pathname.split("/").filter(Boolean)[0];
  return `${owner}/${name ?? `${owner}.github.io`}`;
}

/**
 * This function gives the input of the crawl of a large site, or undefined for a site that the browser can read in full. The
 * number of the built HTML files makes a site large.
 */
function largeSite(options: NavOptions, home: URL, other: OtherSite, mark: LargeSite["mark"], open: LargeSite["open"]): LargeSite | undefined {
  const { out, browserPages, previewBar } = options;
  if (out === undefined || browserPages === undefined || previewBar !== undefined) return undefined;
  const most = Math.min(browserPages, options.maxPages);
  if (htmlFiles(out).length <= browserPages) return undefined;
  const read: LargeSite["read"] = (path) => {
    const url = new URL(path, home);
    const file = resolveFile(out, home.pathname, url.pathname);
    return file === undefined ? undefined : { html: readFileSync(file, "utf8"), url };
  };
  return { browserPages: most, read, open, mark, own: (hrefs) => ownPaths(hrefs, home, other) };
}

/** This function crawls the site, clicks the links to the pages of site-pages, and gives the result. */
export async function crawlSite(options: NavOptions): Promise<NavResult> {
  const log = options.log ?? (() => {});
  const executable = findBrowser(options.browser);
  if (executable === undefined) throw new Error("no Chromium browser was found: give --browser, set SITE_CHECK_BROWSER, or install the Chromium of Playwright");
  const server = options.out !== undefined ? await serve(options.out, options.base ?? "/") : undefined;
  const start = server?.url ?? options.url;
  if (start === undefined) throw new Error("give out or url");
  const home = new URL(withEndSlash(start));
  let browser: Browser | undefined;
  const pages: NavPage[] = [];
  const clicks: NavClick[] = [];
  let sitemap: string[] = [];
  let unread: string[] = [];
  // On a large site, a click from one page of each kind is sufficient
  let clickFrom: ReadonlySet<string> | undefined;
  const others = new Set<string>();
  try {
    const { out } = options;
    const pattern = otherPaths(await homeText(home));
    const other = otherSites(home.pathname, pattern, out === undefined ? undefined : (path) => existsSync(join(out, path)));
    browser = await launch(executable);
    const { page } = browser;
    await Promise.all([page.send("Page.enable"), page.send("Runtime.enable")]);
    if (options.previewBar !== undefined) await previewBar(page, home, options.previewBar, other);
    try {
      const response = await fetch(new URL("sitemap.xml", home));
      if (response.ok) sitemap = sitemapPaths(await response.text(), home);
    } catch {
      sitemap = [];
    }
    for (const site of sitemap.map(other)) if (site !== undefined) others.add(site);
    sitemap = sitemap.filter((path) => other(path) === undefined);
    if (options.shots) mkdirSync(options.shots, { recursive: true });
    const time: MenuTime = { leftMs: MENU_CRAWL_MS };
    const mark = (found: readonly NavLink[]): NavLink[] => {
      const links = markSites(found, home, other);
      for (const { site } of links) if (site !== undefined) others.add(site);
      return links;
    };
    const visit = async (path: string, count: number, from: string | undefined): Promise<NavPage> => {
      const target = new URL(path, home).href;
      const desktop = await open(page, target, NAV_DESKTOP_WIDTH, options);
      const desktopCover = await page.call<BarCover>(NAV_COVER);
      const desktopOpens = await openedPaths(page, desktop.scan, home, other, NAV_DESKTOP_WIDTH, time, log);
      const phone = await open(page, target, NAV_PHONE_WIDTH, options);
      const phoneCover = await page.call<BarCover>(NAV_COVER);
      const phoneOpens = await openedPaths(page, phone.scan, home, other, NAV_PHONE_WIDTH, time, log);
      const links = mark(desktop.scan.links);
      const homeAtPhone = phone.scan.links.some((link) => link.visible && sitePath(link.href, home) === "");
      const menusLeft = [...(desktopOpens.all ? [] : [NAV_DESKTOP_WIDTH]), ...(phoneOpens.all ? [] : [NAV_PHONE_WIDTH])];
      log(`${count} ${named(path)} HTTP ${desktop.status}, ${desktop.scan.links.length} links${homeAtPhone ? "" : ", no home link at 360 px"}`);
      return { path, clicks: count, status: desktop.status, from, links, homeAtPhone, bar: desktop.scan.bar, opens: { desktop: desktopOpens.paths, phone: phoneOpens.paths }, barPast: { desktop: desktop.scan.barPast, phone: phone.scan.barPast }, ...(desktop.scan.bar ? { barCover: { desktop: desktopCover, phone: phoneCover } } : {}), ...(menusLeft.length > 0 ? { menusLeft } : {}) };
    };
    const large = largeSite(options, home, other, mark, visit);
    if (large === undefined) {
      const queue: { path: string; clicks: number; from: string | undefined }[] = [{ path: "", clicks: 0, from: undefined }];
      const seen = new Set<string>([""]);
      while (queue.length > 0 && pages.length < options.maxPages) {
        const next = queue.shift();
        if (next === undefined) break;
        const entry = await visit(next.path, next.clicks, next.from);
        pages.push(entry);
        if (entry.status >= 400) continue;
        // A menu can make its links only when it opens, so the opened links also go into the queue
        for (const path of [...ownPaths(entry.links.map((link) => link.href), home, other), ...entry.opens.desktop, ...entry.opens.phone]) {
          if (seen.has(path)) continue;
          seen.add(path);
          queue.push({ path, clicks: next.clicks + 1, from: next.path });
        }
      }
      unread = navUnread(queue.map((entry) => entry.path), pages, sitemap);
    } else {
      const crawl = await crawlLarge(large);
      for (const entry of crawl.pages) pages.push(entry);
      unread = [...crawl.unread];
      clickFrom = new Set(crawl.kinds);
      const count = pages.filter((entry) => entry.read === undefined).length;
      log(`a large site: the crawl read ${pages.length} pages, ${count} of them in the browser`);
    }
    // A click on each link to a page of site-pages, from each page that the crawl opened at most one click from home.
    for (const from of pages.filter((entry) => entry.clicks <= 1 && entry.status < 400 && (clickFrom?.has(entry.path) ?? true))) {
      const targets = [...new Set(from.links.map((link) => sitePath(link.href, home)).filter((path): path is string => path === "releases/" || path === "status/"))];
      for (const to of targets) {
        if (to === from.path) continue;
        await open(page, new URL(from.path, home).href, NAV_DESKTOP_WIDTH, options);
        const landed = page.once("Page.loadEventFired", options.timeoutMs).catch(() => undefined);
        await page.call(CLICK_LINK, new URL(to, home).pathname);
        await Promise.race([landed, new Promise((done) => setTimeout(done, 3000))]);
        await new Promise((done) => setTimeout(done, options.settleMs));
        const scan = await page.call<Scan>(NAV_SCAN, NAV_DESKTOP_WIDTH);
        const click: NavClick = { from: from.path, to, landed: sitePath(new URL(scan.path, home).href, home) ?? scan.path, shown: scan.spHeader || scan.bar };
        clicks.push(click);
        log(`click ${named(from.path)} -> ${named(to)}: ${named(click.landed)}${click.shown ? "" : ", not the page of site-pages"}`);
      }
    }
    if (options.shots) {
      for (const path of options.shotPages) {
        for (const width of [NAV_DESKTOP_WIDTH, NAV_PHONE_WIDTH]) {
          await open(page, new URL(pathFromHome(path), home).href, width, options);
          await shot(page, join(options.shots, `${pageSlug(path)}-${width}.png`), width);
        }
      }
    }
  } finally {
    // A browser that does not start throws in the try. The server then also closes, so the process can exit.
    await browser?.close();
    await server?.close();
  }
  const { problems, warnings } = splitFindings(navFindings({ pages, sitemap, clicks, unread }, home, options), options);
  const result: NavResult = { ok: problems.length === 0 && unread.length === 0, home: home.href, pages, sitemap, ...(others.size > 0 ? { others: [...others].sort() } : {}), clicks, problems, ...(warnings.length > 0 ? { warnings } : {}), unread };
  if (options.shots) {
    // The report has the pages of the browser. The problems name each other page that has one
    const shown = { ...result, pages: pages.filter((entry) => entry.read === undefined), pagesRead: pages.length };
    writeFileSync(join(options.shots, "report.json"), `${JSON.stringify(shown, null, 2)}\n`);
    writeFileSync(join(options.shots, "summary.md"), navSummary(result));
  }
  return result;
}

/** This function gives the text of the no-reads of a crawl, with their count and the first 10 paths. */
export function navUnreadText(result: Pick<NavResult, "pages" | "unread">): string {
  const first = result.unread.slice(0, 10).map(named).join(", ");
  const more = result.unread.length > 10 ? `, and ${String(result.unread.length - 10)} more` : "";
  const opened = result.pages.filter((page) => page.read === undefined).length;
  return `the crawl stopped at the limit of ${opened} ${opened === 1 ? "page" : "pages"}, so it did not read ${result.unread.length} ${result.unread.length === 1 ? "page" : "pages"}: ${first}${more}.`;
}

/** The most lines of one list in an output. One fault of a template can be on each of 4000 pages. */
const LINES = 200;

/** This function gives the first lines of a list, with one more line for the count of the other lines. */
function firstLines(list: readonly string[]): readonly string[] {
  return list.length <= LINES ? list : [...list.slice(0, LINES), `and ${list.length - LINES} more. With --shots, report.json has each one`];
}

/** This function gives the summary of a crawl as Markdown. */
export function navSummary(result: NavResult): string {
  const opened = result.pages.filter((page) => page.read === undefined);
  const fromHtml = result.pages.length - opened.length;
  const lines = [`### Navigation of ${result.home}`, "", `${opened.length} ${opened.length === 1 ? "page" : "pages"} opened, ${fromHtml > 0 ? `${fromHtml} more read from the HTML, ` : ""}${result.sitemap.length} in the sitemap, ${result.problems.length} ${result.problems.length === 1 ? "problem" : "problems"}.`, ""];
  if (result.unread.length > 0) lines.push(`**No read:** ${navUnreadText(result)}`, "");
  if (result.others !== undefined && result.others.length > 0) lines.push(`Other sites of the host, not opened: ${result.others.map(named).join(", ")}.`, "");
  for (const problem of firstLines(result.problems)) lines.push(`- ${cell(problem)}`);
  for (const warning of firstLines(result.warnings ?? [])) lines.push(`- ${cell(warning)}`);
  const counts = WIDTHS.map(([width]) => clicksFromHome(result.pages, width));
  lines.push("", "| Clicks | Page | HTTP | Home link at 360 px | Site bar | Clicks at 1280 px | Clicks at 360 px |", "|---|---|---|---|---|---|---|");
  for (const page of opened) lines.push(`| ${page.clicks} | ${named(page.path)} | ${page.status} | ${page.homeAtPhone ? "yes" : "no"} | ${page.bar ? "yes" : "no"} | ${counts.map((clicks) => clicks.get(page.path) ?? "no way").join(" | ")} |`);
  return `${lines.join("\n")}\n`;
}

export const NAV_HELP = `Usage: site-pages nav (--out <dir> | --url <url>) [options]

Opens the home page of the site in a headless Chromium and follows the links that the page shows,
page by page. It fails when a page of sitemap.xml is more than --max-clicks clicks from home, when
a page shows no link back to home at 1280 px or at 360 px, when a link of the site opens a new tab,
or when a link goes to a missing page. It clicks each link to releases/ and status/, and fails when
the page after the click does not have the header of site-pages.

It counts the clicks at 1280 px and at 360 px through the links that a reader can open, also in a menu.
From 2027-01-18, it fails when a page of the crawl is over --max-clicks at one of the two widths, or when
the site bar goes past the right edge of the screen. Before that day, these two are warnings.
From 2027-01-25, it fails when the site bar covers a control of the page, or when the page covers a link
of the bar. Before that day, this is a warning. On a site with a fixed header, the attribute
data-site-bar-place marks the element below the header that gets the bar.

The home page can name the paths of the other sites of its host in the meta tag site-check-other-paths.
The crawl names these sites, and it does not open them. A folder of --out is always a part of the site.

Options:
  --out <dir>          The built site folder. The crawl serves it at --base.
  --url <url>          The URL of a live site home, in place of --out
  --repo <owner/name>  The GitHub repository, for the default base (default: $GITHUB_REPOSITORY)
  --base </name/>      The path of the site home (default: "/<name>/", or "/" for <owner>.github.io)
  --max-clicks <n>     The largest number of clicks from home to a page (default: 2)
  --max-pages <n>      The largest number of pages to open (default: 60). On a large site, this limit counts
                       only the pages of the browser.
  --browser-pages <n>  The largest number of pages that the browser opens on a large site (default: 100).
                       When --out has more HTML files, the crawl reads the HTML of each page for its
                       links and its bar. The browser opens a page of each kind and a part of the others.
  --require-bar        Each page must have the shared site bar ([data-site-bar])
  --preview-bar        The browser writes the shared site bar into each page of the site as it
                       loads, with Releases and Status. Thus a live site shows the bar before its
                       Pages workflow adds it. The repository comes from a github.io URL, or --repo.
  --bar-pages <list>   The pages of the preview bar, as label=path pairs separated by commas
  --bar-npm <name>     The npm name of the package, for the npm link of the preview bar
  --shots <dir>        The folder for the screenshots, report.json and summary.md
  --shot-pages <list>  The pages to take screenshots of, separated by commas (default: /,releases/,status/)
  --browser <file>     The Chromium executable (default: $SITE_CHECK_BROWSER, the Chromium of
                       Playwright, else Chrome or Edge)
  --settle <ms>        The wait after the load event (default: 800)
  --timeout <ms>       The time limit of a page load (default: 30000)
  --help               Shows this text

With $GITHUB_STEP_SUMMARY, the crawl adds its table to the job summary.
`;

/** This function starts the `nav` command with its arguments, without the word `nav`. */
export async function runNavCli(argv: readonly string[], io: CheckIo): Promise<number> {
  let values: Record<string, string | boolean | undefined>;
  try {
    ({ values } = parseArgs({
      args: [...argv],
      allowPositionals: false,
      options: {
        out: { type: "string" },
        url: { type: "string" },
        repo: { type: "string" },
        base: { type: "string" },
        "max-clicks": { type: "string" },
        "max-pages": { type: "string" },
        "browser-pages": { type: "string" },
        "require-bar": { type: "boolean" },
        "preview-bar": { type: "boolean" },
        "bar-pages": { type: "string" },
        "bar-npm": { type: "string" },
        shots: { type: "string" },
        "shot-pages": { type: "string" },
        browser: { type: "string" },
        settle: { type: "string" },
        timeout: { type: "string" },
        help: { type: "boolean" },
      },
    }));
  } catch (error) {
    io.stderr(`site-pages nav: ${error instanceof Error ? error.message : String(error)}\n\n${NAV_HELP}`);
    return 2;
  }
  if (values["help"]) {
    io.stdout(NAV_HELP);
    return 0;
  }
  const usage = (message: string) => {
    io.stderr(`site-pages nav: ${message}\n\n${NAV_HELP}`);
    return 2;
  };
  const text = (key: string) => (typeof values[key] === "string" ? (values[key] as string) : undefined);
  const out = text("out");
  const url = text("url");
  if ((out === undefined) === (url === undefined)) return usage("give --out or --url, not both");
  const maxClicks = Number(text("max-clicks") ?? 2);
  const maxPages = Number(text("max-pages") ?? 60);
  if (!Number.isInteger(maxClicks) || maxClicks < 1 || !Number.isInteger(maxPages) || maxPages < 1) return usage("--max-clicks and --max-pages must be whole numbers of 1 or more");
  const browserPages = Number(text("browser-pages") ?? 100);
  if (!Number.isInteger(browserPages) || browserPages < 4) return usage("--browser-pages must be a whole number of 4 or more");
  const settleMs = Number(text("settle") ?? 800);
  const timeoutMs = Number(text("timeout") ?? 30000);
  if (!(settleMs >= 0) || !(timeoutMs > 0)) return usage("--settle and --timeout must be numbers of milliseconds");
  const shotPages = (text("shot-pages") ?? "/,releases/,status/").split(",").map((entry) => entry.trim()).filter(Boolean);
  const notPath = shotPages.find((entry) => entry.includes(":") || entry.includes("\\"));
  if (notPath !== undefined) return usage(`a page is a path from the site home, not "${notPath}" (in Git Bash, set MSYS_NO_PATHCONV=1)`);
  let base = text("base");
  if (out !== undefined && base === undefined) {
    const name = (text("repo") ?? io.env["GITHUB_REPOSITORY"] ?? "").split("/")[1];
    if (!name) return usage("give --base, --repo or set GITHUB_REPOSITORY");
    base = /\.github\.io$/i.test(name) ? "/" : `/${name}/`;
  }
  if (base !== undefined) base = sitePathOf(base);
  let preview: BarOptions | undefined;
  if (values["preview-bar"] === true) {
    const repository = text("repo") ?? (url === undefined ? io.env["GITHUB_REPOSITORY"] : repositoryOfUrl(url));
    if (repository === undefined || !repository.includes("/")) return usage("--preview-bar needs --repo for a site that is not on github.io");
    const pages = parsePages(text("bar-pages") ?? "");
    if (pages instanceof Error) return usage(pages.message);
    const previewBase = base ?? (url === undefined ? "/" : new URL(withEndSlash(url)).pathname);
    const [owner = ""] = repository.split("/");
    const ownerSite = repository.toLowerCase() === `${owner.toLowerCase()}/${owner.toLowerCase()}.github.io`;
    preview = { repository, base: previewBase, pages, sitePages: true, npm: text("bar-npm"), portfolio: ownerSite ? undefined : `https://${owner.toLowerCase()}.github.io/` };
  }
  const shots = text("shots");
  const result = await crawlSite({
    out: out === undefined ? undefined : isAbsolute(out) ? out : resolve(io.cwd, out),
    url,
    base,
    maxClicks,
    maxPages,
    browserPages,
    requireBar: values["require-bar"] === true,
    previewBar: preview,
    shots: shots === undefined ? undefined : isAbsolute(shots) ? shots : resolve(io.cwd, shots),
    shotPages,
    browser: text("browser"),
    settleMs,
    timeoutMs,
    log: (line) => io.stdout(`${line}\n`),
  });
  for (const problem of firstLines(result.problems)) io.stdout(`FAIL ${problem}\n`);
  for (const warning of firstLines(result.warnings ?? [])) io.stdout(`WARN ${warning}\n`);
  if (result.unread.length > 0) io.stdout(`NO READ ${navUnreadText(result)}\n`);
  io.stdout(`site-pages nav: ${result.pages.length} ${result.pages.length === 1 ? "page" : "pages"}, ${result.problems.length} ${result.problems.length === 1 ? "problem" : "problems"}, ${result.unread.length} ${result.unread.length === 1 ? "page" : "pages"} not read.\n`);
  const step = io.env["GITHUB_STEP_SUMMARY"];
  if (step) appendFileSync(step, navSummary(result));
  return result.ok ? 0 : 1;
}
