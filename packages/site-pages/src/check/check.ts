/**
 * The `site-pages check` command. It opens the pages of a built site (or of a live URL) in a
 * headless Chromium at phone and desktop widths, in the light and the dark scheme.
 *
 * A view fails when the page is wider than the screen or an element goes past the right edge. It
 * also fails when a text area hides its text, a box cuts text (`cutProblems`) or the page shows no text. A console error, an
 * exception and a failed request of the site also fail it. A script that does not load and a failed check of the probe
 * fail it too. The command
 * writes a screenshot of each view. A size budget of the built files (`budget.ts`) fails the check when a file is too large.
 *
 * The probe of the main element (`main-text.ts`) reports a page with no `main` element, or with one that shows no text.
 * The text probe (`text-layout.ts`) reports text past the left edge of the screen, texts that overlap and cut placeholders.
 * The contrast probe (`contrast.ts`) reports a text that is too near to the color of its background, in each scheme. The bar
 * probe (`one-bar.ts`) reports a page with no bar at its top or with more than one. The null probe (`null-text.ts`) finds the word
 * null or undefined on a page, when a site asks for it.
 *
 * The first view of each page also reads the HTML that the server sent, before any script changed it. The view reports, or fails,
 * an HTML with no `h1` or with too little text for a reader with no script (`noscript.ts`).
 */

import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { CALL_LIMIT_MS, findBrowser, launch, NoReplyError, type Browser, type Page } from "./browser.ts";
import { MEASURE, probeExpression, type Cut, type Measure, type ProbeCheck } from "./measure.ts";
import { enablePointerInput, type PointerInput } from "./input.ts";
import { NO_SCRIPT_FAILS_FROM, NO_SCRIPT_MIN_CHARS, NO_SCRIPT_MODES, readNoScriptMode, type NoScriptMeasure, type NoScriptMode } from "./noscript-mode.ts";
import { probeScript, TYPESCRIPT_PROBE } from "./probe.ts";
import { FALLBACK_HEADER } from "./offline-header.ts";
import { splitFindings, type CheckDays, type CheckId, type Finding } from "./check-days.ts";
import { budgetLine, checkBudgets, kilobytes, parseBudget, type Budget, type BudgetResult } from "./budget.ts";
import { CONTRAST, CONTRAST_MODES, contrastProblems, readContrastMode, type ContrastMode, type ContrastReading } from "./contrast.ts";
import { BARS, ONE_BAR_MODES, oneBarProblems, readOneBarMode, type OneBarMode } from "./one-bar.ts";
import { parseHeader, readHeaders, serve } from "./serve.ts";
import { BARE_ERROR_MODES, BARE_ERROR_WATCH, BARE_ERRORS, bareErrorProblem, readBareErrorMode, type BareErrorMode } from "./bare-errors.ts";
import { LABEL_MODES, LABELS_FAILS_FROM, labelProblem, labelsExpression, readAcceptedLabels, readLabelMode, type AcceptedLabel, type Label, type LabelMode } from "./labels.ts";
import { readWideFontMode, WIDE_FONT, WIDE_FONT_MODES, wideFontProblem, type WideFontMode } from "./wide-font.ts";
import { MAIN_TEXT, MAIN_TEXT_MODES, mainTextProblems, readMainTextMode, type MainText, type MainTextMode } from "./main-text.ts";
import { NULL_TEXT, NULL_TEXT_MODES, nullTextProblems, readNullTextMode, type NullText, type NullTextMode } from "./null-text.ts";
import { readTextLayoutMode, TEXT_LAYOUT, TEXT_LAYOUT_MODES, textLayoutProblems, type TextLayout, type TextLayoutMode } from "./text-layout.ts";
import { checkNotFound, NOT_FOUND_FAILS_FROM, NOT_FOUND_MODES, readNotFoundMode, type NotFoundMode, type NotFoundResult } from "./not-found.ts";
import { measureSlowPhone, readSlowPhone, slowPhoneLines, slowPhoneOptions, type SlowPhoneOptions, type SlowPhoneResult } from "./slow-phone.ts";
import { parseScreenBudget, readScreenBudgets, SCREEN_COUNTS, SCREEN_KINDS, screenCell, screenLine, screenResults, type ScreenBudget, type ScreenMeasure, type ScreenResult } from "./screen.ts";

/** A view narrower than this width in CSS pixels is a phone. */
export const PHONE_WIDTH = 768;

/** The width of a common phone in CSS pixels. The check measures each page at this width, also when `widths` does not have it. */
export const COMMON_PHONE_WIDTH = 390;

/**
 * This function gives the width of the phone view that also measures the page at `COMMON_PHONE_WIDTH`: the phone width that is
 * the nearest to it. It gives undefined when `widths` has the common width, or has no phone.
 */
export function nearPhoneWidth(widths: readonly number[]): number | undefined {
  if (widths.includes(COMMON_PHONE_WIDTH)) return undefined;
  const far = (width: number): number => Math.abs(width - COMMON_PHONE_WIDTH);
  return widths.filter((width) => width < PHONE_WIDTH).toSorted((a, b) => far(a) - far(b))[0];
}

/** The options of `checkSite`. */
export interface CheckOptions extends CheckDays {
  /** The built site folder. Give `out` or `url`. */
  out?: string | undefined;
  /** The path of the site home, for `out`, for example `/client/`. */
  base?: string | undefined;
  /** The URL of a live site home. Give `out` or `url`. */
  url?: string | undefined;
  /** The pages, from the site home, for example `/` and `/releases/`. */
  pages: readonly string[];
  /** The widths in CSS pixels. A width under `PHONE_WIDTH` is a phone. */
  widths: readonly number[];
  /** The color schemes. */
  schemes: readonly ("light" | "dark")[];
  /** The code of a probe: the body of an async function (see `probeExpression`). It runs on the first page, in the light scheme, at each width. */
  probe?: string | undefined;
  /**
   * The probe of each page: a map from a page of `pages` to the code of its probe. Each probe operates on its page, in the first
   * scheme, at each width. A page with no entry has no probe. The first page takes `probe` or an entry of this map, not both.
   */
  probes?: Readonly<Record<string, string>> | undefined;
  /** The folder for the screenshots, `report.json` and `summary.md`. */
  shots?: string | undefined;
  /** The browser executable. */
  browser?: string | undefined;
  /** The time to wait after the load event, for the scripts of the page. */
  settleMs: number;
  /** The time limit of a page load. */
  timeoutMs: number;
  /**
   * The time limit of one call of the browser. The default is `CALL_LIMIT_MS`. After a call with no reply, the check tries the view
   * again in a new browser. When the second try also gets no reply, the view fails, and the next view gets a new browser.
   */
  callMs?: number | undefined;
  /** The time limit of the scroll and of the islands of a view, for `revealExpression`. The default is `ISLAND_LIMIT_MS`. */
  islandMs?: number | undefined;
  /**
   * When true, the check also opens each page with the network off, at the first width and in the first scheme. It needs `out`.
   * A new browser opens the home page, and waits until a service worker of the site controls the page. Then the check stops the
   * server and cuts the network of the page. A view fails when the worker does not answer the page, or gives the home page in its place.
   */
  offline?: boolean | undefined;
  /** The size budgets of the files of `out` (`checkBudgets`). A file over its limit, or a budget with no file, fails the check. It needs `out`. */
  budgets?: readonly Budget[] | undefined;
  /**
   * The headers that the server of `out` adds to each file, by name in lower case. Give the content security policy of the live
   * host here, so the check finds a page that the policy breaks. It needs `out`.
   */
  headers?: Readonly<Record<string, string>> | undefined;
  /**
   * What a text with the shape of an error outside an error view does (`bare-errors.ts`). `fail` fails the view. `report`, the
   * default, gives the text in `bareErrors` of the view, and the view does not fail.
   */
  bareErrors?: BareErrorMode | undefined;
  /**
   * What a width problem that shows only in a wide font does (`wide-font.ts`). `fail` fails the view. `report`, the default, gives
   * the problem in `wideFont` of the view, and the view does not fail. `off` skips the pass.
   */
  wideFont?: WideFontMode | undefined;
  /**
   * What a text past the left edge of the screen, a text on a text, or a cut placeholder does (`text-layout.ts`). `fail` fails the view.
   * `report`, the default, gives the problem in `textLayout` of the view, and the view does not fail. `off` skips the probe.
   */
  textLayout?: TextLayoutMode | undefined;
  /**
   * What a page with no `main` element, or with one that shows no text, does (`main-text.ts`). `fail` fails the view. `report`, the
   * default, gives the problem in `mainText` of the view, and the view does not fail. `off` skips the probe.
   */
  mainText?: MainTextMode | undefined;
  /**
   * What a control does whose label leaves out its visible text (`labels.ts`). `fail` fails the view. `report`, the default,
   * gives the problem in `labels` of the view, and the view does not fail. `off` skips the probe. The command has the default
   * `fail` from the day `LABELS_FAILS_FROM`.
   */
  labels?: LabelMode | undefined;
  /** The controls that the label probe accepts, each with its reason. */
  labelsAccept?: readonly AcceptedLabel[] | undefined;
  /**
   * What a text does with too little contrast to its background (`contrast.ts`). `fail` fails the view. `report`, the default,
   * gives the problem in `contrast` of the view, and the view does not fail. `off` skips the probe.
   */
  contrast?: ContrastMode | undefined;
  /**
   * What a page with no bar at its top or with more than one bar does (`one-bar.ts`). `fail` fails the view. `report`, the
   * default, gives the problem in `oneBar` of the view, and the view does not fail. `off` skips the probe.
   */
  oneBar?: OneBarMode | undefined;
  /**
   * What the word null or undefined in a visible text does (`null-text.ts`). `fail` fails the view. `report` gives the problem in
   * `nullText` of the view, and the view does not fail. `off`, the default, skips the probe.
   */
  nullText?: NullTextMode | undefined;
  /**
   * What a `404.html` of `out` with no `noindex` rule or with the title of the home page does (`not-found.ts`). `fail` fails
   * the check. `report`, the default, gives the problem in `notFound` of the result. `off` skips the read. The command has the
   * default `fail` from the day `NOT_FOUND_FAILS_FROM`.
   */
  notFound?: NotFoundMode | undefined;
  /**
   * The budgets of the first screens (`screen.ts`). The check counts the words, controls, links and label words of the first
   * screen of each page, in the first scheme, at each width. A count over its limit fails the check. Each page of a budget must
   * be in `pages`.
   */
  screenBudgets?: readonly ScreenBudget[] | undefined;
  /**
   * The slow phone pass (`slow-phone.ts`). After the views, the check measures the first page on a phone with a slow network
   * and a slow CPU. It measures the first paint and the time from a press to the next page. The times do not fail the check.
   */
  slowPhone?: SlowPhoneOptions | undefined;
  /**
   * What an HTML with no `h1` or with too little text for a reader with no script does (`noscript.ts`). `fail` fails the first view
   * of the page. `report`, the default, gives the problems in `noScript` of that view, and the view does not fail. `off` skips the read.
   */
  noScript?: NoScriptMode | undefined;
  /**
   * The least number of characters of text in the HTML of each page, with no script. The default is `NO_SCRIPT_MIN_CHARS`.
   * The value 0 turns off this floor, but not the rule of the `h1`. The value `false` turns off the read of the HTML.
   */
  noScriptChars?: number | false | undefined;
  /**
   * The measure of the HTML: `noScriptProblems` of `noscript.ts`. It needs an npm package, so a start from the source with no
   * install has none. The check then does not read the HTML, and its log tells it.
   */
  noScriptProblems?: NoScriptMeasure | undefined;
  log?: ((line: string) => void) | undefined;
}

