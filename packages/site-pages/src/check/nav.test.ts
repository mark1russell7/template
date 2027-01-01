import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { otherSites } from "../bar/other-sites.ts";
import { barRepeats, clicksFromHome, crawlSite, markSites, navProblems, navSummary, navUnread, navUnreadText, ownPaths, repositoryOfUrl, runNavCli, sitemapPaths, sitePath, type NavLink, type NavPage } from "./nav.ts";

const home = new URL("https://owner.github.io/repo/");

const link = (href: string, extra: Partial<NavLink> = {}): NavLink => ({ href, text: href, target: "", visible: true, ...extra });
const page = (path: string, clicks: number, links: NavLink[], extra: Partial<NavPage> = {}): NavPage => {
  // At the two widths, a reader can open each link that the page shows
  const opens = links.filter((entry) => entry.visible).map((entry) => sitePath(entry.href, home)).filter((entry): entry is string => entry !== undefined);
  return {
    path,
    clicks,
    status: 200,
    from: clicks === 0 ? undefined : "",
    links,
    homeAtPhone: true,
    bar: false,
    opens: { desktop: opens, phone: opens },
    barPast: { desktop: 0, phone: 0 },
    ...extra,
  };
};
const back = link("https://owner.github.io/repo/");
const rules = { maxClicks: 2, requireBar: false };

describe("sitePath", () => {
  it("gives the path of a page of the site from its home", () => {
    expect(sitePath("https://owner.github.io/repo/", home)).toBe("");
    expect(sitePath("https://owner.github.io/repo/index.html", home)).toBe("");
    expect(sitePath("releases/", home)).toBe("releases/");
    expect(sitePath("/repo/docs/index.html", home)).toBe("docs/");
    expect(sitePath("/repo/docs/page.html", home)).toBe("docs/page.html");
    expect(sitePath("/repo/demo", home)).toBe("demo");
  });

  it("gives the home for its URL with no / at the end, which GitHub Pages sends to the home", () => {
    expect(sitePath("/repo", home)).toBe("");
    expect(sitePath("https://owner.github.io/repository", home)).toBeUndefined();
    expect(sitePath("https://owner.github.io", new URL("https://owner.github.io/"))).toBe("");
  });

  it("gives undefined for another site, another repository, a file and a bad URL", () => {
    expect(sitePath("https://github.com/owner/repo", home)).toBeUndefined();
    expect(sitePath("https://owner.github.io/other/", home)).toBeUndefined();
    expect(sitePath("/repo/data/bench.json", home)).toBeUndefined();
    expect(sitePath("http://[bad", home)).toBeUndefined();
  });
});

describe("repositoryOfUrl", () => {
  it("gives the repository of a site of GitHub Pages", () => {
    expect(repositoryOfUrl("https://owner.github.io/packing/")).toBe("owner/packing");
    expect(repositoryOfUrl("https://Owner.github.io/")).toBe("owner/owner.github.io");
    expect(repositoryOfUrl("https://example.com/packing/")).toBeUndefined();
    expect(repositoryOfUrl("not a url")).toBeUndefined();
  });
});

describe("sitemapPaths", () => {
  it("gives the pages of the site in the sitemap, one time each", () => {
    const xml = "<urlset><url><loc>https://owner.github.io/repo/</loc></url><url><loc> https://owner.github.io/repo/releases/ </loc></url><url><loc>https://owner.github.io/repo/releases/</loc></url><url><loc>https://example.com/</loc></url></urlset>";
    expect(sitemapPaths(xml, home)).toEqual(["", "releases/"]);
  });
});

describe("the links of a page to the other sites of the host", () => {
  const root = new URL("https://owner.github.io/");
  const other = otherSites("/", /^\/[^/]+\/$/, (path) => path === "about/");
  const hrefs = ["https://owner.github.io/", "https://owner.github.io/about/", "https://owner.github.io/packing/docs/", "https://owner.github.io/releases/", "https://owner.github.io/about/", "https://example.com/packing/"];

  it("are not pages of the site, so the crawl does not open them", () => {
    expect(ownPaths(hrefs, root, other)).toEqual(["", "about/", "releases/"]);
    expect(ownPaths(hrefs, root, () => undefined)).toEqual(["", "about/", "packing/docs/", "releases/"]);
  });

  it("have the path of the other site", () => {
    expect(markSites(hrefs.map((href) => link(href)), root, other).map((entry) => entry.site)).toEqual([undefined, undefined, "packing/", undefined, undefined, undefined]);
  });
});

