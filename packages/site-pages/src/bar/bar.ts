/**
 * The shared site bar (`site-pages bar`). The Pages workflow writes one bar into each built HTML page of a site.
 * Thus each page of each site has the same way to each other page, and no site writes its own bar.
 *
 * The bar has the portfolio of the owner and the name of the site. It also has a link to each page of the site, to
 * GitHub and to npm. The link of the current page has `aria-current="page"`. The bar works at 360 px: its rows wrap.
 * Its CSS has its own class names and variables, so the CSS of a site does not change it.
 *
 * The bar ends with a slot for the controls of the site, for example a theme button. Each element of a page with the
 * attribute `data-site-bar-tool` moves into the slot. Thus a site keeps its controls and has no header of its own.
 *
 * The header of some sites is fixed to the top of the screen. A bar at the start of the body covers it. Such a site
 * names a place for the bar with the attribute `data-site-bar-place`, below its header.
 *
 * The first stop of the keyboard on each page is a skip link. The bar comes after the skip link of the page. When the page
 * has no such link at its start, the bar has one of its own.
 *
 * The site of an owner is at the root of its host, and the other sites of the owner are folders of that host. The bar shows
 * these sites apart from the pages of the site.
 */

import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import { isUnderBase } from "@mark1russell7/files/url-path";
import { escapeHtml, safeUrl } from "../render/html.ts";
import { permitInlineInPage } from "./csp.ts";
import { otherPaths, otherSites, type OtherSite } from "./other-sites.ts";
import { pathFromHome, sitePathOf } from "./site-paths.ts";

/** One link of the bar to a page of the site. */
export interface BarPage {
  readonly label: string;
  /** The path from the site home, for example `docs/`. The home is an empty text. */
  readonly path: string;
}

/** The content of the bar. */
export interface BarOptions {
  /** "owner/name" of the repository on GitHub. */
  readonly repository: string;
  /** The path of the site home, with a `/` at the start and at the end. */
  readonly base: string;
  /** The name of the site. The default is the name of the repository. */
  readonly siteName?: string | undefined;
  /** The pages of the site, after the home and before Releases and Status. */
  readonly pages: readonly BarPage[];
  /** The other sites of the same host, each with its path from the site home. The bar names them apart from the pages. */
  readonly sites?: readonly BarPage[] | undefined;
  /** True when the site has the Releases page and the Status page of site-pages. */
  readonly sitePages: boolean;
  /** The npm name of the package of the site, or undefined for no npm link. */
  readonly npm?: string | undefined;
  /** The URL of the portfolio of the owner, or undefined for no portfolio link. */
  readonly portfolio?: string | undefined;
}

/** The marker attribute of the bar. The navigation crawl looks for it. */
export const BAR_ATTRIBUTE = "data-site-bar";

/** The marker attribute of the element that holds the bar, on a site whose own header is fixed to the top of the screen. */
export const BAR_PLACE_ATTRIBUTE = "data-site-bar-place";

/**
 * The CSS of the bar. Each rule selects `.spb` or a part of it, so it changes only the bar. The reset of the bar has the weight of
 * one class: `:where()` adds no weight. Thus each later rule of the bar wins over the reset.
 *
 * The rule `a:focus~.spb` is for the skip link of a page, which comes before the bar. With the focus on that link, the bar
 * has no layer of its own. Thus the link shows over the bar.
 *
 * A site gives the bar the colors of its page with `--site-bar-bg` and `--site-bar-rule`, on `:root` or on `body`. The bar keeps
 * its own colors with no such value. A bar in a place of the site (`data-site-bar-place`) has no layer, so a fixed header stays over it.
 */