/** The default time limit of the scroll and of the islands of a view, in milliseconds. */
export const ISLAND_LIMIT_MS = 10_000;

/**
 * This function gives a page expression that scrolls the page to its end, one screen at a time, and then back to the top.
 * Thus each part that starts when it comes into view starts before the measure. Examples are an Astro island with
 * `client:visible` and an image with `loading="lazy"`. Then the expression waits until no Astro island waits to start.
 * An island that the page does not show and an island of a media query that does not match do not count.
 * The expression gives the islands that did not start in `limitMs`.
 */
export function revealExpression(limitMs: number): string {
  return `(async () => {
  const end = performance.now() + ${String(limitMs)};
  const frame = () => new Promise((done) => requestAnimationFrame(() => setTimeout(done, 0)));
  const root = document.scrollingElement ?? document.documentElement;
  const step = Math.max(Math.round(innerHeight * 0.8), 100);
  for (let top = 0; top < root.scrollHeight && performance.now() < end; top += step) {
    scrollTo({ top, behavior: "instant" });
    await frame();
    await frame();
  }
  scrollTo({ top: root.scrollHeight, behavior: "instant" });
  await frame();
  const waiting = () => [...document.querySelectorAll("astro-island[ssr]")].filter((island) => {
    const client = island.getAttribute("client") ?? "";
    if (client === "media") {
      try {
        const query = JSON.parse(island.getAttribute("opts") ?? "{}").value;
        if (typeof query === "string" && !matchMedia(query).matches) return false;
      } catch {}
    }
    if (client === "visible" && ![...island.children].some((child) => child.getClientRects().length > 0)) return false;
    return true;
  });
  while (waiting().length > 0 && performance.now() < end) await new Promise((done) => setTimeout(done, 50));
  scrollTo({ top: 0, behavior: "instant" });
  await frame();
  await frame();
  return waiting().map((island) => (island.getAttribute("component-url") ?? "").split("/").pop() + " (client:" + (island.getAttribute("client") ?? "") + ")");
})()`;
}

/** The result of one page at one width and scheme. */
export interface ViewResult {
  page: string;
  width: number;
  scheme: "light" | "dark";
  ok: boolean;
  /** What failed. */
  problems: string[];
  /** The problems of a check before its day `failsFrom` (`check-days.ts`). They do not fail the view. */
  warnings?: string[] | undefined;
  measure?: Measure | undefined;
  probe?: ProbeCheck[] | undefined;
  /** The file of the screenshot. */
  shot?: string | undefined;
  /** The problems of the first try, when the browser did not answer and the check tried the view again in a new browser. */
  retried?: string[] | undefined;
  /** True for a view with the network off (the option `offline`). */
  offline?: boolean | undefined;
  /** Each text with the shape of an error that the view showed outside an error view, with its element. */
  bareErrors?: string[] | undefined;
  /** The width problems of the view in a wide font, when the view has none in its own fonts (`WIDE_FONT`). */
  wideFont?: string[] | undefined;
  /** The problems of the text probe of the view (`TEXT_LAYOUT`), in the first scheme and not offline. */
  textLayout?: string[] | undefined;
  /** The problems of the HTML that the server sent, for a reader with no script (`noScriptProblems`), in the first view of a page. */
  noScript?: string[] | undefined;
  /** The problem of the main element of the view (`MAIN_TEXT`), in the first scheme and not offline. */
  mainText?: string[] | undefined;
  /** The controls of the view whose label leaves out the visible text (`labels.ts`), in the first scheme and not offline. */
  labels?: string[] | undefined;
  /** The texts of the view with too little contrast (`CONTRAST`), in each scheme and not offline. */
  contrast?: string[] | undefined;
  /** The number of texts with a background that the contrast probe cannot know: an image, a gradient or an effect. */
  contrastUnread?: number | undefined;
  /** The problem of the bars of the view (`BARS`), in the first scheme and not offline. */
  oneBar?: string[] | undefined;
  /** The texts of the view with the word null or undefined (`NULL_TEXT`), in the first scheme and not offline. */
  nullText?: string[] | undefined;
  /** The counts of the first screen of the view (`SCREEN_COUNTS`), in the first scheme and not offline. */
  screen?: ScreenMeasure | undefined;
}

/** The result of `checkSite`. */
export interface CheckResult {
  ok: boolean;
  url: string;
  browser: string;
  views: ViewResult[];
  /** The result of each size budget, when the options give budgets. */
  budgets?: BudgetResult[] | undefined;
  /** The result of each budget of a first screen, when the options give budgets. */
  screens?: ScreenResult[] | undefined;
  /** The result of the read of `404.html`, when `out` has the file. */
  notFound?: NotFoundResult | undefined;
  /** The times of the slow phone pass, when the options ask for it. */
  slowPhone?: SlowPhoneResult | undefined;
}

/**
 * This function gives the problems of the cuts of a view with the given width. A box that clips text is a problem at each width.
 * A table or a code block in a box that scrolls is a problem only on a phone. A phone shows no scroll bar, but a desktop shows one.
 * The summary and the log give the page of each problem.
 */
export function cutProblems(cuts: readonly Cut[], width: number): string[] {
  const widths = (cut: Cut) => `${cut.element} in ${cut.box}: content of ${cut.scrollWidth} px in a box of ${cut.clientWidth} px, "${cut.text}"`;
  return cuts.flatMap((cut) => {
    if (cut.kind === "clip") return [`a box cuts text at ${width} px: ${widths(cut)}. Make the content fit, or add data-overflow-ok to the box.`];
    const what = cut.kind === "code" ? "a code block" : "a table";
    if (cut.deadCue === true) return width < PHONE_WIDTH ? [`${what} goes out of view at ${width} px: ${widths(cut)}. The box has the class scroll-cue, but its computed style has no animation and no shade. Read the served CSS.`] : [];
    if (width < PHONE_WIDTH) return [`${what} goes out of view at ${width} px: ${widths(cut)}. Make ${cut.kind === "code" ? "the lines" : "the table"} fit, give the box the class scroll-cue, or add data-overflow-ok to the box.`];
    return [];
  });
}

/**
 * This function gives the width problems of a measure of a view with the given width. The problems are a page that is too
 * wide, an element past the right edge, a text area that hides text, and cuts (`cutProblems`).
 */
export function widthProblems(measure: Measure, width: number): string[] {
  // The screen width, not innerWidth: a phone browser can zoom out a page that is too wide.
  const problems = measure.scrollWidth > width ? [`the page is wider than the screen: ${measure.scrollWidth} > ${width}`] : [];
  for (const past of measure.past) problems.push(`past the right edge: ${past}`);
  for (const clipped of measure.clipped) problems.push(`a text area hides its text: ${clipped}`);
  problems.push(...cutProblems(measure.cut, width));
  return problems;
}

/** A code block or a table that goes out of view on a phone with no scroll cue that shows. */
export interface ScrollGap {
  page: string;
  /** The box that scrolls. */
  box: string;
  /** The code block or the table. */
  element: string;
  /** The smallest width of a view with the gap, in CSS pixels. */
  width: number;
  /** True when the box has the class `scroll-cue`, but the served CSS gives it no animation and no shade. */
  deadCue: boolean;
}

/**
 * This function gives each code block and each table of a check that goes out of view on a phone with no cue that shows.
 * It gives each block one time, also when more views (widths and schemes) find it. The site audit fails on a gap.
 */
export function scrollGaps(result: Pick<CheckResult, "views">): ScrollGap[] {
  const gaps = new Map<string, ScrollGap>();
  for (const view of result.views) {
    if (view.width >= PHONE_WIDTH) continue;
    for (const cut of view.measure?.cut ?? []) {
      if (cut.kind === "clip") continue;
      const key = JSON.stringify([view.page, cut.box, cut.element]);
      const seen = gaps.get(key);
      if (seen === undefined) gaps.set(key, { page: view.page, box: cut.box, element: cut.element, width: view.width, deadCue: cut.deadCue === true });
      else if (view.width < seen.width) seen.width = view.width;
    }
  }
  return [...gaps.values()];
}

/** This function gives the file name part of a page: `/` is `home`, `/releases/` is `releases`. */
export function pageSlug(page: string): string {
  // The split keeps the time linear. The time of /^\/+|\/+$/g grows as the square of the count of "/" (CodeQL js/polynomial-redos).
  const slug = page.split("/").filter((part) => part !== "").join("/").replace(/[^A-Za-z0-9._-]+/g, "_");
  return slug === "" ? "home" : slug;
}

