import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { applyBar, BAR_CSS, barHtml, barPages, currentLink, htmlFiles, injectBar, pagePath, parsePages, runBarCli, skipLinksEnd, takeTools, type BarOptions, type BarPage } from "./bar.ts";

const options: BarOptions = {
  repository: "owner/packing",
  base: "/packing/",
  pages: [
    { label: "Demo", path: "demo/" },
    { label: "Docs", path: "docs/" },
  ],
  sitePages: true,
  npm: "@owner/packing",
  portfolio: "https://owner.github.io/",
};

const folders: string[] = [];
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});
const site = (files: Record<string, string>) => {
  const root = mkdtempSync(join(tmpdir(), "site-bar-"));
  folders.push(root);
  for (const [file, html] of Object.entries(files)) {
    mkdirSync(join(root, file, ".."), { recursive: true });
    writeFileSync(join(root, file), html);
  }
  return root;
};
const io = () => {
  const out: string[] = [];
  const err: string[] = [];
  return { out, err, io: { cwd: ".", env: {}, stdout: (text: string) => out.push(text), stderr: (text: string) => err.push(text) } };
};

describe("the links of the bar", () => {
  it("gives the home, the pages, Releases and Status, one time each", () => {
    expect(barPages(options).map((entry) => entry.label)).toEqual(["Home", "Demo", "Docs", "Releases", "Status"]);
    expect(barPages({ ...options, sitePages: false, pages: [{ label: "Again", path: "" }, { label: "Docs", path: "docs/" }, { label: "Docs 2", path: "docs/" }] }).map((entry) => entry.label)).toEqual(["Home", "Docs"]);
  });

  it("marks the link with the longest path that starts the page path, and the home only on the home page", () => {
    const pages = barPages(options);
    expect(currentLink(pages, "")?.label).toBe("Home");
    expect(currentLink(pages, "docs/guide/start.html")?.label).toBe("Docs");
    expect(currentLink(pages, "releases/")?.label).toBe("Releases");
    expect(currentLink(pages, "other/")).toBeUndefined();
    expect(currentLink([{ label: "A", path: "docs/" }, { label: "B", path: "docs/api/" }], "docs/api/x.html")?.label).toBe("B");
  });

  it("gives the path of a file from the site home", () => {
    expect(pagePath("index.html")).toBe("");
    expect(pagePath(join("docs", "index.html"))).toBe("docs/");
    expect(pagePath(join("docs", "page.html"))).toBe("docs/page.html");
  });
});

describe("barHtml", () => {
  it("has the portfolio, the site, the pages, GitHub and npm, and marks the current page", () => {
    const html = barHtml(options, "docs/");
    expect(html).toContain('data-site-bar aria-label="Site"');
    expect(html).toContain('<a class="spb-owner" href="https://owner.github.io/">owner</a>');
    expect(html).toContain('<a class="spb-site" href="/packing/">packing</a>');
    expect(html).toContain('<a href="/packing/docs/" target="_self" aria-current="page">Docs</a>');
    expect(html).toContain('<a href="/packing/" target="_self">Home</a>');
    expect(html).toContain('href="https://github.com/owner/packing">GitHub</a>');
    expect(html).toContain('href="https://www.npmjs.com/package/@owner/packing">npm</a>');
    expect(html.match(/aria-current/g)).toHaveLength(1);
  });

  it("has no portfolio link and no npm link without them, and escapes the names", () => {
    const html = barHtml({ ...options, portfolio: undefined, npm: undefined, siteName: "<b>Pack</b>" }, "");
    expect(html).not.toContain("spb-owner");
    expect(html).not.toContain("npmjs");
    expect(html).toContain("&lt;b&gt;Pack&lt;/b&gt;");
    expect(barHtml({ ...options, portfolio: "javascript:alert(1)" }, "")).not.toContain("javascript:");
  });
});

type Weight = [ids: number, classes: number, types: number];

/** This function adds two weights of CSS selectors. */
const addWeight = (a: Weight, b: Weight): Weight => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

/** This function compares two weights. A negative result means that `a` weighs less than `b`. */
const compareWeight = (a: Weight, b: Weight): number => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

