// Tests of the list of the bars of the live sites (live-bars.ts): the state of a site, the mode of its check, the table, the
// exit code, the command with a false GitHub, and the count in a real browser on a local server. The browser test skips on a
// computer with no browser, but not in CI.
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { findBrowser, launch } from "../../packages/site-pages/src/check/browser.ts";
import { exitOf, gateOf, liveState, liveTable, main, pageReader, type Bar, type LiveSite, type Outside, type PageBars } from "./live-bars.ts";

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

test("gateOf tells the default of the check from a wrong value and from a file with no read", () => {
  assert.equal(gateOf('{"sitePages": {"oneBar": "fail"}}'), "fail");
  assert.equal(gateOf('{"sitePages": {"oneBar": "off"}}'), "off");
  for (const text of [null, "{", "[]", "{}", '{"sitePages": {}}', '{"sitePages": true}']) assert.equal(gateOf(text), "report");
  for (const text of ['{"sitePages": {"oneBar": true}}', '{"sitePages": {"oneBar": "Fail"}}']) assert.equal(gateOf(text), "wrong");
  assert.equal(gateOf(undefined), undefined);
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
  assert.equal(exitOf([{ ...site("a", [bars(1)]), gate: undefined }], false), 1);
  assert.equal(exitOf([{ ...site("a", [bars(1)]), gate: "wrong" }], false), 0);
  assert.equal(exitOf([{ ...site("a", [bars(1)]), gate: "wrong" }], true), 1);
});

/** This function runs the command on three sites. The site `two` has two bars, and GitHub gives no files of `three`. */
async function command(...args: string[]): Promise<{ code: number; out: string; err: string; read: string[]; closed: number }> {
  const result = { code: 0, out: "", err: "", read: [] as string[], closed: 0 };
  const outside: Outside = {
    sites: () => ["one", "two", "three"].map((name) => ({ owner: "someone", name })),
    files: () =>
      new Map([
        ["someone/one", { site: '{"site-bar": true}', manifest: '{"sitePages": {"oneBar": "fail"}}' }],
        ["someone/two", { site: null, manifest: null }],
      ]),
    reader: () => ({
      read: async (home, page) => {
        result.read.push(new URL(page.slice(1), home).href);
        return bars(home.endsWith("/two/") ? 2 : 1, undefined, page);
      },
      close: async () => {
        result.closed += 1;
      },
    }),
    out: (text) => (result.out += text),
    err: (text) => (result.err += text),
  };
  result.code = await main(args, outside);
  return result;
}

test("the command joins each site with its files, and closes the browser", async () => {
  const { code, out, closed } = await command("--json");
  // The files of the site `three` have no read
  assert.equal(code, 1);
  assert.equal(closed, 1);
  const rows = (JSON.parse(out) as { name: string; state: string; shared?: boolean; gate?: string }[]).map(({ name, state, shared, gate }) => [name, state, shared, gate]);
  assert.deepEqual(rows.toSorted(), [
    ["one", "shared", true, "fail"],
    ["three", "shared", undefined, undefined],
    ["two", "two", false, "report"],
  ]);
});

test("the options of the command select the sites, the pages and the check", async () => {
  assert.equal((await command("--check")).code, 1);
  const one = await command("--check", "--sites", "one", "--pages", "/,/status/");
  assert.equal(one.code, 0);
  assert.deepEqual(one.read, ["https://someone.github.io/one/", "https://someone.github.io/one/status/"]);
  assert.match(one.out, /^1 live sites: 1 have the shared bar one time/);
  const wrong = await command("--wide");
  assert.deepEqual([wrong.code, wrong.read], [2, []]);
  assert.equal((await command("--pages", "")).code, 2);
  const absent = await command("--sites", "four");
  assert.deepEqual([absent.code, absent.read], [1, []]);
  assert.match(absent.err, /four/);
});

