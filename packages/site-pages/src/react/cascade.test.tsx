// The probe of a class of faults: a global rule of a site that beats a rule of the kit. A site has element rules
// such as `a { color: inherit }` and content rules such as `.prose p { margin }`. The parts of the kit must keep
// their look under these rules. The test shows the parts in a headless Chromium, once with only react.css and once
// with the rules of a site after it, and compares the computed styles.
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { findBrowser, launch, type Browser } from "../check/browser.ts";
import { createContentRegistry, type ContentEntry } from "../mdx/content.ts";
import { Callout, PageFooter, SearchButton, SectionSidebar, Tab, TableOfContents, Tabs, ThemeToggle } from "./parts.tsx";
import { ContentRegistryProvider, SiteLinkProvider } from "./providers.tsx";

const KIT_CSS = readFileSync(new URL("../../styles/react.css", import.meta.url), "utf8");

/** The color tokens of the page. Each value is different, so a test sees which rule gave a color. */
const INK = "rgb(10, 20, 30)";
const INK_SECONDARY = "rgb(40, 50, 60)";
const ACCENT = "rgb(0, 0, 200)";
const ACCENT_STRONG = "rgb(0, 0, 120)";
/** The color of the body. A part with this color got `color: inherit` from a rule of the site. */
const INHERITED = "rgb(200, 0, 0)";

/** The base of each page: the tokens and the body. These rules are not the rules under test. */
const BASE_CSS =
  `:root{--color-ink:${INK};--color-ink-secondary:${INK_SECONDARY};--color-accent:${ACCENT};--color-accent-strong:${ACCENT_STRONG}}` +
  `html{font-size:16px}body{margin:0;color:${INHERITED};font:16px/1.5 sans-serif}`;

/**
 * The global rules of an ordinary site, with no cascade layer. Each one beat a rule of the kit when the kit was in the
 * cascade layer `site-pages`: an element rule, an element rule with a state, and a rule of a content class.
 */
const SITE_CSS =
  "a,a:link,a:visited,a:hover,button,button:hover{color:inherit}" +
  "a,a:hover{text-decoration:underline}" +
  ".prose p,.prose h2{margin:40px 0}";

function entry(key: string, title: string, order: number): ContentEntry<null> {
  return { key: `content/${key}`, frontmatter: { title, description: "", order }, load: () => Promise.resolve(null) };
}

const REGISTRY = createContentRegistry([entry("docs/index.mdx", "Overview", 1), entry("docs/guide/start.mdx", "Start", 2), entry("docs/guide/next.mdx", "Next", 3)], { sourceRoot: "content" });
const PAGE = REGISTRY.page("docs", "guide/start");
if (!PAGE) throw new Error("The page guide/start is missing.");

/**
 * The parts of the kit in a page. The path has a `/` at the end, as a static host can give it. A box of the same
 * height holds each sticky part, as a cell of the grid of a site does. Thus a sticky part does not move over the next part.
 */
const MARKUP = renderToStaticMarkup(
  <SiteLinkProvider path="/docs/guide/start/">
    <ContentRegistryProvider registry={REGISTRY}>
      <ThemeToggle />
      <SearchButton onOpen={() => undefined} />
      <div>
        <SectionSidebar label="Docs" items={REGISTRY.sidebar("docs")} />
      </div>
      <div>
        <TableOfContents
          entries={[
            { id: "a", depth: 2, text: "A" },
            { id: "b", depth: 3, text: "B" },
          ]}
        />
      </div>
      <main className="prose">
        <Callout title="Probe">
          <h2>First</h2>
          <p id="middle">Middle</p>
          <p>Last</p>
        </Callout>
        <Tabs label="Probe">
          <Tab label="One">
            <h2>First</h2>
            <p>Last</p>
          </Tab>
          <Tab label="Two">
            <p>Two</p>
          </Tab>
        </Tabs>
        <PageFooter page={PAGE} />
      </main>
    </ContentRegistryProvider>
  </SiteLinkProvider>,
);

/** This function gives a page with the parts. The stylesheet of the site comes after the kit, as in a site. */
const html = (kitCss: string, siteCss: string): string =>
  `<!doctype html><html><head><meta charset="utf-8"><style>${kitCss}</style><style>${BASE_CSS}${siteCss}</style></head><body>${MARKUP}</body></html>`;

/** The three forms of the table of contents, each with the same links. */
const FORMS = renderToStaticMarkup(
  <>
    {(["auto", "column", "box"] as const).map((form) => (
      <div key={form} id={form}>
        <TableOfContents
          form={form}
          entries={[
            { id: "a", depth: 2, text: "A" },
            { id: "b", depth: 2, text: "B" },
            { id: "c", depth: 2, text: "C" },
            { id: "d", depth: 2, text: "D" },
          ]}
        />
      </div>
    ))}
  </>,
);

