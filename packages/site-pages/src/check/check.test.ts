import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Script } from "node:vm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { findBrowser } from "./browser.ts";
import { cell, checkSite, cutProblems, noScriptFloor, pageProbes, pageSlug, PHONE_WIDTH, runCheckCli, scrollGaps, summary, widthProblems, type CheckIo, type CheckOptions, type ViewResult } from "./check.ts";
import { MEASURE, type Cut, type Measure } from "./measure.ts";
import { noScriptProblems } from "./noscript.ts";
import { parseHeader, readHeaders, resolveFile, serve } from "./serve.ts";
import { WIDE_FONT_FAILS_FROM } from "./wide-font.ts";

let root: string;

const LONG = "A long sentence with enough words to pass the right edge of a phone screen, and of the card around it, on one line";
const NOWRAP = "white-space: nowrap";
/** The rows of an API table. */
const ROWS = `<thead><tr><th>Call</th><th>Result</th><th>Note</th></tr></thead><tbody><tr><td>runMigrations(db, migrations)</td><td>The number of applied versions</td><td>${LONG}</td></tr></tbody>`;
/** The CSS of the API table of docker-mongo#49: the card clips, the box in it scrolls, and the table has a minimum width. */
const CARD_CSS = `<style>.table-card{padding:0;overflow:hidden}.table-scroll{overflow-x:auto}table{border-collapse:collapse;width:100%;min-width:0}.api-table{min-width:46rem}</style>`;
/** The CSS of docker-sqlite#42: the phone layout stacks the rows, and the later minimum width beats it. */
const STACKED_CSS = `<style>.table-scroll{overflow-x:auto}table{min-width:0}@media (max-width:640px){.stacked,.stacked tbody,.stacked tr,.stacked td{display:block;min-width:0}}.stacked{min-width:46rem}</style>`;
/** A script that gives the box #box the width of its text #text, plus the given number of pixels. */
const fit = (pixels: number) => `<div id="box" style="overflow: hidden; width: max-content; ${NOWRAP}"><span id="text">A short text</span></div><script>document.getElementById("box").style.width = document.getElementById("text").getBoundingClientRect().width + (${pixels}) + "px";</script>`;

/** A paragraph past the left edge, one in a shadow root, a badge that goes out of its column and a field that cuts its placeholder, for the text probe. */
const TEXT_FAULTS = `<h1>Faults</h1><p style="margin-left: -40px">Text that starts left</p><div style="display: flex"><div style="width: 60px; min-width: 0"><span style="${NOWRAP}">a badge that spills out</span></div><div>the next column</div></div><input id="find" type="search" style="width: 60px" placeholder="Find a target by its name"><div id="host"></div><script>document.getElementById("host").attachShadow({ mode: "open" }).innerHTML = '<p style="margin-left: -40px">In a shadow root</p>';</script>`;
/** The usual ways to hide, to cover and to crowd a text on purpose. The text probe finds none of them. */
const TEXT_TRAPS = [
  `<a href="#main" style="position: absolute; left: -9999px">Skip to the text</a>`,
  `<header style="position: fixed; top: 0; left: 0; right: 0; padding: 24px 8px">A fixed header over the title</header>`,
  `<nav style="position: fixed; top: 0; left: 0; width: 200px; transform: translateX(-100%)"><a href="#main">A closed drawer</a></nav>`,
  `<main id="main"><h1>Traps</h1>`,
  `<div style="float: left; width: 90px; height: 60px">A float</div><p>A paragraph that goes around the float, with enough words for more than one line of a phone.</p>`,
  `<h2 style="clear: both; margin: 0; font-size: 40px; line-height: 1">Tight</h2><p style="margin: 0; font-size: 40px; line-height: 1">lines</p>`,
  `<div style="overflow: hidden"><div style="display: flex; transform: translateX(-100%)"><div style="flex: 0 0 100%">Slide one</div><div style="flex: 0 0 100%">Slide two</div></div></div>`,
  `<div style="display: flex"><div style="width: 60px; overflow: hidden; text-overflow: ellipsis; ${NOWRAP}">a long name that the column cuts</div><div>the next column</div></div>`,
  `<div style="position: relative; height: 40px" data-overlap-ok><span style="position: absolute; left: 0">On purpose</span><span style="position: absolute; left: 10px">On purpose</span></div>`,
  `<input style="width: 300px" placeholder="A short hint"><input style="width: 60px; text-overflow: ellipsis" placeholder="A long hint with an ellipsis"><input style="width: 60px" data-overflow-ok placeholder="A long hint on purpose">`,
  `<details><summary>More</summary><p>A closed part</p></details></main>`,
].join("");

/** A long word with no place to break, for the wide-font pass. */
const FONT_WORD = "Unbreakable".repeat(4) + "word";
/** A narrow font: a system font at 60 % of its size. A monospace font keeps its own font in the wide-font pass. */
const NARROW_FONT = `<style>@font-face{font-family:Narrow;src:local("DejaVu Sans"),local("Verdana"),local("Arial"),local("Liberation Sans");size-adjust:60%}body{font-family:Narrow;margin:16px}pre{font-family:monospace;font-size:5px}</style>`;