export const BAR_CSS: string = `
.spb{--spb-bg:var(--site-bar-bg,#ffffff);--spb-fg:#151c2e;--spb-muted:#5f6880;--spb-rule:var(--site-bar-rule,#d6dbe5);--spb-accent:#2346c4;--spb-wash:#e7ecfd;
color-scheme:light;position:relative;z-index:2147483000;display:block;margin:0;padding:0;background:var(--spb-bg);color:var(--spb-fg);
border-bottom:1px solid var(--spb-rule);font:400 14px/1.4 system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;
text-align:left;letter-spacing:normal;text-transform:none}
@media (prefers-color-scheme:dark){.spb{--spb-bg:var(--site-bar-bg,#151a2b);--spb-fg:#e6e9f3;--spb-muted:#a3abc2;--spb-rule:var(--site-bar-rule,#2b3350);--spb-accent:#93abff;--spb-wash:#1f2a4f;color-scheme:dark}}
:root[data-theme="dark"] .spb,:root.dark .spb{--spb-bg:var(--site-bar-bg,#151a2b);--spb-fg:#e6e9f3;--spb-muted:#a3abc2;--spb-rule:var(--site-bar-rule,#2b3350);--spb-accent:#93abff;--spb-wash:#1f2a4f;color-scheme:dark}
:root[data-theme="light"] .spb,:root.light .spb{--spb-bg:var(--site-bar-bg,#ffffff);--spb-fg:#151c2e;--spb-muted:#5f6880;--spb-rule:var(--site-bar-rule,#d6dbe5);--spb-accent:#2346c4;--spb-wash:#e7ecfd;color-scheme:light}
.spb :where(*:not(.spb-tools *)){box-sizing:border-box;margin:0;padding:0;font:inherit;letter-spacing:inherit}
.spb-tools{display:flex;align-items:center;gap:8px}
.spb-tools:empty{display:none}
.spb-in{max-width:80rem;margin:0 auto;padding:6px 12px;display:flex;flex-wrap:wrap;align-items:center;gap:4px 16px}
.spb-id{display:flex;align-items:center;gap:6px;min-width:0;margin-right:auto}
.spb-id a{color:var(--spb-fg);text-decoration:none;border-radius:4px;overflow-wrap:anywhere}
.spb-owner{color:var(--spb-muted)!important}
.spb-site{font-weight:700}
.spb-id a:hover,.spb-links a:hover{text-decoration:underline;text-underline-offset:3px}
.spb-sep{color:var(--spb-muted)}
.spb-links{display:flex;flex-wrap:wrap;align-items:center;gap:2px;list-style:none}
.spb-links a{display:inline-block;padding:4px 8px;min-height:32px;line-height:24px;border-radius:6px;color:var(--spb-accent);text-decoration:none;white-space:nowrap}
.spb-links a[aria-current="page"]{background:var(--spb-wash);color:var(--spb-fg);font-weight:600}
.spb-out{color:var(--spb-muted)!important}
.spb-sites{display:flex;flex-wrap:wrap;align-items:center;gap:2px 4px;color:var(--spb-muted)}
.spb a:focus-visible{outline:2px solid var(--spb-accent);outline-offset:1px}
.spb a.spb-skip{position:absolute;left:-9999px;top:0;z-index:1;padding:4px 12px;background:var(--spb-bg);color:var(--spb-accent)}
.spb a.spb-skip:focus{left:8px;top:6px}
a.spb-first{position:fixed;left:-9999px;top:6px;z-index:2147483647;padding:4px 12px;background:Canvas;color:LinkText}
a.spb-first:focus{left:8px}
a:focus~.spb{position:static;z-index:auto}
[${BAR_PLACE_ATTRIBUTE}] .spb{z-index:auto}
@media print{.spb{display:none}}
`;

/** This function gives the path of a page from the site home, with no `index.html`. The home is an empty text. */
export function pagePath(file: string): string {
  return file.split(sep).join("/").replace(/(^|\/)index\.html$/, "$1");
}

/**
 * This function gives the link of the bar that is the current page: the link with the longest path that starts the
 * page path. The home link is current only on the home page.
 */
export function currentLink(links: readonly BarPage[], path: string): BarPage | undefined {
  let best: BarPage | undefined;
  for (const entry of links) {
    const match = entry.path === "" ? path === "" : path === entry.path || (entry.path.endsWith("/") && isUnderBase(path, entry.path));
    if (match && (best === undefined || entry.path.length > best.path.length)) best = entry;
  }
  return best;
}

