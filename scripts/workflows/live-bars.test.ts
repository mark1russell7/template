// Tests of the list of the bars of the live sites (live-bars.ts): the state of a site, the mode of its check, the table, the
// exit code, and the count in a real browser on a local server. The browser tests skip on a computer with no browser.
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { findBrowser, launch, type Browser } from "../../packages/site-pages/src/check/browser.ts";
import { exitOf, gateOf, liveState, liveTable, readPage, type Bar, type LiveSite, type PageBars } from "./live-bars.ts";

const SHARED_BAR: Bar = { name: "nav.spb", shared: true };
const OWN_BAR: Bar = { name: "header.top", shared: false };
/** The first bar is the shared bar, and each other bar is a header of the site. */
const view = (count: number): Bar[] => [SHARED_BAR, ...Array<Bar>(9).fill(OWN_BAR)].slice(0, count);
const bars = (desktop: number, phone = desktop, page = "/"): PageBars => ({ page, desktop: view(desktop), phone: view(phone) });
const site = (name: string, pages: PageBars[]): LiveSite => ({ owner: "o", name, url: `https://o.github.io/${name}/`, pages, shared: true, gate: "report" });

test("the worst page and the worst width decide the state of a site", () => {
  assert.equal(liveState([bars(1)]), "shared");
  assert.equal(liveState([bars(1), { page: "/a/", desktop: [SHARED_BAR], phone: [OWN_BAR] }]), "own");
  assert.equal(liveState([bars(1), bars(1, 2)]), "two");
  assert.equal(liveState([bars(1), bars(1, 0)]), "none");
  assert.equal(liveState([bars(0), bars(2)]), "two");
  assert.equal(liveState([bars(1), { page: "/a/", noRead: "HTTP 404" }]), "no-read");
  assert.equal(liveState([]), "no-read");
});

test("gateOf reads sitePages.oneBar, and gives the default of the check for each other text", () => {
  assert.equal(gateOf('{"sitePages": {"oneBar": "fail"}}'), "fail");
  assert.equal(gateOf('{"sitePages": {"oneBar": "off"}}'), "off");
  for (const text of [null, undefined, "{", "[]", "{}", '{"sitePages": {"oneBar": true}}']) assert.equal(gateOf(text), "report");
});

test("the table counts each state, and names the page only when the counts of two pages are different", () => {
  const table = liveTable([site("a", [bars(1), bars(1, 1, "/status/")]), site("b", [bars(2, 1), bars(1, 1, "/status/")]), site("c", [bars(0)]), site("d", [{ page: "/", noRead: "HTTP 500" }])]);
  assert.match(table, /^4 live sites: 1 have the shared bar one time, 1 have two bars or more, 0 have only their own header, 1 have a page with no bar, 1 have no read\./);
  assert.match(table, /o\/a\]\(https:\/\/o\.github\.io\/a\/\) \| shared \| 1 \| 1 \| nav\.spb \| yes \| report \|/);
  assert.match(table, /\| two \| \/ 2, \/status\/ 1 \| 1 \|/);
  assert.match(table, /\| no-read \| no read \| no read \| HTTP 500 \|/);
});

test("a site with no read always fails, and a wrong count fails only with the check", () => {
  assert.equal(exitOf([site("a", [bars(2)])], false), 0);
  assert.equal(exitOf([site("a", [bars(2)])], true), 1);
  assert.equal(exitOf([site("a", [bars(1)])], true), 0);
  assert.equal(exitOf([site("a", [{ page: "/", desktop: [OWN_BAR], phone: [OWN_BAR] }])], true), 1);
  assert.equal(exitOf([site("a", [{ page: "/", noRead: "HTTP 500" }])], false), 1);
});

const executable = findBrowser();
const skip = executable === undefined ? "this computer has no browser" : false;
const SHARED = `<nav data-site-bar style="height: 40px">Shared</nav>`;
const OWN = `<header class="own">Own</header>`;
const PAGES: Readonly<Record<string, string>> = {
  "/app/": `${SHARED}<main>One</main>`,
  "/app/two/": `${SHARED}${OWN}<main>Two</main>`,
  "/app/phone/": `${SHARED}<style>@media (min-width: 600px) { .own { display: none } }</style>${OWN}<main>Two on a phone</main>`,
  "/app/late/": `<main>Late</main><script>setTimeout(() => document.body.insertAdjacentHTML("afterbegin", ${JSON.stringify(SHARED)}), 400)</script>`,
  "/app/own/": `${OWN}<main>Own</main>`,
  "/app/in-head/": `<header class="holds">${SHARED}</header><main>The shared bar in a header</main>`,
  "/app/none/": `<main>None</main>`,
};
let server: Server;
let browser: Browser | undefined;
let home = "";

before(async () => {
  server = createServer((request, response) => {
    // This page never gets a reply, as on a network that drops the packets
    if (request.url === "/app/hang/") return;
    const body = PAGES[request.url ?? ""];
    response.writeHead(body === undefined ? 404 : 200, { "content-type": "text/html" });
    response.end(`<!doctype html><meta name="viewport" content="width=device-width"><body>${body ?? OWN}`);
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  home = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}/app/`;
  if (executable === undefined) return;
  browser = await launch(executable);
  await browser.page.send("Page.enable");
});
after(async () => {
  await browser?.close();
  server.closeAllConnections();
  await new Promise((done) => server.close(done));
});

test("the browser counts the bars of a live page at the two widths", { skip }, async () => {
  assert.ok(browser);
  const read = async (page: string): Promise<[number, number] | string> => {
    const row = await readPage(browser!.page, home, page, { loadMs: 1500, settleMs: 1000, sameMs: 300 });
    return "noRead" in row ? row.noRead : [row.desktop.length, row.phone.length];
  };
  assert.deepEqual(await read("/"), [1, 1]);
  assert.deepEqual(await read("/two/"), [2, 2]);
  assert.deepEqual(await read("/phone/"), [1, 2]);
  assert.deepEqual(await read("/late/"), [1, 1]);
  assert.deepEqual(await read("/none/"), [0, 0]);
  const state = async (page: string): Promise<string> => liveState([await readPage(browser!.page, home, page, { loadMs: 1500, settleMs: 1000, sameMs: 300 })]);
  assert.equal(await state("/"), "shared");
  assert.equal(await state("/in-head/"), "shared");
  assert.equal(await state("/own/"), "own");
  // A 404 page has a header too. Its bar is not a bar of the site
  assert.equal(await read("/missing/"), "HTTP 404");
  assert.match(String(await read("/hang/")), /loadEventFired/);
  // The page after a page with no reply has a read
  assert.deepEqual(await read("/"), [1, 1]);
});
