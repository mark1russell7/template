// Tests of the repair of an old site header (bar-repair.ts): the header of the preset, a header with links of the site, the
// menus outside a header, the styles, the page test, the site.json, and the reasons why a site needs a person.
import assert from "node:assert/strict";
import { test } from "node:test";
import { barHtml, injectBar } from "../../packages/site-pages/src/bar/bar.ts";
import { repairPage, repairSite, repairStyle, repairTest, siteFolder, turnOn, type SiteSource } from "./bar-repair.ts";

const site = { owner: "owner", name: "repo" };
const button = '<button id="theme" class="theme" type="button"><span aria-hidden="true">◐</span></button>';
const header = (links = "", base = "./") => `<header class="top">
  <a class="brand" href="${base}">repo</a>
  <nav aria-label="Site">
${links}    <a href="${base}releases/">Releases</a>
    <a href="${base}status/">Status</a>
    <a href="https://github.com/owner/repo">GitHub</a>
    ${button}
  </nav>
</header>`;
const page = (top: string, foot = '<footer><a href="./releases/">Releases</a> <a href="./status/">Status</a></footer>') => `<!doctype html>\n<body>\n${top}\n<main><h1>repo</h1></main>\n${foot}\n</body>\n`;
const css = `a {
  color: var(--link);
}

.top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem 1rem;
  padding: 1rem;
}

.brand {
  color: var(--ink);
}

nav {
  display: flex;
}

main {
  padding: 1rem;
}
`;
const pageTest = `import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const page = readFileSync(new URL("../index.html", import.meta.url), "utf8");

describe("the home page", () => {
  it("links to the pages of site-pages and to the repository", () => {
    expect(page).toContain('href="./releases/"');
    expect(page).toContain('href="./status/"');
    expect(page).toContain('href="https://github.com/owner/repo"');
  });
});
`;
const config = '{\n  "out": "packages/site/dist",\n  "site-name": "repo"\n}\n';
const source = (files: Record<string, string>, more: Partial<SiteSource> = {}): SiteSource => ({ ...site, site: config, manifest: "{}", folder: "packages/site", files: new Map(Object.entries(files)), ...more });
const links = (html: string): string[] => [...html.matchAll(/<a\b[^>]*href="([^"]*)"/g)].map((match) => match[1] ?? "");

test("the header of the preset keeps only the theme button, and the build then moves the button into the bar", () => {
  const { html, removed, tool, classes } = repairPage(page(header()), "", site);
  assert.deepEqual(removed, ["./", "./releases/", "./status/", "https://github.com/owner/repo"]);
  assert.equal(tool, true);
  assert.ok(classes.includes("brand"));
  assert.match(html, /<header class="top"><button id="theme" class="theme" type="button" data-site-bar-tool><span aria-hidden="true">◐<\/span><\/button><\/header>/);
  // The links of the footer are not links of the header
  assert.deepEqual(links(html), ["./releases/", "./status/"]);
  const built = injectBar(html, barHtml({ repository: "owner/repo", base: "/repo/", pages: [], sitePages: true }, ""));
  assert.match(built, /<header class="top"><\/header>/);
  assert.match(built, /data-site-bar-tools><button id="theme"/);
});

test("a header keeps its links to a part of the page, to a page of the site and to a different site", () => {
  const own = '    <a href="#demo">Demo</a>\n    <a href="./docs/">Docs</a>\n    <a href="https://www.npmjs.com/package/repo">npm</a>\n    <a href="https://github.com/owner/repo-two">Two</a>\n';
  const { html, tool } = repairPage(page(header(own), ""), "", site);
  assert.equal(tool, false);
  assert.deepEqual(links(html), ["#demo", "./docs/", "https://www.npmjs.com/package/repo", "https://github.com/owner/repo-two"]);
  assert.match(html, /<nav aria-label="Pages">\n {4}<a href="#demo">/);
  assert.match(repairPage(page(header('    <a href="#demo">Demo</a>\n')), "", site).html, /<nav aria-label="Sections">/);
  // The button stays at its place in a header with other links
  assert.ok(html.includes(button));
});

