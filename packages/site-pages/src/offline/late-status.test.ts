import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { findBrowser, launch, type Browser } from "../check/browser.ts";
import { offlineReadyExpression } from "../check/check.ts";
import { offlineCacheName, registerScript, serviceWorkerSource, SERVICE_WORKER_FILE } from "./shell.ts";

const executable = findBrowser();
if (executable === undefined && process.env["CI"]) throw new Error("CI has no Chromium browser, so the test of the late status cannot run");

const html = (title: string) => `<!doctype html><title>${title}</title><link rel="icon" href="data:,"><h1>${title}</h1><script type="module">${registerScript("/site/")}</script>`;
const pages: Record<string, string> = { "/site/index.html": html("Home"), "/site/notes/index.html": html("Notes") };
const urls = Object.keys(pages);
const cache = offlineCacheName("/site/", urls.map((url) => ({ url, content: pages[url]! })));
const worker = serviceWorkerSource({ base: "/site/", cache, urls, pageWaitMs: 200 });

/** The status and the delay that the server gives for the notes page. */
let notes: { status: number; delayMs: number };

/** The fake worker scope of `shell.test.ts` cannot tell that a browser opens the page again. This test uses a real browser. */
describe.skipIf(executable === undefined)("a final status after the wait, in a browser", () => {
  let server: Server;
  let browser: Browser;
  let origin: string;

  beforeAll(async () => {
    server = createServer((request, response) => {
      const path = new URL(request.url!, "http://localhost").pathname;
      if (path === `/site/${SERVICE_WORKER_FILE}`) return void response.writeHead(200, { "content-type": "text/javascript" }).end(worker);
      const key = path.endsWith("/") ? `${path}index.html` : path;
      const answer = key === "/site/notes/index.html" ? notes : { status: 200, delayMs: 0 };
      const body = answer.status === 200 ? pages[key] : `<!doctype html><title>Status</title><h1>Status ${answer.status}</h1>`;
      setTimeout(() => response.writeHead(body === undefined ? 404 : answer.status, { "content-type": "text/html", "cache-control": "no-store" }).end(body), answer.delayMs);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    browser = await launch(executable!);
    await browser.page.send("Page.enable");
  }, 60_000);

  afterAll(async () => {
    await browser?.close();
    server?.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });

  beforeEach(() => {
    notes = { status: 200, delayMs: 0 };
  });

  const open = async (path: string) => {
    const loaded = browser.page.once("Page.loadEventFired", 20_000);
    await browser.page.send("Page.navigate", { url: origin + path });
    await loaded;
  };
  // The page can go away during the read, because the worker opens it again. The next read then gives the heading.
  const heading = () => browser.page.evaluate<string>(`document.querySelector("h1")?.textContent ?? ""`).catch(() => "");

  it.each([403, 404])("shows the kept copy first, then the status %i of the site in the same window", async (status) => {
    await open("/site/");
    expect(await browser.page.evaluate<string>(offlineReadyExpression(20_000))).toBe("");
    // A good answer of the notes page puts its copy in the cache again, after the earlier case removed it.
    await open("/site/notes/");
    await expect.poll(() => browser.page.evaluate<boolean>(`caches.match("/site/notes/index.html").then(Boolean)`), { timeout: 10_000 }).toBe(true);
    await open("/site/");

    notes = { status, delayMs: 2000 };
    await open("/site/notes/#part");
    expect(await heading()).toBe("Notes");
    await expect.poll(heading, { timeout: 20_000 }).toBe(`Status ${status}`);
    expect(await browser.page.evaluate<boolean>(`caches.match("/site/notes/index.html").then(Boolean)`)).toBe(false);
  }, 90_000);
});