/**
 * This function gives the weight (the specificity) of one CSS selector of the bar. `:where()` adds no weight, and
 * `:not()` adds the weight of its argument. It knows the selector forms of the bar, not all of CSS.
 */
function weight(selector: string): Weight {
  const group = String.raw`\(((?:[^()]|\([^()]*\))*)\)`;
  let total: Weight = [0, 0, 0];
  let rest = selector.replace(new RegExp(`:where${group}`, "g"), "");
  rest = rest.replace(new RegExp(`:not${group}`, "g"), (_, inner: string) => {
    total = addWeight(total, weight(inner));
    return "";
  });
  const take = (re: RegExp): number => {
    const count = (rest.match(re) ?? []).length;
    rest = rest.replace(re, " ");
    return count;
  };
  const attributes = take(/\[[^\]]*\]/g);
  const ids = take(/#[\w-]+/g);
  const classes = take(/\.[\w-]+/g);
  const elements = take(/::[\w-]+/g);
  const pseudoClasses = take(/:[\w-]+/g);
  const types = take(/[a-zA-Z][\w-]*/g);
  return addWeight(total, [ids, classes + attributes + pseudoClasses, types + elements]);
}

describe("the CSS of the bar", () => {
  const rules = [...BAR_CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selectors = "", body = ""]) => ({ selectors: selectors.trim().split(","), body }));
  const reset = rules.findIndex((rule) => rule.body.includes("box-sizing:border-box"));

  it("gives the weight of each selector form of the bar", () => {
    expect(weight(".spb *")).toEqual([0, 1, 0]);
    expect(weight(".spb *:not(.spb-tools *)")).toEqual([0, 2, 0]);
    expect(weight(".spb :where(*:not(.spb-tools *))")).toEqual([0, 1, 0]);
    expect(weight(".spb-links a")).toEqual([0, 1, 1]);
    expect(weight('.spb-links a[aria-current="page"]')).toEqual([0, 2, 1]);
    expect(weight('#x :root[data-theme="dark"] .spb')).toEqual([1, 3, 0]);
    expect(weight(".spb a:focus-visible")).toEqual([0, 2, 1]);
  });

  it("has a reset with the weight of one class", () => {
    expect(reset).toBeGreaterThan(-1);
    expect(rules[reset]?.selectors.map(weight)).toEqual([[0, 1, 0]]);
  });

  it("takes the background and the rule of the site in each theme, and keeps its own colors with no such value", () => {
    for (const name of ["bg", "rule"]) {
      const values = [...BAR_CSS.matchAll(new RegExp(`--spb-${name}:([^;]+);`, "g"))].map((match) => match[1] ?? "");
      expect(values).toHaveLength(4);
      for (const value of values) expect(value).toMatch(new RegExp(`^var\\(--site-bar-${name},#[0-9a-f]{6}\\)$`));
    }
  });

  it("lets each later rule win over the reset, so a link keeps its padding", () => {
    const floor = weight(rules[reset]?.selectors[0] ?? "");
    const lighter = rules.slice(reset + 1).flatMap((rule) => rule.selectors.filter((selector) => compareWeight(weight(selector), floor) < 0));
    expect(lighter).toEqual([]);
    expect(rules.slice(reset + 1).some((rule) => rule.selectors.includes(".spb-links a") && rule.body.includes("padding:4px 8px"))).toBe(true);
  });
});