/** This function gives the links of the bar to the pages of the site, in order: the home, the pages, Releases and Status. */
export function barPages(options: BarOptions): BarPage[] {
  const pages: BarPage[] = [{ label: "Home", path: "" }, ...options.pages.filter((entry) => entry.path !== "")];
  if (options.sitePages) pages.push({ label: "Releases", path: "releases/" }, { label: "Status", path: "status/" });
  const seen = new Set<string>();
  return pages.filter((entry) => {
    if (seen.has(entry.path)) return false;
    seen.add(entry.path);
    return true;
  });
}

/**
 * This function gives the options with each page of another site in `sites` and not in `pages`. The label in the bar stays.
 */
export function splitSites(options: BarOptions, other: OtherSite): BarOptions {
  const sites = options.pages.filter((entry) => other(entry.path) !== undefined);
  return sites.length === 0 ? options : { ...options, pages: options.pages.filter((entry) => !sites.includes(entry)), sites: [...(options.sites ?? []), ...sites] };
}

/** This function gives the HTML of the bar for the page at `path`. */
export function barHtml(options: BarOptions, path: string): string {
  const [owner = "", name = ""] = options.repository.split("/");
  const href = (page: string) => escapeHtml(`${options.base}${page}`);
  const pages = barPages(options);
  const current = currentLink(pages, path);
  const portfolio = options.portfolio === undefined ? undefined : safeUrl(options.portfolio);
  const id = [
    portfolio ? `<a class="spb-owner" href="${escapeHtml(portfolio)}">${escapeHtml(owner)}</a><span class="spb-sep" aria-hidden="true">/</span>` : "",
    `<a class="spb-site" href="${href("")}">${escapeHtml(options.siteName ?? name)}</a>`,
  ].join("");
  const links = pages.map((entry) => {
    const mark = entry === current ? ' aria-current="page"' : "";
    return `<li><a href="${href(entry.path)}" target="_self"${mark}>${escapeHtml(entry.label)}</a></li>`;
  });
  links.push(`<li><a class="spb-out" href="https://github.com/${escapeHtml(options.repository)}">GitHub</a></li>`);
  if (options.npm) links.push(`<li><a class="spb-out" href="https://www.npmjs.com/package/${escapeHtml(options.npm)}">npm</a></li>`);
  const sites = (options.sites ?? []).map((entry) => `<li><a class="spb-out" href="${href(entry.path)}">${escapeHtml(entry.label)}</a></li>`);
  const others = sites.length === 0 ? "" : `<div class="spb-sites"><span>Other sites</span><ul class="spb-links" aria-label="Other sites">${sites.join("")}</ul></div>`;
  return `<nav class="spb" ${BAR_ATTRIBUTE} aria-label="Site"><div class="spb-in"><div class="spb-id">${id}</div><ul class="spb-links">${links.join("")}</ul>${others}${TOOLS_SLOT}</div></nav>${BAR_END}`;
}

/** The marker attribute of a control of the site that moves into the bar, for example a theme button. */
export const BAR_TOOL_ATTRIBUTE = "data-site-bar-tool";
const TOOLS_SLOT = '<div class="spb-tools" data-site-bar-tools></div>';
const BAR_END = "<!--/site-bar-->";
const BAR_PATTERN = /\n?<nav class="spb" data-site-bar[\s\S]*?<\/nav><!--\/site-bar-->/;
// The controls in the slot of a bar from an earlier start
const BAR_TOOLS_PATTERN = /<div class="spb-tools" data-site-bar-tools>([\s\S]*?)<\/div><\/div>(?:<span id="spb-end" tabindex="-1"><\/span>)?<\/nav><!--\/site-bar-->$/;
// An element with the attribute data-site-bar-tool, up to its end tag. The attribute data-site-bar-tools does not match.
const TOOL_PATTERN = /<([a-z][a-z0-9-]*)\b(?=[^>]*\sdata-site-bar-tool(?=[\s=>/]))[^>]*>([\s\S]*?)<\/\1\s*>/gi;

/**
 * This function takes each control of the site (`data-site-bar-tool`) out of the HTML, and gives the HTML and the
 * controls in order. An element that holds an element with the same tag stays, because a pattern cannot find its end.
 */
