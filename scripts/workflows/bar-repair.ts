// The repair of an old site header, for the shared site bar. A site that turns the bar on must not show the links of the bar
// again in its own header: `site-pages nav --require-bar` stops such a deploy. This module gives the repaired files of one
// site: the site.json, the HTML pages, the styles and the page test. It reads no file and starts no process, so the command
// bar-patches.ts gives it the files and writes the result.
//
// The repair reads only HTML files. A header that a program writes (Astro, React, a build script) needs a person, and the
// result then says so. The repair takes away only the four kinds of link that each bar has: the home, Releases, Status and
// the repository. A link to a part of the page, to a different page of the site or to npm stays.
import { posix } from "node:path";
import { BAR_TOOL_ATTRIBUTE } from "../../packages/site-pages/src/bar/bar.ts";
import { sitePath } from "../../packages/site-pages/src/check/nav.ts";
import { budgetPages, barOn } from "./bar-sites.ts";
import { siteUrl, type Site } from "./site-list.ts";

/** The files of one site that the repair reads. The paths in `files` start at the folder of the site. */
export interface SiteSource extends Site {
  /** The text of .github/site.json, or null for no file. */
  readonly site: string | null;
  /** The text of package.json, or null for no file. */
  readonly manifest: string | null;
  /** The folder of the site in its repository, or undefined when site.json does not tell it. */
  readonly folder: string | undefined;
  readonly files: ReadonlyMap<string, string>;
}

/** The result of the repair of one site. */
export interface SiteRepair {
  /** `patch`: the repair made the files. `by-hand`: a person must make the change, for the reasons. `has`: the bar is on. */
  readonly state: "patch" | "by-hand" | "has";
  readonly reasons: readonly string[];
  /** The new text of each changed file, by its path from the root of the repository. */
  readonly files: ReadonlyMap<string, string>;
  /** The parts of a patch that a person must look at. */
  readonly notes: readonly string[];
}

/** The path of the file that turns the bar on. */
export const SITE_FILE = ".github/site.json";
const COMMENT = "<!-- The shared site bar of site-pages (site-bar in .github/site.json) has the links of the site. The build moves the theme button into the bar. -->";
const HEADER = /([ \t]*)(<header\b[^>]*>)([\s\S]*?)(<\/header\s*>)/gi;
const MENU = /<nav\b[^>]*>[\s\S]*?<\/nav\s*>/gi;
const FOOTER = /(<footer\b[\s\S]*?<\/footer\s*>)/i;
const LINK = /<a\b[^>]*?\shref=(?:"([^"]*)"|'([^']*)')[^>]*>([\s\S]*?)<\/a\s*>/gi;
// An element with only marks of removed elements and spaces in it
const EMPTIED = /<(li|ul|ol|p|nav|div|span)\b[^>]*>\s*(?:\0\s*)+<\/\1\s*>/gi;
const RULE = /([^{};]*)\{([^{}]*)\}/g;

/** This function gives the folder of a site from its site.json: the folder that holds the output folder of the build. */
export function siteFolder(site: string | null): string | undefined {
  if (barOn(site) === undefined) return undefined;
  const out = (JSON.parse(site ?? "{}") as Record<string, unknown>)["out"];
  if (typeof out !== "string") return undefined;
  const folder = posix.dirname(posix.normalize(out));
  return folder === "." || folder.startsWith("..") || folder.startsWith("/") ? undefined : folder;
}

/** This function turns the bar on in the text of a site.json. The other lines of the text stay as they are. */
export function turnOn(site: string): string {
  if (barOn(site) === true) return site;
  const off = /("site-bar"\s*:\s*)[^,}\s]+/;
  if (off.test(site)) return site.replace(off, "$1true");
  const lines = /^([\s\S]*?)(\s*)\}(\s*)$/.exec(site);
  if (lines === null) throw new TypeError(`The text of ${SITE_FILE} does not end with an object.`);
  const [, start = "", space = "", end = ""] = lines;
  const indent = /\n([ \t]+)"/.exec(site)?.[1];
  const key = indent === undefined ? ' "site-bar": true' : `\n${indent}"site-bar": true`;
  return `${start}${start.trimEnd().endsWith("{") ? "" : ","}${key}${space}}${end}`;
}

/** The repair of the headers and the menus of one page. */
export interface PageRepair {
  readonly html: string;
  /** The `href` of each link that the repair took out. */
  readonly removed: readonly string[];
  /** The class names in the removed elements. */
  readonly classes: readonly string[];
  /** True when the header now holds only the theme button. */
  readonly tool: boolean;
}