/**
 * This function gives the code of the probe of each page of `pages`, in the same order. A page with no probe gives undefined.
 * `probe` goes to the first page, and each entry of `probes` goes to its page.
 *
 * @throws Error when a key of `probes` is not a page, or when the first page has `probe` and an entry of `probes`
 */
export function pageProbes(options: Pick<CheckOptions, "pages" | "probe" | "probes">): (string | undefined)[] {
  const probes = options.probes ?? {};
  const unknown = Object.keys(probes).filter((page) => !options.pages.includes(page));
  if (unknown.length > 0) throw new Error(`a probe names a page that the check does not open: ${unknown.join(", ")}. The pages are ${options.pages.join(", ")}.`);
  const first = options.pages[0];
  if (options.probe !== undefined && first !== undefined && Object.hasOwn(probes, first)) throw new Error(`the first page ${first} has two probes: give it probe or an entry of probes, not both`);
  return options.pages.map((page, index) => (Object.hasOwn(probes, page) ? probes[page] : index === 0 ? options.probe : undefined));
}

/**
 * This function checks the site. It starts one browser and, for `out`, one server, and stops both at
 * the end.
 *
 * @throws Error when there is no browser, or the browser does not start
 */
export async function checkSite(options: CheckOptions): Promise<CheckResult> {
  const log = options.log ?? (() => {});
  const executable = findBrowser(options.browser);
  if (executable === undefined) throw new Error("no Chromium browser was found: give --browser, set SITE_CHECK_BROWSER, or install the Chromium of Playwright");
  if (options.pages.length === 0) throw new Error("no page to check");
  const probes = pageProbes(options);
  if (options.out === undefined && options.url === undefined) throw new Error("give out or url");
  if (options.offline === true && options.out === undefined) throw new Error("the offline check needs out: it stops the server of the folder to cut the network");
  const budgetList = options.budgets ?? [];
  if (budgetList.length > 0 && options.out === undefined) throw new Error("a size budget needs out: it reads the files of the folder");
  const budgets = options.out === undefined || budgetList.length === 0 ? undefined : checkBudgets(options.out, budgetList);
  const screenBudgets = options.screenBudgets ?? [];
  const unknownPage = screenBudgets.find((budget) => !options.pages.includes(budget.page));
  if (unknownPage !== undefined) throw new Error(`the first-screen budget of ${unknownPage.page} names a page that the check does not open: give it in pages`);
  for (const budget of budgets ?? []) log(budgetLine(budget));
  const notFound = options.out === undefined ? undefined : checkNotFound(options.out, options.notFound ?? "report");
  for (const problem of notFound?.problems ?? []) log(notFound?.mode === "fail" ? `FAIL ${problem}` : `~ report only: ${problem}`);
  if (options.headers !== undefined && Object.keys(options.headers).length > 0 && options.out === undefined) throw new Error("headers need out: only the server of the folder sends them");
  const server = options.out !== undefined ? await serve(options.out, options.base ?? "/", options.headers) : undefined;
  const views: ViewResult[] = [];
  let homeUrl: URL;
  let browser: Browser | undefined;
  // The server stops also when the browser does not start. An open server keeps the process alive, and the check does not end.
  try {
    const home = server?.url ?? options.url ?? "";
    homeUrl = new URL(home.endsWith("/") ? home : `${home}/`);
    const origin = homeUrl.origin;
    const start = async (): Promise<{ page: Page; events: Events }> => {
      browser = await launch(executable, undefined, options.callMs);
      const { page } = browser;
      const events = watch(page, origin);
      await Promise.all([page.send("Page.enable"), page.send("Runtime.enable"), page.send("Network.enable"), page.send("Log.enable")]);
      // The check attaches to each worker of the page, so a fault in a worker is a problem of the view too.
      await page.send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
      await page.send("Page.addScriptToEvaluateOnNewDocument", { source: LOAD_WATCH });
      await page.send("Page.addScriptToEvaluateOnNewDocument", { source: BARE_ERROR_WATCH });
      pointers.set(page, await enablePointerInput(page));
      return { page, events };
    };
    let { page, events } = await start();
    const restart = async (): Promise<{ page: Page; events: Events }> => {
      await browser?.close();
      browser = undefined;
      return start();
    };
    if (options.shots) mkdirSync(options.shots, { recursive: true });
    if (options.noScriptProblems === undefined && options.noScriptChars !== false && options.noScript !== "off") {
      log("the check does not read the HTML for a reader with no script: this start has no measure of the text");
    }
    for (const [index, path] of options.pages.entries()) {
      const target = new URL(path.replace(/^\/+/, ""), homeUrl).href;
      for (const width of options.widths) {
        for (const scheme of options.schemes) {
          const probe = scheme === options.schemes[0] ? probes[index] : undefined;
          // Only the first view of a page reads its HTML, so that the summary gives each problem of the HTML one time.
          const first = width === options.widths[0] && scheme === options.schemes[0];
          const floor = options.noScriptChars ?? NO_SCRIPT_MIN_CHARS;
          const noScriptChars = first && floor !== false && options.noScript !== "off" && options.noScriptProblems !== undefined ? floor : undefined;
          const input: ViewInput = { target, path, width, scheme, probe, noScriptChars, options };
          let { view, hung } = await checkView(page, events, input);
          // A page that does not answer can hold the browser. The check tries the view again in a new browser.
          // Then one hang of the browser does not fail a deploy, and a page that hangs each time fails.
          if (hung) {
            log(`the browser did not answer at ${path} ${width} ${scheme}: the check starts a new browser and tries the view again`);
            ({ page, events } = await restart());
            const first = view.problems;
            ({ view, hung } = await checkView(page, events, input));
            view.retried = first;
            // The next view gets a new browser, so a page that hangs each time fails alone.
            if (hung) {
              log(`the browser did not answer again at ${path} ${width} ${scheme}: the check starts a new browser`);
              ({ page, events } = await restart());
            }
          }
          views.push(view);
          log(viewLine(view));
        }
      }
    }
    if (options.offline === true && server !== undefined) {
      // A new browser has a new profile, so no worker of an earlier view helps the offline views.
      ({ page, events } = await restart());
      const notReady = await offlineReady(page, homeUrl.href, options.timeoutMs);
      await server.close();
      await page.send("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
      const width = options.widths[0] ?? 1280;
      const scheme = options.schemes[0] ?? "light";
      for (const path of options.pages) {
        const target = new URL(path.replace(/^\/+/, ""), homeUrl).href;
        const view: ViewResult =
          notReady === undefined
            ? (await checkView(page, events, { target, path, width, scheme, probe: undefined, noScriptChars: undefined, options, offline: true })).view
            : { page: path, width, scheme, ok: false, problems: [notReady], offline: true };
        views.push(view);
        log(viewLine(view));
      }
    }
  } finally {
    await browser?.close();
    await server?.close();
  }
  const screens = screenBudgets.length === 0 ? undefined : screenResults(screenBudgets, views);
  for (const screen of screens ?? []) log(screenLine(screen));
  const site = options.out === undefined ? { url: homeUrl.href } : { out: options.out, base: options.base ?? "/", headers: options.headers };
  const slowPhone = options.slowPhone === undefined ? undefined : await measureSlowPhone({ ...options.slowPhone, browser: executable, site, page: options.pages[0] ?? "/", settleMs: options.settleMs, timeoutMs: options.timeoutMs, callMs: options.callMs, log });
  const result: CheckResult = {
    ok: views.length > 0 && views.every((view) => view.ok) && (budgets ?? []).every((budget) => budget.ok) && (screens ?? []).every((screen) => screen.ok) && !(notFound?.mode === "fail" && notFound.problems.length > 0),
    url: homeUrl.href,
    browser: executable,
    views,
    ...(budgets === undefined ? {} : { budgets }),
    ...(screens === undefined ? {} : { screens }),
    ...(notFound === undefined ? {} : { notFound }),
    ...(slowPhone === undefined ? {} : { slowPhone }),
  };
  if (options.shots) {
    writeFileSync(join(options.shots, "report.json"), `${JSON.stringify(result, null, 2)}\n`);
    writeFileSync(join(options.shots, "summary.md"), summary(result));
  }
  return result;
}

/** This function gives the log line of a view. */
function viewLine(view: ViewResult): string {
  const measure = view.measure ? ` scrollWidth=${view.measure.scrollWidth} innerWidth=${view.measure.innerWidth}` : "";
  const probe = view.probe ? ` probe ${view.probe.filter((c) => c.ok).length}/${view.probe.length}` : "";
  const screen = view.screen ? ` screen ${SCREEN_KINDS.map((kind) => `${kind}=${view.screen?.counts[kind] ?? 0}`).join(" ")}` : "";
  const problems = view.problems.length > 0 ? `\n  - ${view.problems.join("\n  - ")}` : "";
  // In the mode report, the texts are not problems. The log gives them as notes.
  const notes = [...reportedOnly(view).map(bareErrorProblem), ...wideReportedOnly(view).map(wideFontProblem), ...textReportedOnly(view), ...mainReportedOnly(view), ...noScriptReportedOnly(view), ...labelsReportedOnly(view), ...contrastReportedOnly(view), ...barReportedOnly(view), ...nullReportedOnly(view), ...(view.warnings ?? [])].map((entry) => `\n  ~ report only: ${entry}`).join("");
  return `${view.ok ? "PASS" : "FAIL"}${view.retried ? " (retried)" : ""} ${view.page} ${view.width} ${view.scheme}${view.offline ? " offline" : ""}${measure}${screen}${probe}${problems}${notes}`;
}

/** The bare error texts of a view that are not problems of the view: the mode is report. */
function reportedOnly(view: ViewResult): string[] {
  return (view.bareErrors ?? []).filter((entry) => !view.problems.includes(bareErrorProblem(entry)));
}

/** The width problems in a wide font of a view that are not problems of the view: the mode is report. */
function wideReportedOnly(view: ViewResult): string[] {
  return (view.wideFont ?? []).filter((entry) => !view.problems.includes(wideFontProblem(entry)));
}

/** The problems of the text probe of a view that are not problems of the view: the mode is report. */
function textReportedOnly(view: ViewResult): string[] {
  return (view.textLayout ?? []).filter((entry) => !view.problems.includes(entry));
}

/** The problem of the main element of a view that is not a problem of the view: the mode is report. */
function mainReportedOnly(view: ViewResult): string[] {
  return (view.mainText ?? []).filter((entry) => !view.problems.includes(entry));
}

/** The problems of the HTML for a reader with no script that are not problems of the view: the mode is report. */
function noScriptReportedOnly(view: ViewResult): string[] {
  return (view.noScript ?? []).filter((entry) => !view.problems.includes(entry));
}

/** The problems of the label probe of a view that are not problems of the view: the mode is report. */
function labelsReportedOnly(view: ViewResult): string[] {
  return (view.labels ?? []).filter((entry) => !view.problems.includes(entry));
}

/** The problems of the contrast probe of a view that are not problems of the view: the mode is report. */
function contrastReportedOnly(view: ViewResult): string[] {
  return (view.contrast ?? []).filter((entry) => !view.problems.includes(entry));
}

/** The problem of the bars of a view that is not a problem of the view: the mode is report. */
function barReportedOnly(view: ViewResult): string[] {
  return (view.oneBar ?? []).filter((entry) => !view.problems.includes(entry));
}

/** The texts of a view with the word null or undefined that are not problems of the view: the mode is report. */
function nullReportedOnly(view: ViewResult): string[] {
  return (view.nullText ?? []).filter((entry) => !view.problems.includes(entry));
}

/**
 * This function gives a page expression that waits until a service worker of the site controls the page. The expression gives an
 * empty text when a worker controls the page, else the problem.
 */
export function offlineReadyExpression(limitMs: number): string {
  return `(async () => {
  if (!("serviceWorker" in navigator)) return "the browser has no service worker API";
  const end = performance.now() + ${String(limitMs)};
  const later = new Promise((done) => setTimeout(() => done(false), ${String(limitMs)}));
  const ready = await Promise.race([navigator.serviceWorker.ready.then(() => true), later]);
  if (!ready) return "no service worker of the site became active in ${String(limitMs)} ms: the site has no offline copy";
  while (!navigator.serviceWorker.controller && performance.now() < end) await new Promise((done) => setTimeout(done, 50));
  return navigator.serviceWorker.controller ? "" : "the service worker of the site did not take control of the page in ${String(limitMs)} ms";
})()`;
}

/** This function opens the home page with the network on, and waits for its service worker. It gives the problem, or undefined. */
async function offlineReady(page: Page, home: string, timeoutMs: number): Promise<string | undefined> {
  try {
    const loaded = page.once("Page.loadEventFired", timeoutMs);
    const navigation = (await page.send("Page.navigate", { url: home })) as { errorText?: string };
    if (navigation.errorText) {
      return `the home page did not open before the network went off: ${navigation.errorText}`;
    }
    await loaded;
    const problem = await page.evaluate<string>(offlineReadyExpression(timeoutMs));
    return problem === "" ? undefined : problem;
  } catch (error) {
    return `the check did not see the service worker of the site: ${error instanceof Error ? error.message : String(error)}`;
  }
}

/**
 * This function gives the HTML that the server sent for the document of a navigation, before any script changed it.
 * The request of a navigation has the id of its loader. A page that the function cannot read gives an error, not a pass.
 */
async function documentHtml(page: Page, loaderId: string | undefined): Promise<string> {
  if (loaderId === undefined) throw new Error("the navigation has no loader");
  const { body, base64Encoded } = (await page.send("Network.getResponseBody", { requestId: loaderId })) as { body: string; base64Encoded: boolean };
  return base64Encoded ? Buffer.from(body, "base64").toString("utf8") : body;
}

/**
 * A script that each page starts before its own scripts. A script or a style sheet that does not load fires `error` on its
 * element. This script writes that event as a console error. Thus a module script whose imports do not load is a problem too.
 * Such a script throws no exception. Its failed request can go to another origin, for example `node:perf_hooks` in a page bundle.
 */
export const LOAD_WATCH = `addEventListener("error", (event) => {
  const element = event.target;
  if (!(element instanceof HTMLScriptElement || element instanceof HTMLLinkElement)) return;
  console.error("failed to load " + element.tagName.toLowerCase() + ": " + (element.getAttribute("src") ?? element.getAttribute("href") ?? "(inline)"));
}, true);`;

/** This expression reads the pattern of the paths that other sites of the origin serve. An empty text means no pattern. */
const OTHER_PATHS = `document.querySelector('meta[name="site-check-other-paths"]')?.content ?? ""`;

/** The problems that the events of the page gave, since the last `reset`. */
interface Events {
  reset(): void;
  /** This function gives the problems. A refused request to a path that `other` matches is not a problem. */
  problems(other?: RegExp): Finding[];
  /** This function gives the last answer of a document with the given request URL, since the last `reset`. */
  document(url: string): DocumentAnswer | undefined;
}

/** The answer of a document. `fromServiceWorker` tells if the worker gave it. `fallback` tells if it is the home page in place of another page. */
interface DocumentAnswer {
  fromServiceWorker: boolean;
  fallback: boolean;
}

function watch(page: Page, origin: string): Events {
  let problems: Finding[] = [];
  let refused: { url: string; status: number }[] = [];
  let documents = new Map<string, DocumentAnswer>();
  const urls = new Map<string, string>();
  const own = (url: string) => {
    try {
      const parsed = new URL(url);
      // A browser asks for /favicon.ico on its own, also for a site under a path.
      return parsed.origin === origin && parsed.pathname !== "/favicon.ico";
    } catch {
      return false;
    }
  };
  page.on("Runtime.exceptionThrown", (params) => {
    const details = params["exceptionDetails"] as { text?: string; exception?: { description?: string } };
    problems.push({ id: "exception", text: `exception: ${(details.exception?.description ?? details.text ?? "").split("\n")[0]}` });
  });
  page.on("Runtime.consoleAPICalled", (params) => {
    if (params["type"] !== "error" && params["type"] !== "assert") return;
    const args = (params["args"] as { value?: unknown; description?: string }[]) ?? [];
    problems.push({ id: "console-error", text: `console.error: ${args.map((arg) => String(arg.value ?? arg.description ?? "")).join(" ").slice(0, 300)}` });
  });
  page.on("Target.attachedToTarget", (params) => {
    const sessionId = String(params["sessionId"]);
    const type = (params["targetInfo"] as { type?: string } | undefined)?.type ?? "";
    if (!type.endsWith("worker")) return;
    // A worker can stop before its reply. Then the commands fail, and the check has nothing more to watch in it.
    void Promise.all([page.send("Runtime.enable", {}, sessionId), page.send("Log.enable", {}, sessionId)]).catch(() => {});
  });
  // The browser writes each refusal of a content security policy as a security entry, from the page and from its workers.
  // A page that catches the refused request throws nothing, so this entry is the only sign of the fault.
  page.on("Log.entryAdded", (params) => {
    const entry = params["entry"] as { source?: string; level?: string; text?: string };
    if (entry.source === "security" && entry.level === "error") problems.push({ id: "security", text: `security: ${(entry.text ?? "").slice(0, 300)}` });
  });
  page.on("Network.requestWillBeSent", (params) => {
    urls.set(String(params["requestId"]), String((params["request"] as { url: string }).url));
  });
  page.on("Network.responseReceived", (params) => {
    const response = params["response"] as { url: string; status: number; fromServiceWorker?: boolean; headers?: Record<string, string> };
    if (response.status >= 400 && own(response.url)) refused.push(response);
    if (params["type"] === "Document") {
      const header = Object.entries(response.headers ?? {}).find(([name]) => name.toLowerCase() === FALLBACK_HEADER)?.[1];
      documents.set(urls.get(String(params["requestId"])) ?? response.url, { fromServiceWorker: response.fromServiceWorker === true, fallback: header === "fallback" });
    }
  });
  page.on("Network.loadingFailed", (params) => {
    const url = urls.get(String(params["requestId"])) ?? "";
    // A script of any origin counts: without it, the page does not work.
    if ((own(url) || params["type"] === "Script") && params["canceled"] !== true) problems.push({ id: "request-failed", text: `request failed (${String(params["errorText"])}): ${url}` });
  });
  return {
    reset: () => {
      problems = [];
      refused = [];
      documents = new Map();
    },
    document: (url) => documents.get(url),
    problems: (other) => {
      const shown = refused.filter((response) => other?.test(new URL(response.url).pathname) !== true);
      return [...problems, ...shown.map((response): Finding => ({ id: "http-status", text: `HTTP ${response.status}: ${response.url}` }))];
    },
  };
}

interface ViewInput {
  target: string;
  path: string;
  width: number;
  scheme: "light" | "dark";
  /** The code of the probe of this view, or undefined for no probe. */
  probe: string | undefined;
  /** The floor of text of the HTML of the page (`noScriptProblems`), or undefined when this view does not read the HTML. */
  noScriptChars: number | undefined;
  options: CheckOptions;
  /** True for a view with the network off. */
  offline?: boolean | undefined;
}

/** The pointer input of each started page. A probe of a view uses it, and the end of the view resets it. */
const pointers = new WeakMap<Page, PointerInput>();

async function checkView(page: Page, events: Events, input: ViewInput): Promise<{ view: ViewResult; hung: boolean }> {
  const { target, path, width, scheme, probe, options } = input;
  const view: ViewResult = { page: path, width, scheme, ok: false, problems: [], ...(input.offline === true ? { offline: true } : {}) };
  const findings: Finding[] = [];
  // Each problem of a view goes through this function with the id of its check, so a new check can warn first
  const add = (id: CheckId, ...texts: readonly string[]): void => {
    for (const text of texts) findings.push({ id, text });
  };
  let other: RegExp | undefined;
  let hung = false;
  try {
    await page.send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width < PHONE_WIDTH });
    await page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: scheme }] });
    events.reset();
    const loaded = page.once("Page.loadEventFired", options.timeoutMs);
    const navigation = (await page.send("Page.navigate", { url: target })) as { errorText?: string; loaderId?: string };
    if (navigation.errorText) {
      throw new Error(`the page did not open: ${navigation.errorText}`);
    }
    await loaded;
    if (input.noScriptChars !== undefined && options.noScriptProblems !== undefined) {
      let found: string[];
      try {
        found = options.noScriptProblems(await documentHtml(page, navigation.loaderId), input.noScriptChars);
      } catch (error) {
        if (error instanceof NoReplyError) throw error;
        found = [`with no script, the HTML of the page cannot be read: ${error instanceof Error ? error.message : String(error)}`];
      }
      if (found.length > 0) {
        view.noScript = found;
        if (options.noScript === "fail") add("no-script", ...found);
      }
    }
    await page.evaluate("document.fonts ? document.fonts.ready.then(() => true) : true");
    await new Promise((done) => setTimeout(done, options.settleMs));
    const islandMs = options.islandMs ?? ISLAND_LIMIT_MS;
    const stuck = await page.evaluate<string[]>(revealExpression(islandMs));
    for (const island of stuck) add("island", `an island did not start in ${String(islandMs)} ms after a scroll to the end: ${island}`);
    const pattern = await page.evaluate<string>(OTHER_PATHS);
    if (pattern !== "") other = new RegExp(pattern);
    const measure = await page.evaluate<Measure>(MEASURE);
    view.measure = measure;
    const fits = widthProblems(measure, width);
    add("width", ...fits);
    if (measure.text === 0) add("text-shown", "the page shows no text");
    // The text probe, also before the probe of the site changes the page. The places of texts do not depend on the scheme.
    const textMode = options.textLayout ?? "report";
    if (textMode !== "off" && scheme === options.schemes[0] && input.offline !== true) {
      let found: string[];
      try {
        found = textLayoutProblems(await page.evaluate<TextLayout>(TEXT_LAYOUT));
      } catch (error) {
        if (error instanceof NoReplyError) throw error;
        found = [`the text probe failed: ${error instanceof Error ? error.message : String(error)}`];
      }
      if (found.length > 0) {
        view.textLayout = found;
        if (textMode === "fail") add("text-layout", ...found);
      }
    }
    // The probe of the main element, also before the probe of the site. A width can hide the element, and the scheme cannot.
    const mainMode = options.mainText ?? "report";
    if (mainMode !== "off" && scheme === options.schemes[0] && input.offline !== true) {
      const found = mainTextProblems(await page.evaluate<MainText>(MAIN_TEXT));
      if (found.length > 0) {
        view.mainText = found;
        if (mainMode === "fail") add("main-text", ...found);
      }
    }
    // The label probe. A width can hide a text of a control, so each width counts. The scheme changes no label.
    const labelMode = options.labels ?? "report";
    if (labelMode !== "off" && scheme === options.schemes[0] && input.offline !== true) {
      let found: string[];
      try {
        found = (await page.evaluate<Label[]>(labelsExpression(options.labelsAccept))).map(labelProblem);
      } catch (error) {
        if (error instanceof NoReplyError) throw error;
        found = [`the label probe failed: ${error instanceof Error ? error.message : String(error)}`];
      }
      if (found.length > 0) {
        view.labels = found;
        if (labelMode === "fail") add("labels", ...found);
      }
    }
    // The contrast probe runs in each scheme, because the colors are different. A width can hide a text, so each width counts.
    const contrastMode = options.contrast ?? "report";
    if (contrastMode !== "off" && input.offline !== true) {
      let found: string[];
      try {
        const reading = await page.evaluate<ContrastReading>(CONTRAST);
        found = contrastProblems(reading);
        if (reading.skipped > 0) view.contrastUnread = reading.skipped;
      } catch (error) {
        if (error instanceof NoReplyError) throw error;
        found = [`the contrast probe failed: ${error instanceof Error ? error.message : String(error)}`];
      }
      if (found.length > 0) {
        view.contrast = found;
        if (contrastMode === "fail") add("contrast", ...found);
      }
    }
    // The bar probe. A width can hide a bar, and the scheme cannot.
    const barMode = options.oneBar ?? "report";
    if (barMode !== "off" && scheme === options.schemes[0] && input.offline !== true) {
      const found = oneBarProblems(await page.evaluate<string[]>(BARS));
      if (found.length > 0) {
        view.oneBar = found;
        if (barMode === "fail") add("one-bar", ...found);
      }
    }
    // The first screen, before the probe changes the page. The counts do not depend on the scheme, so the first scheme is enough.
    // A page with no budget gets its counts too, in report.json, so a site can choose its budget from them.
    if (scheme === options.schemes[0] && input.offline !== true) {
      try {
        view.screen = await page.evaluate<ScreenMeasure>(SCREEN_COUNTS);
      } catch (error) {
        if (error instanceof NoReplyError) throw error;
        if ((options.screenBudgets ?? []).some((budget) => budget.page === path)) add("first-screen", `the count of the first screen failed: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    if (options.shots) {
      const file = join(options.shots, `${pageSlug(path)}-${width}-${scheme}${input.offline === true ? "-offline" : ""}.png`);
      const height = Math.min(Math.max(measure.height, 1), 8000);
      const shot = (await page.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { x: 0, y: 0, width, height, scale: 1 } })) as { data: string };
      writeFileSync(file, Buffer.from(shot.data, "base64"));
      view.shot = file;
    }
    // The width of a common phone, when the check has no view of it. The page changes its size in place, so this pass loads nothing.
    // Before the probe of the site, because an action of the probe can change the page.
    if (width === nearPhoneWidth(options.widths) && scheme === options.schemes[0] && input.offline !== true && fits.length === 0) {
      const resize = async (to: number): Promise<void> => {
        await page.send("Emulation.setDeviceMetricsOverride", { width: to, height: 900, deviceScaleFactor: 1, mobile: true });
        await page.evaluate("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))");
      };
      await resize(COMMON_PHONE_WIDTH);
      add("width-390", ...widthProblems(await page.evaluate<Measure>(MEASURE), COMMON_PHONE_WIDTH));
      await resize(width);
    }
    if (probe !== undefined) {
      let checks: ProbeCheck[];
      try {
        checks = (await page.evaluate<ProbeCheck[] | undefined>(probeExpression(probe))) ?? [];
      } finally {
        // A tap turns on the touch emulation. The next view must not keep it.
        await pointers.get(page)?.reset().catch(() => undefined);
      }
      view.probe = checks;
      if (checks.length === 0) add("probe", "the probe made no check");
      for (const check of checks.filter((entry) => !entry.ok)) add("probe", `probe: ${check.name}${check.detail ? ` (${check.detail})` : ""}`);
    }
    // After the probe, so a text that an action of the probe shows counts too
    const bare = await page.evaluate<string[]>(BARE_ERRORS);
    if (bare.length > 0) {
      view.bareErrors = bare;
      if (options.bareErrors === "fail") add("bare-errors", ...bare.map(bareErrorProblem));
    }
    // Also after the probe. A width can hide a text, and the scheme cannot.
    const nullMode = options.nullText ?? "off";
    if (nullMode !== "off" && scheme === options.schemes[0] && input.offline !== true) {
      let found: string[];
      try {
        found = nullTextProblems(await page.evaluate<NullText[]>(NULL_TEXT));
      } catch (error) {
        if (error instanceof NoReplyError) throw error;
        found = [`the null probe failed: ${error instanceof Error ? error.message : String(error)}`];
      }
      if (found.length > 0) {
        view.nullText = found;
        if (nullMode === "fail") add("null-text", ...found);
      }
    }
    // Last, because it changes the fonts of the page. The fonts do not depend on the scheme, so the first scheme is enough.
    // A view that does not fit in its own fonts already fails: the wide font adds nothing to it.
    const wideMode = options.wideFont ?? "report";
    if (wideMode !== "off" && scheme === options.schemes[0] && input.offline !== true && fits.length === 0) {
      await page.evaluate<number>(WIDE_FONT);
      const wide = widthProblems(await page.evaluate<Measure>(MEASURE), width);
      if (wide.length > 0) {
        view.wideFont = wide;
        if (wideMode === "fail") add("wide-font", ...wide.map(wideFontProblem));
      }
    }
  } catch (error) {
    hung = error instanceof NoReplyError;
    add("page-opens", error instanceof Error ? error.message : String(error));
  }
  if (input.offline === true && findings.length === 0) add("offline", ...offlineProblems(events.document(target)));
  findings.push(...events.problems(other));
  const { problems, warnings } = splitFindings(findings, options);
  view.problems = problems;
  if (warnings.length > 0) view.warnings = warnings;
  view.ok = problems.length === 0;
  return { view, hung };
}

/** This function gives the problems of the answer of a page with the network off. A page with no seen answer is a problem: the check cannot tell. */
function offlineProblems(answer: DocumentAnswer | undefined): string[] {
  if (answer === undefined) return ["the check saw no answer of the page, so it cannot tell if the service worker keeps the page"];
  if (!answer.fromServiceWorker) return ["the service worker did not answer the page"];
  if (answer.fallback) return ["the service worker does not keep the page: it gave the home page in its place"];
  return [];
}

/** This function makes a text safe for a cell of a Markdown table. It escapes `\`, `|`, `<` and `>`. It changes each new line to a space. */
export function cell(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\r?\n/g, " ");
}

/** This function gives the Markdown summary of a result, for the job summary of a workflow. */
export function summary(result: CheckResult): string {
  const failed = result.views.filter((view) => !view.ok);
  const retried = result.views.filter((view) => view.ok && view.retried !== undefined);
  const lines = [
    `### Site check: ${result.ok ? "passed" : "failed"}`,
    "",
    `${result.views.length - failed.length} of ${result.views.length} views passed, at ${result.url}.` +
      (retried.length > 0 ? ` ${retried.length} of them passed only on a second try, after the browser did not answer.` : ""),
    "",
    "| Page | Width | Scheme | Result | Problems |",
    "| --- | ---: | --- | --- | --- |",
    ...result.views.map(
      (view) =>
        `| \`${view.page}\`${view.offline ? " (offline)" : ""} | ${view.width} | ${view.scheme} | ${view.ok ? "pass" : "**fail**"}${view.retried ? " (retried)" : ""}${view.probe ? ` (probe ${view.probe.filter((c) => c.ok).length}/${view.probe.length})` : ""} | ${view.problems.map(cell).join("<br>")} |`,
    ),
    "",
  ];
  const reported = result.views.filter((view) => reportedOnly(view).length > 0);
  if (reported.length > 0) {
    lines.push(
      `${reported.length} of ${result.views.length} views show an error text with no error view. The check does not fail, because package.json has no field sitePages.bareErrors with the value fail.`,
      "",
      ...new Set(reported.flatMap((view) => reportedOnly(view).map((entry) => `- \`${view.page}\`: ${cell(entry)}`))),
      "",
    );
  }
  const nulls = result.views.filter((view) => nullReportedOnly(view).length > 0);
  if (nulls.length > 0) {
    lines.push(
      `${nulls.length} of ${result.views.length} views show the word null or undefined. The check does not fail, because its mode for this word is report.`,
      "",
      ...new Set(nulls.flatMap((view) => nullReportedOnly(view).map((entry) => `- \`${view.page}\` at ${view.width} px: ${cell(entry)}`))),
      "",
    );
  }
  const wide = result.views.filter((view) => wideReportedOnly(view).length > 0);
  if (wide.length > 0) {
    lines.push(
      `${wide.length} of ${result.views.length} views fit only by the width of their fonts: in a wide font, they do not fit. A computer with wider fonts shows these problems. The check does not fail, because package.json has no field sitePages.wideFont with the value fail.`,
      "",
      ...new Set(wide.flatMap((view) => wideReportedOnly(view).map((entry) => `- \`${view.page}\` at ${view.width} px: ${cell(entry)}`))),
      "",
    );
  }
  const texts = result.views.filter((view) => textReportedOnly(view).length > 0);
  if (texts.length > 0) {
    lines.push(
      `${texts.length} of ${result.views.length} views have a text past the left edge of the screen, a text on a text, or a cut placeholder. The check does not fail, because package.json has no field sitePages.textLayout with the value fail.`,
      "",
      ...new Set(texts.flatMap((view) => textReportedOnly(view).map((entry) => `- \`${view.page}\` at ${view.width} px: ${cell(entry)}`))),
      "",
    );
  }
  const mains = result.views.filter((view) => mainReportedOnly(view).length > 0);
  if (mains.length > 0) {
    lines.push(
      `${mains.length} of ${result.views.length} views show no main element, or one with no text. The check does not fail, because package.json has no field sitePages.mainText with the value fail.`,
      "",
      ...new Set(mains.flatMap((view) => mainReportedOnly(view).map((entry) => `- \`${view.page}\` at ${view.width} px: ${cell(entry)}`))),
      "",
    );
  }
  const scriptOnly = result.views.filter((view) => noScriptReportedOnly(view).length > 0);
  if (scriptOnly.length > 0) {
    lines.push(
      `The HTML of ${scriptOnly.length} page(s) has no h1 or too little text for a reader with no script. The check does not fail for it. From ${NO_SCRIPT_FAILS_FROM}, it fails a site with no field sitePages.noScript in its package.json.`,
      "",
      ...scriptOnly.flatMap((view) => noScriptReportedOnly(view).map((entry) => `- \`${view.page}\`: ${cell(entry)}`)),
      "",
    );
  }
  const labelled = result.views.filter((view) => labelsReportedOnly(view).length > 0);
  if (labelled.length > 0) {
    lines.push(
      `${labelled.length} of ${result.views.length} views have a control whose label leaves out its visible text. The check does not fail for it. From ${LABELS_FAILS_FROM}, it fails a site with no field sitePages.labels in its package.json.`,
      "",
      ...new Set(labelled.flatMap((view) => labelsReportedOnly(view).map((entry) => `- \`${view.page}\`: ${cell(entry)}`))),
      "",
    );
  }
  const faint = result.views.filter((view) => contrastReportedOnly(view).length > 0);
  if (faint.length > 0) {
    lines.push(
      `${faint.length} of ${result.views.length} views have a text with too little contrast. The check does not fail, because package.json has no field sitePages.contrast with the value fail.`,
      "",
      ...new Set(faint.flatMap((view) => contrastReportedOnly(view).map((entry) => `- \`${view.page}\` in ${view.scheme}: ${cell(entry)}`))),
      "",
    );
  }
  const unread = result.views.filter((view) => (view.contrastUnread ?? 0) > 0);
  if (unread.length > 0) {
    lines.push(
      `${unread.length} of ${result.views.length} views have texts with no contrast reading, because an image, a gradient or an effect is behind them. Look at these texts yourself.`,
      "",
      ...unread.map((view) => `- \`${view.page}\` at ${view.width} px in ${view.scheme}: ${String(view.contrastUnread)}`),
      "",
    );
  }
  const barred = result.views.filter((view) => barReportedOnly(view).length > 0);
  if (barred.length > 0) {
    lines.push(
      `${barred.length} of ${result.views.length} views have no bar at the top, or more than one. The check does not fail, because package.json has no field sitePages.oneBar with the value fail.`,
      "",
      ...new Set(barred.flatMap((view) => barReportedOnly(view).map((entry) => `- \`${view.page}\` at ${view.width} px: ${cell(entry)}`))),
      "",
    );
  }
  const warned = result.views.filter((view) => (view.warnings ?? []).length > 0);
  if (warned.length > 0) {
    lines.push(
      `${warned.length} of ${result.views.length} views have a problem of a new check. The check does not fail before the day of each problem.`,
      "",
      ...new Set(warned.flatMap((view) => (view.warnings ?? []).map((entry) => `- \`${view.page}\` at ${view.width} px: ${cell(entry)}`))),
      "",
    );
  }
  if (result.notFound !== undefined && result.notFound.problems.length > 0) {
    const effect = result.notFound.mode === "fail" ? "The check fails." : `The check does not fail for it. From ${NOT_FOUND_FAILS_FROM}, it fails a site with no field sitePages.notFound in its package.json.`;
    lines.push(`The page of an unknown path is not correct. ${effect}`, "", ...result.notFound.problems.map((problem) => `- ${cell(problem)}`), "");
  }
  if (result.screens !== undefined && result.screens.length > 0) {
    lines.push(
      "| First screen | Words | Controls | Links | Labels | Result |",
      "| --- | ---: | ---: | ---: | ---: | --- |",
      ...result.screens.map((screen) => {
        const problems = screen.problems.length > 0 ? `<br>${screen.problems.map(cell).join("<br>")}` : "";
        return `| \`${cell(screen.page)}\`${screen.exact ? " (exact)" : ""} | ${SCREEN_KINDS.map((kind) => screenCell(screen, kind)).join(" | ")} | ${screen.ok ? "pass" : "**fail**"}${problems} |`;
      }),
      "",
    );
  }
  if (result.budgets !== undefined && result.budgets.length > 0) {
    lines.push(
      "| Size budget | Largest file | Gzip | Limit | Result |",
      "| --- | --- | ---: | ---: | --- |",
      ...result.budgets.map((budget) => {
        const largest = budget.files[0];
        const file = largest === undefined ? "none" : `\`${cell(largest.file)}\``;
        const problems = budget.problems.length > 0 ? `<br>${budget.problems.map(cell).join("<br>")}` : "";
        return `| \`${cell(budget.pattern)}\` | ${file} | ${largest === undefined ? "" : kilobytes(largest.gzip)} | ${kilobytes(budget.limit)} | ${budget.ok ? "pass" : "**fail**"}${problems} |`;
      }),
      "",
    );
  }
  if (result.slowPhone !== undefined) lines.push(...slowPhoneLines(result.slowPhone, cell));
  return lines.join("\n");
}

/** The input and output of the CLI. */
export interface CheckIo {
  cwd: string;
  env: NodeJS.ProcessEnv;
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  /** The measure of the HTML for a reader with no script. The command `site-pages` gives it, and a start with no install has none. */
  noScriptProblems?: NoScriptMeasure | undefined;
}

export const CHECK_HELP: string = `Usage: site-pages check (--out <dir> | --url <url>) [options]

Opens the pages of the site in a headless Chromium at phone and desktop widths, in the light and
the dark scheme, and fails when a page is wider than the screen, an element goes past the right
edge, a text area hides its text, a box cuts text, a table goes out of view on a phone, a page
shows no text, or on a console error, an exception, a failed request of the site, a script that
does not load or a failed check of the probe. It reports each text past the left edge of the screen,
each text on a text and each placeholder that its field cuts (see --text-layout). Add data-overflow-ok to a box that is meant to
scroll or to clip. It reports each text with the shape of an error, for example "TypeError: Failed
to fetch", that a page shows outside an error view (<otel-error> or [data-error-view]).

The check also reads the HTML that the server sent for each page, before any script started. It finds
a page whose HTML has no h1, or less than 200 characters of text outside the head, script, style,
template and noscript elements. A search robot or a reader app that starts no script reads only
that text. The check reports such a page, and it fails the page from ${NO_SCRIPT_FAILS_FROM} (see --no-script).

Options:
  --out <dir>          The built site folder. The check serves it at --base.
  --url <url>          The URL of a live site home, in place of --out
  --repo <owner/name>  The GitHub repository, for the default base (default: $GITHUB_REPOSITORY)
  --base </name/>      The path of the site home (default: "/<name>/", or "/" for <owner>.github.io)
  --pages <paths>      The pages, from the site home, separated by commas (default: /)
  --widths <px>        The widths, separated by commas (default: 360,400,1280). The check also
                       measures each page at 390 px, in the view of the phone width that is
                       the nearest to it
  --schemes <list>     light, dark or both (default: light,dark)
  --probe <file>       A JavaScript file: the body of an async function with check(name, ok, detail),
                       wait, until, $, $$, type and click, and with the trusted input mouse and
                       touchscreen. It runs on the first page, in the first scheme, at each width. A .ts, .mts or .cts file is TypeScript: the check
                       removes its types and its line export {}.
  --page-probe <page>=<file>
                       The probe of one page of --pages, for example /structures/=probe.ts. Give
                       the option one time for each page. A page with no probe has none. The
                       first page takes --probe or --page-probe, not both.
  --shots <dir>        The folder for the screenshots, report.json and summary.md
  --browser <file>     The Chromium executable (default: $SITE_CHECK_BROWSER, the Chromium of
                       Playwright, else Chrome or Edge)
  --settle <ms>        The wait after the load event (default: 1500)
  --timeout <ms>       The time limit of a page load (default: 30000)
  --call-limit <ms>    The time limit of one call of the browser, also of a probe (default: 60000).
                       Give a larger limit to a probe that waits for a long job of the page.
  --offline            Also opens each page with the network off, at the first width and scheme.
                       A new browser opens the home page and waits for the service worker of the
                       site. Then the check stops the server. A page fails when the worker does not
                       answer it. It needs --out.
  --budget <glob>=<size>
                       A size budget of the files of --out, for example assets/*.js=280kB. A
                       file of the glob fails the check when its gzip size is over the size. A
                       glob with no file fails too. The unit is B, kB or MB (default kB). Give
                       the option one time for each budget. It needs --out.
  --header <name: value>
                       A header that the server of --out adds to each file, for example
                       "content-security-policy: default-src 'self'". Give the policy of the
                       live host, so the check finds a page that the policy breaks. Give the
                       option one time for each header. It needs --out. The field
                       sitePages.headers of the package.json in the working folder gives
                       headers too, as an object of names and values. --header replaces a
                       header of the same name.
  --bare-errors <mode> fail: an error text outside an error view fails the view. report: the
                       check reports it only. Default: the field sitePages.bareErrors of the
                       package.json in the working folder, else report.
  --wide-font <mode>   fail: a view that fits in its own fonts but not in a wide font (Verdana or
                       DejaVu Sans) fails. report: the check reports it only. off: no such pass.
                       Default: the field sitePages.wideFont of the package.json in the working
                       folder, else report.
  --text-layout <mode> fail: a text that starts past the left edge of the screen, two texts that overlap, or a
                       placeholder that its field cuts, fail the view. report: the check reports them only. off: no such probe. Add
                       data-overlap-ok to a box whose text is meant to overlap. Default: the field
                       sitePages.textLayout of the package.json in the working folder, else report.
  --main-text <mode>   fail: a page with no main element, or with a main element that shows no text, fails the view.
                       report: the check reports it only. off: no such probe. Default: the field
                       sitePages.mainText of the package.json in the working folder, else report.
  --labels <mode>      fail: a control whose aria-label or aria-labelledby leaves out its visible text fails the
                       view. report: the check reports it only. off: no such probe. Default: the
                       field sitePages.labels of the package.json in the working folder, else
                       report before ${LABELS_FAILS_FROM} and fail from that day. The field
                       sitePages.labelsAccept gives the accepted controls, each with a selector
                       and a reason.
  --contrast <mode>    fail: a text with a contrast below 4.5 to 1 to its background, or below 3 to 1 for a
                       large text, fails the view. The check reads each scheme. report: the check
                       reports it only. off: no such probe. Default: the field sitePages.contrast
                       of the package.json in the working folder, else report.
  --one-bar <mode>     fail: a page with no bar at its top, or with more than one, fails the view. A bar is
                       the site bar or a header element of the page. report: the check reports it
                       only. off: no such probe. Default: the field sitePages.oneBar of the
                       package.json in the working folder, else report.
  --null-text <mode>   fail: the word null or undefined in a visible text fails the view. report: the check
                       reports it only. off: no such probe. A text in code does not count, and
                       data-null-ok accepts an element. Default: the field sitePages.nullText
                       of the package.json in the working folder, else off.
  --not-found <mode>   fail: a 404.html of --out with no noindex rule, or with the title of the home page,
                       fails the check. report: the check reports it only. off: no such read.
                       Default: the field sitePages.notFound of the package.json in the working
                       folder, else report before ${NOT_FOUND_FAILS_FROM} and fail from that day.
  --screen-budget <page>=<counts>
                       The budget of the first screen of one page of --pages: the view at the
                       top of the page, before a scroll. For example
                       /=words:1,controls:1,links:1,labels:15. The kinds are words, controls,
                       links and labels (the words of aria-label, title, alt and text for
                       screen readers only). A count over its limit at a width fails the check.
                       Add ,exact to fail also under the limit, so the budget goes down with
                       each gain. Give the option one time for each page. The field
                       sitePages.screenBudget of the package.json in the working folder gives
                       budgets too. --screen-budget replaces the budget of the same page.
  --slow-phone <rounds>
                       Also measures the first page on a phone with a slow network and a slow CPU
                       (150 ms for each request, 1.6 Mbit/s, CPU slowdown 4): the first paint, and
                       the time from a press on a link to the next page. The rounds are an odd
                       number from 1 to 25, and 0 skips the pass. The times do not fail the check.
                       Default: the field sitePages.slowPhone of the package.json in the working
                       folder, for example { "rounds": 5, "marks": ["ready"] }, else 0. The marks
                       are names of performance marks of the page.
  --no-script <mode>   fail: a page whose HTML has no h1 or too little text for a reader with no script fails its first
                       view. report: the check reports it only. off: the check does not read the HTML. Default: the
                       field sitePages.noScript of the package.json in the working folder, else report before
                       ${NO_SCRIPT_FAILS_FROM} and fail from that day.
  --no-script-chars <n|off>
                       The least characters of text in the HTML of each page (default: 200). With 0,
                       only the rule of the h1 stays. With off, the check does not read the HTML.
  --help               Shows this text

With $GITHUB_STEP_SUMMARY, the check adds its table to the job summary.
`;

/**
 * This function reads the value of `--no-script-chars`. The result is the option `noScriptChars` of `checkSite`.
 * The word `off` gives `false`. A whole number from 0 gives that number. No value gives undefined, the default floor.
 * A different value gives an Error with the reason.
 */
export function noScriptFloor(value: string | undefined): number | false | undefined | Error {
  if (value === undefined) return undefined;
  const word = value.trim();
  if (word === "off") return false;
  const chars = /^\d+$/.test(word) ? Number(word) : Number.NaN;
  if (!Number.isSafeInteger(chars)) return new Error(`--no-script-chars must be a whole number of characters or off, not "${value}"`);
  return chars;
}

/** This function runs the `check` command with its arguments, without the word `check`. */
export async function runCheckCli(argv: readonly string[], io: CheckIo): Promise<number> {
  let values: Record<string, string | boolean | string[] | undefined>;
  try {
    ({ values } = parseArgs({
      args: [...argv],
      allowPositionals: false,
      options: {
        out: { type: "string" },
        url: { type: "string" },
        repo: { type: "string" },
        base: { type: "string" },
        pages: { type: "string" },
        widths: { type: "string" },
        schemes: { type: "string" },
        probe: { type: "string" },
        "page-probe": { type: "string", multiple: true },
        shots: { type: "string" },
        browser: { type: "string" },
        settle: { type: "string" },
        timeout: { type: "string" },
        "call-limit": { type: "string" },
        offline: { type: "boolean" },
        budget: { type: "string", multiple: true },
        header: { type: "string", multiple: true },
        "bare-errors": { type: "string" },
        "wide-font": { type: "string" },
        "text-layout": { type: "string" },
        "main-text": { type: "string" },
        labels: { type: "string" },
        contrast: { type: "string" },
        "one-bar": { type: "string" },
        "null-text": { type: "string" },
        "not-found": { type: "string" },
        "screen-budget": { type: "string", multiple: true },
        "slow-phone": { type: "string" },
        "no-script": { type: "string" },
        "no-script-chars": { type: "string" },
        help: { type: "boolean" },
      },
    }));
  } catch (error) {
    io.stderr(`site-pages check: ${error instanceof Error ? error.message : String(error)}\n\n${CHECK_HELP}`);
    return 2;
  }
  if (values["help"]) {
    io.stdout(CHECK_HELP);
    return 0;
  }
  const usage = (message: string) => {
    io.stderr(`site-pages check: ${message}\n\n${CHECK_HELP}`);
    return 2;
  };
  const text = (key: string) => (typeof values[key] === "string" ? (values[key] as string) : undefined);
  const list = (key: string, fallback: string) => (text(key) ?? fallback).split(",").map((entry) => entry.trim()).filter(Boolean);
  const out = text("out");
  const url = text("url");
  if ((out === undefined) === (url === undefined)) return usage("give --out or --url, not both");
  if (values["offline"] === true && out === undefined) return usage("--offline needs --out: the check stops the server of the folder to cut the network");
  const budgets: Budget[] = [];
  for (const entry of (values["budget"] as string[] | undefined) ?? []) {
    const budget = parseBudget(entry);
    if (budget instanceof Error) return usage(budget.message);
    budgets.push(budget);
  }
  if (budgets.length > 0 && out === undefined) return usage("--budget needs --out: the check reads the files of the folder");
  const given: Record<string, string> = {};
  for (const entry of (values["header"] as string[] | undefined) ?? []) {
    const header = parseHeader(entry);
    if (header instanceof Error) return usage(header.message);
    given[header[0]] = header[1];
  }
  if (Object.keys(given).length > 0 && out === undefined) return usage("--header needs --out: only the server of the folder sends it");
  // The headers of package.json are for the server of the folder only. A live host at --url sends its own headers.
  const configured = out === undefined ? {} : readHeaders(io.cwd);
  if (configured instanceof Error) return usage(configured.message);
  const headers = { ...configured, ...given };
  const widths = list("widths", "360,400,1280").map(Number);
  if (widths.length === 0 || widths.some((width) => !Number.isInteger(width) || width < 200 || width > 4000)) return usage("--widths must be whole numbers from 200 to 4000");
  const schemes = list("schemes", "light,dark");
  if (schemes.length === 0 || schemes.some((scheme) => scheme !== "light" && scheme !== "dark")) return usage("--schemes must be light, dark or both");
  const pages = list("pages", "/");
  if (pages.length === 0) return usage("--pages has no page");
  // Git Bash changes a bare "/" into "C:/Program Files/Git/". A page is a path, with no scheme or drive.
  const notPath = pages.find((entry) => entry.includes(":") || entry.includes("\\"));
  if (notPath !== undefined) return usage(`a page is a path from the site home, not "${notPath}" (in Git Bash, set MSYS_NO_PATHCONV=1)`);
  const settleMs = Number(text("settle") ?? 1500);
  const timeoutMs = Number(text("timeout") ?? 30000);
  if (!(settleMs >= 0) || !(timeoutMs > 0)) return usage("--settle and --timeout must be numbers of milliseconds");
  const callMs = Number(text("call-limit") ?? CALL_LIMIT_MS);
  if (!Number.isSafeInteger(callMs) || callMs < 1) return usage("--call-limit must be a positive number of milliseconds");
  const floor = noScriptFloor(text("no-script-chars"));
  if (floor instanceof Error) return usage(floor.message);
  let base = text("base");
  if (out !== undefined && base === undefined) {
    const name = (text("repo") ?? io.env["GITHUB_REPOSITORY"] ?? "").split("/")[1];
    if (!name) return usage("give --base, --repo or set GITHUB_REPOSITORY");
    base = /\.github\.io$/i.test(name) ? "/" : `/${name}/`;
  }
  if (base !== undefined) base = `/${base.replace(/^\/+|\/+$/g, "")}/`.replace(/^\/\/$/, "/");
  const at = (file: string) => (isAbsolute(file) ? file : resolve(io.cwd, file));
  /** This function reads a probe file. A TypeScript file loses its types. A file that cannot be read gives an Error. */
  const readProbe = (file: string): string | Error => {
    let code: string;
    try {
      code = readFileSync(at(file), "utf8");
    } catch (error) {
      return new Error(`the probe file ${file} cannot be read: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (!TYPESCRIPT_PROBE.test(file)) return code;
    try {
      return probeScript(code);
    } catch (error) {
      return new Error(`the types of the probe file ${file} cannot be removed: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  const probeFile = text("probe");
  let probe: string | undefined;
  if (probeFile !== undefined) {
    const code = readProbe(probeFile);
    if (code instanceof Error) return usage(code.message);
    probe = code;
  }
  const probes: Record<string, string> = {};
  for (const entry of (values["page-probe"] as string[] | undefined) ?? []) {
    const split = entry.indexOf("=");
    const page = entry.slice(0, split).trim();
    const file = entry.slice(split + 1).trim();
    if (split <= 0 || file === "") return usage(`--page-probe must be <page>=<file>, not "${entry}"`);
    if (Object.hasOwn(probes, page)) return usage(`--page-probe gives two probes for the page ${page}`);
    const code = readProbe(file);
    if (code instanceof Error) return usage(code.message);
    probes[page] = code;
  }
  try {
    pageProbes({ pages, probe, probes });
  } catch (error) {
    return usage(error instanceof Error ? error.message : String(error));
  }
  const bareErrors = text("bare-errors") ?? readBareErrorMode(io.cwd);
  if (bareErrors instanceof Error) return usage(bareErrors.message);
  if (!BARE_ERROR_MODES.includes(bareErrors as BareErrorMode)) return usage(`--bare-errors must be fail or report, not "${bareErrors}"`);
  const wideFont = text("wide-font") ?? readWideFontMode(io.cwd);
  if (wideFont instanceof Error) return usage(wideFont.message);
  if (!WIDE_FONT_MODES.includes(wideFont as WideFontMode)) return usage(`--wide-font must be fail, report or off, not "${wideFont}"`);
  const textLayout = text("text-layout") ?? readTextLayoutMode(io.cwd);
  if (textLayout instanceof Error) return usage(textLayout.message);
  if (!TEXT_LAYOUT_MODES.includes(textLayout as TextLayoutMode)) return usage(`--text-layout must be fail, report or off, not "${textLayout}"`);
  const mainText = text("main-text") ?? readMainTextMode(io.cwd);
  if (mainText instanceof Error) return usage(mainText.message);
  if (!MAIN_TEXT_MODES.includes(mainText as MainTextMode)) return usage(`--main-text must be fail, report or off, not "${mainText}"`);
  const noScript = text("no-script") ?? readNoScriptMode(io.cwd);
  if (noScript instanceof Error) return usage(noScript.message);
  if (!NO_SCRIPT_MODES.includes(noScript as NoScriptMode)) return usage(`--no-script must be fail, report or off, not "${noScript}"`);
  if (text("no-script") === "fail" && io.noScriptProblems === undefined) return usage("--no-script fail needs the command site-pages: this start has no measure of the text");
  const labels = text("labels") ?? readLabelMode(io.cwd);
  if (labels instanceof Error) return usage(labels.message);
  if (!LABEL_MODES.includes(labels as LabelMode)) return usage(`--labels must be fail, report or off, not "${labels}"`);
  const labelsAccept = readAcceptedLabels(io.cwd);
  if (labelsAccept instanceof Error) return usage(labelsAccept.message);
  const contrast = text("contrast") ?? readContrastMode(io.cwd);
  if (contrast instanceof Error) return usage(contrast.message);
  if (!CONTRAST_MODES.includes(contrast as ContrastMode)) return usage(`--contrast must be fail, report or off, not "${contrast}"`);
  const oneBar = text("one-bar") ?? readOneBarMode(io.cwd);
  if (oneBar instanceof Error) return usage(oneBar.message);
  if (!ONE_BAR_MODES.includes(oneBar as OneBarMode)) return usage(`--one-bar must be fail, report or off, not "${oneBar}"`);
  const nullText = text("null-text") ?? readNullTextMode(io.cwd);
  if (nullText instanceof Error) return usage(nullText.message);
  if (!NULL_TEXT_MODES.includes(nullText as NullTextMode)) return usage(`--null-text must be fail, report or off, not "${nullText}"`);
  const notFound = text("not-found") ?? readNotFoundMode(io.cwd);
  if (notFound instanceof Error) return usage(notFound.message);
  if (!NOT_FOUND_MODES.includes(notFound as NotFoundMode)) return usage(`--not-found must be fail, report or off, not "${notFound}"`);
  const configuredScreens = readScreenBudgets(io.cwd);
  if (configuredScreens instanceof Error) return usage(configuredScreens.message);
  const screenBudgets = new Map(configuredScreens.map((budget) => [budget.page, budget]));
  const givenScreens = new Set<string>();
  for (const entry of (values["screen-budget"] as string[] | undefined) ?? []) {
    const budget = parseScreenBudget(entry);
    if (budget instanceof Error) return usage(budget.message);
    if (givenScreens.has(budget.page)) return usage(`--screen-budget gives two budgets for the page ${budget.page}`);
    givenScreens.add(budget.page);
    screenBudgets.set(budget.page, budget);
  }
  const unknownScreen = [...screenBudgets.keys()].find((entry) => !pages.includes(entry));
  if (unknownScreen !== undefined) return usage(`the first-screen budget of ${unknownScreen} names a page that is not in --pages`);
  const configuredSlow = readSlowPhone(io.cwd);
  if (configuredSlow instanceof Error) return usage(configuredSlow.message);
  const givenRounds = text("slow-phone");
  const slowPhone = givenRounds === undefined ? configuredSlow : givenRounds === "0" ? undefined : slowPhoneOptions({ ...configuredSlow, rounds: /^\d+$/.test(givenRounds) ? Number(givenRounds) : givenRounds }, "--slow-phone");
  if (slowPhone instanceof Error) return usage(slowPhone.message);
  const shots = text("shots");
  const result = await checkSite({
    out: out === undefined ? undefined : at(out),
    base,
    url,
    pages,
    widths,
    schemes: schemes as ("light" | "dark")[],
    probe,
    probes,
    shots: shots === undefined ? undefined : at(shots),
    browser: text("browser"),
    settleMs,
    timeoutMs,
    callMs,
    offline: values["offline"] === true,
    budgets,
    headers,
    bareErrors: bareErrors as BareErrorMode,
    wideFont: wideFont as WideFontMode,
    textLayout: textLayout as TextLayoutMode,
    mainText: mainText as MainTextMode,
    labels: labels as LabelMode,
    labelsAccept,
    contrast: contrast as ContrastMode,
    oneBar: oneBar as OneBarMode,
    nullText: nullText as NullTextMode,
    notFound: notFound as NotFoundMode,
    screenBudgets: [...screenBudgets.values()],
    slowPhone,
    noScript: noScript as NoScriptMode,
    noScriptChars: floor,
    noScriptProblems: io.noScriptProblems,
    log: (line) => io.stdout(`${line}\n`),
  });
  const failed = result.views.filter((view) => !view.ok).length;
  const overBudget = (result.budgets ?? []).filter((budget) => !budget.ok).length;
  const overScreen = (result.screens ?? []).filter((screen) => !screen.ok).length;
  const budgetText = (overBudget > 0 ? ` ${overBudget} size budget(s) failed.` : "") + (overScreen > 0 ? ` ${overScreen} first-screen budget(s) failed.` : "") + (result.notFound?.mode === "fail" && result.notFound.problems.length > 0 ? " The page 404.html failed." : "");
  io.stdout(`site-pages check: ${result.views.length - failed} of ${result.views.length} views passed (${result.browser}).${budgetText}\n`);
  const step = io.env["GITHUB_STEP_SUMMARY"];
  if (step) appendFileSync(step, summary(result));
  return result.ok ? 0 : 1;
}