describe("navProblems", () => {
  it("passes a site where each page links back to home", () => {
    const pages = [page("", 0, [link("releases/"), link("status/")]), page("releases/", 1, [back]), page("status/", 1, [back])];
    expect(navProblems({ pages, sitemap: ["", "releases/", "status/"], clicks: [] }, home, rules)).toEqual([]);
  });

  it("fails a page of the sitemap that no link reaches, and a page too many clicks from home", () => {
    const pages = [page("", 0, [link("a/")]), page("a/", 1, [back, link("b/")]), page("b/", 2, [back, link("c/")]), page("c/", 3, [back])];
    expect(navProblems({ pages, sitemap: ["c/", "hidden/"], clicks: [] }, home, rules)).toEqual([
      "/c/ is 3 clicks from home, over the limit of 2",
      "/hidden/ is in the sitemap, and no chain of links from home reaches it",
    ]);
  });

  it("fails a page with no visible link back to home, at the desktop width and at the phone width", () => {
    const pages = [
      page("", 0, [link("a/"), link("b/")]),
      page("a/", 1, [link("https://owner.github.io/repo/", { visible: false })]),
      page("b/", 1, [back], { homeAtPhone: false }),
    ];
    expect(navProblems({ pages, sitemap: [], clicks: [] }, home, rules)).toEqual(["/a/ shows no link back to home at 1280 px", "/b/ shows no link back to home at 360 px"]);
  });

  it("fails a link of the site that opens a new tab, and accepts a new tab for another site", () => {
    const pages = [page("", 0, [link("releases/", { text: "Releases", target: "_blank" }), link("https://github.com/owner/repo", { target: "_blank" })])];
    expect(navProblems({ pages, sitemap: [], clicks: [] }, home, rules)).toEqual([
      'the link "Releases" of the home page opens /releases/ in a new tab, so the back button of the browser does not go back',
    ]);
  });

  it("fails a link to a missing page, and does not ask that page for a link back", () => {
    const pages = [page("", 0, [link("gone/")]), page("gone/", 1, [], { status: 404 })];
    expect(navProblems({ pages, sitemap: [], clicks: [] }, home, rules)).toEqual(["a link of the home page goes to /gone/, which gives HTTP 404"]);
  });

  it("fails a click on Releases that shows another page, or the page of the site at that path", () => {
    const clicks = [
      { from: "", to: "releases/", landed: "", shown: false },
      { from: "", to: "status/", landed: "status/", shown: false },
      { from: "releases/", to: "status/", landed: "status/", shown: true },
    ];
    expect(navProblems({ pages: [page("", 0, [])], sitemap: [], clicks }, home, rules)).toEqual([
      "a click on the link to /releases/ of the home page shows the home page",
      "a click on the link to /status/ of the home page does not show that page: the site shows its own page at that path",
    ]);
  });

  it("fails a page that is too many clicks from home, also when the sitemap does not have it", () => {
    const pages = [page("", 0, [link("a/")]), page("a/", 1, [back, link("b/")]), page("b/", 2, [back, link("c/")]), page("c/", 3, [back])];
    expect(navProblems({ pages, sitemap: [], clicks: [] }, home, rules)).toEqual([
      "/c/ is 3 clicks from home at 1280 px, over the limit of 2",
      "/c/ is 3 clicks from home at 360 px, over the limit of 2",
    ]);
  });

  it("gives a no-read of the clicks when a menu stayed closed, and not a page that is too far from home", () => {
    const pages = [page("", 0, [link("a/")], { menusLeft: [360] }), page("a/", 1, [back, link("c/")]), page("c/", 2, [back, link("d/")]), page("d/", 3, [back])];
    expect(navProblems({ pages, sitemap: [], clicks: [] }, home, rules)).toEqual([
      "/d/ is 3 clicks from home at 1280 px, over the limit of 2",
      "no read of the clicks from home to /d/ at 360 px: the crawl did not open each menu of the home page, and it found a way of 3 clicks. The limit is 2",
    ]);
  });

  it("counts the clicks at each of the two widths, and not only through the links of the desktop", () => {
    const pages = [
      page("", 0, [link("a/"), link("c/")], { opens: { desktop: ["a/", "c/"], phone: ["a/"] } }),
      page("a/", 1, [back, link("b/")]),
      page("b/", 1, [back, link("c/")]),
      page("c/", 1, [back, link("d/")], { opens: { desktop: ["", "d/"], phone: [""] } }),
      page("d/", 2, [back]),
    ];
    expect(navProblems({ pages, sitemap: ["c/", "d/"], clicks: [] }, home, rules)).toEqual([
      "/c/ is 3 clicks from home at 360 px, over the limit of 2",
      "no chain of links that a reader can open reaches /d/ from home at 360 px",
    ]);
  });

  it("does not count the clicks at the two widths for a crawl with a no-read, because a page that it did not open can be the way", () => {
    const pages = [page("", 0, [link("a/")]), page("x/", 1, [back])];
    expect(navProblems({ pages, sitemap: [], clicks: [], unread: ["a/"] }, home, rules)).toEqual([]);
  });

  it("fails a site bar that goes past the right edge of the screen, at the width of the problem", () => {
    const pages = [page("", 0, [link("a/")], { bar: true, barPast: { desktop: 0, phone: 52 } }), page("a/", 1, [back], { bar: true, barPast: { desktop: 7, phone: 0 } })];
    expect(navProblems({ pages, sitemap: [], clicks: [] }, home, { maxClicks: 2, requireBar: true })).toEqual([
      "the site bar of the home page goes 52 px past the right edge of the screen at 360 px",
      "the site bar of /a/ goes 7 px past the right edge of the screen at 1280 px",
    ]);
  });

  it("names the controls that the bar covers, and the links of the bar that the page covers", () => {
    const none = { under: [], over: [] };
    const pages = [
      page("", 0, [link("a/")], { bar: true, barCover: { desktop: none, phone: { under: ["Search", "Menu", "Docs", "Blog", "Theme", "More"], over: [] } } }),
      page("a/", 1, [back], { bar: true, barCover: { desktop: { under: [], over: ["Status"] }, phone: none } }),
    ];
    expect(navProblems({ pages, sitemap: [], clicks: [] }, home, { maxClicks: 2, requireBar: true })).toEqual([
      'the site bar covers 6 controls of the home page at 360 px: "Search", "Menu", "Docs", "Blog" and 2 more. Give the bar a place below the fixed header (data-site-bar-place)',
      '/a/ covers a link of the site bar at 1280 px: "Status"',
    ]);
  });

  it("asks each page for the site bar with requireBar", () => {
    const pages = [page("", 0, [link("a/")], { bar: true }), page("a/", 1, [back])];
    expect(navProblems({ pages, sitemap: [], clicks: [] }, home, { maxClicks: 2, requireBar: true })).toEqual(["/a/ has no site bar"]);
  });

  it("lets a link to another site of the host open a new tab, and not a link to a page of the site", () => {
    const pages = [page("", 0, [link("packing/", { target: "_blank", site: "packing/" }), link("a/", { target: "_blank" })]), page("a/", 1, [back])];
    expect(navProblems({ pages: [{ ...(pages[0] as NavPage), opens: { desktop: ["a/"], phone: ["a/"] } }, pages[1] as NavPage], sitemap: [], clicks: [] }, home, rules)).toEqual([
      'the link "a/" of the home page opens /a/ in a new tab, so the back button of the browser does not go back',
    ]);
  });

  it("fails a page whose header shows a link of the site bar again, with one problem for each page", () => {
    const bar = [link(home.href, { text: "Home", place: "bar" }), link("releases/", { text: "Releases", place: "bar" }), link("https://github.com/owner/repo", { text: "GitHub", place: "bar" })];
    const header = [link(home.href, { text: "repo", place: "header" }), link("releases/", { text: "Releases", place: "header" }), link("https://github.com/owner/repo", { text: "GitHub", place: "header" })];
    const pages = [page("", 0, [...bar, ...header], { bar: true }), page("releases/", 1, [...bar, header[1] as NavLink], { bar: true })];
    expect(navProblems({ pages, sitemap: [], clicks: [] }, home, rules)).toEqual([
      'the header of the home page shows 3 links of the site bar again: "repo", "Releases", "GitHub". Remove them from the header of the site',
      'the header of /releases/ shows a link of the site bar again: "Releases". Remove it from the header of the site',
    ]);
  });
});

