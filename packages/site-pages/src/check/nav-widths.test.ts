/**
 * The navigation crawl in a browser, at the two widths, on small sites with one fault each (`test/nav-sites`). The bar of
 * these sites is the bar of `site-pages bar`, as the Pages workflow writes it.
 */
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { applyBar, type BarPage } from "../bar/bar.ts";
import { findBrowser } from "./browser.ts";
import { CHECKS } from "./check-days.ts";
import { crawlSite, runNavCli, type NavResult } from "./nav.ts";

const sites = fileURLToPath(new URL("../../test/nav-sites/", import.meta.url));
const executable = findBrowser();
if (executable === undefined && process.env["CI"]) throw new Error("CI has no Chromium browser for the tests of the crawl");

/** The day from which the new checks of this file fail, and a day before it. */
const day = CHECKS["nav-depth"].failsFrom as string;
const before = "2026-12-28";

describe.skipIf(executable === undefined)("the crawl at 1280 px and at 360 px", () => {
  const root = mkdtempSync(join(tmpdir(), "nav-widths-"));
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  /** This function gives a copy of a small site. With `pages`, each page has the site bar with these pages. */
  const built = (name: string, pages?: readonly BarPage[]): string => {
    const out = join(root, name);
    cpSync(join(sites, name), out, { recursive: true });
    if (pages !== undefined) applyBar(out, { repository: "owner/site", base: "/site/", pages, sitePages: false, portfolio: "https://owner.github.io/" });
    return out;
  };
  const crawl = (out: string, requireBar: boolean, today: string): Promise<NavResult> => crawlSite({ out, base: "/site/", maxClicks: 2, maxPages: 20, requireBar, shotPages: [], settleMs: 50, timeoutMs: 20_000, today });

  it("passes a site whose pages are at most 2 clicks from home, also through a menu that a script fills and a closed part of a page", async () => {
    const out = built("good", []);
    const result = await crawl(out, true, day);
    expect(result.problems).toEqual([]);
    expect(result.pages.map((page) => [page.path, page.opens.phone, page.barPast])).toEqual([
      ["", ["", "docs/", "more/"], { desktop: 0, phone: 0 }],
      ["docs/", ["", "docs/guide/"], { desktop: 0, phone: 0 }],
      ["more/", [""], { desktop: 0, phone: 0 }],
      ["docs/guide/", [""], { desktop: 0, phone: 0 }],
    ]);
    const lines: string[] = [];
    const io = { cwd: ".", env: {}, stdout: (text: string) => lines.push(text), stderr: (text: string) => lines.push(text) };
    expect(await runNavCli(["--out", out, "--base", "/site/", "--require-bar", "--settle", "50"], io), lines.join("")).toBe(0);
  }, 60_000);

  it("fails a page that is 3 clicks from home, a page that has no way at 360 px, and a page behind a link that a box cuts away", async () => {
    const result = await crawl(built("deep", []), true, day);
    expect([...result.problems].sort()).toEqual([
      "/three/ is 3 clicks from home at 1280 px, over the limit of 2",
      "/three/ is 3 clicks from home at 360 px, over the limit of 2",
      "no chain of links that a reader can open reaches /cut/ from home at 1280 px",
      "no chain of links that a reader can open reaches /cut/ from home at 360 px",
      "no chain of links that a reader can open reaches /desktop/ from home at 360 px",
    ]);
    expect(result.ok).toBe(false);
  }, 60_000);

  it("fails a page with no link to home, at 1280 px and at 360 px", async () => {
    const result = await crawl(built("no-home"), false, before);
    expect(result.problems).toEqual(["/lost/ shows no link back to home at 1280 px", "/phone/ shows no link back to home at 360 px"]);
    expect(result.ok).toBe(false);
  }, 60_000);

  it("names a page whose menus stayed closed: a control that leaves the page, and more menus than the time allows", async () => {
    const out = join(root, "menus");
    const page = (body: string): string => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>M</title></head><body>${body}</body></html>`;
    for (const path of ["", "leaves", "many", "hidden"]) {
      mkdirSync(join(out, path), { recursive: true });
      const body = {
        "": '<a href="leaves/">Leaves</a> <a href="many/">Many</a>',
        leaves: `<a href="../">Home</a><button aria-expanded="false" onclick="location.href='../'">Menu</button>`,
        many: `<a href="../">Home</a>${'<button aria-expanded="false">Part</button>'.repeat(60)}<a hidden href="../hidden/">Hidden</a>`,
        hidden: '<a href="../">Home</a>',
      }[path];
      writeFileSync(join(out, path, "index.html"), page(body ?? ""));
    }
    const lines: string[] = [];
    const result = await crawlSite({ out, base: "/site/", maxClicks: 2, maxPages: 20, requireBar: false, shotPages: [], settleMs: 50, timeoutMs: 20_000, today: day, log: (line) => lines.push(line) });
    expect(result.pages.map((entry) => [entry.path, entry.opens.phone, entry.menusLeft])).toEqual([
      ["", ["leaves/", "many/"], undefined],
      ["leaves/", [""], [1280, 360]],
      ["many/", [""], [1280, 360]],
      ["hidden/", [""], undefined],
    ]);
    expect(lines.filter((line) => line.startsWith("the crawl could not open the menus of /leaves/ at "))).toHaveLength(2);
    expect(lines.filter((line) => /^the crawl did not open \d+ menus of \/many\/ at /.test(line))).toHaveLength(2);
    expect(result.problems).toContain("no read of the clicks from home to /hidden/ at 360 px: the crawl did not open each menu of /leaves/, /many/, and it found no way. The limit is 2");
  }, 60_000);

  it("names the other sites of the host of an owner site, and does not read them as pages of the site", async () => {
    const out = join(root, "owner");
    const page = (body: string, head = ""): string => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">${head}<title>O</title></head><body>${body}</body></html>`;
    mkdirSync(join(out, "about"), { recursive: true });
    const links = '<a href="/about/">About</a> <a href="/packing/" target="_blank">Packing</a> <a href="/routes/status/">Routes</a>';
    // A path with no host is on the host of the crawl
    writeFileSync(join(out, "sitemap.xml"), `<urlset>${["/", "/about/", "/packing/", "/text/"].map((path) => `<url><loc>${path}</loc></url>`).join("")}</urlset>`);
    writeFileSync(join(out, "about", "index.html"), page('<a href="/">Home</a> <a href="/#sites">Sites</a>'));
    const start = (head: string): Promise<NavResult> => {
      writeFileSync(join(out, "index.html"), page(links, head));
      return crawlSite({ out, base: "/", maxClicks: 2, maxPages: 20, requireBar: false, shotPages: [], settleMs: 50, timeoutMs: 20_000, today: day });
    };
    const result = await start('<meta name="site-check-other-paths" content="^/[^/]+/$">');
    expect(result.problems).toEqual([]);
    expect(result.others).toEqual(["packing/", "routes/", "text/"]);
    expect(result.pages.map((entry) => entry.path)).toEqual(["", "about/"]);
    // A link to a part of another page has a mark, so it is not a repeat of a link of the bar
    expect(result.pages[1]?.links.map((entry) => [entry.part, entry.inPage])).toEqual([[false, false], [true, false]]);
    // With no names of the other sites, each of them is a page of the site
    const taken = await start("");
    expect(taken.others).toBeUndefined();
    expect(taken.pages.map((entry) => entry.path)).toEqual(["", "about/", "packing/", "routes/status/"]);
    expect(taken.problems).toContain("a link of the home page goes to /packing/, which gives HTTP 404");
  }, 60_000);

  it("fails a site bar that is wider than the screen of a phone, and warns before the day of the check", async () => {
    const out = built("wide-bar", [{ label: "The documentation of each part of the site, with all of its examples", path: "docs/" }]);
    const past = (page: string): unknown => expect.stringMatching(new RegExp(`^the site bar of ${page} goes \\d+ px past the right edge of the screen at 360 px$`));
    const result = await crawl(out, true, day);
    expect(result.problems).toEqual([past("the home page"), past("/docs/")]);
    expect(result.ok).toBe(false);
    const early = await crawl(out, true, before);
    expect(early.problems).toEqual([]);
    expect(early.warnings).toHaveLength(2);
    expect(early.ok).toBe(true);
  }, 60_000);
});