const classesOf = (html: string): string[] => [...html.matchAll(/\sclass=(?:"([^"]*)"|'([^']*)')/g)].flatMap((match) => (match[1] ?? match[2] ?? "").split(/\s+/).filter((name) => name !== ""));

/** This function takes the wrappers off a text that holds one element in `nav` and `div` elements. */
function unwrapped(html: string): string {
  let inner = html.trim();
  for (;;) {
    const next = /^<(nav|div)\b[^>]*>([\s\S]*)<\/\1\s*>$/i.exec(inner)?.[2];
    if (next === undefined) return inner;
    inner = next.trim();
  }
}

/**
 * This function takes the links of the bar out of the headers and the menus of one page. `path` is the path of the page from
 * the home. The gate of the bar reads each `header` and each `nav` that is not in a footer, so the repair reads the same.
 */
export function repairPage(html: string, path: string, { owner, name }: Site): PageRepair {
  const home = new URL(siteUrl(owner, name));
  const page = new URL(path, home);
  const repository = `https://github.com/${owner}/${name}`.toLowerCase();
  const removed: string[] = [];
  const classes = new Set<string>();
  let tool = false;
  const inBar = (href: string): boolean => {
    if (href.startsWith("#") || href.includes("?") || !URL.canParse(href, page.href)) return false;
    const url = new URL(href, page);
    if (`${url.origin}${url.pathname}`.replace(/\/$/, "").toLowerCase() === repository) return true;
    const target = sitePath(url.href, home);
    // A link to a part of the current page stays, also when it has the address of the page
    if (url.hash !== "" && target === path) return false;
    return target !== undefined && ["", "releases/", "status/"].includes(target);
  };
  const use = (element: string): string => {
    for (const item of classesOf(element)) classes.add(item);
    return "\0";
  };
  /** This function gives the text with no link of the bar, or undefined for a text with no such link. */
  const clean = (text: string): string | undefined => {
    const before = removed.length;
    let out = text.replace(LINK, (link: string, double: string | undefined, single: string | undefined, label: string, at: number) => {
      const href = (double ?? single ?? "").trim();
      if (!inBar(href)) return link;
      removed.push(href);
      // The text of the main heading stays: only its link goes away
      const start = text.slice(0, at);
      if (start.lastIndexOf("<h1") <= start.lastIndexOf("</h1")) return use(link);
      use(/^<a\b[^>]*>/i.exec(link)?.[0] ?? "");
      return label;
    });
    if (removed.length === before) return undefined;
    // An element that held only removed links goes away too. An element that was empty before stays: a program can fill it.
    for (let last = ""; last !== out; ) {
      last = out;
      out = out.replace(EMPTIED, use);
    }
    // A line that had only a removed element goes away
    out = out.replace(/\n[ \t]*\0[ \t]*(?=\n)/g, "").replace(/[ \t]*\0/g, "");
    // The menu of the bar has the name "Site", so each other menu gets a name of its own
    return out.replace(/<nav\b[^>]*>(?:(?!<\/nav)[\s\S])*/gi, (menu) => {
      const links = [...menu.matchAll(LINK)].map((match) => match[1] ?? match[2] ?? "");
      return menu.replace(/(<nav\b[^>]*\saria-label=)"Site"/i, `$1"${links.length > 0 && links.every((href) => href.startsWith("#")) ? "Sections" : "Pages"}"`);
    });
  };
  const repair = (part: string): string =>
    part
      .replace(HEADER, (header: string, indent: string, open: string, content: string, close: string) => {
        const inner = clean(content);
        if (inner === undefined) return header;
        const only = /^<button\b([^>]*)>((?:(?!<button\b)[\s\S])*)<\/button\s*>$/i.exec(unwrapped(inner));
        if (only === null) return `${indent}${open}${inner}${close}`;
        tool = true;
        use(inner.slice(0, inner.indexOf("<button")));
        const [, attributes = "", label = ""] = only;
        const mark = attributes.includes(BAR_TOOL_ATTRIBUTE) ? "" : ` ${BAR_TOOL_ATTRIBUTE}`;
        return `${indent}${COMMENT}\n${indent}${open}<button${attributes}${mark}>${label}</button>${close}`;
      })
      .replace(MENU, (menu) => clean(menu) ?? menu);
  // The split has a group, so each footer is an entry of its own between two other parts
  const out = html.split(FOOTER).map((part, at) => (at % 2 === 1 ? part : repair(part)));
  return { html: out.join(""), removed, classes: [...classes], tool };
}

/** This function gives the path of the page of a file. The build puts a file of `public` at the root of the site. */
const pageOf = (file: string): string => file.replace(/^public\//, "").replace(/(^|\/)index\.html$/, "$1");

/**
 * This function takes the rules that no element uses out of a style file. `unused` has the class names with no use. With
 * `menus` false, no page has a `nav` element, so the rules of a bare `nav` go away too. `tool` tells
 * which of the repaired pages have a header with only the theme button.
 */
export function repairStyle(css: string, { unused, menus, tool }: { readonly unused: readonly string[]; readonly menus: boolean; readonly tool: "all" | "some" | "none" }): string {
  const gone = (selector: string): boolean => {
    const text = selector.trim();
    if (!menus && /^(?:\.top\s+)?nav(?![\w-])/.test(text)) return true;
    return unused.some((name) => new RegExp(`\\.${name.replace(/[^\w-]/g, "\\$&")}(?![\\w-])`).test(text));
  };
  let changed = false;
  let first = true;
  const out = css.replace(RULE, (rule: string, head: string, body: string) => {
    const [, lead = "", selectors = ""] = /^((?:\s|\/\*[\s\S]*?\*\/)*)([\s\S]*)$/.exec(head) ?? [];
    // A rule such as @font-face has no selector, and a selector with a function can hold a comma
    if (selectors.trim() === "" || selectors.startsWith("@") || selectors.includes("(")) return rule;
    const all = selectors.split(",");
    const kept = all.filter((selector) => !gone(selector));
    if (kept.length === 0) {
      changed = true;
      return lead.trimEnd();
    }
    const head2 = kept.length === all.length ? selectors : kept.map((selector, at) => (at === 0 ? selector.trimStart() : selector)).join(",").replace(/\s*$/, " ");
    changed ||= kept.length < all.length;
    if (tool === "none" || !first || kept.length !== 1 || kept[0]?.trim() !== ".top") return `${lead}${head2}{${body}}`;
    first = false;
    changed = true;
    const lines = tool === "some" ? body : body.replace(/(\bjustify-content\s*:\s*)[\w-]+/, "$1flex-end").replace(/\s*\b(?:flex-wrap|align-items|gap)\s*:[^;}]*;/g, "");
    const empty = css.includes(".top:empty") ? "" : body.includes("\n") ? "\n\n.top:empty {\n  display: none;\n}" : "\n.top:empty { display: none; }";
    return `${lead}/* ${tool === "all" ? "The header" : "On some pages the header"} holds only the theme button. The build moves the button into the shared site bar, so the empty header goes away. */\n${head2}{${lines}}${empty}`;
  });
  // A media query with no rule left goes away
  return changed ? out.replace(/\n*@media[^{}]*\{\s*\}/g, "").replace(/\n{3,}/g, "\n\n").replace(/^\n+/, "") : css;
}

/**
 * This function gives a test file after the repair of the pages, or the same text for a file with no line to change. `file` and
 * the names of `pages` start at the folder of the site. `siteFile` is the path from the test file to the site.json.
 */
export function repairTest(test: string, file: string, pages: ReadonlyMap<string, PageRepair>, siteFile: string): string {
  // The names of the test file that hold the text of a page, for example `const page = readFileSync(new URL("../index.html", ...`
  const names = new Map<string, string>();
  for (const [, name = "", path = ""] of test.matchAll(/^const (\w+) = [^\n]*["'](\.\.?\/[^"'\n]*\.html)["']/gm)) names.set(name, posix.join(posix.dirname(file), path));
  const gone = (line: string): boolean => {
    const [, name = "", , text = ""] = /^\s*expect\((\w+)\)\.toContain\((["'`])(.*)\2\);\s*$/.exec(line) ?? [];
    const page = pages.get(names.get(name) ?? "");
    return page !== undefined && page.removed.some((href) => text.includes(`href="${href}"`)) && !page.html.includes(text);
  };
  const lines = test.split("\n").filter((line) => !gone(line));
  let out = lines.join("\n");
  if (out.length < test.length) out = out.replaceAll(/"links to the (?:home, to the )?pages of site-pages and to the repository"/g, '"links to the pages of site-pages"');
  // A test with no line left goes away
  out = out.replace(/\n[ \t]*(?:it|test)\("[^"\n]*", \(\) => \{\s*\}\);(?=\n)/g, "");
  const [name] = [...names].find(([, path]) => path === "index.html") ?? [];
  const home = pages.get("index.html");
  const suite = /^describe\("the home page", \(\) => \{\n/m;
  if (name === undefined || home === undefined || !suite.test(out) || !/\breadFileSync\b/.test(out) || /\bsite\b/.test(out.replace(/(["'`]).*?\1/g, ""))) return out;
  const own = home.tool
    ? `  it("has the links of the site in the shared site bar, so its header holds only the theme button", () => {
    expect(site["site-bar"]).toBe(true);
    const header = /<header\\b[^>]*>([\\s\\S]*?)<\\/header>/.exec(${name})?.[1] ?? "";
    expect(header).toMatch(/^<button [^>]*data-site-bar-tool[^>]*>/);
    expect(header).not.toContain("<a ");
  });
`
    : `  it("has the links of the site in the shared site bar, so its header does not show them again", () => {
    expect(site["site-bar"]).toBe(true);
    const header = /<header\\b[\\s\\S]*?<\\/header>/.exec(${name})?.[0] ?? "";
    expect(header).toContain("<a ");
    for (const href of [${[...new Set(home.removed)].map((href) => JSON.stringify(href)).join(", ")}]) expect(header).not.toContain(\`href="\${href}"\`);
  });
`;
  return out
    .replace(new RegExp(`^const ${name} = .*$`, "m"), (line) => `${line}\nconst site = JSON.parse(readFileSync(new URL("${siteFile}", import.meta.url), "utf8")) as Record<string, unknown>;`)
    .replace(suite, (line) => `${line}${own}\n`);
}

const byHand = (...reasons: string[]): SiteRepair => ({ state: "by-hand", reasons, files: new Map(), notes: [] });

/** This function gives the repair of one site: the changed files, or the reasons why a person must make the change. */
export function repairSite(source: SiteSource): SiteRepair {
  const { site, folder, files } = source;
  if (barOn(site) === true) return { state: "has", reasons: [], files: new Map(), notes: [] };
  const budgets = budgetPages(source.manifest);
  if (budgets.length > 0) return byHand(`the budget of the first screen of ${budgets.join(", ")} does not have the words and links of the bar, so the owner must choose between the two`);
  if (site === null || barOn(site) === undefined) return byHand(`the repository has no ${SITE_FILE} that the repair can read`);
  if (folder === undefined) return byHand(`the key "out" of ${SITE_FILE} does not tell the folder of the site`);
  const pages = new Map([...files].filter(([file]) => file.endsWith(".html")).map(([file, html]) => [file, repairPage(html, pageOf(file), source)]));
  const changed = [...pages].filter(([, page]) => page.removed.length > 0);
  if (changed.length === 0) return byHand("no HTML file has a header with a link of the bar, so a program writes the header");
  const homePage = pages.get("index.html");
  if (homePage === undefined || homePage.removed.length === 0) return byHand("the header of the home page has no link of the bar in its HTML file, so a program writes the links");

  const out = new Map<string, string>([[SITE_FILE, turnOn(site)]]);
  // The probe of the bars in the site check (one-bar.ts) counts each header with content. Its default is a report, not a fail.
  const heads = changed.filter(([, page]) => !page.tool && /<header\b/i.test(page.html)).length;
  const notes: string[] = heads === 0 ? [] : [`${String(heads)} of ${String(changed.length)} changed pages ${heads === 1 ? "keeps its" : "keep their"} own header for its other content, so the site check reports two bars there`];
  const put = (file: string, text: string): void => {
    if (text !== files.get(file)) out.set(posix.join(folder, file), text);
  };
  for (const [file, page] of changed) put(file, page.html);
  const removed = [...new Set(changed.flatMap(([, page]) => page.removed))];
  const tests = [...files].filter(([file]) => /\.test\.[jt]sx?$/.test(file));
  const programs = [...files].filter(([file]) => /\.(?:[cm]?[jt]sx?|astro)$/.test(file) && !/\.test\.[jt]sx?$/.test(file));
  // A class stays when a page or a program still has its name as a word, because a program can make the element
  const texts = [...[...pages.values()].map((page) => page.html), ...programs.map(([, text]) => text)];
  const unused = [...new Set(changed.flatMap(([, page]) => page.classes))].filter((name) => !texts.some((text) => new RegExp(`(?<![\\w-])${name.replace(/[^\w-]/g, "\\$&")}(?![\\w-])`).test(text)));
  const menus = texts.some((text) => /<nav\b|["'`]nav["'`]/.test(text));
  const tool = changed.every(([, page]) => page.tool) ? "all" : changed.some(([, page]) => page.tool) ? "some" : "none";
  for (const [file, css] of files) if (file.endsWith(".css")) put(file, repairStyle(css, { unused, menus, tool }));
  const names = [...new Set(changed.flatMap(([, page]) => page.classes))];
  for (const [file, text] of programs) {
    if (/href[*^$]?=\\?["'](?:\.\/)?(?:releases|status)\//.test(text)) notes.push(`${file} reads a link to Releases or Status`);
    if (names.some((name) => new RegExp(`["'\`][^"'\`\\n]*\\.${name}(?![\\w-])[^"'\`\\n]*["'\`]`).test(text))) notes.push(`${file} selects an element that the header had`);
  }
  for (const [file, test] of tests) {
    const level = posix.relative(posix.join("/", folder, posix.dirname(file)), posix.join("/", SITE_FILE));
    const next = repairTest(test, file, pages, level);
    put(file, next);
    if (removed.some((href) => href !== "./" && next === test && test.includes(`href="${href}"`))) notes.push(`${file} reads a link that the header had`);
  }
  if (![...out.keys()].some((file) => file.endsWith(".test.ts"))) notes.push("no test of the page holds the bar, so only the gate of the deploy does");
  return { state: "patch", reasons: [], files: out, notes };
}
