/**
 * The crawl of a large site. The functions get a site from memory and a browser of the test, so most tests need no browser. The
 * last group opens a site with 4000 pages in Chromium, as the deploy does.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { applyBar } from "../bar/bar.ts";
import { otherSites } from "../bar/other-sites.ts";
import { findBrowser } from "./browser.ts";
import { markSites, navProblems, navSummary, ownPaths, runNavCli, type NavPage } from "./nav.ts";
import { crawlLarge, kindsOf, readHtmlPage, spreadOf, type LargeSite } from "./nav-large.ts";

const home = new URL("https://owner.github.io/site/");
const other = otherSites("/site/", /^\/site\/other\/$/);
const own = (hrefs: readonly string[]): string[] => ownPaths(hrefs, home, other);
const BAR = '<nav data-site-bar><a href="/site/">Site</a></nav>';
const link = (path: string): string => `<a href="/site/${path}">${path}</a>`;
const names = (count: number): string[] => Array.from({ length: count }, (_, index) => `catalog/p${String(index).padStart(4, "0")}/`);

/** This function gives a site with a list page and `count` pages. `change` gives other HTML for a path, or null for no file. */
const siteOf = (count: number, change: Readonly<Record<string, string | null>> = {}) => {
  const html = new Map<string, string>([["", BAR + link("catalog/") + link("about/")], ["about/", BAR], ["catalog/", BAR + names(count).map(link).join("")], ...names(count).map((path) => [path, BAR] as const)]);
  for (const [path, text] of Object.entries(change)) {
    if (text === null) html.delete(path);
    else html.set(path, text);
  }
  return html;
};

/** This function crawls a site from memory. `script` gives the links that only the browser shows on a page. */
const crawl = async (html: ReadonlyMap<string, string>, browserPages: number, script: Readonly<Record<string, readonly string[]>> = {}) => {
  const opened: string[] = [];
  const site: LargeSite = {
    browserPages,
    own,
    mark: (links) => markSites(links, home, other),
    read: (path) => {
      const text = html.get(path);
      return text === undefined ? undefined : { html: text, url: new URL(path, home) };
    },
    open: async (path, clicks, from) => {
      opened.push(path);
      const text = html.get(path);
      const { bar, links } = readHtmlPage(text ?? "", new URL(path, home));
      const opens = own([...links.map((entry) => entry.href), ...(script[path] ?? []).map((to) => new URL(to, home).href)]);
      return { path, clicks, from, status: text === undefined ? 404 : 200, links, bar, homeAtPhone: true, opens: { desktop: opens, phone: opens }, barPast: { desktop: 0, phone: 0 } } satisfies NavPage;
    },
  };
  const result = await crawlLarge(site);
  return { ...result, opened, problems: (sitemap: readonly string[] = []) => navProblems({ pages: result.pages, sitemap, clicks: [], unread: result.unread }, home, { maxClicks: 2, requireBar: true }) };
};

describe("readHtmlPage", () => {
  it("reads the links and the bar, and not the links of a comment, a script or a template", () => {
    const html = `<!-- <a href="no/"></a> --><script>"<a href='no/'>"</script><template><a href="no/"></a><i data-site-bar></i></template><a href="../b/?x=1&amp;y=2#part" target="_blank" title="B &amp; C">B</a><a>no address</a><a href="http://[">bad</a><a hidden href="/site/">home</a>`;
    expect(readHtmlPage(html, new URL("a/", home))).toEqual({
      bar: false,
      links: [
        { href: "https://owner.github.io/site/b/?x=1&y=2", text: "B & C", target: "_blank", visible: true },
        { href: "https://owner.github.io/site/", text: "/site/", target: "", visible: false },
      ],
    });
    expect(readHtmlPage(BAR, home).bar).toBe(true);
    expect(readHtmlPage("<div data-site-bar-place></div>", home).bar).toBe(false);
  });
});

describe("kindsOf and spreadOf", () => {
  it("puts the pages of one folder and one depth in one kind", () => {
    expect(kindsOf(["", "about/", "docs/", "docs/a/", "docs/b/", "docs/a/c/"], 10)).toEqual([[""], ["about/"], ["docs/"], ["docs/a/", "docs/b/"], ["docs/a/c/"]]);
  });
  it("uses only the depth for a site with too many folders", () => {
    expect(kindsOf(["", "a/", "b/", "c/", "a/x/"], 3)).toEqual([[""], ["a/", "b/", "c/"], ["a/x/"]]);
  });
  it("gives pages at equal steps, and each page of a short list", () => {
    expect(spreadOf(["d", "a", "c", "b"], 2)).toEqual(["b", "d"]);
    expect(spreadOf(["b", "a"], 5)).toEqual(["a", "b"]);
    expect(spreadOf(["b", "a"], 0)).toEqual([]);
  });
});

