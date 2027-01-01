// The bars of each live public site: the number of bars at the top of its pages at 1280 pixels and at 390 pixels. The list
// of the sites is the list of the audit (site-list.ts). The count is the probe of the site check (one-bar.ts), so this list
// and the check agree on what a bar is. A site with one bar can still have only its own header, so the list also tells if the
// one bar is the shared bar. The script reads the live address, because a merged change is not yet a changed site.
//
//   GH_TOKEN=... node scripts/workflows/live-bars.ts [--sites a,b] [--pages /,/status/] [--json] [--check]
//
// It opens one page at a time. After a page with no read, the next page gets a new browser, because the old one can be hung.
// It prints a Markdown table, or the rows as JSON with --json. A page with no
// read gives exit code 1, because no read is not a pass. With --check, a page on which the shared bar is not the one bar
// gives exit code 1 too.
// A wrong option gives exit code 2.
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { OWNERS } from "../../packages/conventions/src/owners.ts";
import { cell, PHONE_WIDTH } from "../../packages/site-pages/src/check/audit-parts.ts";
import { findBrowser, launch, type Browser, type Page } from "../../packages/site-pages/src/check/browser.ts";
import { ELEMENT_NAME } from "../../packages/site-pages/src/check/measure.ts";
import { BARS, ONE_BAR_MODES, type OneBarMode } from "../../packages/site-pages/src/check/one-bar.ts";
import { barOn, filesOf, objectOf, parsed, type SiteFiles } from "./bar-sites.ts";
import { listOf, siteList, sitesOf, siteUrl, type Site } from "./site-list.ts";

/** The two widths of the list, in CSS pixels. */
export const WIDTHS = { desktop: 1280, phone: 390 } as const;

/** The times of one page view, in milliseconds. */
export interface ViewTimes {
  /** The longest wait for the load of the page. */
  readonly loadMs: number;
  /** The time in which the bars must stay the same before the count is final. A script can draw a second bar after the load. */
  readonly sameMs: number;
  /** The longest wait for a final count after the load. */
  readonly settleMs: number;
}

export const TIMES: ViewTimes = { loadMs: 30_000, sameMs: 1500, settleMs: 5000 };

/** One bar of a page: its name, and true for the shared bar or for a header that holds the shared bar. */
export interface Bar {
  readonly name: string;
  readonly shared: boolean;
}

/** The bars of one page at the two widths, or the reason for no read. */
export type PageBars = { readonly page: string; readonly desktop: readonly Bar[]; readonly phone: readonly Bar[] } | { readonly page: string; readonly noRead: string };

/** This page expression gives the name of each shared bar that shows, and of each header around it. A hidden bar is not a bar. */
const SHARED_NAMES = `(() => {
  const name = ${ELEMENT_NAME};
  return [...document.querySelectorAll("[data-site-bar]")].filter((bar) => bar.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && bar.getBoundingClientRect().height > 1).flatMap((bar) => {
    const names = [];
    for (let e = bar; e; e = e.parentElement) if (e === bar || e.matches('header, [role="banner"]')) names.push(name(e));
    return names;
  });
})()`;

/** The mode of the check in a repository. `wrong` is a value that stops the check with an error. */
export type Gate = OneBarMode | "wrong";

/** One live site of the list. */
export interface LiveSite extends Site {
  readonly url: string;
  readonly pages: readonly PageBars[];
  /** True when the site.json of the repository turns the shared bar on. Undefined is a repository with no read. */
  readonly shared: boolean | undefined;
  /** The mode of the check of the bars in the package.json of the repository. Undefined is a repository with no read. */
  readonly gate: Gate | undefined;
}

/**
 * `shared`: each page has one bar at the two widths, and it is the shared bar. `own`: a page has one bar, and it is a header of
 * the site. `two` and `none`: a page has more bars, or no bar. `no-read`: a page has no read.
 */
export type LiveState = "shared" | "own" | "two" | "none" | "no-read";

/**
 * This function gives the mode of the check of the bars, by the rule of `readModeField` of the site check. No file, a file that
 * is not JSON and no field give the default, `report`.
 */
export function gateOf(manifest: string | null | undefined): Gate | undefined {
  if (manifest === undefined) return undefined;
  const value = objectOf(parsed(manifest)?.["sitePages"])?.["oneBar"];
  return value === undefined ? "report" : (ONE_BAR_MODES.find((mode) => mode === value) ?? "wrong");
}