/** The properties that the kit sets and that a global rule of a site can also set. */
const PROPERTIES = ["color", "background-color", "text-decoration-line", "font-weight", "margin-top", "margin-bottom"];

/** The margins that a callout and a tab panel remove from their content. */
const RESETS: readonly (readonly [string, string])[] = [
  [".sp-callout__content > :first-child", "margin-top"],
  [".sp-callout__content > :last-child", "margin-bottom"],
  [".sp-tabs__panel > :first-child", "margin-top"],
  [".sp-tabs__panel > :last-child", "margin-bottom"],
];

/** The links and the buttons of the parts. The test puts the pointer on each one. */
const TARGETS = [
  ".sp-sidebar__link:not([aria-current])",
  ".sp-sidebar__link[aria-current='page']",
  ".sp-toc__link",
  ".sp-page-footer__neighbor",
  ".sp-tabs__tab[aria-selected='false']",
  ".sp-theme-toggle",
  ".sp-search-button",
];

type Styles = Record<string, Record<string, string>>;

/** The styles of one page: each element at rest, each link and button under the pointer, and the margin of a paragraph of the content. */
interface Reading {
  readonly rest: Styles;
  readonly hover: Styles;
  readonly middle: string;
}

/** The script in the page that reads the computed styles of each element with a class of the kit, and of the resets. */
const READ_STYLES = `function (properties, resets) {
  const out = {};
  document.querySelectorAll('[class*="sp-"]').forEach((element, index) => {
    const style = getComputedStyle(element);
    out[index + " " + element.getAttribute("class")] = Object.fromEntries(properties.map((name) => [name, style.getPropertyValue(name)]));
  });
  for (const [selector, name] of resets) {
    document.querySelectorAll(selector).forEach((element, index) => {
      out[selector + " " + index] = { [name]: getComputedStyle(element).getPropertyValue(name) };
    });
  }
  return out;
}`;

/** The script in the page that gives the middle of an element, and tells if the element is at that point. */
const CENTER = `function (selector) {
  const element = document.querySelector(selector);
  if (!element) throw new Error("no element " + selector);
  const box = element.getBoundingClientRect();
  const x = box.left + box.width / 2;
  const y = box.top + box.height / 2;
  return { x, y, hit: element.contains(document.elementFromPoint(x, y)) };
}`;

/** The script in the page that waits two frames and reads the computed style of one element. */
const READ_ONE = `function (selector, properties) {
  return new Promise((go) => requestAnimationFrame(() => requestAnimationFrame(() => {
    const style = getComputedStyle(document.querySelector(selector));
    go(Object.fromEntries(properties.map((name) => [name, style.getPropertyValue(name)])));
  })));
}`;

const executable = findBrowser();
if (executable === undefined && process.env["CI"]) throw new Error("CI has no Chromium browser for the tests of the cascade of the React kit");