const page = (body: string, head = "") =>
  `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark">${head}</head><body>${body}</body></html>`;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "site-check-test-"));
  const write = (file: string, text: string) => {
    mkdirSync(join(root, file, ".."), { recursive: true });
    writeFileSync(join(root, file), text);
  };
  write("text-faults/index.html", page(TEXT_FAULTS));
  write("text-traps/index.html", page(TEXT_TRAPS));
  write("index.html", page(`<h1>Home</h1><button id="go">Go</button><output id="out"></output><script src="app.js"></script>`));
  write("app.js", `document.getElementById("go").addEventListener("click", () => { document.getElementById("out").textContent = "done"; });`);
  // The pages of the pointer input. The fault of focus-bug: a handler that stops the default action of the press, so a click keeps the focus on the body.
  const FOCUS_PAGE = (press: string) => page(`<h1>Menu</h1><button id="menu" ${press}>Menu</button><output id="out"></output><script>const out = document.getElementById("out"); document.getElementById("menu").addEventListener("click", (e) => { out.textContent = [e.isTrusted, e.pointerType || "mouse"].join(" "); });</script>`);
  write("focus-good/index.html", FOCUS_PAGE(""));
  write("focus-bug/index.html", FOCUS_PAGE(`onmousedown="event.preventDefault()"`));
  write("covered/index.html", page(`<h1>Covered</h1><button id="menu">Menu</button><div style="position: fixed; inset: 0"></div>`));
  write("wide/index.html", page(`<h1>Wide</h1><div id="wide" style="width: 900px">A wide block</div>`));
  write("fixed-empty/index.html", page(`<h1>Panel</h1><aside id="panel" style="position: fixed; top: 0; left: 200px; width: 100%; height: 100vh"><div id="inner" style="width: 100%"><p style="width: 100px">Short</p></div></aside>`));
  write("fixed-text/index.html", page(`<h1>Panel</h1><aside id="over" style="position: fixed; top: 0; left: 200px; width: 100%; white-space: nowrap">This text is long, and the screen cuts it at the right edge of the view</aside>`));
  write("scroller/index.html", page(`<h1>Scroller</h1><div data-overflow-ok style="overflow-x: auto"><table><tr><td style="min-width: 900px">A wide table in a scroller</td></tr></table></div><pre class="scroll-cue" style="overflow-x:auto; background-image: linear-gradient(#fff, #eee)">a long line of code that is wider than a phone screen, in a pre that scrolls</pre>`));
  write("broken/index.html", page(`<h1>Broken</h1><img src="missing.png" alt=""><script>console.error("bad thing")</script>`));
  write("throws/index.html", page(`<h1>Throws</h1><script>throw new Error("boom")</script>`));
  write("empty/index.html", page(``));
  const OTHER_SITE = `<meta name="site-check-other-paths" content="^/site/other-[a-z]+/$">`;
  const FETCH_OTHER = `<script>fetch("../other-one/", { method: "HEAD" })</script><iframe src="../other-two/" title="Other site"></iframe>`;
  write("other-sites/index.html", page(`<h1>Other sites</h1>${FETCH_OTHER}`, OTHER_SITE));
  write("other-sites-own/index.html", page(`<h1>Other sites</h1><img src="missing.png" alt=""><script>fetch("../other-one/", { method: "HEAD" })</script>`, OTHER_SITE));
  write("other-sites-none/index.html", page(`<h1>Other sites</h1><script>fetch("../other-one/", { method: "HEAD" })</script>`));
  // A table with the class of the cue, and with the merged line of a minifier that the browser refuses: no cue shows.
  write("dead-cue/index.html", page(`<h1>Dead cue</h1><div class="scroll-cue" style="overflow-x: auto"><table style="min-width: 46rem"><tr><td>${LONG}</td></tr></table></div>`, `<style>@keyframes fades{to{opacity:1}}@supports (animation-timeline:scroll()){.scroll-cue{background-image:none;animation:linear both fades scroll(self inline)}}</style>`));
  // A clean copy of the same page: the two lines stay apart, and the cue shows.
  write("policy/index.html", page(`<h1>Policy</h1><p>A page that gets a data URL and catches the refusal.</p><script>fetch("data:text/plain,x").catch(() => {});</script>`));
  write("policy-worker/index.html", page(`<h1>Worker</h1><p>A page whose worker gets a data URL and catches the refusal.</p><script>new Worker("../worker.js");</script>`));
  write("worker.js", `fetch("data:text/plain,x").catch(() => {});`);
  write("live-cue/index.html", page(`<h1>Live cue</h1><div class="scroll-cue" style="overflow-x: auto"><table style="min-width: 46rem"><tr><td>${LONG}</td></tr></table></div>`, `<style>@keyframes fades{to{opacity:1}}@supports (animation-timeline:scroll()){.scroll-cue{background-image:none;animation-name:fades;animation-timeline:scroll(self inline)}}</style>`));
  // An app that writes all its text with a script: the browser shows the text, but the HTML that the server sent has none.
  write("script-app/index.html", page(`<div id="root"></div><script>document.getElementById("root").innerHTML = "<h1>App</h1><p>" + "A line of the app. ".repeat(20) + "</p>";</script>`));
  write("static-text/index.html", page(`<h1>Static</h1><p>${"A line of the page. ".repeat(12)}</p><noscript>Turn on JavaScript</noscript>`));
  write("noscript-text/index.html", page(`<noscript><h1>No script</h1><p>${"Turn on JavaScript to see this page. ".repeat(8)}</p></noscript><div id="root"></div>`));
  write("other-sites-bad/index.html", page(`<h1>Other sites</h1>`, `<meta name="site-check-other-paths" content="(">`));
  write("module/index.html", page(`<h1>Module</h1><p>A module script that imports a Node.js module</p><script type="module" src="page.js"></script>`));
  write("module/page.js", `import "node:perf_hooks";\ndocument.querySelector("p").textContent = "ran";`);
  write("clip/index.html", page(`<h1>Clip</h1><textarea id="ed" style="overflow: hidden; height: 2em">${"a line\n".repeat(20)}</textarea>`));
  write("api-card/index.html", page(`<h1>API</h1><section class="table-card"><div class="table-scroll"><table class="api-table">${ROWS}</table></div></section>`, CARD_CSS));
  write("api-stacked/index.html", page(`<h1>API</h1><section><div class="table-scroll"><table class="stacked">${ROWS}</table></div></section>`, STACKED_CSS));
  write("grid/index.html", page(`<h1>Grid</h1><div id="sc" style="overflow-x: auto"><div role="grid" style="width: 900px"><div role="row"><span role="gridcell" style="${NOWRAP}">${LONG}</span></div></div></div>`));
  write("clip-table/index.html", page(`<h1>Clip</h1><div id="card" style="overflow: hidden"><table style="min-width: 46rem"><tr><td>${LONG}</td></tr></table></div>`));
  write("clip-text/index.html", page(`<h1>Clip</h1><div id="card" style="overflow-x: clip"><p id="line" style="${NOWRAP}">${LONG} ${LONG}</p></div>`));
  write("clip-scroller/index.html", page(`<h1>Clip</h1><div id="card" style="overflow: hidden"><div style="width: 4000px; overflow-x: auto"><p style="${NOWRAP}">${LONG} ${LONG}</p></div></div>`));
  // A code block of a highlighter: the text is in a span in a code element in the pre that scrolls.
  write("wide-code/index.html", page(`<h1>Wide code</h1><pre id="wide-code" style="overflow-x: auto"><code><span>${LONG} ${LONG} ${LONG} ${LONG}</span></code></pre>`));
  write("dead-code-cue/index.html", page(`<h1>Dead cue</h1><pre class="scroll-cue" style="overflow-x: auto">${LONG} ${LONG}</pre>`));
  write("wide-table/index.html", page(`<h1>Wide table</h1><div style="overflow-x: auto"><table style="min-width: 2000px"><tr><td>${LONG} ${LONG} ${LONG}</td></tr></table></div>`));
  write("over-1px/index.html", page(`<h1>Over</h1>${fit(-3)}`));
  // The class of a site that fitted 360 px on Windows and not in the Linux fonts of CI (2026-12-03): a long word that fits only
  // in a narrow font. The font of the page is a system font at 60 % of its size, so the word fits in it and not in a wide font.
  write("fonts-only/index.html", page(`<h1>Fonts</h1><p id="word">${FONT_WORD}</p><pre><code>${FONT_WORD}</code></pre>`, NARROW_FONT));
  // The same word with a place to break: it fits in each font.
  write("fonts-any/index.html", page(`<h1>Fonts</h1><p id="word" style="overflow-wrap: anywhere">${FONT_WORD}</p>`, NARROW_FONT));
  write("under-1px/index.html", page(`<h1>Under</h1>${fit(-0.6)}`));
  write(
    "fine/index.html",
    page(
      [
        `<h1>Fine</h1>`,
        `<pre id="code" class="scroll-cue" style="overflow-x: auto; background-image: linear-gradient(#fff, #eee)">${LONG}</pre>`,
        `<div style="overflow: hidden"><pre id="code-in-card" data-overflow-ok style="overflow-x: auto">${LONG}</pre></div>`,
        `<div id="hex" style="overflow-x: auto; ${NOWRAP}; font-family: monospace"><div>00000000  47 49 46 38 39 61 01 00  01 00 80 00 00 ff ff ff 00 00 00 21 f9 04 01 00 00 00 00 2c 00 00 00 00</div></div>`,
        `<nav style="overflow-x: auto; ${NOWRAP}">${LONG}</nav>`,
        `<div data-overflow-ok style="overflow-x: auto"><table style="min-width: 46rem"><tr><td>${LONG}</td></tr></table></div>`,
        `<div style="overflow-x: auto"><table data-overflow-ok style="min-width: 46rem"><tr><td>${LONG}</td></tr></table></div>`,
        `<div class="scroll-cue" style="overflow-x: auto; background-image: linear-gradient(#fff, #eee)"><table style="min-width: 46rem"><tr><td>${LONG}</td></tr></table></div>`,
        `<div data-overflow-ok style="overflow: hidden"><div style="${NOWRAP}">${LONG}</div></div>`,
        `<p id="ellipsis" style="overflow: hidden; text-overflow: ellipsis; ${NOWRAP}">${LONG}</p>`,
        `<div style="overflow: hidden"><span style="position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); ${NOWRAP}">${LONG}</span></div>`,
        `<div style="overflow: hidden"><span class="sr-only" style="display: inline-block; ${NOWRAP}">${LONG}</span></div>`,
        `<table><thead style="position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%)"><tr><th style="${NOWRAP}">${LONG}</th></tr></thead><tbody><tr><td>A cell</td></tr></tbody></table>`,
        `<div style="overflow: hidden"><p style="display: none; ${NOWRAP}">${LONG}</p><p style="visibility: hidden; ${NOWRAP}">${LONG}</p><p style="opacity: 0; ${NOWRAP}">${LONG}</p></div>`,
        `<div style="overflow: hidden; height: 2rem"><div style="width: 900px; height: 2rem; background: currentColor"></div></div>`,
        `<div style="overflow: hidden"><div aria-hidden="true" style="${NOWRAP}">${LONG}</div></div>`,
        `<div style="overflow-x: auto"><table style="width: 900px"><tr><td>Short</td><td></td></tr></table></div>`,
      ].join(""),
    ),
  );
  write("404.html", page(`<h1>Not found</h1>`));
  // The first screen: visible words, hidden words, label words, words cut by a clip and by the fold, a shadow root, and the
  // controls and links below the fold. The line "up one" ends at the fold of 900 px, and the line "down two" starts at it.
  write(
    "screen/index.html",
    page(
      [
        `<h1>Screen</h1><p>One two three</p>`,
        `<span style="position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); ${NOWRAP}">Skip to the list</span>`,
        `<p style="display: none">Hidden words here</p><p style="visibility: hidden">Also hidden</p><p style="opacity: 0">Faded words</p>`,
        `<button aria-label="copy the text">Copy</button><button style="display: none">Gone</button><a href="#top" title="Go up">Top</a>`,
        `<input placeholder="Find a word"><img alt="a small map" width="20" height="20" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='20' height='20'/%3E">`,
        `<div style="overflow: hidden; height: 20px"><p style="margin: 0">Shown line</p><p style="margin: 0">Cut line</p></div>`,
        `<div id="host"></div><script>document.getElementById("host").attachShadow({ mode: "open" }).innerHTML = '<a href="#s">Shadow link</a>';</script>`,
        `<p style="position: absolute; top: 880px; left: 0; margin: 0; white-space: pre-line">up one
down two</p>`,
        `<div style="position: absolute; top: 1500px"><p>Below the fold</p><button>Later</button><a href="#x">Far</a></div>`,
      ].join(""),
      `<style>body { margin: 0; font: 16px/20px monospace } h1, p { margin: 0 }</style>`,
    ),
  );
  // Error texts: in the HTML, put on the page by a script, and shown for a short time only
  write(
    "bare-error/index.html",
    page(
      `<h1>Save</h1><p id="static">TypeError: Failed to fetch</p><p id="later" class="status"></p><p id="flash"></p>` +
        `<script>setTimeout(() => { document.getElementById("later").textContent = String(new RangeError("too far")); const flash = document.getElementById("flash"); flash.textContent = "Cannot read properties of undefined (reading 'id')"; setTimeout(() => { flash.textContent = ""; }, 10); }, 20)</script>`,
    ),
  );
  // The same texts in an error view, in code, and in hidden elements: no bare error text
  write(
    "error-texts-ok/index.html",
    page(
      `<h1>Errors</h1><otel-error><p>TypeError: Failed to fetch</p></otel-error><div data-error-view><span>Error: in a view of the page</span></div>` +
        `<p>The log gives <code>TypeError: Failed to fetch</code> for a refused request.</p><pre>Error: boom\n    at main.js:1</pre>` +
        `<p hidden>Error: hidden</p><p>No error: the save worked.</p><p>The job failed, and the view shows why.</p>`,
    ),
  );
  // The word null: in the HTML, put on the page by a script, in a shadow root and in a field
  write(
    "null-text/index.html",
    page(
      `<h1>Orders</h1><p id="owner">Owner: null</p><p id="later"></p><div id="host"></div><input id="name" value="undefined"><script>` +
        `document.getElementById("later").append(document.querySelector("#none")); document.getElementById("host").attachShadow({ mode: "open" }).innerHTML = "<b>undefined items</b>";</script>`,
    ),
  );
  // The same word in code, in a marked text, in a name, in hidden elements, in a hidden field and in a password: no problem
  write(
    "null-text-ok/index.html",
    page(
      `<h1>Values</h1><p>The call gives <code>null</code> for no order.</p><pre>undefined</pre><p data-null-ok>The null hypothesis</p><p>A nullable field</p>` +
        `<p hidden>null</p><p style="display: none">null</p><p style="visibility: hidden">null</p><div style="opacity: 0"><p>null</p></div><input type="hidden" value="null"><input type="password" value="null">`,
    ),
  );
  // A page that breaks the null probe
  write(
    "null-text-broken/index.html",
    page(`<h1>Find</h1><input aria-label="Find"><script>Object.defineProperty(HTMLInputElement.prototype, "placeholder", { get() { throw new Error("no placeholder"); } })</script>`),
  );
  // The islands of Astro: an island with client:visible starts when one of its children comes into view, and then removes the
  // attribute ssr. The island of coeval /learn/replay/ is below the first screen, and its content is wider than a phone.
  const island = (client: string, child: string, extra = "") =>
    `<astro-island ssr client="${client}" component-url="/_astro/${client}.js"${extra}><div class="child" ${child}>The content before the start</div></astro-island>`;
  const start = (delay: number) =>
    `<script>for (const island of document.querySelectorAll("astro-island[client=visible]")) new IntersectionObserver((entries, observer) => { if (!entries.some((entry) => entry.isIntersecting)) return; observer.disconnect(); setTimeout(() => { island.firstElementChild.innerHTML = '<div style="width: 900px">The journal of the replay, in one wide row</div>'; island.removeAttribute("ssr"); }, ${String(delay)}); }).observe(island.firstElementChild);</script>`;
  const islandCss = `<style>astro-island { display: contents }</style>`;
  write("island-below/index.html", page(`<h1>Replay</h1><div style="height: 3000px">The text above the island</div>${island("visible", "")}${start(50)}`, islandCss));
  write(
    "island-stuck/index.html",
    page(
      [
        `<h1>Stuck</h1><div style="height: 3000px">The text above the islands</div>`,
        island("load", ""),
        island("visible", `style="display: none"`),
        island("media", "", ` opts='{"name":"Menu","value":"(max-width: 1px)"}'`),
      ].join(""),
      islandCss,
    ),
  );
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("resolveFile", () => {
  it("gives the index.html of a folder and of the home", () => {
    expect(resolveFile(root, "/site/", "/site/")).toBe(join(root, "index.html"));
    expect(resolveFile(root, "/site/", "/site")).toBe(join(root, "index.html"));
    expect(resolveFile(root, "/site/", "/site/wide/")).toBe(join(root, "wide", "index.html"));
    expect(resolveFile(root, "/site/", "/site/wide")).toBe(join(root, "wide", "index.html"));
    expect(resolveFile(root, "/", "/app.js")).toBe(join(root, "app.js"));
  });
  it("refuses a path outside the base or the folder", () => {
    expect(resolveFile(root, "/site/", "/other/index.html")).toBeUndefined();
    expect(resolveFile(root, "/site/", "/site/../../etc/passwd")).toBeUndefined();
    expect(resolveFile(root, "/site/", "/site/%2e%2e/%2e%2e/x")).toBeUndefined();
    expect(resolveFile(root, "/site/", "/site/%E0%A4%A")).toBeUndefined();
    expect(resolveFile(root, "/site/", "/site/nothing.html")).toBeUndefined();
  });
});