/** This function gives the state of a site from its pages. The worst page decides, and a site with no page has no read. */
export function liveState(pages: readonly PageBars[]): LiveState {
  if (pages.length === 0 || pages.some((page) => "noRead" in page)) return "no-read";
  const views = pages.flatMap((page) => ("noRead" in page ? [] : [page.desktop, page.phone]));
  if (views.some((bars) => bars.length > 1)) return "two";
  if (views.some((bars) => bars.length === 0)) return "none";
  return views.every((bars) => bars[0]?.shared) ? "shared" : "own";
}

/** This function reads the bars of one live page at one width. A page that does not load, or an HTTP error, throws. */
async function barsAt(page: Page, url: string, width: number, times: ViewTimes): Promise<Bar[]> {
  await page.send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width < PHONE_WIDTH });
  const loaded = page.once("Page.loadEventFired", times.loadMs);
  // A server that never answers gives no reply to the command, so the wait for the load also limits the command
  const sent = page.send("Page.navigate", { url }) as Promise<{ errorText?: string }>;
  const navigation = await Promise.race([sent, loaded.then(() => sent)]);
  if (navigation.errorText) throw new Error(navigation.errorText);
  await loaded;
  const status = await page.evaluate<number>(`performance.getEntriesByType("navigation")[0]?.responseStatus ?? 0`);
  if (status !== 200) throw new Error(`HTTP ${String(status)}`);
  // A script can write a bar after the load, so the count is final only when it stays the same
  const start = performance.now();
  let bars = await page.evaluate<string[]>(BARS);
  let since = start;
  for (;;) {
    const now = performance.now();
    if (now - since >= times.sameMs) break;
    if (now - start >= times.settleMs) throw new Error(`the bars did not stay the same for ${String(times.sameMs)} ms`);
    await new Promise((done) => setTimeout(done, 100));
    const next = await page.evaluate<string[]>(BARS);
    if (next.join("\n") !== bars.join("\n")) since = performance.now();
    bars = next;
  }
  const shared = await page.evaluate<string[]>(SHARED_NAMES);
  return bars.map((name) => ({ name, shared: shared.includes(name) }));
}

/** This function reads the bars of a page of a site at the two widths. A fault of the page throws. */
async function readPage(browser: Page, home: string, page: string, times: ViewTimes): Promise<PageBars> {
  const url = new URL(page.replace(/^\/+/, ""), home).href;
  return { page, desktop: await barsAt(browser, url, WIDTHS.desktop, times), phone: await barsAt(browser, url, WIDTHS.phone, times) };
}

/** A reader of live pages. */
export interface Reader {
  readonly read: (home: string, page: string) => Promise<PageBars>;
  readonly close: () => Promise<void>;
}

/**
 * This function gives a reader with one browser. A fault of a page, or of the start of the browser, is a row with its reason. Such a
 * page can hang the browser, so the next page gets a new one.
 */
export function pageReader(open: () => Promise<Browser>, times: ViewTimes = TIMES): Reader {
  let browser: Browser | undefined;
  const close = async (): Promise<void> => {
    const old = browser;
    browser = undefined;
    await old?.close();
  };
  return {
    close,
    read: async (home, page) => {
      try {
        if (browser === undefined) {
          browser = await open();
          await browser.page.send("Page.enable");
        }
        return await readPage(browser.page, home, page, times);
      } catch (error) {
        await close();
        return { page, noRead: error instanceof Error ? error.message : String(error) };
      }
    },
  };
}

/** This function gives the count of each page at one width: one number when each page has the same count. */
function counts(pages: readonly PageBars[], width: keyof typeof WIDTHS): string {
  const all = pages.map((page) => ({ page: page.page, count: "noRead" in page ? "no read" : String(page[width].length) }));
  if (new Set(all.map(({ count }) => count)).size === 1) return all[0]?.count ?? "no read";
  return all.map(({ page, count }) => `${page} ${count}`).join(", ");
}