describe.skipIf(executable === undefined)("the parts of the React kit under the global rules of a site", () => {
  let browser: Browser;
  /** The styles with only the kit, at rest and under the pointer. */
  let reference: Reading;
  /** The styles with the rules of the site after the kit. */
  let probe: Reading;

  /** This function shows the page and waits for its load event. */
  async function show(page: string): Promise<void> {
    const loaded = browser.page.once("Page.loadEventFired", 30_000);
    await browser.page.send("Page.navigate", { url: `data:text/html;base64,${Buffer.from(page).toString("base64")}` });
    await loaded;
  }

  /** This function shows the page, and reads the styles at rest and with the pointer on each link and button. */
  async function read(page: string): Promise<Reading> {
    const tab = browser.page;
    await show(page);
    // The pointer goes to an empty corner, so no part is under it.
    await tab.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1270, y: 2990 });
    const rest = await tab.call<Styles>(READ_STYLES, PROPERTIES, RESETS);
    const middle = await tab.evaluate<string>(`getComputedStyle(document.getElementById("middle")).marginTop`);
    const hover: Styles = {};
    for (const selector of TARGETS) {
      const point = await tab.call<{ x: number; y: number; hit: boolean }>(CENTER, selector);
      if (!point.hit) throw new Error(`Another element covers ${selector}, so the pointer cannot go on it.`);
      await tab.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: point.x, y: point.y });
      hover[selector] = await tab.call<Record<string, string>>(READ_ONE, selector, PROPERTIES);
    }
    return { rest, hover, middle };
  }

  beforeAll(async () => {
    browser = await launch(executable as string);
    await Promise.all([browser.page.send("Page.enable"), browser.page.send("Runtime.enable")]);
    // A tall view: the page does not scroll, so a sticky part covers no other part.
    await browser.page.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 3000, deviceScaleFactor: 1, mobile: false });
    reference = await read(html(KIT_CSS, ""));
    probe = await read(html(KIT_CSS, SITE_CSS));
  }, 120_000);

  afterAll(async () => {
    await browser?.close();
  });

  it("applies the rules of the site to the content, so the probe is not empty", () => {
    expect(reference.middle).not.toBe("40px");
    expect(probe.middle).toBe("40px");
    expect(Object.keys(probe.rest).length).toBeGreaterThan(30);
    expect(Object.keys(probe.hover)).toEqual(TARGETS);
  });

  it("gives each element of the kit the same style with the rules of the site", () => {
    expect(probe.rest).toEqual(reference.rest);
  });

  it("gives each link and button of the kit the same style under the pointer with the rules of the site", () => {
    expect(probe.hover).toEqual(reference.hover);
  });

  it("keeps the colors and the link styles of the kit at rest", () => {
    const at = (prefix: string): Record<string, string> => {
      const key = Object.keys(probe.rest).find((name) => name.split(" ")[1] === prefix);
      if (!key) throw new Error(`no element ${prefix}`);
      return probe.rest[key] as Record<string, string>;
    };
    expect(at("sp-theme-toggle")).toMatchObject({ color: INK_SECONDARY });
    expect(at("sp-search-button")).toMatchObject({ color: INK_SECONDARY });
    expect(at("sp-tabs__tab")).toMatchObject({ color: INK, "font-weight": "600" });
    expect(at("sp-toc__link")).toMatchObject({ color: INK_SECONDARY, "text-decoration-line": "none" });
    expect(at("sp-page-footer__neighbor")).toMatchObject({ color: INK, "text-decoration-line": "none" });
    expect(at("sp-page-footer__title")).toMatchObject({ color: ACCENT });
    expect(at("sp-callout__label")).toMatchObject({ "margin-top": "0px", "margin-bottom": "4px" });
    expect(at("sp-page-footer__edit")).toMatchObject({ "margin-top": "0px", "margin-bottom": "24px" });
  });

  it("keeps the styles of the kit under the pointer, also for the page of a path with a / at the end", () => {
    expect(MARKUP).toMatch(/href="\/docs\/guide\/start" class="sp-sidebar__link" aria-current="page"/);
    expect(probe.hover[".sp-sidebar__link[aria-current='page']"]).toMatchObject({ color: INK, "font-weight": "700", "text-decoration-line": "none" });
    expect(probe.hover[".sp-sidebar__link:not([aria-current])"]).toMatchObject({ color: INK, "text-decoration-line": "none" });
    expect(probe.hover[".sp-toc__link"]).toMatchObject({ color: ACCENT_STRONG, "text-decoration-line": "underline" });
    expect(probe.hover[".sp-tabs__tab[aria-selected='false']"]).toMatchObject({ color: INK });
    expect(probe.hover[".sp-theme-toggle"]).toMatchObject({ color: INK });
    expect(probe.hover[".sp-search-button"]).toMatchObject({ color: INK });
  });

  it("removes the outer margins of the content of a callout and a tab panel in prose", () => {
    for (const [selector, name] of RESETS) expect(probe.rest[`${selector} 0`], selector).toEqual({ [name]: "0px" });
  });

  it("shows each form of the table of contents at each width, and the form auto by the width", async () => {
    const page = `<!doctype html><style>${KIT_CSS}</style><style>${BASE_CSS}${SITE_CSS}</style>${FORMS}`;
    const forms = async (width: number): Promise<Record<string, string>> => {
      await browser.page.send("Emulation.setDeviceMetricsOverride", { width, height: 3000, deviceScaleFactor: 1, mobile: false });
      await show(page);
      return browser.page.evaluate<Record<string, string>>(
        `Object.fromEntries(["auto", "column", "box"].map((id) => {
          const toc = getComputedStyle(document.querySelector("#" + id + " .sp-toc"));
          const lefts = [...document.querySelectorAll("#" + id + " .sp-toc__link")].map((link) => Math.round(link.getBoundingClientRect().left));
          return [id, toc.position + " " + new Set(lefts).size];
        }))`,
      );
    };
    // The text of each form: its position, and the count of its columns of links.
    expect(await forms(1280)).toEqual({ auto: "sticky 1", column: "sticky 1", box: "static 2" });
    expect(await forms(360)).toEqual({ auto: "static 1", column: "sticky 1", box: "static 1" });
    await browser.page.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 3000, deviceScaleFactor: 1, mobile: false });
  });

  it("finds the old fault: in a cascade layer, the kit loses to the rules of the site", async () => {
    const layered = await read(html(`@layer site-pages {${KIT_CSS}}`, SITE_CSS));
    expect(layered.rest).not.toEqual(reference.rest);
    expect(layered.hover[".sp-sidebar__link:not([aria-current])"]).toMatchObject({ color: INHERITED, "text-decoration-line": "underline" });
    expect(layered.rest[".sp-callout__content > :first-child 0"]).toEqual({ "margin-top": "40px" });
  }, 60_000);
});
