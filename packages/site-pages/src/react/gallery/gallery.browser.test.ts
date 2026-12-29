// Each part of the kit in a real browser: the pages of the gallery at the width of a phone and of a desktop, in the light and
// the dark theme. Set GALLERY_SHOTS to a folder to get a picture of each page.
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Browser, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { findBrowser } from "../../check/browser.ts";
import { checkSite } from "../../check/check.ts";
import { serve } from "../../check/serve.ts";
import { buildGallery } from "./build-gallery.ts";
import { GALLERY_PATHS } from "./gallery.tsx";

const executable = findBrowser();
if (executable === undefined && process.env["CI"]) throw new Error("CI has no Chromium browser for the tests of the gallery");
const SHOTS = process.env["GALLERY_SHOTS"];

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 900 };

/** The height of a screen that shows a full page. The browser counts only the shifts that the screen shows. */
const TALL = 6000;

/** A fault: the box of a table gets a margin when the page finds that the box scrolls, so the table moves after the load. */
const LATE_MARGIN = `.sp-table[role="region"] { margin-top: 3rem !important; }`;

/** The script that adds the layout shifts from the start of the page. */
const WATCH_SHIFTS = `globalThis.shifts = 0; new PerformanceObserver((list) => { for (const entry of list.getEntries()) globalThis.shifts += entry.value; }).observe({ type: "layout-shift", buffered: true });`;

/**
 * The links and the buttons of the kit that show and are smaller than 44 pixels in one of the two directions. The link of a
 * card is not in the list, because its target is the card.
 */
const SMALL_TARGETS = `[...document.querySelectorAll('[class*="sp-"]:is(a, button)')]
  .filter((element) => element.checkVisibility() && !element.classList.contains("sp-shell__skip") && !element.classList.contains("sp-cards__link"))
  .map((element) => ({ name: element.className, box: element.getBoundingClientRect() }))
  .filter(({ box }) => box.height < 43.9 || box.width < 43.9)
  .map(({ name, box }) => name + " " + Math.round(box.width) + "x" + Math.round(box.height))`;

/** The boxes that can scroll sideways, each with its name and its place in the order of the tab key. */
const BOXES = `[...document.querySelectorAll(".sp-table, .sp-code__pre")].filter((box) => box.checkVisibility())
  .map((box) => ({ scrolls: box.scrollWidth > box.clientWidth + 1, name: box.getAttribute("aria-label"), tab: box.tabIndex }))`;

/** The shape of the table of contents: a box has a border at its top, and a column stays on the screen in a scroll. */
const TOC_SHAPE = `(() => {
  const toc = document.querySelector(".sp-toc");
  const style = getComputedStyle(toc);
  const starts = new Set([...toc.querySelectorAll("li")].map((item) => Math.round(item.getBoundingClientRect().left)));
  return {
    border: Number.parseFloat(style.borderTopWidth) > 0,
    sticky: style.position === "sticky",
    columns: starts.size,
    inside: toc.scrollWidth <= toc.clientWidth && toc.getBoundingClientRect().right <= document.documentElement.clientWidth,
  };
})()`;

const TOC_BOX = { border: true, sticky: false, inside: true };

/** Two faults: the box loses its second column of links, and it gets the form of the column. */
const ONE_COLUMN = `.sp-toc .sp-toc__list { columns: auto !important; }`;
const NO_BOX = `.sp-toc { position: sticky !important; border-top: 0 !important; }`;