describe("clicksFromHome", () => {
  it("gives the smallest count at each width, and no count for a page with no way", () => {
    const pages = [
      { path: "", opens: { desktop: ["a/", "b/"], phone: ["a/"] } },
      { path: "a/", opens: { desktop: ["", "b/"], phone: ["", "b/"] } },
      { path: "b/", opens: { desktop: ["c/"], phone: [] } },
      { path: "c/", opens: { desktop: ["a/"], phone: ["a/"] } },
    ];
    expect([...clicksFromHome(pages, "desktop")]).toEqual([["", 0], ["a/", 1], ["b/", 1], ["c/", 2]]);
    expect([...clicksFromHome(pages, "phone")]).toEqual([["", 0], ["a/", 1], ["b/", 2]]);
  });
});

describe("barRepeats", () => {
  const bar = [link(home.href, { text: "Home", place: "bar" }), link("releases/", { text: "Releases", place: "bar" })];

  it("gives no repeat for a page with no bar, a hidden header link, a link to a part of the page, and a link of the body or the footer", () => {
    expect(barRepeats({ bar: false, links: [...bar, link("releases/", { place: "header" })] }, home)).toEqual([]);
    const links = [
      ...bar,
      link("releases/", { place: "header", visible: false }),
      link(home.href, { text: "Use it", place: "header", inPage: true }),
      link("releases/", { text: "the releases" }),
      link("status/", { text: "Status", place: "header" }),
    ];
    expect(barRepeats({ bar: true, links }, home)).toEqual([]);
  });

  it("gives no repeat for a link of the header to a part of another page, because the bar has no such link", () => {
    expect(barRepeats({ bar: true, links: [...bar, link(home.href, { text: "Install", place: "header", part: true })] }, home)).toEqual([]);
  });

  it("gives each visible link of the header to a URL of the bar", () => {
    const brand = link(home.href, { text: "repo", place: "header" });
    expect(barRepeats({ bar: true, links: [...bar, brand, link("releases/", { text: "Releases", place: "header" })] }, home)).toEqual([brand, link("releases/", { text: "Releases", place: "header" })]);
  });

  it("does not read the skip link of the bar as a link to the current page, so a header can name its own page", () => {
    const skip = link("docs/", { text: "Skip to the content", place: "bar", visible: false, inPage: true });
    expect(barRepeats({ bar: true, links: [skip, ...bar, link("docs/", { text: "Docs", place: "header" })] }, home)).toEqual([]);
  });

  it("compares the pages and not the text of the URLs: the home with no / at its end is a repeat, and a URL with a query is not", () => {
    const brand = link("https://owner.github.io/repo", { text: "repo", place: "header" });
    const query = link("https://owner.github.io/repo/?targets", { text: "targets", place: "header" });
    expect(barRepeats({ bar: true, links: [...bar, brand, query] }, home)).toEqual([brand]);
  });
});