/** This function gives the Markdown of the list: the count of each state, and a table with one row for each site. */
export function liveTable(sites: readonly LiveSite[]): string {
  const count = (state: LiveState): string => String(sites.filter((site) => liveState(site.pages) === state).length);
  const names = (pages: readonly PageBars[]): string => {
    const all = pages.flatMap((page) => ("noRead" in page ? [page.noRead] : [...page.desktop, ...page.phone].map((bar) => bar.name)));
    return all.length === 0 ? "none" : [...new Set(all)].map(cell).join("<br>");
  };
  return `${[
    `${String(sites.length)} live sites: ${count("shared")} have the shared bar one time, ${count("two")} have two bars or more, ${count("own")} have only their own header, ${count("none")} have a page with no bar, ${count("no-read")} have no read.`,
    "",
    `| Site | State | Bars at ${String(WIDTHS.desktop)} | Bars at ${String(WIDTHS.phone)} | The bars | Shared bar on | Check |`,
    "| --- | --- | --- | --- | --- | --- | --- |",
    ...sites.map((site) => `| [${site.owner}/${site.name}](${site.url}) | ${liveState(site.pages)} | ${counts(site.pages, "desktop")} | ${counts(site.pages, "phone")} | ${names(site.pages)} | ${site.shared === undefined ? "no read" : site.shared ? "yes" : "no"} | ${site.gate ?? "no read"} |`),
  ].join("\n")}\n`;
}

/**
 * This function gives the exit code of the list: 1 for a page or a repository with no read. With `check`, a site without the shared
 * bar one time gives 1 too, and so does a wrong mode of the check.
 */
export function exitOf(sites: readonly LiveSite[], check: boolean): number {
  const states = sites.map((site) => liveState(site.pages));
  if (states.includes("no-read") || sites.some((site) => site.gate === undefined)) return 1;
  return check && (states.some((state) => state !== "shared") || sites.some((site) => site.gate === "wrong")) ? 1 : 0;
}

/** The outside of the command: GitHub, the browser and the two outputs. A test gives its own. */
export interface Outside {
  readonly sites: () => Site[];
  readonly files: (sites: readonly Site[]) => ReadonlyMap<string, SiteFiles>;
  /** This function gives a reader, or undefined on a computer with no browser. */
  readonly reader: () => Reader | undefined;
  readonly out: (text: string) => void;
  readonly err: (text: string) => void;
}

const OUTSIDE: Outside = {
  sites: () => OWNERS.flatMap((owner) => sitesOf(owner.login)),
  files: filesOf,
  reader: () => {
    const executable = findBrowser();
    return executable === undefined ? undefined : pageReader(() => launch(executable));
  },
  out: (text) => process.stdout.write(text),
  err: (text) => process.stderr.write(text),
};

/** This function runs the command and gives its exit code. */
export async function main(args: string[], outside: Outside = OUTSIDE): Promise<number> {
  let options: { sites: string[]; pages: string[]; json: boolean; check: boolean };
  try {
    const { values } = parseArgs({ args, options: { sites: { type: "string" }, pages: { type: "string", default: "/" }, json: { type: "boolean", default: false }, check: { type: "boolean", default: false } } });
    options = { sites: listOf(values.sites), pages: listOf(values.pages), json: values.json, check: values.check };
    if (options.pages.length === 0) throw new Error("The option --pages needs one page or more.");
  } catch (error) {
    outside.err(`${error instanceof Error ? error.message : String(error)}\n`);
    return 2;
  }
  const { list, owners, errors } = siteList(outside.sites(), options.sites, []);
  if (errors.length > 0) {
    outside.err(`${errors.join("\n")}\n`);
    return 1;
  }
  const reader = outside.reader();
  if (reader === undefined) {
    outside.err("No browser. Install Chromium, or set SITE_CHECK_BROWSER to its path.\n");
    return 2;
  }
  const sites = list.map((name): Site => ({ owner: owners[name] ?? "", name }));
  const rows: LiveSite[] = [];
  try {
    const files = outside.files(sites);
    for (const { owner, name } of sites) {
      const url = siteUrl(owner, name);
      const own = files.get(`${owner}/${name}`);
      const pages: PageBars[] = [];
      for (const page of options.pages) pages.push(await reader.read(url, page));
      rows.push({ owner, name, url, pages, shared: own === undefined ? undefined : barOn(own.site) === true, gate: gateOf(own?.manifest) });
      outside.err(`${owner}/${name}: ${liveState(pages)}\n`);
    }
  } finally {
    await reader.close();
  }
  outside.out(options.json ? `${JSON.stringify(rows.map((row) => ({ ...row, state: liveState(row.pages) })), null, 2)}\n` : liveTable(rows));
  return exitOf(rows, options.check);
}

if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  process.exitCode = await main(process.argv.slice(2));
}