test("a browser that does not start is a page with no read, and the next page starts it again", async () => {
  let starts = 0;
  const broken = pageReader(() => Promise.reject(new Error(`no start ${String((starts += 1))}`)));
  assert.deepEqual(await broken.read("https://o.github.io/a/", "/"), { page: "/", noRead: "no start 1" });
  assert.deepEqual(await broken.read("https://o.github.io/a/", "/"), { page: "/", noRead: "no start 2" });
  await broken.close();
});

const executable = findBrowser();
if (executable === undefined && process.env["CI"]) throw new Error("CI has no Chromium browser for the test of the live bars");
const skip = executable === undefined ? "this computer has no browser" : false;
const SHARED = `<nav data-site-bar style="height: 40px">Shared</nav>`;
const OWN = `<header class="own">Own</header>`;
const PAGES: Readonly<Record<string, string>> = {
  "/app/": `${SHARED}<main>One</main>`,
  "/app/two/": `${SHARED}${OWN}<main>Two</main>`,
  "/app/phone/": `${SHARED}<style>@media (min-width: 600px) { .own { display: none } }</style>${OWN}<main>Two on a phone</main>`,
  "/app/late/": `<main>Late</main><script>setTimeout(() => document.body.insertAdjacentHTML("afterbegin", ${JSON.stringify(SHARED)}), 300)</script>`,
  "/app/late-two/": `${SHARED}<main>Late</main><script>setTimeout(() => document.body.insertAdjacentHTML("afterbegin", ${JSON.stringify(OWN)}), 400)</script>`,
  "/app/moving/": `${SHARED}<main>Moving</main><script>setInterval(() => { const own = document.querySelector(".own"); if (own) own.remove(); else document.body.insertAdjacentHTML("afterbegin", ${JSON.stringify(OWN)}); }, 250)</script>`,
  "/app/hidden/": `<style>@media (max-width: 600px) { [data-site-bar] { display: none } }</style><header>Name ${SHARED}</header><main>No shared bar on a phone</main>`,
  "/app/blocked/": `${SHARED}<main>Blocked</main><script>for (;;) {}</script>`,
  "/app/own/": `${OWN}<main>Own</main>`,
  "/app/in-head/": `<header class="holds">${SHARED}</header><main>The shared bar in a header</main>`,
  "/app/none/": `<main>None</main>`,
};
let server: Server;
const times = { loadMs: 30_000, sameMs: 600, settleMs: 1500 };
const reader = pageReader(() => launch(executable ?? ""), times);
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
});
after(async () => {
  await reader.close();
  server.closeAllConnections();
  await new Promise((done) => server.close(done));
});

test("the browser counts the bars of a live page at the two widths", { skip }, async () => {
  const read = async (page: string): Promise<[number, number] | string> => {
    const row = await reader.read(home, page);
    return "noRead" in row ? row.noRead : [row.desktop.length, row.phone.length];
  };
  assert.deepEqual(await read("/"), [1, 1]);
  assert.deepEqual(await read("/two/"), [2, 2]);
  assert.deepEqual(await read("/phone/"), [1, 2]);
  assert.deepEqual(await read("/late/"), [1, 1]);
  assert.deepEqual(await read("/none/"), [0, 0]);
  assert.deepEqual(await read("/late-two/"), [2, 2]);
  const state = async (page: string): Promise<string> => liveState([await reader.read(home, page)]);
  assert.equal(await state("/"), "shared");
  assert.equal(await state("/in-head/"), "shared");
  assert.equal(await state("/own/"), "own");
  assert.equal(await state("/hidden/"), "own");
  assert.equal(await read("/moving/"), "the bars did not stay the same for 600 ms");
  // A 404 page has a header too. Its bar is not a bar of the site
  assert.equal(await read("/missing/"), "HTTP 404");
  // These two pages never load, so a short limit is sufficient for them
  times.loadMs = 1500;
  assert.match(String(await read("/hang/")), /loadEventFired/);
  assert.match(String(await read("/blocked/")), /loadEventFired/);
  // The page after a page with no reply has a read
  times.loadMs = 30_000;
  assert.deepEqual(await read("/"), [1, 1]);
});