describe("injectBar", () => {
  const page = '<!doctype html><html><head><title>t</title></head><body class="x"><div id="root"></div></body></html>';

  it("puts the bar first in the body and its CSS last in the head", () => {
    const html = injectBar(page, barHtml(options, ""));
    expect(html.indexOf('<style id="site-bar-css">')).toBeLessThan(html.indexOf("</head>"));
    expect(html).toMatch(/<body class="x">\n<nav class="spb" data-site-bar/);
    expect(html.indexOf("data-site-bar")).toBeLessThan(html.indexOf('<div id="root">'));
  });

  it("gives the same page when it starts two times", () => {
    const once = injectBar(page, barHtml(options, ""));
    expect(injectBar(once, barHtml(options, ""))).toBe(once);
  });

  it("takes the place of the header of a page of site-pages", () => {
    const releases = '<html><head></head><body>\n<a class="sp-skip" href="#main">Skip</a>\n<header class="sp-header"><nav aria-label="Site"><a class="sp-home" href="/packing/">packing</a></nav></header>\n<main id="main"></main></body></html>';
    const html = injectBar(releases, barHtml(options, "releases/"));
    expect(html).not.toContain("sp-header");
    expect(html).toContain('<body>\n<a class="sp-skip" href="#main">Skip</a>\n<nav class="spb"');
  });

  it("goes into the place that the site gives it, below a fixed header, and stays there when it starts two times", () => {
    const own = '<html><head></head><body><a href="#main">Skip</a><header class="fixed"></header><div class="frame"><div data-site-bar-place></div><main id="main"></main></div></body></html>';
    const once = injectBar(own, barHtml(options, ""));
    expect(once).toContain('<header class="fixed"></header><div class="frame"><div data-site-bar-place>\n<nav class="spb"');
    expect(once).toContain('<!--/site-bar--></div><main id="main">');
    expect(once.match(/<nav class="spb"/g)).toHaveLength(1);
    expect(injectBar(once, barHtml(options, ""))).toBe(once);
    // An attribute with only a similar name is no place
    expect(injectBar(own.replace("data-site-bar-place", "data-site-bar-placed"), barHtml(options, ""))).toContain('<a href="#main">Skip</a>\n<nav class="spb"');
  });

  it("changes no page with no body", () => {
    expect(injectBar("<svg></svg>", barHtml(options, ""))).toBe("<svg></svg>");
  });

  it("has an empty slot for the controls of the site, and ends with its marker", () => {
    const html = injectBar(page, barHtml(options, ""));
    expect(html).toContain('</ul><div class="spb-tools" data-site-bar-tools></div></div><span id="spb-end" tabindex="-1"></span></nav><!--/site-bar-->');
  });

  it("moves each control of the site into the slot, in order, and keeps them when it starts two times", () => {
    const theme = '<button id="theme" class="theme" type="button" data-site-bar-tool aria-label="Change the theme"><span aria-hidden="true">◐</span></button>';
    const lang = '<a href="./fr/" data-site-bar-tool="">FR $& $1</a>';
    const own = `<html><head></head><body>\n<header class="top">${theme}</header>\n<main>${lang}<p>x</p></main></body></html>`;
    const once = injectBar(own, barHtml(options, ""));
    expect(once).toContain(`<div class="spb-tools" data-site-bar-tools>${theme}${lang}</div></div><span id="spb-end" tabindex="-1"></span></nav><!--/site-bar-->`);
    expect(once).toContain('<header class="top"></header>\n<main><p>x</p></main>');
    expect(once.match(/data-site-bar-tool\b(?!s)/g)).toHaveLength(2);
    expect(injectBar(once, barHtml(options, ""))).toBe(once);
    expect(injectBar(once, barHtml(options, "releases/"))).toContain(`${theme}${lang}</div>`);
  });
});