describe("navSummary", () => {
  it("lists the problems and the pages", () => {
    const text = navSummary({ ok: false, home: home.href, pages: [page("", 0, [])], sitemap: [], clicks: [], problems: ["a | b"], unread: [] });
    expect(text).toContain("1 page opened, 0 in the sitemap, 1 problem.");
    expect(text).toContain("- a \\| b");
    expect(text).toContain("| 0 | the home page | 200 | yes | no | 0 | 0 |");
    expect(text).not.toContain("No read");
  });

  it("shows a no-read with its count and its pages, also with no problem", () => {
    const unread = Array.from({ length: 12 }, (_, index) => `p${String(index)}/`);
    const text = navSummary({ ok: false, home: home.href, pages: [page("", 0, []), page("a/", 1, [])], sitemap: [], clicks: [], problems: [], unread });
    expect(text).toContain("**No read:** the crawl stopped at the limit of 2 pages, so it did not read 12 pages: /p0/, /p1/,");
    expect(text).toContain("/p9/, and 2 more.");
  });
});

describe("navUnread", () => {
  it("has no no-read when the crawl read its whole queue", () => {
    expect(navUnread([], [page("", 0, [])], ["", "hidden/"])).toEqual([]);
  });

  it("gives the queue and each page of the sitemap that the crawl did not open, when the crawl stopped at its limit", () => {
    expect(navUnread(["b/", "c/"], [page("", 0, []), page("a/", 1, [])], ["", "a/", "c/", "d/"])).toEqual(["b/", "c/", "d/"]);
  });

  it("makes a page of the sitemap past the limit a no-read, not a page that no link reaches", () => {
    const pages = [page("", 0, [], { bar: true })];
    const unread = navUnread(["a/"], pages, ["a/", "b/"]);
    expect(navProblems({ pages, sitemap: ["a/", "b/"], clicks: [], unread }, home, rules)).toEqual([]);
    expect(navProblems({ pages, sitemap: ["a/", "b/"], clicks: [] }, home, rules)).toEqual([
      "/a/ is in the sitemap, and no chain of links from home reaches it",
      "/b/ is in the sitemap, and no chain of links from home reaches it",
    ]);
    expect(navUnreadText({ pages, unread })).toBe("the crawl stopped at the limit of 1 page, so it did not read 2 pages: /a/, /b/.");
  });
});