// Some cases open six pages
describe.skipIf(executable === undefined)("the gallery of the kit", { timeout: 60_000 }, () => {
  let browser: Browser;
  let server: Awaited<ReturnType<typeof serve>>;
  let folder = "";

  beforeAll(async () => {
    folder = mkdtempSync(join(tmpdir(), "gallery-"));
    await buildGallery(folder);
    server = await serve(folder, "/");
    browser = await chromium.launch({ executablePath: executable ?? "" });
  }, 60_000);

  afterAll(async () => {
    await browser?.close();
    await server?.close();
    rmSync(folder, { recursive: true, force: true });
  });

  /**
   * This function opens a page, waits until the app runs and uses the page. It fails the test on an error of the page. The
   * rules of `fault` go at the end of the styles.
   */
  async function open(path: string, options: Parameters<Browser["newContext"]>[0], use: (page: Page) => Promise<void>, fault = ""): Promise<void> {
    const context = await browser.newContext(options);
    try {
      const page = await context.newPage();
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("console", (message) => {
        if (message.type() === "error") errors.push(message.text());
      });
      await page.addInitScript(WATCH_SHIFTS);
      if (fault !== "") {
        await page.route("**/*.css", async (route) => {
          const response = await route.fetch();
          await route.fulfill({ response, body: `${await response.text()}\n${fault}` });
        });
      }
      await page.goto(new URL(path, server.url).href, { waitUntil: "networkidle" });
      await use(page);
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  }

  it.runIf(SHOTS !== undefined)("draws each page", async () => {
    const shots = SHOTS ?? "";
    mkdirSync(shots, { recursive: true });
    for (const viewport of [PHONE, DESKTOP]) {
      for (const colorScheme of ["light", "dark"] as const) {
        for (const path of GALLERY_PATHS) {
          const phone = viewport === PHONE;
          await open(path, { viewport, colorScheme, hasTouch: phone, isMobile: phone }, async (page) => {
            const name = `${path === "/" ? "home" : (path.split("/").at(-1) ?? "")}-${String(viewport.width)}-${colorScheme}`;
            await page.screenshot({ path: join(shots, `${name}.png`), fullPage: true });
            if (!phone || path === "/") return;
            await page.getByRole("button", { name: "Menu" }).click();
            await page.screenshot({ path: join(shots, `${name}-menu.png`) });
          });
        }
      }
    }
  });

  it("passes each probe of the site check on a phone and a desktop, in the light and the dark theme", async () => {
    const { views } = await checkSite({
      out: folder,
      base: "/",
      pages: [...GALLERY_PATHS],
      widths: [PHONE.width, DESKTOP.width],
      schemes: ["light", "dark"],
      settleMs: 100,
      timeoutMs: 30_000,
      bareErrors: "fail",
      wideFont: "fail",
      textLayout: "fail",
      mainText: "fail",
      labels: "fail",
      contrast: "fail",
      oneBar: "fail",
    });
    expect(views).toHaveLength(GALLERY_PATHS.length * 4);
    expect(views.flatMap((view) => view.problems.map((problem) => `${view.page} ${String(view.width)} ${view.scheme}: ${problem}`))).toEqual([]);
  });

  it.each([
    ["a phone", { viewport: { width: PHONE.width, height: TALL }, hasTouch: true, isMobile: true }],
    ["a desktop", { viewport: { width: DESKTOP.width, height: TALL } }],
  ] as const)("does not move at the load on %s", async (_name, options) => {
    for (const path of GALLERY_PATHS) {
      await open(path, options, async (page) => {
        expect(await page.evaluate("globalThis.shifts"), path).toBe(0);
      });
    }
  });

  it("sees a table that moves after the load, also below the first screen", async () => {
    const moves = async (page: Page): Promise<void> => {
      expect(await page.evaluate("globalThis.shifts")).toBeGreaterThan(0);
    };
    await open("/docs/guide/wide", { viewport: { width: PHONE.width, height: TALL }, hasTouch: true, isMobile: true }, moves, LATE_MARGIN);
  });

  it("gives each target 44 pixels on a touch screen, also with the menu and the sidebar open", async () => {
    for (const viewport of [PHONE, DESKTOP]) {
      for (const path of GALLERY_PATHS) {
        await open(path, { viewport, hasTouch: true, isMobile: true }, async (page) => {
          await page.evaluate(`document.querySelectorAll('[aria-expanded="false"]').forEach((button) => button.click())`);
          expect(await page.evaluate(SMALL_TARGETS), `${path} ${String(viewport.width)}`).toEqual([]);
        });
      }
    }
  });

  it("opens the menu of the head, and closes it on Escape and on a tap outside", async () => {
    await open("/", { viewport: PHONE, hasTouch: true }, async (page) => {
      const menu = page.getByRole("button", { name: "Menu" });
      const docs = page.getByRole("link", { name: "Docs", exact: true });
      const top = (): Promise<unknown> => page.evaluate(`document.querySelector("main").getBoundingClientRect().top`);
      const before = await top();
      expect(await docs.isVisible()).toBe(false);
      await menu.click();
      expect(await docs.isVisible()).toBe(true);
      expect(await page.getByRole("button", { name: /^Theme/ }).isVisible()).toBe(true);
      // The menu is over the page, so the page does not move
      expect(await top()).toBe(before);
      await page.keyboard.press("Tab");
      await page.keyboard.press("Escape");
      expect(await docs.isVisible()).toBe(false);
      expect(await page.evaluate("document.activeElement.textContent")).toBe("Menu");
      await menu.click();
      await page.mouse.click(200, 800);
      expect(await docs.isVisible()).toBe(false);
      // A site with a router can stay on the page when the reader taps its own link
      await page.evaluate("document.addEventListener('click', (event) => event.preventDefault(), { capture: true })");
      await menu.click();
      await docs.click();
      expect(await docs.isVisible()).toBe(false);
    });
  });

  it("goes to the content with the first key press", async () => {
    await open("/", { viewport: DESKTOP }, async (page) => {
      await page.keyboard.press("Tab");
      expect(await page.evaluate("document.activeElement.textContent")).toBe("Go to the content");
      expect(await page.evaluate("document.activeElement.getBoundingClientRect().top")).toBeGreaterThanOrEqual(0);
      await page.keyboard.press("Enter");
      expect(await page.evaluate("document.activeElement.id")).toBe("main");
    });
  });

  it("shows the form box of the table of contents as a box at each width, with two columns of links on a desktop", async () => {
    const shape = async (path: string, viewport: typeof PHONE, fault = ""): Promise<unknown> => {
      let found: unknown;
      await open(path, { viewport }, async (page) => void (found = await page.evaluate(TOC_SHAPE)), fault);
      return found;
    };
    const [box, auto] = ["/docs/guide/wide", "/docs/guide/start"];
    expect(await shape(box, PHONE)).toEqual({ ...TOC_BOX, columns: 1 });
    expect(await shape(box, DESKTOP)).toEqual({ ...TOC_BOX, columns: 2 });
    // The form auto is a box on a phone, and a column next to the text on a desktop
    expect(await shape(auto, PHONE)).toEqual({ ...TOC_BOX, columns: 1 });
    expect(await shape(auto, DESKTOP)).toEqual({ border: false, sticky: true, columns: 1, inside: true });
    // The same reads see the two faults
    expect(await shape(box, DESKTOP, ONE_COLUMN)).toEqual({ ...TOC_BOX, columns: 1 });
    expect(await shape(box, DESKTOP, NO_BOX)).toEqual({ ...TOC_BOX, border: false, sticky: true, columns: 2 });
  });

  it("copies the code, and says so with no change of the size", async () => {
    await open("/docs/guide/start", { viewport: PHONE, permissions: ["clipboard-read", "clipboard-write"] }, async (page) => {
      const button = page.getByRole("button", { name: "Copy the code" }).first();
      await button.scrollIntoViewIfNeeded();
      const before = await button.boundingBox();
      await button.click();
      await page.getByText("The code is on the clipboard.").waitFor({ state: "attached" });
      expect(await page.evaluate("navigator.clipboard.readText()")).toBe("pnpm add @mark1russell7/site-pages");
      expect(await button.boundingBox()).toEqual(before);
      // The button does not cover the code
      const code = await page.locator(".sp-code__pre").first().boundingBox();
      expect((code?.x ?? 0) + (code?.width ?? 0)).toBeLessThanOrEqual(before?.x ?? 0);
    });
  });

  it("gives a box that scrolls a name and a tab stop, and gives them to no other box", async () => {
    await open("/docs/guide/start", { viewport: PHONE }, async (page) => {
      const boxes = await page.evaluate(BOXES);
      expect(boxes).toContainEqual({ scrolls: true, name: "Options", tab: 0 });
      expect(boxes).toContainEqual({ scrolls: true, name: "vite.config.ts", tab: 0 });
    });
    await open("/docs/guide/wide", { viewport: { width: 1600, height: 900 } }, async (page) => {
      const boxes = await page.evaluate<{ scrolls: boolean; name: string | null; tab: number }[]>(BOXES);
      expect(boxes.map((box) => box.scrolls)).toEqual([false, true, false]);
      for (const box of boxes) expect([box.name !== null, box.tab === 0], JSON.stringify(box)).toEqual([box.scrolls, box.scrolls]);
    });
  });

  it("gives a code block a name and a tab stop when its code gets longer", async () => {
    await open("/docs/guide/start", { viewport: DESKTOP }, async (page) => {
      const pre = page.locator(".sp-code__pre").first();
      expect(await pre.getAttribute("tabindex")).toBe(null);
      await page.evaluate("document.querySelector('.sp-code__pre code').textContent = 'x'.repeat(400)");
      await page.locator('.sp-code__pre[tabindex="0"]', { hasText: "xxxx" }).waitFor({ timeout: 5000 });
    });
  });

  it("makes the full card the target of its link, and keeps the links in the card", async () => {
    await open("/", { viewport: DESKTOP }, async (page) => {
      const linkAt = (selector: string): Promise<unknown> =>
        page.evaluate(`(() => {
          const element = document.querySelector(${JSON.stringify(selector)});
          element.scrollIntoView({ block: "center", behavior: "instant" });
          // A link on two lines has one box for each line
          const box = element.getClientRects()[0];
          return document.elementFromPoint(box.right - 6, box.bottom - 6)?.closest("a")?.getAttribute("href") ?? null;
        })()`);
      expect(await linkAt(".sp-cards__card")).toBe("/docs/guide/start");
      expect(await linkAt(".sp-cards__content a")).toBe("/docs/reference/errors");
    });
  });
});