test("a page in a folder has its own addresses of the home, Releases and Status", () => {
  const { removed, tool } = repairPage(page(header("", "../")), "docs/", site);
  assert.deepEqual(removed, ["../", "../releases/", "../status/", "https://github.com/owner/repo"]);
  assert.equal(tool, true);
  // A link to a part of another page stays, because the bar has no such link
  assert.deepEqual(repairPage(page('<nav><a href="../#install">Install</a><a href="https://github.com/owner/repo#use">Use</a></nav>'), "docs/", site).removed, []);
  // The address "./" of a page in a folder is that page, and not the home
  assert.deepEqual(repairPage(page('<nav><a href="./">Docs</a><a href="releases/">Notes</a></nav>'), "docs/", site).removed, []);
});

test("the repair reads each menu that the gate reads: a nav with no header too, but no footer", () => {
  const menu = '<nav class="links"><ul><li><a href="./">Home</a></li><li><a href="docs/">Docs</a></li></ul></nav>';
  assert.match(repairPage(page(menu), "", site).html, /<nav class="links"><ul><li><a href="docs\/">Docs<\/a><\/li><\/ul><\/nav>/);
  const foot = '<footer><nav><a href="./">Home</a></nav></footer>';
  assert.equal(repairPage(page("", foot), "", site).html, page("", foot));
});

test("a heading keeps its text, and an element that was empty before stays", () => {
  const { html } = repairPage(page('<header><h1><a class="home" href="./">repo</a></h1><p class="mark"><a href="./">repo</a></p><div id="lead"></div></header>'), "", site);
  assert.match(html, /<header><h1>repo<\/h1><div id="lead"><\/div><\/header>/);
});

test("a page with no link of the bar in a menu stays as it is", () => {
  const html = page('<header><a href="#a">A</a><button>Theme</button></header>');
  const result = repairPage(html, "", site);
  assert.equal(result.html, html);
  assert.deepEqual(result.removed, []);
});

test("the styles lose the rules with no use, and the empty header takes no room", () => {
  const out = repairStyle(css, { unused: ["brand"], menus: false, tool: "all" });
  assert.equal(
    out,
    `a {
  color: var(--link);
}

/* The header holds only the theme button. The build moves the button into the shared site bar, so the empty header goes away. */
.top {
  display: flex;
  justify-content: flex-end;
  padding: 1rem;
}

.top:empty {
  display: none;
}

main {
  padding: 1rem;
}
`,
  );
  assert.equal(repairStyle(css, { unused: [], menus: true, tool: "none" }), css);
  // A page with other links in its header keeps the layout of the header
  assert.match(repairStyle(css, { unused: [], menus: true, tool: "some" }), /justify-content: space-between;[\s\S]*\.top:empty/);
  // The name of a class is a full name, and a rule for two selectors keeps the one with a use
  const shared = ".brand-new { color: red; }\n.brand, .theme { color: blue; }\n@media print { .brand { color: black; } }\nmain { gap: 0; }\n";
  assert.equal(repairStyle(shared, { unused: ["brand"], menus: true, tool: "none" }), ".brand-new { color: red; }\n.theme { color: blue; }\nmain { gap: 0; }\n");
});