describe("runNavCli", () => {
  const io = () => {
    const out: string[] = [];
    const err: string[] = [];
    return { out, err, io: { cwd: ".", env: {}, stdout: (text: string) => out.push(text), stderr: (text: string) => err.push(text) } };
  };

  it("shows the help", async () => {
    const run = io();
    expect(await runNavCli(["--help"], run.io)).toBe(0);
    expect(run.out.join("")).toContain("Usage: site-pages nav");
  });

  it("refuses a wrong command line with exit code 2", async () => {
    for (const argv of [[], ["--out", "a", "--url", "b"], ["--url", "u", "--max-clicks", "0"], ["--url", "u", "--settle", "x"], ["--out", "a"], ["--url", "u", "--shot-pages", "C:/x"], ["--url", "https://example.com/", "--preview-bar"], ["--url", "https://owner.github.io/r/", "--preview-bar", "--bar-pages", "Docs"], ["--bad"]]) {
      const run = io();
      expect(await runNavCli(argv, run.io), argv.join(" ")).toBe(2);
      expect(run.err.join("")).toContain("site-pages nav:");
    }
  });
});

describe("crawlSite", () => {
  it("closes its server when the browser does not start", async () => {
    const out = mkdtempSync(join(tmpdir(), "nav-out-"));
    writeFileSync(join(out, "index.html"), "<!doctype html><title>Home</title>");
    const servers = (): number => process.getActiveResourcesInfo().filter((name) => name === "TCPServerWrap").length;
    const before = servers();
    try {
      const options = { out, browser: join(out, "no-such-browser"), maxClicks: 3, maxPages: 1, requireBar: false, shotPages: [], settleMs: 0, timeoutMs: 2000 };
      await expect(crawlSite(options)).rejects.toThrow(/no-such-browser/);
      // The event `close` of a server comes before the event loop frees its handle. Thus the test waits for a short time.
      await vi.waitFor(() => expect(servers()).toBe(before), { timeout: 1000 });
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });
});

describe("crawlSite with a home that gives no page", () => {
  it("stops with a no-read of the home before it starts the browser, and does not go on with no names of other sites", async () => {
    const server = createServer((_request, response) => void response.writeHead(503).end());
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
    // The file of Node is there, so the crawl takes it as its browser. The crawl stops before it starts that file
    const options = { url, maxClicks: 2, maxPages: 1, requireBar: false, shotPages: [], browser: process.execPath, settleMs: 0, timeoutMs: 1000 };
    try {
      await expect(crawlSite(options)).rejects.toThrow(`no read of the home page ${url}: HTTP 503`);
    } finally {
      await new Promise((done) => server.close(done));
    }
    await expect(crawlSite(options)).rejects.toThrow(`no read of the home page ${url}: `);
  });
});