export function takeTools(html: string): { html: string; tools: string[] } {
  const tools: string[] = [];
  const out = html.replace(TOOL_PATTERN, (element: string, tag: string, inner: string) => {
    if (new RegExp(`<${tag}[\\s>/]`, "i").test(inner)) return element;
    tools.push(element);
    return "";
  });
  return { html: out, tools };
}
// The start tag of the place. The bar goes after it, so a second start finds the place again.
const PLACE_PATTERN = new RegExp(`<[a-z][a-z0-9-]*\\b(?=[^>]*\\s${BAR_PLACE_ATTRIBUTE}(?=[\\s=>/]))[^>]*>`, "i");
const STYLE_ID = "site-bar-css";
const STYLE_PATTERN = /<style id="site-bar-css">[\s\S]*?<\/style>/;
// The header of the Releases page and the Status page of site-pages. The bar takes its place.
const SP_HEADER_PATTERN = /<header class="sp-header">[\s\S]*?<\/header>\n?/;

// The start of a bar and its end, for the skip link of the bar
const BAR_START = '<div class="spb-in">';
const BAR_LAST = `</div></nav>${BAR_END}`;
/** The mark at the end of the bar. The skip link of the bar goes to it on a page whose `<main>` has no id. */
const SKIP_MARK = '<span id="spb-end" tabindex="-1"></span>';
// The parts that can come before the skip link of a page: white space, comments, scripts and styles
const BEFORE_SKIP = /\s+|<!--[\s\S]*?-->|<(script|style|noscript|template)\b[^>]*>[\s\S]*?<\/\1\s*>/iy;
// A link to a part of the same page, for example <a class="skip" href="#main">Skip</a>
const SKIP_LINK = /<a\b(?=[^>]*\shref=(?:"#[^"]+"|'#[^']+'|#[^\s>"']+))[^>]*>[\s\S]*?<\/a\s*>/iy;
const MAIN_ID = /<main\b[^>]*?\sid=(?:"([^"\s]+)"|'([^'\s]+)'|([^\s>"']+))/i;

/**
 * This function gives the end of the skip links at the start of the HTML, or undefined when the HTML does not start with one.
 * A skip link is a link to a part of the same page. White space, comments, scripts and styles can come before it.
 */
export function skipLinksEnd(html: string): number | undefined {
  let at = 0;
  let end: number | undefined;
  for (;;) {
    BEFORE_SKIP.lastIndex = at;
    SKIP_LINK.lastIndex = at;
    const before = BEFORE_SKIP.exec(html);
    const link = before === null ? SKIP_LINK.exec(html) : null;
    const part = before ?? link;
    if (part === null) return end;
    at += part[0].length;
    if (link !== null) end = at;
  }
}

// The skip link that comes before the header of a page with a place, from an earlier start
const FIRST_PATTERN = /\n<a class="spb-first"[^>]*>[^<]*<\/a>/;

/**
 * This function gives a skip link and the bar for a page that starts with no skip link. The link goes to the `<main>` of the
 * page when it has an id. Otherwise the link goes to a mark at the end of the bar, so the next stop is the first control
 * after the bar. The link is the first link of the bar. On a page with a place, the bar comes after the header of the page.
 * Then `first` has the link, for the start of the body.
 */
function withSkipLink(bar: string, html: string, placed: boolean): { first: string; bar: string } {
  const main = MAIN_ID.exec(html);
  const id = main?.[1] ?? main?.[2] ?? main?.[3];
  const link = `<a class="${placed ? "spb-first" : "spb-skip"}" href="#${id ?? "spb-end"}">Skip to the content</a>`;
  const marked = id === undefined ? bar.replace(BAR_LAST, () => `</div>${SKIP_MARK}</nav>${BAR_END}`) : bar;
  return placed ? { first: `\n${link}`, bar: marked } : { first: "", bar: marked.replace(BAR_START, () => `${link}${BAR_START}`) };
}

/**
 * This function writes the bar into the HTML of one page. The bar comes first in `<body>`, after the skip link of the page.
 * On a page with an element `data-site-bar-place`, the bar goes into that element.
 * A page that does not start with a skip link gets one in the bar. With a place, that link is the first part of the body.
 * The CSS of the bar comes last in `<head>`. A bar from an earlier start goes away, so the function can start two times on one page. The header of a
 * page of site-pages also goes away. Each control of the site moves into the slot of the bar, and the controls of an
 * earlier bar stay in it. The function gives the HTML with no change when the page has no `<body>`. When the page has
 * a CSP `meta`, its policy gets the hash of the CSS.
 */
