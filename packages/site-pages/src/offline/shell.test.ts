import { Script, createContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { OFFLINE_ATTRIBUTE, OFFLINE_EVENT, OFFLINE_FORGET_EVENT } from "../chrome.ts";
import {
  cachePrefix,
  CONTENT_HASH_HEADER,
  contentHashes,
  FALLBACK_HEADER,
  FINAL_STATUSES,
  FORGET_GRACE_MS,
  MAX_FILE_BYTES,
  offlineBase,
  offlineCacheName,
  precacheList,
  registerScript,
  retireWorkerSource,
  serviceWorkerSource,
  SERVICE_WORKER_FILE,
  webManifest,
} from "./shell.ts";

describe("offlineBase", () => {
  it("gives one slash at the start and one at the end", () => {
    expect(offlineBase("")).toBe("/");
    expect(offlineBase("/")).toBe("/");
    expect(offlineBase("site")).toBe("/site/");
    expect(offlineBase("/site")).toBe("/site/");
    expect(offlineBase("//a/b//")).toBe("/a/b/");
    expect(offlineBase("///")).toBe("/");
  });

  // With the expression /\/+$/, each of these inputs takes minutes, so the test stops at its time limit.
  it("gives the base of a long run of slashes with no slow expression", () => {
    const slashes = "/".repeat(200_000);
    expect(offlineBase(`${slashes}a`)).toBe("/a/");
    expect(offlineBase(`a${slashes}`)).toBe("/a/");
    expect(offlineBase(`a${slashes}b`)).toBe(`/a${slashes}b/`);
  });
});

describe("precacheList", () => {
  const files = [
    { path: "index.html", bytes: 900 },
    { path: "assets/main-1a2b.js", bytes: 4000 },
    { path: "assets/main-1a2b.js.map", bytes: 9000 },
    { path: "about\\index.html", bytes: 500 },
    { path: ".well-known/security.txt", bytes: 100 },
    { path: "assets/.hidden", bytes: 10 },
    { path: SERVICE_WORKER_FILE, bytes: 2000 },
    { path: "media/film.mp4", bytes: MAX_FILE_BYTES + 1 },
    { path: "data/large.json", bytes: 300 },
  ];

  it("keeps the built files in order, with the base, and gives the reason of each file that stays out", () => {
    const list = precacheList(files, { base: "/site", exclude: [/^data\//] });
    expect(list.urls).toEqual(["/site/about/index.html", "/site/assets/main-1a2b.js", "/site/index.html"]);
    expect(list.skipped).toEqual([
      { path: ".well-known/security.txt", reason: "a name that starts with a dot" },
      { path: "assets/.hidden", reason: "a name that starts with a dot" },
      { path: "assets/main-1a2b.js.map", reason: "a source map" },
      { path: "data/large.json", reason: "a pattern of exclude" },
      { path: "media/film.mp4", reason: `larger than ${MAX_FILE_BYTES} bytes` },
      { path: SERVICE_WORKER_FILE, reason: "the service worker" },
    ]);
  });

  it("gives the same list for the files in each order", () => {
    const reversed = precacheList([...files].reverse(), { base: "/" });
    expect(reversed).toEqual(precacheList(files, { base: "/" }));
  });

  it("uses the limit of the options", () => {
    expect(precacheList([{ path: "a.js", bytes: 11 }], { base: "/", maxFileBytes: 10 }).urls).toEqual([]);
    expect(precacheList([{ path: "a.js", bytes: 10 }], { base: "/", maxFileBytes: 10 }).urls).toEqual(["/a.js"]);
  });

  it("refuses a path out of the folder and a limit that is not positive", () => {
    expect(() => precacheList([{ path: "../secret.txt", bytes: 1 }], { base: "/" })).toThrow(RangeError);
    expect(() => precacheList([{ path: "/etc/passwd", bytes: 1 }], { base: "/" })).toThrow(RangeError);
    expect(() => precacheList([{ path: "C:/x.txt", bytes: 1 }], { base: "/" })).toThrow(RangeError);
    expect(() => precacheList([], { base: "/", maxFileBytes: 0 })).toThrow(RangeError);
    expect(() => precacheList([], { base: "/", maxFileBytes: Number.NaN })).toThrow(RangeError);
  });
});

describe("offlineCacheName", () => {
  const files = [
    { url: "/site/index.html", content: "<h1>Home</h1>" },
    { url: "/site/app.js", content: new TextEncoder().encode("run()") },
  ];

  it("starts with the prefix of the base and does not change with the order of the files", () => {
    const name = offlineCacheName("/site/", files);
    expect(name.startsWith(cachePrefix("/site/"))).toBe(true);
    expect(name).toMatch(/ [0-9a-f]{16}$/);
    expect(offlineCacheName("site", [...files].reverse())).toBe(name);
  });

  it("changes with the content of a file, with a URL and with the base", () => {
    const name = offlineCacheName("/site/", files);
    expect(offlineCacheName("/site/", [files[0]!, { url: "/site/app.js", content: "run(1)" }])).not.toBe(name);
    expect(offlineCacheName("/site/", [files[0]!, { url: "/site/app2.js", content: "run()" }])).not.toBe(name);
    expect(offlineCacheName("/other/", files)).not.toBe(name);
  });

  it("gives the content hash of each file: 16 hexadecimal digits that change with the content", () => {
    const hashes = contentHashes(files);
    expect(Object.keys(hashes).sort()).toEqual(["/site/app.js", "/site/index.html"]);
    expect(hashes["/site/index.html"]).toMatch(/^[0-9a-f]{16}$/);
    expect(contentHashes([{ url: "/x", content: "run()" }])["/x"]).toBe(hashes["/site/app.js"]);
    expect(contentHashes([{ url: "/x", content: "run(1)" }])["/x"]).not.toBe(hashes["/site/app.js"]);
  });

  it("gives each base a prefix that is not the start of the prefix of another base", () => {
    expect(cachePrefix("/a/").startsWith(cachePrefix("/"))).toBe(false);
    expect(cachePrefix("/ab/").startsWith(cachePrefix("/a/"))).toBe(false);
  });
});

/** A cache of the fake worker: a map from the path of a URL to the body and headers of its answer. */
type FakeCache = Map<string, Response>;

/**
 * The network of the fake worker. With `on: false`, each fetch fails. With `hang: true`, a fetch gives no answer.
 * With `status`, each fetch gives that status.
 */
interface FakeNetwork {
  on: boolean;
  served: Record<string, string>;
  hang?: boolean;
  status?: number;
  /** The time in milliseconds before each answer. */
  delayMs?: number;
  /** The path of each fetch that the worker sends, in order. */
  fetched?: string[];
}

/** The time of the fake worker in milliseconds. A test moves it to pass the grace time. */
const clock = { now: 1_000_000 };

/** The id of the window that a navigation of the fake worker opens. A window with another id is closed. */
const OPEN_WINDOW = "open window";

/** This function starts the source of a worker in a fake worker scope, with the given caches and network. `windows`: the open windows of the scope. */
function startWorker(source: string, stores: Map<string, FakeCache>, network: FakeNetwork, windows: readonly string[] = []) {
  const origin = "https://example.test";
  const listeners = new Map<string, (event: unknown) => void>();
  const pathOf = (input: string | { url: string }) => new URL(typeof input === "string" ? input : input.url, origin).pathname;
  const fetch = async (input: string | { url: string }): Promise<Response> => {
    network.fetched?.push(pathOf(input));
    if (network.delayMs !== undefined) await new Promise((resolve) => setTimeout(resolve, network.delayMs));
    if (!network.on) throw new TypeError("Failed to fetch");
    if (network.hang === true) return new Promise<Response>(() => undefined);
    if (network.status !== undefined) return new Response("server error", { status: network.status });
    const body = network.served[pathOf(input)];
    return body === undefined ? new Response("missing", { status: 404 }) : new Response(body, { headers: { "content-type": "text/html" } });
  };
  const cacheOf = (store: FakeCache) => ({
    match: async (input: string) => store.get(pathOf(input))?.clone(),
    put: async (input: string, answer: Response) => void store.set(pathOf(input), answer),
    delete: async (input: string) => store.delete(pathOf(input)),
  });
  const caches = {
    open: async (name: string) => {
      if (!stores.has(name)) stores.set(name, new Map());
      return cacheOf(stores.get(name)!);
    },
    has: async (name: string) => stores.has(name),
    match: async (input: string, { cacheName }: { cacheName: string }) => stores.get(cacheName)?.get(pathOf(input))?.clone(),
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
  };
  const calls: string[] = [];
  const posted: unknown[] = [];
  const self = {
    location: new URL(`${origin}/site/${SERVICE_WORKER_FILE}`),
    addEventListener: (type: string, listener: (event: unknown) => void) => listeners.set(type, listener),
    skipWaiting: async () => void calls.push("skipWaiting"),
    clients: {
      claim: async () => void calls.push("claim"),
      get: async (id: string) => (id === OPEN_WINDOW ? { navigate: async (to: string) => void calls.push(`navigate ${to}`) } : undefined),
      matchAll: async () =>
        ["/other/", ...windows].map((url) => ({
          url: new URL(url, origin).href,
          navigate: async (to: string) => void calls.push(`navigate ${to}`),
          postMessage: (message: unknown) => void posted.push(message),
        })),
    },
    registration: { scope: `${origin}/site/`, unregister: async () => (calls.push("unregister"), true) },
  };
  new Script(source).runInContext(createContext({ self, caches, fetch, URL, Headers, Response, Set, Promise, JSON, setTimeout, Date: { now: () => clock.now }, Number }));
  const lifecycle = async (type: "install" | "activate") => {
    const waits: Promise<unknown>[] = [];
    listeners.get(type)!({ waitUntil: (promise: Promise<unknown>) => waits.push(promise) });
    await Promise.all(waits);
  };
  /** This function sends a request to the worker. It gives the answer of the worker, or undefined when the worker does not answer. */
  const pending: Promise<unknown>[] = [];
  const request = async (url: string, init: { method?: string; mode?: string; cache?: string; window?: string } = {}): Promise<Response | undefined> => {
    let answer: Promise<Response> | undefined;
    listeners.get("fetch")!({
      request: { url: new URL(url, origin).href, method: init.method ?? "GET", mode: init.mode ?? "cors", cache: init.cache ?? "default" },
      resultingClientId: init.mode === "navigate" ? (init.window ?? OPEN_WINDOW) : "",
      respondWith: (promise: Promise<Response>) => (answer = promise),
      waitUntil: (promise: Promise<unknown>) => void pending.push(promise),
    });
    return answer === undefined ? undefined : await answer;
  };
  /** This function waits for the work of `waitUntil` of each fetch event, for example a write to the cache. */
  const settle = async () => void (await Promise.all(pending.splice(0)));
  return { lifecycle, request, settle, calls, posted, listens: (type: string) => listeners.has(type) };
}

describe("serviceWorkerSource", () => {
  const urls = ["/site/app.js", "/site/index.html", "/site/notes/index.html"];
  const served = { "/site/index.html": "<h1>Home</h1>", "/site/app.js": "run()", "/site/notes/index.html": "<h1>Notes</h1>" };
  const cache = offlineCacheName("/site/", [{ url: "/site/index.html", content: "1" }]);

  it("keeps the files at the install, and removes only the old caches of its own base at the activation", async () => {
    const stores = new Map<string, FakeCache>([
      [`${cachePrefix("/site/")}0000000000000000`, new Map()],
      [`${cachePrefix("/")}0000000000000000`, new Map()],
      ["another app", new Map()],
    ]);
    const worker = startWorker(serviceWorkerSource({ base: "/site/", cache, urls }), stores, { on: true, served });
    await worker.lifecycle("install");
    expect([...stores.get(cache)!.keys()].sort()).toEqual(urls);
    await worker.lifecycle("activate");
    expect([...stores.keys()].sort()).toEqual([`${cachePrefix("/")}0000000000000000`, cache, "another app"].sort());
    expect(worker.calls).toEqual(["skipWaiting", "claim"]);
  });

  it("copies the unchanged files of the old build from its cache, and downloads only the changed files", async () => {
    const build = (files: Record<string, string>) => {
      const contents = Object.entries(files).map(([url, content]) => ({ url, content }));
      return { cache: offlineCacheName("/site/", contents), hashes: contentHashes(contents) };
    };
    const first = build(served);
    const stores = new Map<string, FakeCache>();
    const network: FakeNetwork = { on: true, served, fetched: [] };
    const old = startWorker(serviceWorkerSource({ base: "/site/", cache: first.cache, urls, hashes: first.hashes }), stores, network);
    await old.lifecycle("install");
    expect(network.fetched!.sort()).toEqual(urls);
    expect(stores.get(first.cache)!.get("/site/app.js")!.headers.get(CONTENT_HASH_HEADER)).toBe(first.hashes["/site/app.js"]);
    // A navigation puts a network copy with no hash in the cache. A later install does not copy it, as its content is not known.
    network.served = { ...served, "/site/notes/": "<h1>Notes of the server</h1>" };
    await old.request("/site/notes/", { mode: "navigate" });
    await old.settle();
    expect(stores.get(first.cache)!.get("/site/notes/index.html")!.headers.get(CONTENT_HASH_HEADER)).toBeNull();

    const changed = { ...served, "/site/app.js": "run(2)" };
    const second = build(changed);
    network.served = changed;
    network.fetched = [];
    const next = startWorker(serviceWorkerSource({ base: "/site/", cache: second.cache, urls, hashes: second.hashes }), stores, network);
    await next.lifecycle("install");
    expect(network.fetched.sort()).toEqual(["/site/app.js", "/site/notes/index.html"]);
    await next.lifecycle("activate");
    expect([...stores.keys()]).toEqual([second.cache]);
    network.on = false;
    expect(await (await next.request("/site/app.js"))!.text()).toBe("run(2)");
    expect(await (await next.request("/site/", { mode: "navigate" }))!.text()).toBe("<h1>Home</h1>");
    expect(await (await next.request("/site/notes/", { mode: "navigate" }))!.text()).toBe("<h1>Notes</h1>");
  });

  it("refuses the install when a kept file gives an error status", async () => {
    const worker = startWorker(serviceWorkerSource({ base: "/site/", cache, urls }), new Map(), { on: true, served: { "/site/index.html": "<h1>Home</h1>" } });
    await expect(worker.lifecycle("install")).rejects.toThrow("gave the status 404");
  });

  it("answers the kept pages and files with no network, and gives the home page for a page that it does not keep", async () => {
    const network = { on: true, served };
    const worker = startWorker(serviceWorkerSource({ base: "/site/", cache, urls }), new Map(), network);
    await worker.lifecycle("install");
    network.on = false;
    expect(await (await worker.request("/site/", { mode: "navigate" }))!.text()).toBe("<h1>Home</h1>");
    expect(await (await worker.request("/site/notes/", { mode: "navigate" }))!.text()).toBe("<h1>Notes</h1>");
    expect(await (await worker.request("/site/app.js"))!.text()).toBe("run()");
    const fallback = (await worker.request("/site/missing/", { mode: "navigate" }))!;
    expect(await fallback.text()).toBe("<h1>Home</h1>");
    expect(fallback.headers.get(FALLBACK_HEADER)).toBe("fallback");
    expect((await worker.request("/site/notes/", { mode: "navigate" }))!.headers.get(FALLBACK_HEADER)).toBeNull();
  });

  it("gives the network answer for a page that it does not keep when the network is on", async () => {
    const network = { on: true, served: { ...served, "/site/new/index.html": "<h1>New</h1>", "/site/new/": "<h1>New</h1>" } };
    const worker = startWorker(serviceWorkerSource({ base: "/site/", cache, urls }), new Map(), network);
    await worker.lifecycle("install");
    const answer = (await worker.request("/site/new/", { mode: "navigate" }))!;
    expect(await answer.text()).toBe("<h1>New</h1>");
    expect(answer.headers.get(FALLBACK_HEADER)).toBeNull();
  });

  it("does not answer a request of another method, of another origin or of a file that it does not keep", async () => {
    const worker = startWorker(serviceWorkerSource({ base: "/site/", cache, urls }), new Map(), { on: true, served });
    await worker.lifecycle("install");
    expect(await worker.request("/site/app.js", { method: "POST" })).toBeUndefined();
    expect(await worker.request("https://cdn.example.test/site/app.js")).toBeUndefined();
    expect(await worker.request("/site/data.json")).toBeUndefined();
  });

  it("gives the network copy of a kept page, and keeps it for a visit with no network", async () => {
    const network: FakeNetwork = { on: true, served };
    const worker = startWorker(serviceWorkerSource({ base: "/site/", cache, urls }), new Map(), network);
    await worker.lifecycle("install");
    network.served = { ...served, "/site/": "<h1>Home 2</h1>", "/site/app.js": "run(2)" };
    const online = (await worker.request("/site/", { mode: "navigate" }))!;
    expect(await online.text()).toBe("<h1>Home 2</h1>");
    await worker.settle();
    network.on = false;
    const offline = (await worker.request("/site/", { mode: "navigate" }))!;
    expect(await offline.text()).toBe("<h1>Home 2</h1>");
    expect(offline.headers.get(FALLBACK_HEADER)).toBeNull();
    // A request of a kept file that is not a navigation stays cache first.
    network.on = true;
    expect(await (await worker.request("/site/app.js"))!.text()).toBe("run()");
  });

  it("gives the network copy of a kept page to a fetch that refuses the HTTP cache, so a page reads its new HTML", async () => {
    const network: FakeNetwork = { on: true, served };
    const worker = startWorker(serviceWorkerSource({ base: "/site/", cache, urls }), new Map(), network);
    await worker.lifecycle("install");
    network.served = { ...served, "/site/": "<h1>Home 2</h1>", "/site/app.js": "run(2)" };
    for (const mode of ["no-store", "reload", "no-cache"]) {
      expect(await (await worker.request("/site/", { cache: mode }))!.text()).toBe("<h1>Home 2</h1>");
    }
    // A fetch with the default cache mode stays cache first.
    expect(await (await worker.request("/site/app.js"))!.text()).toBe("run()");
    expect(await (await worker.request("/site/app.js", { cache: "force-cache" }))!.text()).toBe("run()");
    // With no network, the fetch gets the kept copy.
    network.on = false;
    expect(await (await worker.request("/site/", { cache: "no-store" }))!.text()).toBe("<h1>Home 2</h1>");
  });

  it("gives the kept copy of a page when the network gives an error status, and keeps the copy", async () => {
    const network: FakeNetwork = { on: true, served };
    const worker = startWorker(serviceWorkerSource({ base: "/site/", cache, urls }), new Map(), network);
    await worker.lifecycle("install");
    network.status = 503;
    expect(await (await worker.request("/site/notes/", { mode: "navigate" }))!.text()).toBe("<h1>Notes</h1>");
    await worker.settle();
    delete network.status;
    network.on = false;
    expect(await (await worker.request("/site/notes/", { mode: "navigate" }))!.text()).toBe("<h1>Notes</h1>");
  });

  it("gives the kept copy of a page when the network is slower than the wait", async () => {
    const network: FakeNetwork = { on: true, served };
    const worker = startWorker(serviceWorkerSource({ base: "/site/", cache, urls, pageWaitMs: 20 }), new Map(), network);
    await worker.lifecycle("install");
    network.hang = true;
    const answer = (await worker.request("/site/", { mode: "navigate" }))!;
    expect(await answer.text()).toBe("<h1>Home</h1>");
    expect(answer.headers.get(FALLBACK_HEADER)).toBeNull();
  });

  it.each(FINAL_STATUSES)("gives the answer of the site for a page with the status %i, and removes only the copy of that page", async (status) => {
    const stores = new Map<string, FakeCache>();
    const network: FakeNetwork = { on: true, served };
    const worker = startWorker(serviceWorkerSource({ base: "/site/", cache, urls }), stores, network);
    await worker.lifecycle("install");
    network.status = status;
    const answer = (await worker.request("/site/notes/", { mode: "navigate" }))!;
    expect(answer.status).toBe(status);
    expect(answer.headers.get(FALLBACK_HEADER)).toBeNull();
    await worker.settle();
    expect([...stores.get(cache)!.keys()].sort()).toEqual(["/site/app.js", "/site/index.html"]);
    // The window has the answer of the site, so the worker does not open the page again.
    expect(worker.calls).toEqual(["skipWaiting"]);
  });

  it.each([401, 403])("does not give the copy of a page with no network after the status %i", async (status) => {
    const network: FakeNetwork = { on: true, served };
    const worker = startWorker(serviceWorkerSource({ base: "/site/", cache, urls }), new Map(), network);
    await worker.lifecycle("install");
    network.status = status;
    await worker.request("/site/notes/", { mode: "navigate" });
    await worker.settle();
    network.on = false;
    const offline = (await worker.request("/site/notes/", { mode: "navigate" }))!;
    expect(await offline.text()).toBe("<h1>Home</h1>");
    expect(offline.headers.get(FALLBACK_HEADER)).toBe("fallback");
  });

  it.each(FINAL_STATUSES)("removes each cache of its base and its registration when the home page gives the status %i", async (status) => {
    const other = `${cachePrefix("/")}0000000000000000`;
    const stores = new Map<string, FakeCache>([[other, new Map()], ["another app", new Map()]]);
    const network: FakeNetwork = { on: true, served };
    const worker = startWorker(serviceWorkerSource({ base: "/site/", cache, urls, forgetGraceMs: 0 }), stores, network, ["/site/"]);
    await worker.lifecycle("install");
    network.status = status;
    expect((await worker.request("/site/", { mode: "navigate" }))!.status).toBe(status);
    await worker.settle();
    expect([...stores.keys()].sort()).toEqual([other, "another app"].sort());
    expect(worker.calls).toContain("unregister");
    // The record goes to the windows of the base only, and it names the action, the status and the count of the removed caches.
    expect(worker.posted).toEqual([{ type: OFFLINE_FORGET_EVENT, action: "forget", scope: "/site/", status, caches: 1 }]);
  });

  it.each(FINAL_STATUSES)("keeps each cache and the registration at the first status %i of the home page, and tells a hold", async (status) => {
    const stores = new Map<string, FakeCache>();
    const network: FakeNetwork = { on: true, served };
    const worker = startWorker(serviceWorkerSource({ base: "/site/", cache, urls }), stores, network, ["/site/"]);
    await worker.lifecycle("install");
    network.status = status;
    expect((await worker.request("/site/", { mode: "navigate" }))!.status).toBe(status);
    await worker.settle();
    expect([...stores.keys()]).toEqual([cache]);
    expect(stores.get(cache)!.has("/site/index.html")).toBe(true);
    expect(worker.calls).toEqual(["skipWaiting"]);
    expect(worker.posted).toEqual([{ type: OFFLINE_FORGET_EVENT, action: "hold", scope: "/site/", status, caches: 0 }]);
    // With no network, the visit still opens the kept home page.
    network.on = false;
    expect(await (await worker.request("/site/", { mode: "navigate" }))!.text()).toBe("<h1>Home</h1>");
  });

  it("removes the copy at the status of the home page after the grace time, and not before", async () => {
    const stores = new Map<string, FakeCache>();
    const network: FakeNetwork = { on: true, served };
    const worker = startWorker(serviceWorkerSource({ base: "/site/", cache, urls }), stores, network, ["/site/"]);
    await worker.lifecycle("install");
    network.status = 404;
    await worker.request("/site/", { mode: "navigate" });
    clock.now += FORGET_GRACE_MS - 1;
    await worker.request("/site/", { mode: "navigate" });
    await worker.settle();
    expect(stores.size).toBe(1);
    expect(worker.posted.map((record) => (record as { action: string }).action)).toEqual(["hold", "hold"]);
    clock.now += 1;
    await worker.request("/site/", { mode: "navigate" });
    await worker.settle();
    expect([...stores.keys()]).toEqual([]);
    expect(worker.calls).toContain("unregister");
    expect(worker.posted.at(-1)).toEqual({ type: OFFLINE_FORGET_EVENT, action: "forget", scope: "/site/", status: 404, caches: 1 });
  });

  it("clears the note of a final status when the home page gives a good answer, so a short fault of a deploy removes nothing", async () => {
    const stores = new Map<string, FakeCache>();
    const network: FakeNetwork = { on: true, served: { ...served, "/site/": "<h1>Home</h1>" } };
    const worker = startWorker(serviceWorkerSource({ base: "/site/", cache, urls }), stores, network, ["/site/"]);
    await worker.lifecycle("install");
    network.status = 404;
    await worker.request("/site/", { mode: "navigate" });
    await worker.settle();
    expect(stores.get(cache)!.has("/site/.offline-home-gone")).toBe(true);
    delete network.status;
    expect((await worker.request("/site/", { mode: "navigate" }))!.status).toBe(200);
    await worker.settle();
    expect(stores.get(cache)!.has("/site/.offline-home-gone")).toBe(false);
    // The next fault of a deploy starts a new grace time, also long after the first fault.
    clock.now += 10 * FORGET_GRACE_MS;
    network.status = 404;
    await worker.request("/site/", { mode: "navigate" });
    await worker.settle();
    expect(stores.size).toBe(1);
    expect(worker.calls).toEqual(["skipWaiting"]);
    expect(worker.posted.map((record) => (record as { action: string }).action)).toEqual(["hold", "hold"]);
  });

  it("does not open the page again for a hold, also when the status comes after the wait", async () => {
    const network: FakeNetwork = { on: true, served };
    const worker = startWorker(serviceWorkerSource({ base: "/site/", cache, urls, pageWaitMs: 5 }), new Map(), network);
    await worker.lifecycle("install");
    network.status = 404;
    network.delayMs = 40;
    expect(await (await worker.request("/site/", { mode: "navigate" }))!.text()).toBe("<h1>Home</h1>");
    await worker.settle();
    expect(worker.calls).toEqual(["skipWaiting"]);
  });

  it("writes no record for the copy of a page that is not the home page", async () => {
    const network: FakeNetwork = { on: true, served };
    const worker = startWorker(serviceWorkerSource({ base: "/site/", cache, urls }), new Map(), network);
    await worker.lifecycle("install");
    network.status = 404;
    await worker.request("/site/notes/", { mode: "navigate" });
    await worker.settle();
    expect(worker.posted).toEqual([]);
  });

  it.each(FINAL_STATUSES)("gives the status %i also when it comes after the wait: the window opens the page again with no copy", async (status) => {
    const stores = new Map<string, FakeCache>();
    const network: FakeNetwork = { on: true, served };
    const worker = startWorker(serviceWorkerSource({ base: "/site/", cache, urls, pageWaitMs: 5 }), stores, network);
    await worker.lifecycle("install");
    network.status = status;
    network.delayMs = 40;
    expect(await (await worker.request("/site/notes/?tab=one#part", { mode: "navigate" }))!.text()).toBe("<h1>Notes</h1>");
    await worker.settle();
    expect(stores.get(cache)!.has("/site/notes/index.html")).toBe(false);
    // A URL with a fragment only moves the open page, so the URL has no fragment.
    const again = "navigate https://example.test/site/notes/?tab=one";
    expect(worker.calls).toEqual(["skipWaiting", again]);
    // The network is slow again. With no copy, the visit waits for the answer of the site, and the window opens no third time.
    expect((await worker.request("/site/notes/?tab=one", { mode: "navigate" }))!.status).toBe(status);
    await worker.settle();
    expect(worker.calls).toEqual(["skipWaiting", again]);
  });

  it("opens the home page again after it removes its caches and its registration, when the status comes after the wait", async () => {
    const stores = new Map<string, FakeCache>();
    const network: FakeNetwork = { on: true, served };
    const worker = startWorker(serviceWorkerSource({ base: "/site/", cache, urls, pageWaitMs: 5, forgetGraceMs: 0 }), stores, network);
    await worker.lifecycle("install");
    network.status = 403;
    network.delayMs = 40;
    expect(await (await worker.request("/site/", { mode: "navigate" }))!.text()).toBe("<h1>Home</h1>");
    await worker.settle();
    expect([...stores.keys()]).toEqual([]);
    expect(worker.calls).toEqual(["skipWaiting", "unregister", "navigate https://example.test/site/"]);
  });

  it("does not open the page again for another status after the wait, for a fetch of a page or for a closed window", async () => {
    const network: FakeNetwork = { on: true, served: { ...served, "/site/notes/": "<h1>Notes 2</h1>" }, delayMs: 40 };
    const worker = startWorker(serviceWorkerSource({ base: "/site/", cache, urls, pageWaitMs: 5 }), new Map(), network);
    await worker.lifecycle("install");
    expect(await (await worker.request("/site/notes/", { mode: "navigate" }))!.text()).toBe("<h1>Notes</h1>");
    await worker.settle();
    network.status = 503;
    expect(await (await worker.request("/site/notes/", { mode: "navigate" }))!.text()).toBe("<h1>Notes 2</h1>");
    await worker.settle();
    network.status = 403;
    expect(await (await worker.request("/site/notes/", { cache: "no-store" }))!.text()).toBe("<h1>Notes 2</h1>");
    await worker.settle();
    expect(await (await worker.request("/site/", { mode: "navigate", window: "closed window" }))!.text()).toBe("<h1>Home</h1>");
    await worker.settle();
    expect(worker.calls.filter((call) => call.startsWith("navigate"))).toEqual([]);
  });

  // A page can take the offline copy away: it removes the caches and the registration. The worker answers that page until it closes.
  it.each([
    ["a kept file", "/site/app.js", "cors", 200, "run()"],
    ["a kept page", "/site/notes/index.html", "navigate", 200, "<h1>Notes</h1>"],
    ["the home page", "/site/index.html", "navigate", 200, "<h1>Home</h1>"],
    ["a kept page that is gone", "/site/notes/index.html", "navigate", 404, "server error"],
    ["the home page that is gone", "/site/index.html", "navigate", 404, "server error"],
  ])("makes no cache again for %s after the page removed the caches", async (_title, url, mode, status, text) => {
    const stores = new Map<string, FakeCache>();
    const network: FakeNetwork = { on: true, served };
    const worker = startWorker(serviceWorkerSource({ base: "/site/", cache, urls }), stores, network);
    await worker.lifecycle("install");
    stores.clear();
    if (status !== 200) network.status = status;
    expect(await (await worker.request(url, { mode }))!.text()).toBe(text);
    await worker.settle();
    expect([...stores.keys()]).toEqual([]);
  });

  it("refuses a grace time that is negative or not finite", () => {
    for (const forgetGraceMs of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => serviceWorkerSource({ base: "/site/", cache, urls, forgetGraceMs })).toThrow(RangeError);
    }
    expect(() => serviceWorkerSource({ base: "/site/", cache, urls, forgetGraceMs: 0 })).not.toThrow();
  });

  it("refuses a cache name of another base, and a wait that is not a positive number", () => {
    expect(() => serviceWorkerSource({ base: "/other/", cache, urls })).toThrow(RangeError);
    for (const pageWaitMs of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => serviceWorkerSource({ base: "/site/", cache, urls, pageWaitMs })).toThrow(RangeError);
    }
  });
});

describe("retireWorkerSource", () => {
  const kept = (name: string): [string, FakeCache] => [name, new Map([["/site/index.html", new Response("<h1>Old</h1>")]])];

  it("takes the place of the old worker, removes each cache of its scope and its registration, and answers no request", async () => {
    const stores = new Map<string, FakeCache>([kept(`${cachePrefix("/site/")}aaaaaaaaaaaaaaaa`), kept(`${cachePrefix("/site/")}bbbbbbbbbbbbbbbb`), kept(`${cachePrefix("/")}cccccccccccccccc`), kept("another app")]);
    const worker = startWorker(retireWorkerSource(), stores, { on: true, served: {} }, ["/site/notes/"]);
    expect(worker.listens("fetch")).toBe(false);
    await worker.lifecycle("install");
    expect(worker.calls).toEqual(["skipWaiting"]);
    await worker.lifecycle("activate");
    expect([...stores.keys()].sort()).toEqual([`${cachePrefix("/")}cccccccccccccccc`, "another app"].sort());
    expect(worker.calls).toEqual(["skipWaiting", "claim", "unregister"]);
    // The record goes to the window of the scope only, and it counts the removed caches.
    expect(worker.posted).toEqual([{ type: OFFLINE_FORGET_EVENT, action: "retire", scope: "/site/", caches: 2 }]);
  });

  it("sends each open window of the scope to the home, after the registration is removed", async () => {
    const worker = startWorker(retireWorkerSource({ home: "/" }), new Map(), { on: true, served: {} }, ["/site/", "/site/notes/"]);
    await worker.lifecycle("install");
    await worker.lifecycle("activate");
    expect(worker.calls).toEqual(["skipWaiting", "claim", "unregister", "navigate /", "navigate /"]);
    expect(worker.posted).toHaveLength(2);
  });

  it("refuses a home that is not a path from the root of the origin", () => {
    for (const home of ["", "start/", "//other.test/", "/\\other.test/", "https://other.test/"]) {
      expect(() => retireWorkerSource({ home })).toThrow(RangeError);
    }
    expect(() => retireWorkerSource({ home: "/start/" })).not.toThrow();
  });
});

describe("webManifest", () => {
  it("starts the app at the site home, and puts the icons with a relative path under the home", () => {
    const icons = [
      { src: "icon.svg", sizes: "any", type: "image/svg+xml" },
      { src: "/shared/icon.png", sizes: "192x192", type: "image/png" },
      { src: "https://cdn.example.test/icon.png", sizes: "512x512", type: "image/png", purpose: "maskable" as const },
    ];
    expect(webManifest({ name: "Field notes", themeColor: "#123456", icons }, "/site")).toEqual({
      name: "Field notes",
      short_name: "Field notes",
      start_url: "/site/",
      scope: "/site/",
      display: "standalone",
      theme_color: "#123456",
      icons: [
        { src: "/site/icon.svg", sizes: "any", type: "image/svg+xml" },
        { src: "/shared/icon.png", sizes: "192x192", type: "image/png" },
        { src: "https://cdn.example.test/icon.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      ],
    });
  });

  it("uses the short name and the description, and refuses an empty name", () => {
    const manifest = webManifest({ name: "Field notes", shortName: "Notes", description: "The notes.", backgroundColor: "#fff" }, "/");
    expect(manifest).toMatchObject({ short_name: "Notes", description: "The notes.", background_color: "#fff", start_url: "/", icons: [] });
    expect(() => webManifest({ name: " " }, "/")).toThrow(RangeError);
  });
});

describe("registerScript", () => {
  const run = (script: string, navigator: object, console: object) => new Script(script).runInContext(createContext({ navigator, console }));

  it("registers the worker of the base, with the base as its scope", async () => {
    const calls: unknown[][] = [];
    run(registerScript("/site"), { serviceWorker: { register: async (...args: unknown[]) => void calls.push(args) } }, {});
    await Promise.resolve();
    expect(calls).toEqual([[`/site/${SERVICE_WORKER_FILE}`, { scope: "/site/" }]]);
  });

  it("does nothing in a browser with no service worker, and sends a failure to console.warn", async () => {
    expect(() => run(registerScript("/"), {}, {})).not.toThrow();
    const warned: unknown[] = [];
    run(registerScript("/"), { serviceWorker: { register: () => Promise.reject(new Error("refused")) } }, { warn: (...args: unknown[]) => warned.push(...args) });
    await new Promise((done) => setTimeout(done, 0));
    expect(String(warned[0])).toContain("not ready");
  });

  /** This function runs the script in a page at `path`, and records each state that the page gets. */
  function page(path: string, serviceWorker: object | undefined) {
    const attributes = new Map<string, string>();
    const events: unknown[] = [];
    const navigator = serviceWorker === undefined ? {} : { serviceWorker };
    const context = {
      navigator,
      console: { warn: () => {} },
      location: { pathname: path },
      document: { documentElement: { setAttribute: (name: string, value: string) => attributes.set(name, value) } },
      CustomEvent,
      dispatchEvent: (event: CustomEvent) => events.push([event.type, event.detail]),
    };
    new Script(registerScript("/site/")).runInContext(createContext(context));
    const states = () => events.filter((event) => (event as unknown[])[0] === OFFLINE_EVENT).map((event) => (event as unknown[])[1]);
    return { attribute: () => attributes.get(OFFLINE_ATTRIBUTE), states };
  }
  const settle = () => new Promise((done) => setTimeout(done, 0));

  it("tells the state none in a browser with no service worker", () => {
    expect(page("/site/", undefined).attribute()).toBe("none");
  });

  it("tells saving, then ready when the worker is active", async () => {
    let activate: (value: unknown) => void = () => {};
    const ready = new Promise((done) => (activate = done));
    const one = page("/site/", { register: async () => ({}), ready });
    await settle();
    expect(one.attribute()).toBe("saving");
    activate({});
    await settle();
    expect(one.states()).toEqual(["saving", "ready"]);
    expect(one.attribute()).toBe("ready");
  });

  it("tells ready at once when a worker controls the page or is active", async () => {
    expect(page("/site/", { controller: {}, register: async () => ({ active: {} }) }).attribute()).toBe("ready");
    const active = page("/site/?tab=one", { register: async () => ({ active: {} }), ready: new Promise(() => {}) });
    await settle();
    expect(active.attribute()).toBe("ready");
  });

  it("tells outside for a page out of the scope of the worker, for example the home with no slash", async () => {
    const outside = page("/site", { register: async () => ({ active: {} }) });
    await settle();
    expect(outside.states()).toEqual(["outside"]);
  });

  it("tells failed when the browser refuses the worker, or the worker does not keep each file", async () => {
    const refused = page("/site/", { register: () => Promise.reject(new Error("refused")) });
    await settle();
    expect(refused.attribute()).toBe("failed");
    const worker = new EventTarget() as EventTarget & { state: string };
    const broken = page("/site/", { register: async () => ({ installing: worker }), ready: new Promise(() => {}) });
    await settle();
    worker.state = "redundant";
    worker.dispatchEvent(new Event("statechange"));
    expect(broken.states()).toEqual(["saving", "failed"]);
  });
});