test("the page test loses the lines that no longer hold, and holds the bar", () => {
  const pages = new Map([["index.html", repairPage(page(header()), "", site)]]);
  const out = repairTest(pageTest, "src/page.test.ts", pages, "../../../.github/site.json");
  assert.doesNotMatch(out, /github\.com\/owner/);
  assert.match(out, /it\("links to the pages of site-pages", /);
  // The footer still has the two links, so the test of them stays
  assert.match(out, /toContain\('href="\.\/releases\/"'\)/);
  assert.match(out, /new URL\("\.\.\/\.\.\/\.\.\/\.github\/site\.json", import\.meta\.url\)/);
  assert.match(out, /expect\(site\["site-bar"\]\)\.toBe\(true\);/);
  // A second repair changes nothing
  assert.equal(repairTest(out, "src/page.test.ts", pages, "../../../.github/site.json"), out);
  // A test of a different page stays as it is
  const other = pageTest.replace("../index.html", "../docs/index.html");
  assert.equal(repairTest(other, "src/page.test.ts", pages, "../../../.github/site.json"), other);
});

test("turnOn writes one key and keeps each other line", () => {
  assert.equal(turnOn(config), '{\n  "out": "packages/site/dist",\n  "site-name": "repo",\n  "site-bar": true\n}\n');
  assert.equal(turnOn('{\n  "site-bar": false,\n  "out": "a/dist"\n}\n'), '{\n  "site-bar": true,\n  "out": "a/dist"\n}\n');
  for (const text of ["{}", '{ "out": "a/dist" }', '{\n  "out": "a/dist"\n}']) assert.deepEqual(JSON.parse(turnOn(text)), { ...(JSON.parse(text) as object), "site-bar": true });
  assert.equal(turnOn('{"site-bar": true}'), '{"site-bar": true}');
});

test("siteFolder gives the folder of the output, and no folder outside the repository", () => {
  assert.equal(siteFolder(config), "packages/site");
  assert.equal(siteFolder('{"out": "./site/dist/"}'), "site");
  for (const text of [null, "{", "{}", '{"out": 1}', '{"out": "dist"}', '{"out": "../x/dist"}', '{"out": "/x/dist"}']) assert.equal(siteFolder(text), undefined);
});

test("the repair of a site gives each changed file by its path in the repository", () => {
  const result = repairSite(source({ "index.html": page(header()), "src/style.css": css, "src/page.test.ts": pageTest, "src/index.ts": "export {};\n" }));
  assert.equal(result.state, "patch");
  assert.deepEqual([...result.files.keys()], [".github/site.json", "packages/site/index.html", "packages/site/src/style.css", "packages/site/src/page.test.ts"]);
  assert.doesNotMatch(result.files.get("packages/site/src/style.css") ?? "", /\.brand|nav \{/);
  assert.deepEqual(result.notes, []);
});

test("a class that a program uses keeps its rules, and the result tells it", () => {
  const result = repairSite(source({ "index.html": page(header()), "src/style.css": css, "src/index.ts": 'document.querySelector(".brand");\n' }));
  assert.match(result.files.get("packages/site/src/style.css") ?? "", /\.brand \{/);
  assert.deepEqual(result.notes, ["src/index.ts selects an element that the header had", "no test of the page holds the bar, so only the gate of the deploy does"]);
});

test("the result tells the pages that keep a header below the bar, because the site check then reports two bars", () => {
  const result = repairSite(source({ "index.html": page(header('    <a href="#demo">Demo</a>\n')), "docs/index.html": page(header("", "../")), "src/page.test.ts": pageTest }));
  assert.deepEqual(result.notes, ["1 of 2 changed pages keeps its own header for its other content, so the site check reports two bars there"]);
});

test("a site that needs a person gets a reason and no file", () => {
  const cases: [SiteSource, RegExp][] = [
    [source({ "src/Header.astro": header() }), /a program writes the header/],
    [source({ "index.html": page('<header><a href="#a">A</a></header>'), "docs/index.html": page(header("", "../")) }), /a program writes the links/],
    [source({ "index.html": page(header()) }, { manifest: '{"sitePages": {"screenBudget": {"/": {"words": 1}}}}' }), /the owner must choose/],
    [source({ "index.html": page(header()) }, { site: null }), /has no \.github\/site\.json/],
    [source({}, { folder: undefined }), /does not tell the folder/],
  ];
  for (const [input, reason] of cases) {
    const result = repairSite(input);
    assert.equal(result.state, "by-hand");
    assert.match(result.reasons.join(), reason);
    assert.equal(result.files.size, 0);
  }
  assert.equal(repairSite(source({}, { site: '{"site-bar": true}' })).state, "has");
});