export function injectBar(html: string, bar: string): string {
  const body = /<body\b[^>]*>/i.exec(html);
  if (body === null) return html;
  const old = BAR_PATTERN.exec(html)?.[0] ?? "";
  const kept = BAR_TOOLS_PATTERN.exec(old)?.[1] ?? "";
  const taken = takeTools(html.replace(STYLE_PATTERN, "").replace(BAR_PATTERN, "").replace(FIRST_PATTERN, "").replace(SP_HEADER_PATTERN, ""));
  let out = taken.html;
  const slot = `<div class="spb-tools" data-site-bar-tools>${kept}${taken.tools.join("")}</div>`;
  const style = `<style id="${STYLE_ID}">${BAR_CSS}</style>`;
  out = /<\/head>/i.test(out) ? out.replace(/<\/head>/i, () => `${style}</head>`) : out.replace(/<body\b[^>]*>/i, (tag) => `${style}${tag}`);
  const tag = /<body\b[^>]*>/i.exec(out);
  const start = tag === null ? 0 : tag.index + tag[0].length;
  const skip = skipLinksEnd(out.slice(start));
  const place = PLACE_PATTERN.exec(out);
  const linked = skip === undefined ? withSkipLink(bar, out.slice(start), place !== null) : { first: "", bar };
  const filled = linked.bar.replace(TOOLS_SLOT, () => slot);
  const at = place === null ? start + (skip ?? 0) : place.index + place[0].length;
  out = `${out.slice(0, start)}${linked.first}${out.slice(start, at)}\n${filled}${out.slice(at)}`;
  return permitInlineInPage(out, { styles: [BAR_CSS] });
}