describe("the skip link of a page with the bar", () => {
  const body = (content: string): string => `<html><head></head><body class="x">${content}</body></html>`;
  /** This function gives the start tag of each link of the page, in the order of the keyboard. */
  const stops = (html: string): string[] => html.match(/<a\b[^>]*>/g) ?? [];

  it("stays the first stop of a page that starts with it, and the bar comes after it", () => {
    const skip = '<a class="skip" href="#main">Skip to the content</a>';
    const html = injectBar(body(`\n<!-- The start --><script>go("<a href='#x'>");</script>\n${skip}\n<header>x</header><main id="main"></main>`), barHtml(options, ""));
    expect(html).toContain(`${skip}\n<nav class="spb" data-site-bar`);
    expect(stops(html.slice(html.indexOf("</script>")))[0]).toBe('<a class="skip" href="#main">');
    expect(html).not.toContain('class="spb-skip"');
    expect(injectBar(html, barHtml(options, ""))).toBe(html);
  });

  it("is a part of the bar on a page with no skip link, and goes to the main part or to the end of the bar", () => {
    const named = injectBar(body('<header><a href="#use">Use</a></header><main class="m" id="content"></main>'), barHtml(options, ""));
    expect(stops(named)[0]).toBe('<a class="spb-skip" href="#content">');
    expect(named).not.toContain('id="spb-end"');
    for (const content of ['<div id="root"></div>', "<main><h1>x</h1></main>"]) {
      const html = injectBar(body(content), barHtml(options, "docs/"));
      expect(stops(html)[0]).toBe('<a class="spb-skip" href="#spb-end">');
      expect(html).toContain(`<span id="spb-end" tabindex="-1"></span></nav><!--/site-bar-->${content}`);
      expect(injectBar(html, barHtml(options, "docs/"))).toBe(html);
    }
  });

  it("comes before the fixed header on a page with a place, where the bar comes after it", () => {
    const header = '<header><a href="#use">Use</a></header><div data-site-bar-place></div>';
    for (const [main, id] of [['<main id="content"></main>', "content"], ["<main></main>", "spb-end"]]) {
      const html = injectBar(body(`${header}${main}`), barHtml(options, ""));
      expect(stops(html).slice(0, 2)).toEqual([`<a class="spb-first" href="#${id}">`, '<a href="#use">']);
      expect(html).not.toContain('class="spb-skip"');
      expect(html.match(/id="spb-end"/g) ?? []).toHaveLength(id === "spb-end" ? 1 : 0);
      expect(injectBar(html, barHtml(options, ""))).toBe(html);
      // The page can lose its place later. The link then goes back into the bar
      expect(stops(injectBar(html.replace(" data-site-bar-place", ""), barHtml(options, "")))[0]).toBe(`<a class="spb-skip" href="#${id}">`);
    }
  });

  it("is a link to a part of the page, with nothing before it that a reader sees", () => {
    const end = (html: string): string | undefined => {
      const at = skipLinksEnd(html);
      return at === undefined ? undefined : html.slice(0, at);
    };
    expect(end("\n<a href=#main>Skip</a><p>x</p>")).toBe("\n<a href=#main>Skip</a>");
    expect(end("<a class='s' href='#a'>A</a> <a href=\"#b\">B</a>\n<a href=\"/c\">C</a>")).toBe("<a class='s' href='#a'>A</a> <a href=\"#b\">B</a>");
    for (const html of ["", '<a href="#">Top</a>', '<a href="./docs/">Docs</a>', '<p>x</p><a href="#main">Skip</a>', '<a data-href="#x" href="/">Home</a>', '<!-- <a href="#main">Skip</a> -->']) expect(end(html), html).toBeUndefined();
  });
});

describe("takeTools", () => {
  it("leaves an element that holds an element with the same tag, and an element with only a similar attribute", () => {
    const nested = '<div data-site-bar-tool><div>a</div></div>';
    const similar = '<div data-site-bar-tools></div><span data-site-bar-toolbox>b</span>';
    expect(takeTools(`${nested}${similar}`)).toEqual({ html: `${nested}${similar}`, tools: [] });
  });

  it("takes an element with the attribute in any place of its start tag, also with a value", () => {
    expect(takeTools('<p>a</p><select name="t" data-site-bar-tool="theme"><option>x</option></select>')).toEqual({
      html: "<p>a</p>",
      tools: ['<select name="t" data-site-bar-tool="theme"><option>x</option></select>'],
    });
  });
});

describe("applyBar", () => {
  it("writes the bar into each HTML page of the folder, with the current page of each", () => {
    const root = site({ "index.html": "<html><head></head><body></body></html>", "docs/index.html": "<html><head></head><body></body></html>", "data/x.json": "{}" });
    expect(htmlFiles(root)).toEqual(["docs/index.html", "index.html"].map((file) => join(...file.split("/"))));
    expect(applyBar(root, options)).toBe(2);
    expect(readFileSync(join(root, "docs", "index.html"), "utf8")).toContain('aria-current="page">Docs</a>');
    expect(readFileSync(join(root, "index.html"), "utf8")).toContain('aria-current="page">Home</a>');
    expect(readFileSync(join(root, "data", "x.json"), "utf8")).toBe("{}");
  });
});

