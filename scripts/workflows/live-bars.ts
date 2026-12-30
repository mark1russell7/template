// The bars of each live public site: the number of bars at the top of its pages at 1280 pixels and at 390 pixels. The list
// of the sites is the list of the audit (site-list.ts). The count is the probe of the site check (one-bar.ts), so this list
// and the check agree on what a bar is. A site with one bar can still have only its own header, so the list also tells if the
// one bar is the shared bar. The script reads the live address, because a merged change is not yet a changed site.
//
//   GH_TOKEN=... node scripts/workflows/live-bars.ts [--sites a,b] [--pages /,/status/] [--json] [--check]
//
// It opens one page at a time in one browser. It prints a Markdown table, or the rows as JSON with --json. A page with no
// read gives exit code 1, because no read is not a pass. With --check, a page on which the shared bar is not the one bar
// gives exit code 1 too.
// A wrong option gives exit code 2.
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { OWNERS } from "../../packages/conventions/src/owners.ts";
import { cell, PHONE_WIDTH } from "../../packages/site-pages/src/check/audit-parts.ts";
import { findBrowser, launch, type Page } from "../../packages/site-pages/src/check/browser.ts";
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
  /** The longest wait for a bar after the load. A page with no bar takes all of it. */
  readonly settleMs: number;
  /** The time in which the bars must stay the same before the count is final. */
  readonly sameMs: number;
}

export const TIMES: ViewTimes = { loadMs: 30_000, settleMs: 3000, sameMs: 500 };

/** One bar of a page: its name, and true for the shared bar or for a header that holds the shared bar. */
export interface Bar {
  readonly name: string;
  readonly shared: boolean;
}

/** The bars of one page at the two widths, or the reason for no read. */
export type PageBars = { readonly page: string; readonly desktop: readonly Bar[]; readonly phone: readonly Bar[] } | { readonly page: string; readonly noRead: string };

/** This page expression gives the bars of the probe of the site check, and tells which bar is the shared bar. */
const SHARED_NAMES = `(() => {
  const name = ${ELEMENT_NAME};
  return [...document.querySelectorAll("[data-site-bar]")].flatMap((bar) => {
    const names = [];
    for (let e = bar; e; e = e.parentElement) if (e === bar || e.matches('header, [role="banner"]')) names.push(name(e));
    return names;
  });
})()`;

/** One live site of the list. */
export interface LiveSite extends Site {
  readonly url: string;
  readonly pages: readonly PageBars[];
  /** True when the site.json of the repository turns the shared bar on. Undefined is a file that the query cannot read. */
  readonly shared: boolean | undefined;
  /** The mode of the check of the bars in the package.json of the repository. */
  readonly gate: OneBarMode;
}

/**
 * `shared`: each page has one bar at the two widths, and it is the shared bar. `own`: a page has one bar, and it is a header of
 * the site. `two` and `none`: a page has more bars, or no bar. `no-read`: a page has no read.
 */
export type LiveState = "shared" | "own" | "two" | "none" | "no-read";

/** This function gives the mode of the check of the bars. The default of the check is `report`, also for a wrong value. */
export function gateOf(manifest: string | null | undefined): OneBarMode {
  const value = objectOf(parsed(manifest)?.["sitePages"])?.["oneBar"];
  return ONE_BAR_MODES.find((mode) => mode === value) ?? "report";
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
  // A script can write the bar after the load, so the count is final only when it stays the same
  const start = performance.now();
  let bars = await page.evaluate<string[]>(BARS);
  let since = start;
  for (;;) {
    const now = performance.now();
    if (now - start >= times.settleMs || (bars.length > 0 && now - since >= times.sameMs)) break;
    await new Promise((done) => setTimeout(done, 100));
    const next = await page.evaluate<string[]>(BARS);
    if (next.join("\n") !== bars.join("\n")) since = performance.now();
    bars = next;
  }
  const shared = await page.evaluate<string[]>(SHARED_NAMES);
  return bars.map((name) => ({ name, shared: shared.includes(name) }));
}

/** This function reads the bars of a page of a site at the two widths. A fault of the page is a row with its reason. */
export async function readPage(browser: Page, home: string, page: string, times: ViewTimes = TIMES): Promise<PageBars> {
  const url = new URL(page.replace(/^\/+/, ""), home).href;
  try {
    return { page, desktop: await barsAt(browser, url, WIDTHS.desktop, times), phone: await barsAt(browser, url, WIDTHS.phone, times) };
  } catch (error) {
    // A page that still loads must not give its load event to the next page
    await browser.send("Page.stopLoading");
    return { page, noRead: error instanceof Error ? error.message : String(error) };
  }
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
    ...sites.map((site) => `| [${site.owner}/${site.name}](${site.url}) | ${liveState(site.pages)} | ${counts(site.pages, "desktop")} | ${counts(site.pages, "phone")} | ${names(site.pages)} | ${site.shared === undefined ? "no read" : site.shared ? "yes" : "no"} | ${site.gate} |`),
  ].join("\n")}\n`;
}

/** This function gives the exit code of the list: 1 for a page with no read, and with `check` also for a site without the shared bar one time. */
export function exitOf(sites: readonly LiveSite[], check: boolean): number {
  const states = sites.map((site) => liveState(site.pages));
  return states.includes("no-read") || (check && states.some((state) => state !== "shared")) ? 1 : 0;
}

async function main(): Promise<number> {
  let options: { sites: string[]; pages: string[]; json: boolean; check: boolean };
  try {
    const { values } = parseArgs({ options: { sites: { type: "string" }, pages: { type: "string", default: "/" }, json: { type: "boolean", default: false }, check: { type: "boolean", default: false } } });
    options = { sites: listOf(values.sites), pages: listOf(values.pages), json: values.json, check: values.check };
    if (options.pages.length === 0) throw new Error("The option --pages needs one page or more.");
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    return 2;
  }
  const { list, owners, errors } = siteList(OWNERS.flatMap((owner) => sitesOf(owner.login)), options.sites, []);
  if (errors.length > 0) {
    process.stderr.write(`${errors.join("\n")}\n`);
    return 1;
  }
  const executable = findBrowser();
  if (executable === undefined) {
    process.stderr.write("No browser. Install Chromium, or set SITE_CHECK_BROWSER to its path.\n");
    return 2;
  }
  const sites = list.map((name): Site => ({ owner: owners[name] ?? "", name }));
  const files: ReadonlyMap<string, SiteFiles> = filesOf(sites);
  const browser = await launch(executable);
  const rows: LiveSite[] = [];
  try {
    await browser.page.send("Page.enable");
    for (const { owner, name } of sites) {
      const url = siteUrl(owner, name);
      const own = files.get(`${owner}/${name}`);
      const pages: PageBars[] = [];
      for (const page of options.pages) pages.push(await readPage(browser.page, url, page));
      const row: LiveSite = { owner, name, url, pages, shared: barOn(own?.site), gate: gateOf(own?.manifest) };
      rows.push(row);
      process.stderr.write(`${owner}/${name}: ${liveState(pages)}\n`);
    }
  } finally {
    await browser.close();
  }
  process.stdout.write(options.json ? `${JSON.stringify(rows, null, 2)}\n` : liveTable(rows));
  return exitOf(rows, options.check);
}

if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  process.exitCode = await main();
}