describe("serve", () => {
  it("serves the folder at the base, with 404.html and a redirect of the bare base", async () => {
    const server = await serve(root, "/site/");
    try {
      expect(server.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/site\/$/);
      const home = await fetch(server.url);
      expect(home.status).toBe(200);
      expect(home.headers.get("content-type")).toContain("text/html");
      expect(await home.text()).toContain("<h1>Home</h1>");
      const script = await fetch(new URL("app.js", server.url));
      expect(script.headers.get("content-type")).toContain("text/javascript");
      const missing = await fetch(new URL("nothing/", server.url));
      expect(missing.status).toBe(404);
      expect(await missing.text()).toContain("Not found");
      const bare = await fetch(server.url.slice(0, -1), { redirect: "manual" });
      expect(bare.status).toBe(301);
      expect(bare.headers.get("location")).toBe("/site/");
    } finally {
      await server.close();
    }
  });

  it("adds the given headers to each file, also to the 404 page, and keeps its own type", async () => {
    const server = await serve(root, "/site/", { "content-security-policy": "default-src 'self'", "content-type": "text/plain" });
    try {
      const home = await fetch(server.url);
      expect(home.headers.get("content-security-policy")).toBe("default-src 'self'");
      expect(home.headers.get("content-type")).toContain("text/html");
      const missing = await fetch(new URL("nothing/", server.url));
      expect(missing.headers.get("content-security-policy")).toBe("default-src 'self'");
    } finally {
      await server.close();
    }
  });
});

describe("parseHeader", () => {
  it("reads a name and a value, and refuses a header with no name, no value or a bad name", () => {
    expect(parseHeader("Content-Security-Policy: default-src 'self'; connect-src 'self'")).toEqual(["content-security-policy", "default-src 'self'; connect-src 'self'"]);
    expect(parseHeader("x-a:b")).toEqual(["x-a", "b"]);
    for (const bad of ["no colon", ": value", "name:", "two words: value", "x-a: b\r\nx-b: c"]) expect(parseHeader(bad)).toBeInstanceOf(Error);
  });
});

