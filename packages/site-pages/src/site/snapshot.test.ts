import { describe, expect, it } from "vitest";
import type { StaticRoute } from "./routes.ts";
import { colorRules, colorTokens, pageHtml, REPLACE_TOKEN_COLORS_SOURCE, replaceTokenColors, type ColorToken, type PageSnapshot } from "./snapshot.ts";

const TEMPLATE = `<!doctype html>
<html lang="en">
    <head>
        <meta name="description" content="The site." />
        <title>lib</title>
        <link rel="stylesheet" crossorigin href="/base/assets/index.css">
    </head>
    <body>
        <div id="root"></div>
    </body>
</html>`;

/** The template with an indentation of two spaces. */
const NARROW = TEMPLATE.replace(/^( +)/gm, (spaces: string) => spaces.slice(spaces.length / 2));

const ROUTE: StaticRoute = { path: "docs/api", title: "API – lib", heading: "API", description: "Each class." };
const TOKENS: ColorToken[] = [
  ["#2a78d6", "--series-1"],
  ["#ffffff", "--color-surface"],
  ["#2346c4", "--color-accent"],
];

describe("color tokens", () => {
  it("reads the colors of the light theme, and leaves out a color that two tokens have", () => {
    const css = `:root {\n  --a: #2A78D6;\n  --b: #fff;\n  --c: #111111;\n  --d: #111111;\n  --font: "x";\n}\n:root[data-theme="dark"] { --a: #3987e5; }`;
    expect(colorTokens(css)).toEqual([
      ["#2a78d6", "--a"],
      ["#ffffff", "--b"],
    ]);
  });

  it("reads the first :root rule with a brace, a name after a comment, and only declarations with a semicolon", () => {
    const css = `:root[data-theme="dark"] { --x: #000000; }\n:root\n{ /* series */ --a: #2a78d6; x--b : #FFF ; --: #222222; --c: #123456 }`;
    expect(colorTokens(css)).toEqual([
      ["#2a78d6", "--a"],
      ["#ffffff", "--b"],
    ]);
    expect(colorTokens(":root { --a: #2a78d6;")).toEqual([]);
  });

  it("reads a long CSS text with no end in linear time", () => {
    expect(colorTokens(":root{{".repeat(200_000))).toEqual([]);
    expect(colorTokens(`:root{${"--".repeat(200_000)};}`)).toEqual([]);
    expect(colorTokens(`:root{${"-".repeat(200_000)}a: #fff;}`)).toEqual([["#ffffff", `${"-".repeat(200_000)}a`]]);
  });

  it("replaces hex and rgb() colors of tokens, and nothing else", () => {
    expect(replaceTokenColors("stroke: rgb(35, 70, 196); fill: #FFF", TOKENS)).toBe("stroke: var(--color-accent); fill: var(--color-surface)");
    expect(replaceTokenColors("color:rgb(42 120 214);background:#2a78d6", TOKENS)).toBe("color:var(--series-1);background:var(--series-1)");
    expect(replaceTokenColors("fill: #123456; stroke: url(#ffffff); color: #2a78d680", TOKENS)).toBe("fill: #123456; stroke: url(#ffffff); color: #2a78d680");
    expect(replaceTokenColors("#mermaid-1 .node{fill:#2a78d6}", TOKENS)).toBe("#mermaid-1 .node{fill:var(--series-1)}");
  });

  it("replaces the colors of a custom property too, by default", () => {
    expect(replaceTokenColors("--shiki-light-bg: #ffffff; color: #ffffff", TOKENS)).toBe("--shiki-light-bg: var(--color-surface); color: var(--color-surface)");
  });

  it("keeps the value of a custom property as an option, because it is a fixed color for one theme", () => {
    expect(replaceTokenColors("--shiki-light: #1f2328; --shiki-light-bg: #ffffff; color: #ffffff", TOKENS, true)).toBe("--shiki-light: #1f2328; --shiki-light-bg: #ffffff; color: var(--color-surface)");
    expect(replaceTokenColors(":root{--a:#2a78d6}.b{fill:#2a78d6;--c: rgb(35, 70, 196)}", TOKENS, true)).toBe(":root{--a:#2a78d6}.b{fill:var(--series-1);--c: rgb(35, 70, 196)}");
    expect(replaceTokenColors(".flow--x:hover{fill:#2a78d6}", TOKENS, true)).toBe(".flow--x:hover{fill:var(--series-1)}");
  });

  it("comes from a source text, so the prerender runs the same code in the browser", () => {
    expect(REPLACE_TOKEN_COLORS_SOURCE).toMatch(/^function replaceTokenColors\(text, tokens, keepCustomProperties\) \{/);
    const copy = new Function(`return (${REPLACE_TOKEN_COLORS_SOURCE})`)() as typeof replaceTokenColors;
    expect(copy("fill: #2a78d6", TOKENS)).toBe("fill: var(--series-1)");
  });

  it("makes CSS rules with no specificity for the SVG attributes with a token color", () => {
    expect(
      colorRules(
        [
          ["fill", "#2a78d6"],
          ["stroke", "rgb(35, 70, 196)"],
          ["fill", "#123456"],
          ["stroke", "var(--color-ink)"],
          ["d", "#2a78d6"],
        ],
        TOKENS,
      ),
    ).toEqual([`:where([data-prerendered] [fill="#2a78d6"]){fill:var(--series-1)}`, `:where([data-prerendered] [stroke="rgb(35, 70, 196)"]){stroke:var(--color-accent)}`]);
  });
});

describe("page HTML", () => {
  const snapshot: PageSnapshot = {
    body: `<main><h1>API</h1><p>Costs $1, $& and $' are text.</p></main>`,
    links: [
      `<link rel="stylesheet" crossorigin href="/base/assets/index.css">`,
      `<link rel="stylesheet" crossorigin="" href="/base/assets/Explore.css">`,
      `<link rel="modulepreload" as="script" crossorigin="" href="/base/assets/Explore.js">`,
      `<link rel="stylesheet" crossorigin="" href="/base/assets/Explore.css">`,
    ],
    colorAttributes: [["fill", "#2a78d6"]],
  };

  it("puts the head tags after the title with its indentation, and keeps the root element empty without a snapshot", () => {
    const html = pageHtml(TEMPLATE, { route: ROUTE, head: `<link rel="canonical" href="x" />\n<meta property="og:type" content="article" />` });
    expect(html).toContain(`<title>API – lib</title>\n        <link rel="canonical" href="x" />\n        <meta property="og:type" content="article" />\n`);
    expect(html).toContain(`<meta name="description" content="Each class." />`);
    expect(html).toContain(`<div id="root"></div>`);
    expect(html).not.toContain("data-prerender");
    expect(pageHtml(NARROW, { route: ROUTE, head: `<link rel="canonical" href="x" />` })).toContain(`<title>API – lib</title>\n    <link rel="canonical" href="x" />\n`);
  });

  it("adds no line for an empty head", () => {
    expect(pageHtml(TEMPLATE, { route: ROUTE, head: "" })).toContain(`<title>API – lib</title>\n        <link rel="stylesheet"`);
  });

  it("puts the snapshot into the root element, with the route, and the text stays as it is", () => {
    const html = pageHtml(TEMPLATE, { route: ROUTE, head: "", snapshot, tokens: TOKENS });
    expect(html).toContain(`<div id="root" data-prerendered="docs/api"><main><h1>API</h1><p>Costs $1, $& and $' are text.</p></main></div>`);
  });

  it("adds the style sheets of the page one time each, after the style sheet of the template", () => {
    const html = pageHtml(TEMPLATE, { route: ROUTE, head: "", snapshot, tokens: TOKENS });
    expect(html.match(/index\.css/g)).toHaveLength(1);
    expect(html.match(/Explore\.css/g)).toHaveLength(1);
    expect(html.indexOf("index.css")).toBeLessThan(html.indexOf("Explore.css"));
    expect(html).toContain(`        <link rel="modulepreload" as="script" crossorigin="" href="/base/assets/Explore.js">\n    </head>`);
    expect(pageHtml(NARROW, { route: ROUTE, head: "", snapshot })).toContain(`    <link rel="modulepreload" as="script" crossorigin="" href="/base/assets/Explore.js">\n  </head>`);
  });

  it("adds the color rules before the style sheets, so the other rules win", () => {
    const html = pageHtml(TEMPLATE, { route: ROUTE, head: "", snapshot, tokens: TOKENS });
    expect(html).toContain(`:where([data-prerendered] [fill="#2a78d6"]){fill:var(--series-1)}`);
    expect(html).toContain(":root[data-theme] [data-prerendered] [data-theme-toggle]{visibility:hidden}");
    expect(html).toContain(`\n        <style data-prerender>\n`);
    expect(html.indexOf("<style data-prerender>")).toBeLessThan(html.indexOf("index.css"));
  });

  it("hides the theme button of the option", () => {
    const html = pageHtml(TEMPLATE, { route: ROUTE, head: "", snapshot }, { themeToggle: ".theme-toggle" });
    expect(html).toContain(":root[data-theme] [data-prerendered] .theme-toggle{visibility:hidden}");
  });

  it("refuses a template without an empty root element", () => {
    expect(() => pageHtml(TEMPLATE.replace(`<div id="root"></div>`, `<div id="app"></div>`), { route: ROUTE, head: "" })).toThrow(/<div id="root"><\/div>/);
  });
});