describe("the other sites of the host", () => {
  const home = '<html><head><meta name="site-check-other-paths" content="^/[^/]+/$"></head><body></body></html>';
  const empty = "<html><head></head><body></body></html>";

  it("have a list of their own in the bar of the site of the owner, and are not pages of it", () => {
    const root = site({ "index.html": home, "about/index.html": empty });
    const run = io();
    expect(runBarCli(["--out", root, "--repo", "owner/owner.github.io", "--pages", "About=about/,Packing=packing/,Routes=routes/docs/", "--site-pages"], run.io)).toBe(0);
    const html = readFileSync(join(root, "index.html"), "utf8");
    const [pages = "", sites = ""] = html.split('<div class="spb-sites">');
    expect(pages).toContain('<a href="/about/" target="_self">About</a>');
    expect(pages).not.toContain("Packing");
    expect(sites).toMatch(/^<span>Other sites<\/span><ul class="spb-links" aria-label="Other sites"><li><a class="spb-out" href="\/packing\/">Packing<\/a><\/li><li><a class="spb-out" href="\/routes\/docs\/">Routes<\/a><\/li><\/ul><\/div>/);
    expect(run.out.join("")).toContain("with Home, About, Releases, Status. Other sites: Packing, Routes.");
    // A second start reads the same pages, and gives the same bar
    expect(applyBar(root, { repository: "owner/owner.github.io", base: "/", pages: parsePages("About=about/,Packing=packing/,Routes=routes/docs/") as BarPage[], sitePages: true })).toBe(2);
    expect(readFileSync(join(root, "index.html"), "utf8")).toBe(html);
  });

  it("are pages of a site whose home page names no other site", () => {
    const root = site({ "index.html": empty });
    applyBar(root, { ...options, base: "/" });
    expect(readFileSync(join(root, "index.html"), "utf8")).not.toContain("Other sites");
  });

  it("stop the command when their pattern is wrong", () => {
    const run = io();
    expect(runBarCli(["--out", site({ "index.html": home.replace("^/[^/]+/$", "(") }), "--repo", "o/r"], run.io)).toBe(1);
    expect(run.err.join("")).toContain("site-pages bar: the meta tag site-check-other-paths");
  });
});

describe("runBarCli", () => {
  it("writes the bar with the default base and portfolio", () => {
    const root = site({ "index.html": "<html><head></head><body></body></html>" });
    const run = io();
    expect(runBarCli(["--out", root, "--repo", "Owner/packing", "--pages", "Demo=demo/", "--site-pages", "--npm", "@owner/packing"], run.io)).toBe(0);
    const html = readFileSync(join(root, "index.html"), "utf8");
    expect(html).toContain('href="https://owner.github.io/">Owner</a>');
    expect(html).toContain('href="/packing/demo/"');
    expect(run.out.join("")).toContain("the bar is in 1 pages, with Home, Demo, Releases, Status.");
  });

  it("gives the site of the owner the base / and no portfolio link", () => {
    const root = site({ "index.html": "<html><head></head><body></body></html>" });
    expect(runBarCli(["--out", root, "--repo", "owner/owner.github.io"], io().io)).toBe(0);
    const html = readFileSync(join(root, "index.html"), "utf8");
    expect(html).toContain('<a class="spb-site" href="/">owner.github.io</a>');
    // The style of the bar has a rule for the class, so the test examines the link only
    expect(html).not.toContain('class="spb-owner"');
  });

  it("refuses a wrong command line with exit code 2, and a folder with no page with exit code 1", () => {
    for (const argv of [[], ["--out", "x"], ["--out", "x", "--repo", "o/r", "--pages", "Docs"], ["--out", "x", "--repo", "o/r", "--pages", "Docs=C:/x"], ["--bad"]]) {
      const run = io();
      expect(runBarCli(argv, run.io), argv.join(" ")).toBe(2);
      expect(run.err.join("")).toContain("site-pages bar:");
    }
    expect(runBarCli(["--out", site({}), "--repo", "o/r"], io().io)).toBe(1);
  });

  it("parses the pages", () => {
    expect(parsePages(" Demo = /demo/ , Docs=docs/ ")).toEqual([
      { label: "Demo", path: "demo/" },
      { label: "Docs", path: "docs/" },
    ]);
    expect(parsePages("")).toEqual([]);
    expect(parsePages("=docs/")).toBeInstanceOf(Error);
  });
});