describe("readHeaders", () => {
  it("reads the field sitePages.headers of package.json, and refuses a bad field", () => {
    const folder = mkdtempSync(join(tmpdir(), "site-headers-"));
    const manifest = (value: unknown) => writeFileSync(join(folder, "package.json"), JSON.stringify(value));
    try {
      expect(readHeaders(folder)).toEqual({});
      manifest({ name: "a" });
      expect(readHeaders(folder)).toEqual({});
      manifest({ sitePages: { headers: { "Content-Security-Policy": "default-src 'self'", "x-a": "b" } } });
      expect(readHeaders(folder)).toEqual({ "content-security-policy": "default-src 'self'", "x-a": "b" });
      for (const bad of [["default-src 'self'"], "x", { "two words": "b" }, { "x-a": 1 }, { "x-a": "" }]) {
        manifest({ sitePages: { headers: bad } });
        expect(readHeaders(folder)).toBeInstanceOf(Error);
      }
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});

describe("runCheckCli --header", () => {
  const io = (): CheckIo & { err: string[] } => {
    const err: string[] = [];
    return { cwd: process.cwd(), env: {}, stdout: () => {}, stderr: (text) => err.push(text), err };
  };

  it("refuses a bad header and a header with no --out", async () => {
    const bad = io();
    expect(await runCheckCli(["--out", ".", "--base", "/", "--header", "content-security-policy"], bad)).toBe(2);
    expect(bad.err.join("")).toContain("--header must be <name>: <value>");
    const noOut = io();
    expect(await runCheckCli(["--url", "http://127.0.0.1/", "--header", "x-a: b"], noOut)).toBe(2);
    expect(noOut.err.join("")).toContain("--header needs --out");
  });
});

describe("scrollGaps", () => {
  const code: Cut = { kind: "code", box: "pre#a", element: "pre#a", scrollWidth: 736, clientWidth: 302, text: "pnpm add" };
  const table: Cut = { kind: "table", box: "div.card", element: "table.api", scrollWidth: 736, clientWidth: 302, text: "run", deadCue: true };
  const clip: Cut = { kind: "clip", box: "div.x", element: "p", scrollWidth: 736, clientWidth: 302, text: "cut" };
  const view = (page: string, width: number, scheme: "light" | "dark", cut: Cut[]): ViewResult => ({
    page, width, scheme, ok: cut.length === 0, problems: [],
    measure: { innerWidth: width, scrollWidth: width, height: 900, text: 400, past: [], clipped: [], cut } as ViewResult["measure"],
  });

  it("gives each block one time, at its smallest width, and keeps the dead cue", () => {
    const gaps = scrollGaps({ views: [view("/", 400, "light", [code, table]), view("/", 360, "dark", [code]), view("/", 360, "light", [code, table])] });
    expect(gaps).toEqual([
      { page: "/", box: "pre#a", element: "pre#a", width: 360, deadCue: false },
      { page: "/", box: "div.card", element: "table.api", width: 360, deadCue: true },
    ]);
  });

  it("counts the same block on two pages two times", () => {
    expect(scrollGaps({ views: [view("/", 360, "light", [code]), view("/docs/", 360, "light", [code])] })).toHaveLength(2);
  });

  it("does not count a clip, a desktop view, or a view with no measure", () => {
    expect(scrollGaps({ views: [view("/", 360, "light", [clip]), view("/", PHONE_WIDTH, "light", [code]), { ...view("/", 360, "light", []), measure: undefined }] })).toEqual([]);
  });
});

describe("pageSlug", () => {
  it("names the pages", () => {
    expect(pageSlug("/")).toBe("home");
    expect(pageSlug("/releases/")).toBe("releases");
    expect(pageSlug("docs/a b/")).toBe("docs_a_b");
    expect(pageSlug("//a//b//")).toBe("a_b");
  });

  it("names a page of many slashes in linear time", () => {
    expect(pageSlug(`${"/".repeat(100_000)}x`)).toBe("x");
  });
});

describe("cell", () => {
  it("escapes the text for a Markdown table cell", () => {
    expect(cell("a|b \\| c <x>\nd")).toBe("a\\|b \\\\\\| c &lt;x&gt; d");
  });
});

describe("cutProblems", () => {
  const cut = (kind: Cut["kind"]): Cut => ({ kind, box: "div.card", element: "table.api", scrollWidth: 736, clientWidth: 302, text: "runMigrations" });

  it("tells the element, the box, the widths, the width of the view and the two fixes", () => {
    expect(cutProblems([{ ...cut("table"), deadCue: true }], 1280)).toEqual([]);
    expect(cutProblems([{ ...cut("table"), deadCue: true }], 360)[0]).toContain("The box has the class scroll-cue, but its computed style has no animation and no shade.");
    expect(cutProblems([cut("table")], 360)).toEqual([`a table goes out of view at 360 px: table.api in div.card: content of 736 px in a box of 302 px, "runMigrations". Make the table fit, give the box the class scroll-cue, or add data-overflow-ok to the box.`]);
    expect(cutProblems([cut("clip")], 400)).toEqual([`a box cuts text at 400 px: table.api in div.card: content of 736 px in a box of 302 px, "runMigrations". Make the content fit, or add data-overflow-ok to the box.`]);
  });
  it("names a code block in the text of its problem", () => {
    const code: Cut = { kind: "code", box: "pre#x", element: "pre#x", scrollWidth: 736, clientWidth: 302, text: "pnpm add" };
    expect(cutProblems([code], 360)).toEqual([`a code block goes out of view at 360 px: pre#x in pre#x: content of 736 px in a box of 302 px, "pnpm add". Make the lines fit, give the box the class scroll-cue, or add data-overflow-ok to the box.`]);
    expect(cutProblems([{ ...code, deadCue: true }], 360)[0]).toMatch(/^a code block goes out of view at 360 px: .* The box has the class scroll-cue, but its computed style has no animation and no shade\./);
    expect(cutProblems([code], PHONE_WIDTH)).toEqual([]);
  });

  it("reports a clip at each width, and a table in a scroller only on a phone", () => {
    expect(cutProblems([cut("clip")], 1280)).toHaveLength(1);
    expect(cutProblems([cut("table")], PHONE_WIDTH - 1)).toHaveLength(1);
    expect(cutProblems([cut("table")], PHONE_WIDTH)).toEqual([]);
    expect(cutProblems([], 360)).toEqual([]);
  });
});

describe("widthProblems", () => {
  const measure = (over: Partial<Measure>): Measure => ({ innerWidth: 360, scrollWidth: 360, height: 900, text: 10, past: [], clipped: [], cut: [], ...over });
  it("gives no problem for a view that fits", () => {
    expect(widthProblems(measure({}), 360)).toEqual([]);
  });
  it("gives each width problem of a measure, in order", () => {
    const cut: Cut = { kind: "clip", element: "p", box: "div#card", scrollWidth: 500, clientWidth: 300, text: "A long line" };
    expect(widthProblems(measure({ scrollWidth: 373, past: ["div.card"], clipped: ["textarea#ed"], cut: [cut] }), 360)).toEqual([
      "the page is wider than the screen: 373 > 360",
      "past the right edge: div.card",
      "a text area hides its text: textarea#ed",
      ...cutProblems([cut], 360),
    ]);
  });
});

describe("MEASURE", () => {
  it("is a valid script", () => {
    expect(() => new Script(MEASURE)).not.toThrow();
  });
  it("gets a whitespace class into the page, not a bare letter", () => {
    expect(MEASURE).toContain(String.raw`replace(/\s+/g, " ")`);
  });
});

describe("pageProbes", () => {
  it("gives probe to the first page and each entry of probes to its page, and no probe to the other pages", () => {
    expect(pageProbes({ pages: ["/", "/a/", "/b/"], probe: "home" })).toEqual(["home", undefined, undefined]);
    expect(pageProbes({ pages: ["/", "/a/", "/b/"], probe: "home", probes: { "/b/": "b" } })).toEqual(["home", undefined, "b"]);
    expect(pageProbes({ pages: ["/", "/a/"], probes: { "/": "first", "/a/": "a" } })).toEqual(["first", "a"]);
    expect(pageProbes({ pages: ["/", "/a/"] })).toEqual([undefined, undefined]);
  });

  it("refuses an entry for a page that the check does not open, and two probes for the first page", () => {
    expect(() => pageProbes({ pages: ["/"], probes: { "/nope/": "x" } })).toThrow("a probe names a page that the check does not open: /nope/");
    expect(() => pageProbes({ pages: ["/", "/a/"], probe: "home", probes: { "/": "first" } })).toThrow("the first page / has two probes");
  });
});

describe("noScriptFloor", () => {
  it("reads a whole number, 0 and off", () => {
    expect([noScriptFloor(undefined), noScriptFloor("120"), noScriptFloor(" 0 "), noScriptFloor("off")]).toEqual([undefined, 120, 0, false]);
  });
  it("gives an Error with the reason for a value that is not a whole number or off", () => {
    for (const value of ["", "-1", "1.5", "2e3", "ten", "OFF", "99999999999999999999"]) {
      const floor = noScriptFloor(value);
      expect(floor, value).toBeInstanceOf(Error);
      expect(floor instanceof Error ? floor.message : "", value).toContain("--no-script-chars must be a whole number of characters or off");
    }
  });
});

describe("runCheckCli", () => {
  const io = () => {
    const out: string[] = [];
    const err: string[] = [];
    return { out, err, io: { cwd: root, env: {}, stdout: (t: string) => void out.push(t), stderr: (t: string) => void err.push(t) } };
  };
  it("shows the help", async () => {
    const run = io();
    expect(await runCheckCli(["--help"], run.io)).toBe(0);
    expect(run.out.join("")).toContain("Usage: site-pages check");
    expect(run.out.join("")).toContain("--no-script-chars <n|off>");
    expect(run.out.join("").replaceAll(/\s+/g, " ")).toContain(`folder, else report before ${WIDE_FONT_FAILS_FROM} and fail from that day. --text-layout`);
  });
  it("refuses --no-script fail in a start with no measure of the text", async () => {
    const run = io();
    expect(await runCheckCli(["--url", "http://x/", "--no-script", "fail"], run.io)).toBe(2);
    expect(run.err.join("")).toContain("--no-script fail needs the command site-pages");
  });
  it("refuses a wrong command line with code 2", async () => {
    for (const argv of [[], ["--out", ".", "--url", "http://x/"], ["--out", "."], ["--url", "http://x/", "--widths", "10"], ["--url", "http://x/", "--schemes", "blue"], ["--url", "http://x/", "--probe", "no-such-file.js"], ["--url", "http://x/", "--call-limit", "0"], ["--url", "http://x/", "--call-limit", "1.5"], ["--url", "http://x/", "--call-limit", "x"], ["--url", "http://x/", "--no-script-chars", "some"], ["--url", "http://x/", "--no-script", "warn"], ["--nope"]]) {
      const run = io();
      expect(await runCheckCli(argv, run.io), argv.join(" ")).toBe(2);
      expect(run.err.join("")).toContain("site-pages check:");
    }
  });
  it("refuses a wrong --bare-errors, and a wrong field sitePages.bareErrors, with code 2", async () => {
    const run = io();
    expect(await runCheckCli(["--url", "http://x/", "--bare-errors", "warn"], run.io)).toBe(2);
    expect(run.err.join("")).toContain(`--bare-errors must be fail or report, not "warn"`);
    const folder = mkdtempSync(join(tmpdir(), "site-check-mode-"));
    try {
      writeFileSync(join(folder, "package.json"), JSON.stringify({ sitePages: { bareErrors: true } }));
      const field = io();
      expect(await runCheckCli(["--url", "http://x/"], { ...field.io, cwd: folder })).toBe(2);
      expect(field.err.join("")).toContain("the field sitePages.bareErrors of package.json must be fail or report, not true");
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it("refuses a wrong --wide-font, and a wrong field sitePages.wideFont, with code 2", async () => {
    const run = io();
    expect(await runCheckCli(["--url", "http://x/", "--wide-font", "warn"], run.io)).toBe(2);
    expect(run.err.join("")).toContain(`--wide-font must be fail, report or off, not "warn"`);
    const folder = mkdtempSync(join(tmpdir(), "site-check-mode-"));
    try {
      writeFileSync(join(folder, "package.json"), JSON.stringify({ sitePages: { wideFont: false } }));
      const field = io();
      expect(await runCheckCli(["--url", "http://x/"], { ...field.io, cwd: folder })).toBe(2);
      expect(field.err.join("")).toContain("the field sitePages.wideFont of package.json must be fail, report or off, not false");
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it("refuses a wrong --screen-budget, and a wrong field sitePages.screenBudget, with code 2", async () => {
    const cases: [string[], string][] = [
      [["--screen-budget", "/"], "--screen-budget must be <page>=<kind>:<count>"],
      [["--screen-budget", "/=pixels:3"], `the budget of / has the field "pixels"`],
      [["--screen-budget", "/nope/=words:1"], "the first-screen budget of /nope/ names a page that is not in --pages"],
      [["--screen-budget", "/=words:1", "--screen-budget", "/=links:1"], "--screen-budget gives two budgets for the page /"],
    ];
    for (const [extra, message] of cases) {
      const run = io();
      const argv = ["--url", "http://x/", "--pages", "/,/wide/", ...extra];
      expect(await runCheckCli(argv, run.io), argv.join(" ")).toBe(2);
      expect(run.err.join("")).toContain(message);
    }
    const folder = mkdtempSync(join(tmpdir(), "site-check-mode-"));
    try {
      writeFileSync(join(folder, "package.json"), JSON.stringify({ sitePages: { screenBudget: { "/": { words: -1 } } } }));
      const field = io();
      expect(await runCheckCli(["--url", "http://x/"], { ...field.io, cwd: folder })).toBe(2);
      expect(field.err.join("")).toContain("the field sitePages.screenBudget of package.json: the limit words of the budget of / must be a whole number from 0, not -1");
      writeFileSync(join(folder, "package.json"), JSON.stringify({ sitePages: { screenBudget: { "/about/": { words: 1 } } } }));
      const page = io();
      expect(await runCheckCli(["--url", "http://x/"], { ...page.io, cwd: folder })).toBe(2);
      expect(page.err.join("")).toContain("the first-screen budget of /about/ names a page that is not in --pages");
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it("refuses a wrong --page-probe with code 2 and tells why", async () => {
    writeFileSync(join(root, "page-probe.js"), `check("ok", true)`);
    const cases: [string[], string][] = [
      [["--page-probe", "/wide/"], "--page-probe must be <page>=<file>"],
      [["--page-probe", "=page-probe.js"], "--page-probe must be <page>=<file>"],
      [["--page-probe", "/nope/=page-probe.js"], "a probe names a page that the check does not open: /nope/"],
      [["--page-probe", "/wide/=no-such-file.js"], "the probe file no-such-file.js cannot be read"],
      [["--page-probe", "/wide/=page-probe.js", "--page-probe", "/wide/=page-probe.js"], "two probes for the page /wide/"],
      [["--probe", "page-probe.js", "--page-probe", "/=page-probe.js"], "the first page / has two probes"],
    ];
    for (const [extra, message] of cases) {
      const run = io();
      const argv = ["--url", "http://x/", "--pages", "/,/wide/", ...extra];
      expect(await runCheckCli(argv, run.io), argv.join(" ")).toBe(2);
      expect(run.err.join("")).toContain(message);
    }
  });
});

describe("checkSite when the browser does not start", () => {
  // Node is the browser here: it refuses the flags of Chromium and stops at once, so the launch throws.
  it("stops the server of out, so the check ends", async () => {
    const servers = (): number => process.getActiveResourcesInfo().filter((name) => name === "TCPServerWrap").length;
    const before = servers();
    const check = checkSite({ out: root, base: "/site/", pages: ["/"], widths: [360], schemes: ["light"], settleMs: 0, browser: process.execPath, timeoutMs: 10_000 });
    await expect(check).rejects.toThrow(/the browser (stopped|did not start)/);
    // The handle of a closed server goes some milliseconds after the close. A server that stays open does not go.
    await expect.poll(servers, { timeout: 3000, interval: 50 }).toBe(before);
  });
});

// In CI, a browser is necessary: a check with no browser must not pass in silence.
const browser = findBrowser();
if (browser === undefined && process.env["CI"]) throw new Error("CI has no Chromium browser for the tests of site-pages check");

describe.skipIf(browser === undefined)("checkSite in a browser", () => {
  const options = (pages: string[], extra: Partial<CheckOptions> = {}): CheckOptions => ({
    out: root,
    base: "/site/",
    pages,
    widths: [360, 1280],
    schemes: ["light", "dark"],
    settleMs: 100,
    timeoutMs: 30_000,
    // The pages of these tests are short. Only the test of the floor of text reads their HTML.
    noScriptChars: false,
    noScriptProblems,
    ...extra,
  });

  it("fails the first view of a page whose HTML, with no script, has no h1 or too little text", async () => {
    const result = await checkSite(options(["/script-app/", "/static-text/", "/noscript-text/"], { widths: [360, 1280], schemes: ["light"], noScript: "fail", noScriptChars: undefined }));
    const at = (page: string) => result.views.filter((view) => view.page === page).map((view) => view.problems);
    const noH1 = "with no script, the HTML of the page has no h1. Put the title of the page in an h1 of the HTML.";
    const short = "with no script, the HTML of the page has 0 characters of text, less than 200. Put the main text of the page in its HTML.";
    // The browser shows the text of the app, so only the read of the HTML fails, and only in the first view of the page.
    expect(at("/script-app/")).toEqual([[noH1, short], []]);
    expect(at("/static-text/")).toEqual([[], []]);
    // The text in noscript does not count.
    expect(at("/noscript-text/")[0]).toEqual(expect.arrayContaining([noH1, short]));
    expect(at("/noscript-text/")[1]).not.toContain(noH1);
    expect(result.ok).toBe(false);
  }, 120_000);

  it("only reports the same page by default, one time for each page, and does not read the HTML with off", async () => {
    const lines: string[] = [];
    const extra: Partial<CheckOptions> = { widths: [360, 1280], schemes: ["light"], noScriptChars: undefined, log: (line) => void lines.push(line) };
    const result = await checkSite(options(["/script-app/", "/static-text/"], extra));
    expect(result.ok).toBe(true);
    expect(result.views.map((view) => view.noScript?.length)).toEqual([2, undefined, undefined, undefined]);
    expect(lines.join("\n")).toContain("~ report only: with no script, the HTML of the page has no h1.");
    expect(summary(result)).toContain("The HTML of 1 page(s) has no h1 or too little text for a reader with no script. The check does not fail for it. From 2027-01-15");
    const off = await checkSite(options(["/script-app/"], { ...extra, noScript: "off" }));
    expect(off.views.every((view) => view.noScript === undefined)).toBe(true);
    // A start from the source with no install has no measure: the log tells it, and no view gets a problem.
    lines.length = 0;
    const none = await checkSite(options(["/script-app/"], { ...extra, noScript: "fail", noScriptProblems: undefined }));
    expect(none.ok).toBe(true);
    expect(lines.join("\n")).toContain("the check does not read the HTML for a reader with no script");
  }, 120_000);

  it("fails a table with the class of the cue when the served CSS gives no cue, and passes a clean copy", async () => {
    const result = await checkSite(options(["/dead-cue/", "/live-cue/"], { widths: [360], schemes: ["light"] }));
    const problems = (page: string) => result.views.find((view) => view.page === page)?.problems;
    expect(problems("/dead-cue/")?.join(" ")).toContain("The box has the class scroll-cue, but its computed style has no animation and no shade.");
    expect(problems("/live-cue/")).toEqual([]);
  }, 60_000);

  it("fails a site whose 404.html is the home page in the mode fail, and only reports it by default", async () => {
    const file = join(root, "404.html");
    writeFileSync(file, readFileSync(join(root, "index.html"), "utf8"));
    try {
      const lines: string[] = [];
      const one = { widths: [360], schemes: ["light"] as const, log: (line: string) => void lines.push(line) };
      const strict = await checkSite(options(["/"], { ...one, notFound: "fail" }));
      expect(strict.views.every((view) => view.ok)).toBe(true);
      expect(strict.ok).toBe(false);
      expect(lines.join("\n")).toContain("FAIL 404.html has no <meta");
      const open = await checkSite(options(["/"], one));
      expect(open.ok).toBe(true);
      expect(open.notFound?.problems.join(" ")).toContain("404.html has no <meta");
      expect(lines.join("\n")).toContain("~ report only: 404.html has no <meta");
    } finally {
      rmSync(file);
    }
  }, 60_000);

  it("fails a page that the content security policy of the headers breaks, and passes it with no policy", async () => {
    const policy = { "content-security-policy": "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self'" };
    const strict = await checkSite(options(["/policy/"], { widths: [360], schemes: ["light"], headers: policy }));
    expect(strict.views[0]?.problems.join(" ")).toContain("security: Connecting to 'data:text/plain,x' violates the following Content Security Policy directive: \"connect-src 'self'\"");
    const open = await checkSite(options(["/policy/"], { widths: [360], schemes: ["light"] }));
    expect(open.views[0]?.problems).toEqual([]);
  }, 60_000);

  it("fails a page whose worker the content security policy breaks", async () => {
    const policy = { "content-security-policy": "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self'" };
    const strict = await checkSite(options(["/policy-worker/"], { widths: [360], schemes: ["light"], headers: policy }));
    expect(strict.views[0]?.problems.join(" ")).toContain("security: Connecting to 'data:text/plain,x' violates the following Content Security Policy directive: \"connect-src 'self'\"");
    const open = await checkSite(options(["/policy-worker/"], { widths: [360], schemes: ["light"] }));
    expect(open.views[0]?.problems).toEqual([]);
  }, 60_000);

  it("tries a view whose page does not answer again in a new browser, fails it when it hangs again, and checks the next view in a new browser", async () => {
    // The probe blocks the page at each try, so each later call of that browser gets no reply.
    // The call with no reply is Runtime.evaluate, or Page.navigate on a slow runner (CI on 12-06), so the test takes either.
    const noReply = /the browser did not answer (Runtime\.evaluate|Page\.navigate) in 2000 ms/;
    const lines: string[] = [];
    const result = await checkSite(options(["/", "/scroller/"], { widths: [360], schemes: ["light"], probes: { "/": "for (;;) {}" }, callMs: 2_000, log: (line) => lines.push(line) }));
    expect(result.views).toHaveLength(2);
    const [hung, next] = result.views;
    expect(hung).toMatchObject({ page: "/", width: 360, ok: false });
    expect(hung?.problems.join(" ")).toMatch(noReply);
    expect(hung?.retried?.join(" ")).toMatch(noReply);
    expect(next).toMatchObject({ page: "/scroller/", width: 360, ok: true, problems: [] });
    expect(next?.retried).toBeUndefined();
    expect(lines).toContain("the browser did not answer at / 360 light: the check starts a new browser and tries the view again");
    expect(lines).toContain("the browser did not answer again at / 360 light: the check starts a new browser");
    expect(summary(result)).toContain("1 of 2 views passed, at ");
    expect(summary(result)).not.toContain("on a second try");
    expect(summary(result)).toContain("| `/` | 360 | light | **fail** (retried) |");
  }, 60_000);

  it("passes a view whose page hangs only at the first try, and marks it as retried", async () => {
    // The first answer gives a page that blocks itself after its load. Each later answer gives a good page. The check
    // does not read the HTML (noScriptChars: false): that read also comes after the load, so the first call that waits
    // is then Network.getResponseBody or Runtime.evaluate, by a race.
    let answers = 0;
    const server = createServer((request, response) => {
      if (request.url !== "/") {
        response.writeHead(204).end();
        return;
      }
      answers += 1;
      const hang = answers === 1 ? `<script>addEventListener("load", () => setTimeout(() => { for (;;) {} }));</script>` : "";
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(page(`<h1>Home</h1><p>A page</p>${hang}`, `<link rel="icon" href="data:,">`));
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    try {
      const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
      const lines: string[] = [];
      const result = await checkSite({ url, pages: ["/"], widths: [360], schemes: ["light"], settleMs: 0, timeoutMs: 30_000, callMs: 2_000, noScriptChars: false, log: (line) => lines.push(line) });
      expect(result.ok).toBe(true);
      expect(result.views).toHaveLength(1);
      expect(result.views[0]).toMatchObject({ page: "/", width: 360, ok: true, problems: [] });
      expect(result.views[0]?.retried?.join(" ")).toMatch(/the browser did not answer Runtime\.evaluate in 2000 ms/);
      expect(answers).toBe(2);
      expect(lines).toContain("the browser did not answer at / 360 light: the check starts a new browser and tries the view again");
      expect(lines.some((line) => line.startsWith("PASS (retried) / 360 light"))).toBe(true);
      expect(summary(result)).toContain(`1 of 1 views passed, at ${url}. 1 of them passed only on a second try, after the browser did not answer.`);
      expect(summary(result)).toContain("| `/` | 360 | light | pass (retried) |");
    } finally {
      await new Promise((done) => server.close(done));
    }
  }, 60_000);

  it("passes a good page and writes a screenshot of each view", async () => {
    const shots = join(root, "..", `${root.split(/[\\/]/).pop()}-shots`);
    try {
      const result = await checkSite(options(["/", "/scroller/"], { shots }));
      expect(result.views.map((view) => view.problems)).toEqual([[], [], [], [], [], [], [], []]);
      expect(result.ok).toBe(true);
      for (const name of ["home-360-light", "home-360-dark", "home-1280-light", "scroller-360-dark"]) expect(existsSync(join(shots, `${name}.png`)), name).toBe(true);
      const png = readFileSync(join(shots, "home-360-light.png"));
      expect(png.readUInt32BE(16)).toBe(360);
      expect(JSON.parse(readFileSync(join(shots, "report.json"), "utf8")).ok).toBe(true);
      expect(readFileSync(join(shots, "summary.md"), "utf8")).toContain("8 of 8 views passed");
    } finally {
      rmSync(shots, { recursive: true, force: true });
    }
  }, 120_000);

  it("finds each error text outside an error view, also one that shows for a short time, and fails it only in the mode fail", async () => {
    const pages = ["/bare-error/", "/error-texts-ok/"];
    const failing = await checkSite(options(pages, { widths: [360], schemes: ["light"], bareErrors: "fail" }));
    const [bare, fine] = failing.views;
    expect(bare?.bareErrors).toEqual([
      `p#static: "TypeError: Failed to fetch"`,
      `p#later: "RangeError: too far"`,
      `p#flash: "Cannot read properties of undefined (reading 'id')"`,
    ]);
    expect(bare?.problems).toContain(`an error text with no error view: p#static: "TypeError: Failed to fetch"`);
    expect(bare?.ok).toBe(false);
    expect(fine).toMatchObject({ ok: true, problems: [] });
    expect(fine?.bareErrors).toBeUndefined();

    const reporting = await checkSite(options(pages, { widths: [360], schemes: ["light"] }));
    expect(reporting.ok).toBe(true);
    expect(reporting.views[0]?.bareErrors).toHaveLength(3);
    expect(summary(reporting)).toContain("1 of 2 views show an error text with no error view. The check does not fail");
    expect(summary(reporting)).toContain(`- \`/bare-error/\`: p#static: "TypeError: Failed to fetch"`);
    expect(summary(failing)).not.toContain("views show an error text");
  }, 120_000);

  it("finds the word null or undefined on a page only when a site asks for it, and fails it only in the mode fail", async () => {
    const pages = ["/null-text/", "/null-text-ok/"];
    const failing = await checkSite(options(pages, { widths: [360], schemes: ["light"], nullText: "fail" }));
    const [nulls, fine] = failing.views;
    const problem = (text: string): string => `the page shows the word null or undefined: ${text}. Give a text for the empty value, or add data-null-ok to the element.`;
    expect(nulls?.nullText).toEqual([`p#owner "Owner: null"`, `p#later "null"`, `b "undefined items"`, `input#name "undefined"`].map(problem));
    expect(nulls?.problems).toEqual(nulls?.nullText);
    expect(fine).toMatchObject({ ok: true, problems: [] });
    expect(fine?.nullText).toBeUndefined();
    expect(summary(failing)).not.toContain("views show the word null");

    const reporting = await checkSite(options(pages, { widths: [360], nullText: "report" }));
    expect(reporting.ok).toBe(true);
    expect(reporting.views[0]?.nullText).toHaveLength(4);
    expect(reporting.views.filter((view) => view.scheme === "dark").every((view) => view.nullText === undefined)).toBe(true);
    expect(summary(reporting)).toContain("1 of 4 views show the word null or undefined. The check does not fail");

    // A probe that fails is a problem of the probe, so the mode report keeps the view green
    const broken = await checkSite(options(["/null-text-broken/"], { widths: [360], schemes: ["light"], nullText: "report" }));
    expect(broken.views[0]).toMatchObject({ ok: true, problems: [], nullText: [expect.stringMatching(/^the null probe failed: [^]*no placeholder/)] });

    const byDefault = await checkSite(options(pages, { widths: [360], schemes: ["light"] }));
    expect(byDefault.views.every((view) => view.ok && view.nullText === undefined)).toBe(true);
  }, 120_000);

  it("finds a page that fits only in its own font, fails it only in the mode fail, and passes a word with a place to break", async () => {
    const pages = ["/fonts-only/", "/fonts-any/"];
    const reporting = await checkSite(options(pages, { widths: [360] }));
    expect(reporting.ok).toBe(true);
    const [only, any] = reporting.views;
    expect(only).toMatchObject({ page: "/fonts-only/", scheme: "light", ok: true, problems: [] });
    expect(only?.wideFont?.[0]).toMatch(/^the page is wider than the screen: \d+ > 360$/);
    expect(any?.wideFont).toBeUndefined();
    // The fonts do not depend on the scheme: the pass runs in the first scheme only.
    expect(reporting.views.filter((view) => view.scheme === "dark").every((view) => view.wideFont === undefined)).toBe(true);
    expect(summary(reporting)).toContain("1 of 4 views fit only by the width of their fonts: in a wide font, they do not fit.");
    expect(summary(reporting)).toMatch(/- `\/fonts-only\/` at 360 px: the page is wider than the screen: \d+ &gt; 360/);
    expect(summary(reporting)).toContain(`From ${WIDE_FONT_FAILS_FROM}, it fails a site that gives no mode for the wide font.`);

    const failing = await checkSite(options(pages, { widths: [360], schemes: ["light"], wideFont: "fail" }));
    expect(failing.ok).toBe(false);
    expect(failing.views[0]?.problems.join(" ")).toMatch(/in a wide font: the page is wider than the screen: \d+ > 360/);
    expect(failing.views[1]).toMatchObject({ ok: true, problems: [] });
    expect(summary(failing)).not.toContain("fit only by the width of their fonts");

    const off = await checkSite(options(pages, { widths: [360], schemes: ["light"], wideFont: "off" }));
    expect(off.views.every((view) => view.ok && view.wideFont === undefined)).toBe(true);
  }, 120_000);

  it("finds a text past the left edge, two texts that overlap and a cut placeholder, fails them only in the mode fail, and passes texts that a page hides or covers on purpose", async () => {
    const pages = ["/text-faults/", "/text-traps/"];
    const failing = await checkSite(options(pages, { widths: [360], schemes: ["light"], textLayout: "fail" }));
    const [faults, traps] = failing.views;
    expect(faults?.textLayout).toEqual([
      expect.stringMatching(/^text starts past the left edge of the screen: p "Text that starts left" from -\d+\./),
      expect.stringMatching(/^text starts past the left edge of the screen: p "In a shadow root" from -\d+\./),
      expect.stringMatching(/^two texts overlap: span "a badge that spills out" on div "the next column" at \d+,\d+\./),
      expect.stringMatching(/^a field cuts its placeholder: input#find "Find a target by its name": \d+ px of text in \d+ px\./),
    ]);
    expect(faults?.problems).toEqual(faults?.textLayout);
    expect(faults?.ok).toBe(false);
    expect(traps).toMatchObject({ ok: true, problems: [] });
    expect(traps?.textLayout).toBeUndefined();

    const reporting = await checkSite(options(pages, { widths: [360] }));
    expect(reporting.ok).toBe(true);
    expect(reporting.views[0]?.textLayout).toHaveLength(4);
    // The places of texts do not depend on the scheme: the probe runs in the first scheme only.
    expect(reporting.views.filter((view) => view.scheme === "dark").every((view) => view.textLayout === undefined)).toBe(true);
    expect(summary(reporting)).toContain("1 of 4 views have a text past the left edge of the screen, a text on a text, or a cut placeholder. The check does not fail");
    expect(summary(failing)).not.toContain("views have a text past the left edge");

    const off = await checkSite(options(pages, { widths: [360], schemes: ["light"], textLayout: "off" }));
    expect(off.views.every((view) => view.ok && view.textLayout === undefined)).toBe(true);
  }, 120_000);

  it("counts the words, controls, links and label words of the first screen, and holds the budget of a page", async () => {
    const counts = { words: 15, controls: 2, links: 2, labels: 12 };
    const exact = { page: "/screen/", limits: counts, exact: true };
    const lines: string[] = [];
    const result = await checkSite(options(["/screen/", "/scroller/"], { screenBudgets: [exact], log: (line) => lines.push(line) }));
    const screens = result.views.filter((view) => view.page === "/screen/");
    // The counts do not depend on the scheme, so only the first scheme has them.
    expect(screens.map((view) => [view.width, view.scheme, view.screen?.counts])).toEqual([
      [360, "light", counts],
      [360, "dark", undefined],
      [1280, "light", counts],
      [1280, "dark", undefined],
    ]);
    const [first] = screens;
    expect(first?.screen?.items.words).toEqual(["Screen", "One", "two", "three", "Copy", "Top", "Find", "a", "word", "Shown", "line", "Shadow", "link", "up", "one"]);
    expect(first?.screen?.items.labels).toEqual(["Skip", "to", "the", "list", "copy", "the", "text", "Go", "up", "a", "small", "map"]);
    expect(first?.screen?.items.links).toEqual(["#top", "#s"]);
    // A page with no budget gets its counts too, so a site can choose a budget from them.
    expect(result.views.find((view) => view.page === "/scroller/")?.screen?.counts.words).toBeGreaterThan(0);
    expect(result.ok).toBe(true);
    expect(result.screens).toEqual([expect.objectContaining({ page: "/screen/", ok: true, largest: counts })]);
    expect(lines).toContain("PASS first screen /screen/ (exact): words 15/15, controls 2/2, links 2/2, labels 12/12");
    expect(summary(result)).toContain("| `/screen/` (exact) | 15/15 | 2/2 | 2/2 | 12/12 | pass |");

    const over = await checkSite(options(["/screen/"], { widths: [360], schemes: ["light"], screenBudgets: [{ page: "/screen/", limits: { words: 10, links: 3 }, exact: true }] }));
    expect(over.ok).toBe(false);
    expect(over.views[0]?.ok).toBe(true);
    expect(over.screens?.[0]?.problems).toEqual([
      `the first screen of /screen/ at 360 px has 15 words, over the budget of 10: "Screen", "One", "two", "three", "Copy", "Top", "Find", "a" and 7 more`,
      "the first screen of /screen/ has at most 2 links, under the budget of 3: lower the budget to 2, so the gain holds",
    ]);
    expect(summary(over)).toContain("| `/screen/` (exact) | 15/10 | 2 | 2/3 | 12 | **fail**<br>the first screen");
    await expect(checkSite(options(["/screen/"], { screenBudgets: [{ page: "/about/", limits: { words: 1 }, exact: false }] }))).rejects.toThrow("the first-screen budget of /about/ names a page that the check does not open");
  }, 120_000);

  it("fails each kind of problem", async () => {
    const result = await checkSite(options(["/wide/", "/broken/", "/throws/", "/empty/", "/clip/", "/module/", "/nothing/"], { widths: [360], schemes: ["light"] }));
    const problems = Object.fromEntries(result.views.map((view) => [view.page, view.problems.join("\n")]));
    expect(result.ok).toBe(false);
    expect(problems["/wide/"]).toMatch(/wider than the screen: 9\d\d > 360/);
    expect(problems["/wide/"]).toContain("past the right edge: div#wide");
    expect(problems["/broken/"]).toContain("console.error: bad thing");
    expect(problems["/broken/"]).toMatch(/HTTP 404: .*missing\.png/);
    expect(problems["/throws/"]).toContain("exception: Error: boom");
    expect(problems["/empty/"]).toContain("the page shows no text");
    expect(problems["/clip/"]).toContain("a text area hides its text: textarea#ed");
    expect(problems["/module/"]).toContain("console.error: failed to load script: page.js");
    expect(problems["/nothing/"]).toMatch(/HTTP 404: .*\/nothing\//);
  }, 120_000);

  it("counts a fixed box only for the text past the edge", async () => {
    const result = await checkSite(options(["/fixed-empty/", "/fixed-text/"], { widths: [360], schemes: ["light"] }));
    const problems = Object.fromEntries(result.views.map((view) => [view.page, view.problems.join("\n")]));
    expect(problems["/fixed-empty/"]).toBe("");
    expect(problems["/fixed-text/"]).toContain("past the right edge: aside#over");
  }, 120_000);

  it("does not count a refused request to a path of another site that the page names", async () => {
    const result = await checkSite(options(["/other-sites/"], { widths: [360], schemes: ["light"] }));
    expect(result.views[0]?.problems).toEqual([]);
  }, 120_000);

  it("counts each other refused request, also on a page that names other sites", async () => {
    const result = await checkSite(options(["/other-sites-own/", "/other-sites-none/", "/other-sites-bad/"], { widths: [360], schemes: ["light"] }));
    const problems = Object.fromEntries(result.views.map((view) => [view.page, view.problems.join("\n")]));
    expect(problems["/other-sites-own/"]).toMatch(/HTTP 404: .*missing\.png/);
    expect(problems["/other-sites-own/"]).not.toContain("other-one");
    expect(problems["/other-sites-none/"]).toMatch(/HTTP 404: .*other-one/);
    expect(problems["/other-sites-bad/"]).toContain("Invalid regular expression");
  }, 120_000);

  it("finds the two real faults: an API table in a scroller at the phone widths", async () => {
    const result = await checkSite(options(["/api-card/", "/api-stacked/", "/grid/"], { widths: [360, 400, 1280], schemes: ["light"] }));
    const at = (page: string, width: number) => result.views.find((view) => view.page === page && view.width === width)?.problems ?? [];
    expect(at("/api-card/", 360)).toHaveLength(1);
    expect(at("/api-card/", 360)[0]).toMatch(/^a table goes out of view at 360 px: table\.api-table in div\.table-scroll: content of 736 px in a box of 344 px, "/);
    expect(at("/api-card/", 400)[0]).toMatch(/at 400 px: .* a box of 384 px/);
    expect(at("/api-stacked/", 360)).toHaveLength(1);
    expect(at("/api-stacked/", 360)[0]).toMatch(/^a table goes out of view at 360 px: table\.stacked in div\.table-scroll: content of 736 px/);
    expect(at("/grid/", 360)[0]).toContain("a table goes out of view at 360 px: div in div#sc");
    expect(at("/api-card/", 1280)).toEqual([]);
    expect(at("/api-stacked/", 1280)).toEqual([]);
    const report = summary(result);
    expect(report).toContain("| `/api-card/` | 360 | light | **fail** | a table goes out of view at 360 px: table.api-table");
  }, 120_000);

  it("finds a box that cuts text at each width, also around a scroller", async () => {
    const result = await checkSite(options(["/clip-table/", "/clip-text/", "/clip-scroller/"], { widths: [360, 1280], schemes: ["light"] }));
    const at = (page: string, width: number) => result.views.find((view) => view.page === page && view.width === width)?.problems.join("\n") ?? "";
    expect(at("/clip-table/", 360)).toMatch(/a box cuts text at 360 px: td in div#card: content of 7\d\d px in a box of 344 px, "A long sentence/);
    expect(at("/clip-table/", 1280)).toBe("");
    expect(at("/clip-text/", 360)).toContain("a box cuts text at 360 px: p#line in div#card");
    expect(at("/clip-text/", 1280)).toContain("a box cuts text at 1280 px: p#line in div#card");
    expect(at("/clip-scroller/", 360)).toContain("a box cuts text at 360 px: p in div#card");
  }, 120_000);

  it("finds a code block wider than its box with no cue on a phone, and a dead cue on a code block", async () => {
    const result = await checkSite(options(["/wide-code/", "/dead-code-cue/"], { widths: [360, 1280], schemes: ["light"] }));
    const at = (page: string, width: number) => result.views.find((view) => view.page === page && view.width === width);
    expect(at("/wide-code/", 360)?.problems.join(" ")).toContain("a code block goes out of view at 360 px: pre#wide-code in pre#wide-code");
    expect(at("/wide-code/", 1280)?.problems).toEqual([]);
    expect(at("/wide-code/", 1280)?.measure?.cut[0]).toMatchObject({ kind: "code", element: "pre#wide-code", box: "pre#wide-code" });
    expect(at("/dead-code-cue/", 360)?.problems.join(" ")).toContain("a code block goes out of view at 360 px: pre.scroll-cue in pre.scroll-cue");
    expect(at("/dead-code-cue/", 360)?.problems.join(" ")).toContain("The box has the class scroll-cue, but its computed style has no animation and no shade.");
  }, 120_000);

  it("reports a table in a scroller on a desktop in the measure, not as a problem", async () => {
    const result = await checkSite(options(["/wide-table/"], { schemes: ["light"] }));
    const [phone, desktop] = result.views;
    expect(phone?.problems.join("\n")).toContain("a table goes out of view at 360 px");
    expect(desktop?.problems).toEqual([]);
    expect(desktop?.measure?.cut[0]).toMatchObject({ kind: "table", element: "table", scrollWidth: 2000, clientWidth: 1264 });
  }, 120_000);

  it("uses a tolerance of 1 px", async () => {
    const result = await checkSite(options(["/over-1px/", "/under-1px/"], { widths: [360], schemes: ["light"], wideFont: "off" }));
    expect(result.views[0]?.problems.join("\n")).toContain("a box cuts text at 360 px: span#text in div#box");
    expect(result.views[1]?.problems).toEqual([]);
  }, 120_000);

  it("passes a scroller that is meant to scroll, an ellipsis, a screen-reader element, a hidden element and a decoration", async () => {
    const result = await checkSite(options(["/fine/"], { widths: [360, 400, 1280] }));
    expect(result.views.map((view) => view.problems)).toEqual([[], [], [], [], [], []]);
    expect(result.views.every((view) => view.measure?.cut.length === 0)).toBe(true);
  }, 120_000);

  it("runs the probe on the first page at each width, and fails a failed check", async () => {
    const good = await checkSite(options(["/", "/wide/"], { schemes: ["light"], probe: `click("#go"); check("the button writes done", await until(() => $("#out").textContent === "done"), $("#out").textContent);` }));
    expect(good.views.map((view) => view.probe?.length ?? 0)).toEqual([1, 1, 0, 0]);
    expect(good.views[0]?.ok).toBe(true);
    const bad = await checkSite(options(["/"], { widths: [1280], schemes: ["light"], probe: `check("a missing thing", $("#missing"), "no #missing")` }));
    expect(bad.views[0]?.problems).toEqual(["probe: a missing thing (no #missing)"]);
    const thrown = await checkSite(options(["/"], { widths: [1280], schemes: ["light"], probe: `click("#missing")` }));
    expect(thrown.views[0]?.problems.join("\n")).toContain("probe: the probe runs to its end (Error: no element: #missing");
    const none = await checkSite(options(["/"], { widths: [1280], schemes: ["light"], probe: `await wait(1)` }));
    expect(none.views[0]?.problems).toEqual(["the probe made no check"]);
  }, 120_000);

  it("gives a probe trusted mouse input, so a click moves the focus", async () => {
    const probe = `check("the page has the focus", document.hasFocus()); await mouse.click("#menu"); check("a click moves the focus to the button", document.activeElement === $("#menu"), document.activeElement && document.activeElement.tagName); check("the click is trusted", $("#out").textContent === "true mouse", $("#out").textContent);`;
    const good = await checkSite(options(["/focus-good/"], { widths: [1280], schemes: ["light"], probe }));
    expect(good.views[0]?.problems).toEqual([]);
    expect(good.views[0]?.probe?.map((entry) => entry.ok)).toEqual([true, true, true]);
  }, 120_000);

  it("fails a page whose click does not move the focus, and the click of a script does not tell it", async () => {
    const press = `await mouse.click("#menu"); check("a click moves the focus to the button", document.activeElement === $("#menu"), document.activeElement && document.activeElement.tagName);`;
    const bug = await checkSite(options(["/focus-bug/"], { widths: [1280], schemes: ["light"], probe: press }));
    expect(bug.views[0]?.ok).toBe(false);
    expect(bug.views[0]?.problems).toEqual(["probe: a click moves the focus to the button (BODY)"]);
    // The click of a script moves the focus on no page, so it fails the good page too: only the trusted click tells the two pages apart.
    const synthetic = await checkSite(options(["/focus-good/"], { widths: [1280], schemes: ["light"], probe: `click("#menu"); check("a click moves the focus to the button", document.activeElement === $("#menu"))` }));
    expect(synthetic.views[0]?.problems).toEqual(["probe: a click moves the focus to the button"]);
  }, 120_000);

  it("gives a probe a trusted tap, and fails a press on a button that another element covers", async () => {
    const tap = await checkSite(options(["/focus-good/"], { widths: [360], schemes: ["light"], probe: `await touchscreen.tap("#menu"); check("the tap is a trusted click of a touch", $("#out").textContent === "true touch", $("#out").textContent); check("the tap moves the focus", document.activeElement === $("#menu"));` }));
    expect(tap.views[0]?.problems).toEqual([]);
    const covered = await checkSite(options(["/covered/"], { widths: [1280], schemes: ["light"], probe: `await mouse.click("#menu"); check("not reached", true)` }));
    expect(covered.views[0]?.problems.join("\n")).toContain("a person cannot press button#menu: div covers its middle");
  }, 120_000);

  it("ends the touch emulation at the end of a view, so a later view has no touch screen", async () => {
    const probe = `check("no touch screen at the start", navigator.maxTouchPoints === 0, navigator.maxTouchPoints); await touchscreen.tap("#menu");`;
    const result = await checkSite(options(["/focus-good/"], { widths: [1200, 1280], schemes: ["light"], probe }));
    expect(result.views.map((view) => view.problems)).toEqual([[], []]);
  }, 120_000);

  it("runs the probe of each page on its page, fails the page whose probe fails, and runs no probe on a page with no entry", async () => {
    const result = await checkSite(
      options(["/", "/wide/", "/scroller/"], {
        widths: [1280],
        probe: `click("#go"); check("the button writes done", await until(() => $("#out").textContent === "done"));`,
        probes: { "/wide/": `check("the wide block is narrow", $("#wide").offsetWidth < 500, String($("#wide").offsetWidth))` },
      }),
    );
    expect(result.views.map((view) => [view.page, view.scheme, view.probe?.length ?? 0])).toEqual([
      ["/", "light", 1],
      ["/", "dark", 0],
      ["/wide/", "light", 1],
      ["/wide/", "dark", 0],
      ["/scroller/", "light", 0],
      ["/scroller/", "dark", 0],
    ]);
    expect(result.ok).toBe(false);
    expect(result.views.filter((view) => !view.ok).map((view) => [view.page, view.problems])).toEqual([["/wide/", ["probe: the wide block is narrow (900)"]]]);
    expect(summary(result)).toContain("| `/wide/` | 1280 | light | **fail** (probe 0/1) | probe: the wide block is narrow (900) |");
  }, 120_000);

  it("scrolls to the end before the measure, so an island below the first screen starts and its content counts", async () => {
    const result = await checkSite(options(["/island-below/"], { schemes: ["light"] }));
    const at = (width: number) => result.views.find((view) => view.width === width)?.problems ?? [];
    expect(at(360).join("\n")).toMatch(/wider than the screen|past the right edge/);
    expect(at(360).join("\n")).not.toContain("an island did not start");
    expect(at(1280)).toEqual([]);
  }, 120_000);

  it("fails an island that does not start in the time limit, and does not wait for a hidden island or an island of another media query", async () => {
    const result = await checkSite(options(["/island-stuck/"], { widths: [360], schemes: ["light"], islandMs: 500 }));
    expect(result.views[0]?.problems).toEqual(["an island did not start in 500 ms after a scroll to the end: load.js (client:load)"]);
  }, 120_000);
});