describe("crawlLarge", () => {
  it("reads each page, and opens not more pages than its limit, with one of each kind", async () => {
    const result = await crawl(siteOf(500), 20);
    expect(result.pages).toHaveLength(503);
    expect(result.opened).toHaveLength(20);
    expect(new Set(result.opened).size).toBe(20);
    expect(result.kinds).toEqual(["", "catalog/", "about/", "catalog/p0000/"]);
    expect(result.unread).toEqual([]);
    expect(result.problems(["", ...names(500)])).toEqual([]);
  });

  it("finds one page with no bar that the browser did not open", async () => {
    const result = await crawl(siteOf(500, { "catalog/p0123/": link("") }), 10);
    expect(result.opened).not.toContain("catalog/p0123/");
    expect(result.problems()).toEqual(["/catalog/p0123/ has no site bar"]);
  });

  it("finds a missing page, a page with no link back, a link to a new tab, a page too far and a page with no way", async () => {
    const result = await crawl(
      siteOf(500, {
        "catalog/p0100/": null,
        "catalog/p0101/": "<nav data-site-bar></nav>",
        "catalog/p0102/": `${BAR}<a href="/site/about/" target="_blank">About</a>${link("far/")}`,
        "far/": BAR,
        "alone/": BAR,
      }),
      10,
    );
    expect(result.problems(["far/", "alone/"]).sort()).toEqual([
      "/alone/ is in the sitemap, and no chain of links from home reaches it",
      "/catalog/p0101/ shows no link back to home at 1280 px",
      "/far/ is 3 clicks from home, over the limit of 2",
      "a link of /catalog/ goes to /catalog/p0100/, which gives HTTP 404",
      'the link "/site/about/" of /catalog/p0102/ opens /about/ in a new tab, so the back button of the browser does not go back',
    ].sort());
  });

  it("opens a page of a kind that only the browser finds", async () => {
    const result = await crawl(siteOf(500, { "lab/": BAR }), 10, { "": ["lab/"] });
    expect(result.opened).toContain("lab/");
    expect(result.pages.find((page) => page.path === "lab/")).toMatchObject({ clicks: 1, from: "", bar: true });
  });

  it("opens a page of a kind that only the last page shows, past the limit", async () => {
    const last = (await crawl(siteOf(500), 10)).opened.at(-1) as string;
    const result = await crawl(siteOf(500, { "lab/": BAR }), 10, { [last]: ["lab/"] });
    expect(result.opened.at(-1)).toBe("lab/");
    expect(result.opened).toHaveLength(11);
    expect(result.unread).toEqual([]);
  });

  it("lets a page that the browser did not open link to another site of the host in a new tab", async () => {
    const result = await crawl(siteOf(500, { "catalog/p0123/": `${BAR}<a href="/site/other/" target="_blank">Other</a>` }), 10);
    expect(result.opened).not.toContain("catalog/p0123/");
    expect(result.pages.find((page) => page.path === "catalog/p0123/")?.links.at(-1)).toMatchObject({ site: "other/" });
    expect(result.problems()).toEqual([]);
  });

  it("gives a no-read for a kind with no page in the browser, and the crawl then does not pass", async () => {
    const result = await crawl(siteOf(500), 1);
    expect(result.opened).toHaveLength(2);
    expect(result.unread.length).toBeGreaterThan(0);
  });
});

describe("navSummary", () => {
  it("lists the first 200 problems and the count of the others", () => {
    const problems = names(203);
    const text = navSummary({ ok: false, home: home.href, pages: [], sitemap: [], clicks: [], problems, unread: [] });
    expect(text).toContain("- catalog/p0199/\n- and 3 more. With --shots, report.json has each one\n");
    expect(text).not.toContain("p0200");
  });
});

const executable = findBrowser();
if (executable === undefined && process.env["CI"]) throw new Error("CI has no Chromium browser for the tests of the crawl");

describe.skipIf(executable === undefined)("the command on a site with 4000 pages", () => {
  const root = mkdtempSync(join(tmpdir(), "nav-large-"));
  afterAll(() => rmSync(root, { recursive: true, force: true }));
  const write = (path: string, body: string): void => {
    mkdirSync(join(root, path), { recursive: true });
    writeFileSync(join(root, path, "index.html"), `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"><title>${path}</title></head><body><main><h1>${path || "Home"}</h1>${body}</main></body></html>`);
  };
  const nav = async (): Promise<{ code: number; out: string; ms: number }> => {
    const lines: string[] = [];
    const io = { cwd: ".", env: {}, stdout: (text: string) => lines.push(text), stderr: (text: string) => lines.push(text) };
    const start = performance.now();
    // The same options as the action site-check, with a shorter wait for each page
    const code = await runNavCli(["--out", root, "--base", "/site/", "--require-bar", "--max-pages", "4003", "--browser-pages", "12", "--settle", "50", "--shots", `${root}-shots`, "--shot-pages", "/"], io);
    return { code, out: lines.join(""), ms: performance.now() - start };
  };
  afterAll(() => rmSync(`${root}-shots`, { recursive: true, force: true }));

  it("passes, in CI in less than 2 minutes, and fails when one page has no bar", async () => {
    write("", link("catalog/") + link("about/"));
    write("about/", "<p>About</p>");
    write("catalog/", names(4000).map(link).join(" "));
    for (const path of names(4000)) write(path, "<p>A page</p>");
    applyBar(root, { repository: "owner/site", base: "/site/", pages: [], sitePages: false, portfolio: "https://owner.github.io/" });
    const good = await nav();
    expect(good.code, good.out.slice(0, 4000)).toBe(0);
    expect(good.out).toContain("a large site: the crawl read 4003 pages, 12 of them in the browser");
    // A shared computer has other work, so only CI holds the time
    if (process.env["CI"]) expect(good.ms).toBeLessThan(120_000);
    const report = JSON.parse(readFileSync(join(`${root}-shots`, "report.json"), "utf8")) as { pages: unknown[]; pagesRead: number };
    expect([report.pages.length, report.pagesRead]).toEqual([12, 4003]);
    write("catalog/p1234/", link(""));
    const bad = await nav();
    expect(bad.code, bad.out.slice(0, 4000)).toBe(1);
    expect(bad.out).toContain("FAIL /catalog/p1234/ has no site bar");
  }, 300_000);
});