/** This function gives the HTML files of a folder, as paths from the folder, in a stable order. */
export function htmlFiles(root: string): string[] {
  const files: string[] = [];
  const walk = (folder: string) => {
    for (const entry of readdirSync(folder, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = join(folder, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && entry.name.endsWith(".html")) files.push(relative(root, full));
    }
  };
  walk(root);
  return files;
}

/**
 * This function gives the options for a built site folder. A page that the home page of the folder names as another site
 * (`site-check-other-paths`) goes into `sites`, unless the folder has it.
 */
export function barOptionsOf(out: string, options: BarOptions): BarOptions {
  const home = join(out, "index.html");
  const pattern = existsSync(home) ? otherPaths(readFileSync(home, "utf8")) : undefined;
  return splitSites(options, otherSites(options.base, pattern, (path) => existsSync(join(out, path))));
}

/** This function writes the bar into each HTML page of the built site folder, and gives the number of pages. */
export function applyBar(out: string, given: BarOptions): number {
  const options = barOptionsOf(out, given);
  const files = htmlFiles(out);
  for (const file of files) {
    const full = join(out, file);
    const html = readFileSync(full, "utf8");
    const next = injectBar(html, barHtml(options, pagePath(file)));
    if (next !== html) writeFileSync(full, next);
  }
  return files.length;
}

/** The input and output of the CLI. */
export interface BarIo {
  cwd: string;
  env: NodeJS.ProcessEnv;
  stdout: (text: string) => void;
  stderr: (text: string) => void;
}

export const BAR_HELP = `Usage: site-pages bar --out <dir> [options]

Writes the shared site bar into each HTML page of the built site folder. The bar comes first in the
body of the page, after the skip link of the page. A page with no skip link gets one in the bar.
A site with a header that is fixed to the top names a place for the bar below that header, with
the attribute data-site-bar-place.
The bar has the portfolio of the owner, the name of the site, a link to each page of the site,
GitHub and npm. The bar takes the place of the header of the pages of site-pages.

Options:
  --out <dir>          The built site folder
  --repo <owner/name>  The GitHub repository (default: $GITHUB_REPOSITORY)
  --base </name/>      The path of the site home (default: "/<name>/", or "/" for <owner>.github.io)
  --site-name <name>   The name of the site in the bar (default: the name of the repository)
  --pages <list>       The pages of the site after the home, as label=path pairs separated by
                       commas, for example "Demo=demo/,Docs=docs/". A page that the home page names
                       as another site (the meta tag site-check-other-paths) shows apart, under
                       "Other sites".
  --site-pages         Adds the links to releases/ and status/
  --npm <name>         The npm name of the package, for the npm link
  --portfolio <url>    The portfolio of the owner (default: https://<owner>.github.io/, and no
                       portfolio link on the site <owner>.github.io)
  --help               Shows this text
`;

/** This function parses the value of `--pages`. It gives an Error for a pair with no label or no path. */
export function parsePages(text: string): BarPage[] | Error {
  const pages: BarPage[] = [];
  for (const pair of text.split(",").map((entry) => entry.trim()).filter(Boolean)) {
    const at = pair.indexOf("=");
    const label = at < 0 ? "" : pair.slice(0, at).trim();
    const path = at < 0 ? "" : pathFromHome(pair.slice(at + 1).trim());
    if (label === "" || path === "" || path.includes(":") || path.includes("\\")) return new Error(`"${pair}" is not a pair of a label and a path from the site home, for example Docs=docs/`);
    pages.push({ label, path });
  }
  return pages;
}

/** This function starts the `bar` command with its arguments, without the word `bar`. */
export function runBarCli(argv: readonly string[], io: BarIo): number {
  let values: Record<string, string | boolean | undefined>;
  try {
    ({ values } = parseArgs({
      args: [...argv],
      allowPositionals: false,
      options: {
        out: { type: "string" },
        repo: { type: "string" },
        base: { type: "string" },
        "site-name": { type: "string" },
        pages: { type: "string" },
        "site-pages": { type: "boolean" },
        npm: { type: "string" },
        portfolio: { type: "string" },
        help: { type: "boolean" },
      },
    }));
  } catch (error) {
    io.stderr(`site-pages bar: ${error instanceof Error ? error.message : String(error)}\n\n${BAR_HELP}`);
    return 2;
  }
  if (values["help"]) {
    io.stdout(BAR_HELP);
    return 0;
  }
  const usage = (message: string) => {
    io.stderr(`site-pages bar: ${message}\n\n${BAR_HELP}`);
    return 2;
  };
  const text = (key: string) => (typeof values[key] === "string" && values[key] !== "" ? (values[key] as string) : undefined);
  const out = text("out");
  if (out === undefined) return usage("give --out");
  const repository = text("repo") ?? io.env["GITHUB_REPOSITORY"] ?? "";
  const [owner = "", name = ""] = repository.split("/");
  if (owner === "" || name === "") return usage("give --repo <owner/name> or set GITHUB_REPOSITORY");
  const ownerSite = name.toLowerCase() === `${owner.toLowerCase()}.github.io`;
  const rawBase = text("base") ?? (ownerSite ? "/" : `/${name}/`);
  const base = sitePathOf(rawBase);
  const pages = parsePages(text("pages") ?? "");
  if (pages instanceof Error) return usage(pages.message);
  const portfolio = text("portfolio") ?? (ownerSite ? undefined : `https://${owner.toLowerCase()}.github.io/`);
  const options: BarOptions = { repository, base, siteName: text("site-name"), pages, sitePages: values["site-pages"] === true, npm: text("npm"), portfolio };
  const folder = isAbsolute(out) ? out : resolve(io.cwd, out);
  let shown: BarOptions;
  let count: number;
  try {
    shown = barOptionsOf(folder, options);
    count = applyBar(folder, options);
  } catch (error) {
    io.stderr(`site-pages bar: ${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  }
  if (count === 0) {
    io.stderr(`site-pages bar: ${out} has no HTML page\n`);
    return 1;
  }
  io.stdout(`site-pages bar: the bar is in ${count} pages, with ${barPages(shown).map((entry) => entry.label).join(", ")}.${shown.sites ? ` Other sites: ${shown.sites.map((entry) => entry.label).join(", ")}.` : ""}\n`);
  return 0;
}
