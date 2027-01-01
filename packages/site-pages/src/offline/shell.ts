/**
 * The parts of the offline shell of a built site, as pure functions. They give the list of the files that the service worker
 * keeps and the name of its cache. They also give the source of the worker, the web manifest and the script that registers the worker.
 *
 * The service worker keeps only the built files. It keeps no data of the site.
 */

import { createHash } from "node:crypto";
import { joinUrlPath } from "@mark1russell7/files/url-path";
import { FALLBACK_HEADER } from "../check/offline-header.ts";
import { OFFLINE_ATTRIBUTE, OFFLINE_EVENT, OFFLINE_FORGET_EVENT } from "../chrome.ts";

export { FALLBACK_HEADER };

/** The file of the service worker, in the root of the built site. */
export const SERVICE_WORKER_FILE = "service-worker.js";

/** The file of the web manifest, in the root of the built site. */
export const MANIFEST_FILE = "manifest.webmanifest";

/** The default limit of the size of one kept file: 10 MiB. A larger file stays out of the cache. */
export const MAX_FILE_BYTES: number = 10 * 1024 * 1024;

/** One file of the built site: its path from the root of the folder, with `/`, and its size. */
export interface OfflineFile {
  readonly path: string;
  readonly bytes: number;
}

/** The options of `precacheList`. */
export interface PrecacheOptions {
  /** The path of the site home, for example `/` or `/client/`. */
  readonly base: string;
  /** The limit of the size of one kept file. The default is `MAX_FILE_BYTES`. */
  readonly maxFileBytes?: number | undefined;
  /** The patterns of the paths that stay out of the cache. A pattern examines the path from the root, for example `media/big.mp4`. */
  readonly exclude?: readonly RegExp[] | undefined;
}

/** A file that stays out of the cache, and the reason. */
export interface SkippedFile {
  readonly path: string;
  readonly reason: string;
}

/** The result of `precacheList`: the URL paths that the worker keeps, in order, and the files that stay out. */
export interface PrecacheList {
  readonly urls: readonly string[];
  readonly skipped: readonly SkippedFile[];
}

/** This function gives the base with one `/` at the start and one `/` at the end. */
export function offlineBase(base: string): string {
  return joinUrlPath("/", base, "/");
}

/**
 * This function gives the list of the files that the service worker keeps. The list has the URL path of each file, in
 * order. These files stay out: a source map, the worker, and a file with a dot at the start of a name in its path.
 * A file larger than the limit and a file that a pattern of `exclude` matches also stay out.
 *
 * @throws RangeError when a path is absolute or goes up a folder, or when the limit is not a positive number
 */
export function precacheList(files: readonly OfflineFile[], options: PrecacheOptions): PrecacheList {
  const base = offlineBase(options.base);
  const limit = options.maxFileBytes ?? MAX_FILE_BYTES;
  if (!(limit > 0)) throw new RangeError("The limit of the size of a file is not a positive number");
  const urls: string[] = [];
  const skipped: SkippedFile[] = [];
  for (const file of files) {
    const path = file.path.replaceAll("\\", "/");
    const parts = path.split("/");
    if (path.startsWith("/") || /^[A-Za-z]:/.test(path) || parts.includes("..")) throw new RangeError(`The path ${path} is not a path in the folder of the site`);
    const reason =
      path === SERVICE_WORKER_FILE
        ? "the service worker"
        : path.endsWith(".map")
          ? "a source map"
          : parts.some((part) => part.startsWith("."))
            ? "a name that starts with a dot"
            : file.bytes > limit
              ? `larger than ${limit} bytes`
              : options.exclude?.some((pattern) => pattern.test(path))
                ? "a pattern of exclude"
                : undefined;
    if (reason === undefined) urls.push(base + path);
    else skipped.push({ path, reason });
  }
  urls.sort();
  skipped.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return { urls, skipped };
}

/**
 * This function gives the name of the cache of a build. The name has a prefix with the base. Then it has the first 16
 * hexadecimal digits of the SHA-256 hash of the kept files. A change of a kept file gives a new name. The worker of the new build then removes the old
 * cache of the same base, and only that cache.
 */
export function offlineCacheName(base: string, files: readonly { readonly url: string; readonly content: Uint8Array | string }[]): string {
  const hash = createHash("sha256");
  for (const file of [...files].sort((a, b) => (a.url < b.url ? -1 : a.url > b.url ? 1 : 0))) {
    hash.update(file.url);
    hash.update("\0");
    hash.update(file.content);
    hash.update("\0");
  }
  return `${cachePrefix(base)}${hash.digest("hex").slice(0, 16)}`;
}

/** This function gives the prefix of the names of the caches of a base. The worker removes an old cache only when it has this prefix. */
export function cachePrefix(base: string): string {
  return `site-offline ${offlineBase(base)} `;
}

/** The header of a copy that the worker keeps at the install. Its value is the content hash of the file, from `contentHashes`. */
export const CONTENT_HASH_HEADER = "x-site-offline-hash";

/**
 * This function gives the content hash of each kept file, by its URL path. A hash is the first 16 hexadecimal digits of the
 * SHA-256 hash of the content. A new worker copies a file with the same hash from the old cache, and does not download it again.
 */
export function contentHashes(files: readonly { readonly url: string; readonly content: Uint8Array | string }[]): Record<string, string> {
  const hashes: Record<string, string> = {};
  for (const file of files) hashes[file.url] = createHash("sha256").update(file.content).digest("hex").slice(0, 16);
  return hashes;
}

/**
 * The statuses of a navigation that the worker gives as they are, and not the kept copy. The site tells with them that the
 * page is not there (404, 410) or that the visitor cannot open it (401, 403). A kept copy then shows an old page as if the
 * network is off. The worker also removes the kept copy of such a page. Thus a slow network or no network does not show it
 * again. Each other error status (for example 500 or 503) can end soon, so it gives the kept copy.
 */
export const FINAL_STATUSES: readonly number[] = [401, 403, 404, 410];

/**
 * The statuses that tell that a page is gone.
 *
 * @deprecated The worker removes the kept copy for each status of `FINAL_STATUSES`. Use `FINAL_STATUSES`.
 */
export const GONE_STATUSES: readonly number[] = [404, 410];

/** The default time in milliseconds that a navigation to a kept page waits for the network. Then the worker gives the kept copy. */
export const PAGE_WAIT_MS: number = 3000;

/**
 * The default time in milliseconds that a final status of the home page must last before the worker removes the offline copy: 10
 * minutes. A deploy can give a short 404 of the home page, and one such answer must not delete the copy of each visitor.
 */
export const FORGET_GRACE_MS: number = 10 * 60 * 1000;

/** The input of `serviceWorkerSource`. */
export interface ServiceWorkerInput {
  /** The path of the site home, for example `/` or `/client/`. */
  readonly base: string;
  /** The name of the cache, from `offlineCacheName`. */
  readonly cache: string;
  /** The URL paths that the worker keeps, from `precacheList`. */
  readonly urls: readonly string[];
  /** The time in milliseconds that a navigation to a kept page waits for the network. The default is `PAGE_WAIT_MS`. */
  readonly pageWaitMs?: number | undefined;
  /** The content hash of each kept URL, from `contentHashes`. Without a hash, the worker downloads the URL at each install. */
  readonly hashes?: Readonly<Record<string, string>> | undefined;
  /**
   * The time in milliseconds between the first and the last final status of the home page, before the worker removes the offline
   * copy. The default is `FORGET_GRACE_MS`. With `0`, the first final status of the home page removes the copy.
   */
  readonly forgetGraceMs?: number | undefined;
}

/**
 * This function gives the source of the service worker. The worker keeps each URL of the list when it installs. A page of
 * a folder (a path that ends with `/`) is its `index.html`.
 *
 * At the install, the worker copies a URL from an old cache of its base when the old copy has the same content hash.
 * It downloads only the other URLs. Thus a new build does not download its unchanged files again. A copy that the
 * install keeps has the header `CONTENT_HASH_HEADER`. A copy that a navigation puts in the cache has no hash, so a later
 * install does not copy it.
 *
 * A navigation to a kept page goes to the network first, so a page with data from the build does not go old. A good
 * answer replaces the kept copy. The worker gives the kept copy when the network fails, gives a server error, or is
 * slower than `pageWaitMs`.
 *
 * A status of `FINAL_STATUSES` is the answer of the site, so the worker gives it and not the kept copy. The worker also
 * removes the copy of that page. When the home page has such a status, the site can be gone or
 * refused. A deploy can also give a short 404 of the home page. So the worker only notes the time of the first such status and keeps
 * each copy. The next final status of the home page, at least `forgetGraceMs` after the first, removes each cache of its base and its
 * registration. The next visit then goes to the network only. A good answer of the home page clears the note.
 * When the status comes after `pageWaitMs`, the window already has the kept copy. After the removal, the worker opens
 * the page again in that window, so the window shows the answer of the site.
 *
 * For each removal and each kept copy of the home page, the worker posts a record (`OfflineForgetRecord` of the chrome module) to each open
 * window of its base. The register script sends the record to the page as the event `OFFLINE_FORGET_EVENT`, and the page can log and count it.
 *
 * When the page registers the worker again, the worker comes back, and keeps the files again. A request of a kept URL
 * with the cache mode `no-store`, `reload` or `no-cache` also goes to the network first. Thus a page that reads its own HTML again gets the new copy. Another request of a kept URL gets the
 * copy from the cache.
 *
 * A navigation to a URL that is not kept goes to the network. With no network, it gets the home page from the cache, with the
 * header `FALLBACK_HEADER`. The worker does not answer other requests, so they go to the network as usual.
 *
 * @throws RangeError when the cache name does not start with the prefix of the base, or when `pageWaitMs` is not a positive number.
 * It also throws when `forgetGraceMs` is negative or not finite
 */
export function serviceWorkerSource(input: ServiceWorkerInput): string {
  const base = offlineBase(input.base);
  const prefix = cachePrefix(base);
  if (!input.cache.startsWith(prefix)) throw new RangeError(`The cache name does not start with "${prefix}"`);
  const wait = input.pageWaitMs ?? PAGE_WAIT_MS;
  if (!(wait > 0) || !Number.isFinite(wait)) throw new RangeError("The wait of a page for the network is not a positive number");
  const grace = input.forgetGraceMs ?? FORGET_GRACE_MS;
  if (!(grace >= 0) || !Number.isFinite(grace)) throw new RangeError("The grace time before the removal of the offline copy is not a number of 0 or more");
  const start = `${base}index.html`;
  return `// The service worker of the offline copy of this site. @mark1russell7/site-pages/offline made it at the build.
const CACHE = ${JSON.stringify(input.cache)};
const PREFIX = ${JSON.stringify(prefix)};
const START = ${JSON.stringify(start)};
const URLS = ${JSON.stringify(input.urls)};
const KEPT = new Set(URLS);
const FALLBACK = ${JSON.stringify(FALLBACK_HEADER)};
const WAIT = ${JSON.stringify(wait)};
const FRESH_MODES = new Set(["no-store", "reload", "no-cache"]);
const HASHES = ${JSON.stringify(input.hashes ?? {})};
const HASH_HEADER = ${JSON.stringify(CONTENT_HASH_HEADER)};
const FINAL = new Set(${JSON.stringify(FINAL_STATUSES)});
const BASE = ${JSON.stringify(base)};
const GRACE = ${JSON.stringify(grace)};
const MARK = BASE + ".offline-home-gone";
const FORGOT = ${JSON.stringify(OFFLINE_FORGET_EVENT)};

function keyOf(url) {
  return url.pathname.endsWith("/") ? url.pathname + "index.html" : url.pathname;
}

function marked(response) {
  const headers = new Headers(response.headers);
  headers.set(FALLBACK, "fallback");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

// A page can remove the caches and the registration, and the worker then still answers that open page. The open call of the browser makes
// a cache that is gone, and nothing removes it again. So only the install opens the cache with no check.
function kept(key) {
  return caches.match(key, { cacheName: CACHE });
}

// This function gives the result of use for the cache, or false when the cache is gone.
function inCache(use) {
  return caches.has(CACHE).then((there) => there && caches.open(CACHE).then(use));
}

function home() {
  return kept(START).then((copy) => (copy ? marked(copy) : Response.error()));
}

// Each open window of the base gets a record of what the worker did, so the page can log and count it.
function tell(action, status, count) {
  const record = { type: FORGOT, action, scope: BASE, caches: count };
  if (status !== undefined) record.status = status;
  return self.clients
    .matchAll({ type: "window", includeUncontrolled: true })
    .then((windows) => windows.forEach((client) => new URL(client.url).pathname.startsWith(BASE) && client.postMessage && client.postMessage(record)))
    .catch(() => undefined);
}

// The home page gave a final status. A deploy can give such a status for a short time, so the first status only notes its time.
// The copy goes only when a final status comes again after GRACE. Then the visitor has no site: the worker removes each cache of its base and its registration.
function homeGone(status) {
  return inCache((cache) =>
    cache
      .match(MARK)
      .then((mark) => (mark ? mark.text() : ""))
      .then((text) => {
        const now = Date.now();
        const since = text === "" ? NaN : Number(text);
        if (Number.isFinite(since) ? now - since < GRACE : GRACE > 0) {
          return (Number.isFinite(since) ? Promise.resolve() : cache.put(MARK, new Response(String(now))))
            .then(() => tell("hold", status, 0))
            .then(() => false);
        }
        return caches
          .keys()
          .then((names) => names.filter((name) => name.startsWith(PREFIX)))
          .then((mine) => Promise.all(mine.map((name) => caches.delete(name))).then(() => tell("forget", status, mine.length)))
          .then(() => self.registration.unregister())
          .then(() => true);
      }),
  );
}

// The site does not give the page to the visitor now. The worker removes its copy, or not: it tells with true when it removed the copy.
function forget(key, status) {
  if (key !== START) return inCache((cache) => cache.delete(key)).then(() => true);
  return homeGone(status);
}

// The window of a navigation has the kept copy, but the site gave a final status after the wait. The window opens the page
// again. The copy is gone, so the window gets the answer of the site. A URL with a fragment only moves the open page, so the
// URL has no fragment. A fetch of a page opens no window, and a closed window has no client.
function reopen(event) {
  if (!event.resultingClientId) return undefined;
  const url = new URL(event.request.url);
  url.hash = "";
  return self.clients.get(event.resultingClientId).then((client) => client && client.navigate(url.href));
}

// A kept page: the network first, so the copy does not go old. A good answer replaces the copy. The clone comes before
// the page reads the body. A final status is the answer of the site, and the page loses its copy, also after the wait.
// A failure, another error status or a slow network gives the kept copy.
function freshPage(event, key) {
  const network = fetch(event.request);
  event.waitUntil(
    network
      .then((answer) => {
        if (FINAL.has(answer.status)) {
          return forget(key, answer.status).then((removed) => given.then((response) => (removed && response !== answer ? reopen(event) : undefined)));
        }
        if (!answer.ok || answer.redirected) return undefined;
        const copy = answer.clone();
        return inCache((cache) => cache.put(key, copy).then(() => (key === START ? cache.delete(MARK) : undefined)));
      })
      .catch(() => undefined),
  );
  const answered = network.then((answer) => (answer.ok || FINAL.has(answer.status) ? answer : kept(key).then((copy) => copy || answer)));
  const late = new Promise((resolve) => setTimeout(resolve, WAIT)).then(() => kept(key).then((copy) => copy || network));
  const given = Promise.race([answered, late]).catch(() => kept(key).then((copy) => copy || home()));
  return given;
}

function stamped(answer, hash) {
  const headers = new Headers(answer.headers);
  headers.set(HASH_HEADER, hash);
  return new Response(answer.body, { status: answer.status, statusText: answer.statusText, headers });
}

// The copy of a URL in an old cache of this base, when its hash is the hash of the new content.
function reused(old, url) {
  const hash = HASHES[url];
  if (hash === undefined) return Promise.resolve(undefined);
  return old.reduce(
    (found, cache) => found.then((copy) => copy || cache.match(url).then((answer) => (answer && answer.headers.get(HASH_HEADER) === hash ? answer : undefined))),
    Promise.resolve(undefined),
  );
}

// A URL with the same content comes from the old cache. Another URL comes from the network, as with cache.addAll.
function keep(cache, old, url) {
  return reused(old, url).then((copy) => {
    if (copy) return cache.put(url, copy);
    return fetch(url).then((answer) => {
      if (!answer.ok) throw new TypeError("The kept file " + url + " gave the status " + answer.status);
      return cache.put(url, HASHES[url] === undefined ? answer : stamped(answer, HASHES[url]));
    });
  });
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((name) => name.startsWith(PREFIX) && name !== CACHE).map((name) => caches.open(name))))
      .then((old) => caches.open(CACHE).then((cache) => Promise.all(URLS.map((url) => keep(cache, old, url)))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((name) => name.startsWith(PREFIX) && name !== CACHE).map((name) => caches.delete(name))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const key = keyOf(url);
  // A navigation, and a request that refuses the HTTP cache, want the new copy of the page.
  const fresh = request.mode === "navigate" || FRESH_MODES.has(request.cache);
  if (KEPT.has(key) && fresh) {
    event.respondWith(freshPage(event, key));
  } else if (KEPT.has(key)) {
    event.respondWith(kept(key).then((copy) => copy || fetch(request)));
  } else if (request.mode === "navigate") {
    event.respondWith(fetch(request).catch(() => home()));
  }
});
`;
}

/** The options of `retireWorkerSource`. */
export interface RetireWorkerOptions {
  /**
   * The address that each open window of the scope goes to after the worker leaves, for example `/`. It is a path from the root
   * of the origin. Without it, each window stays on its page, and the next visit goes to the network. Give it only when the pages
   * of the scope are gone for the visitor. Each window then leaves its page.
   */
  readonly home?: string | undefined;
}

/**
 * This function gives the source of a worker that removes the offline copy of its scope. A host serves it at the address of the
 * worker script of a site that is gone, or that the visitor must not open.
 *
 * The browser gets the worker script again after a navigation in the scope. An answer of 404 does not remove the old worker, so
 * the old worker keeps the old pages for each visit. A new script replaces the old worker. This worker:
 * - takes the place of the old worker at once (`skipWaiting` and `claim`).
 * - removes each cache of its scope (the names that start with `cachePrefix` of the scope) and its registration.
 * - posts a record (`OfflineForgetRecord` of the chrome module) of the removal to each open window of the scope. The register script
 *   sends it to the page as the event `OFFLINE_FORGET_EVENT`. A window that goes to `home` can leave before it logs the record.
 * - sends each open window of the scope to `home`, when the options give it.
 *
 * It answers no request, so each request goes to the network.
 *
 * @throws RangeError when `home` is not a path from the root of the origin
 */
export function retireWorkerSource(options: RetireWorkerOptions = {}): string {
  const home = options.home;
  if (home !== undefined && !/^\/(?![/\\])/.test(home)) throw new RangeError(`The home "${home}" is not a path from the root of the origin`);
  return `// This worker removes the offline copy of its scope. @mark1russell7/site-pages/offline made it.
const SCOPE = new URL(self.registration.scope).pathname;
const PREFIX = "site-offline " + (SCOPE.endsWith("/") ? SCOPE : SCOPE + "/") + " ";
const HOME = ${JSON.stringify(home ?? null)};
const FORGOT = ${JSON.stringify(OFFLINE_FORGET_EVENT)};

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

// Each open window of the scope gets a record of the removal, so the page can log and count it. A window that goes HOME leaves after the record.
function tell(windows, count) {
  const record = { type: FORGOT, action: "retire", scope: SCOPE, caches: count };
  windows.forEach((client) => client.postMessage && client.postMessage(record));
}

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => names.filter((name) => name.startsWith(PREFIX)))
      .then((mine) => Promise.all(mine.map((name) => caches.delete(name))).then(() => mine.length))
      .then((count) =>
        self.clients
          .claim()
          .then(() => self.registration.unregister())
          .then(() => self.clients.matchAll({ type: "window", includeUncontrolled: true }))
          .then((windows) => windows.filter((client) => new URL(client.url).pathname.startsWith(SCOPE)))
          .then((windows) => {
            tell(windows, count);
            return Promise.all(HOME === null ? [] : windows.map((client) => client.navigate(HOME).catch(() => undefined)));
          }),
      ),
  );
});
`;
}

/** An icon of the web manifest. */
export interface OfflineIcon {
  /** The URL of the icon. A path with no `/` at the start is a path from the site home. */
  readonly src: string;
  /** The sizes, for example `192x192`, or `any` for an SVG file. */
  readonly sizes: string;
  /** The media type, for example `image/png` or `image/svg+xml`. */
  readonly type: string;
  readonly purpose?: "any" | "maskable" | "monochrome" | undefined;
}

/** The options of `webManifest`. */
export interface WebManifestOptions {
  /** The name of the app on the screen of the phone. */
  readonly name: string;
  /** The short name, under the icon. The default is the name. */
  readonly shortName?: string | undefined;
  readonly description?: string | undefined;
  /** The color of the bar of the app, a CSS color. */
  readonly themeColor?: string | undefined;
  /** The color of the screen before the first paint, a CSS color. */
  readonly backgroundColor?: string | undefined;
  readonly icons?: readonly OfflineIcon[] | undefined;
}

/** The web manifest of a site, as a JSON value. */
export interface WebManifest {
  readonly name: string;
  readonly short_name: string;
  readonly description?: string;
  readonly start_url: string;
  readonly scope: string;
  readonly display: "standalone";
  readonly theme_color?: string;
  readonly background_color?: string;
  readonly icons: readonly OfflineIcon[];
}

/**
 * This function gives the web manifest of the site: the app starts at the site home, and its scope is the site home.
 *
 * @throws RangeError when the name is empty
 */
export function webManifest(options: WebManifestOptions, base: string): WebManifest {
  const home = offlineBase(base);
  if (options.name.trim() === "") throw new RangeError("The web manifest has no name");
  const icons = (options.icons ?? []).map((icon) => ({ ...icon, src: /^(\/|[a-z][a-z0-9+.-]*:)/i.test(icon.src) ? icon.src : home + icon.src }));
  return {
    name: options.name,
    short_name: options.shortName ?? options.name,
    ...(options.description === undefined ? {} : { description: options.description }),
    start_url: home,
    scope: home,
    display: "standalone",
    ...(options.themeColor === undefined ? {} : { theme_color: options.themeColor }),
    ...(options.backgroundColor === undefined ? {} : { background_color: options.backgroundColor }),
    icons,
  };
}

/**
 * This function gives the script that registers the service worker, for a `<script type="module">` of a page. A failure
 * goes to `console.warn`, because a browser with no service worker shows the page as usual.
 *
 * The script also tells the state of the offline copy (`OfflineState`) to the page. It sets the attribute `data-offline`
 * of the root element, and it sends the event `site-offline` on `window` at each change. So a page can show the visitor
 * when the site opens with no network. `watchOffline` of `@mark1russell7/site-pages/chrome` reads the state.
 *
 * The script also gets the records of the worker about the removal of the offline copy. It sets the state `gone` after a removal, and it sends
 * each record as the event `OFFLINE_FORGET_EVENT` on `window`. `watchOfflineForget` and `offlineForgetTelemetry` of the chrome module read it.
 */
export function registerScript(base: string): string {
  const home = offlineBase(base);
  return [
    `{`,
    `const home = ${JSON.stringify(home)};`,
    `const root = globalThis.document?.documentElement;`,
    `const tell = (state) => {`,
    `  if (root) root.setAttribute(${JSON.stringify(OFFLINE_ATTRIBUTE)}, state);`,
    `  if (typeof CustomEvent === "function") globalThis.dispatchEvent?.(new CustomEvent(${JSON.stringify(OFFLINE_EVENT)}, { detail: state }));`,
    `};`,
    `if (!("serviceWorker" in navigator)) tell("none");`,
    `else {`,
    `  navigator.serviceWorker.addEventListener?.("message", (event) => {`,
    `    const record = event.data;`,
    `    if (!record || record.type !== ${JSON.stringify(OFFLINE_FORGET_EVENT)}) return;`,
    `    if (record.action !== "hold") tell("gone");`,
    `    if (typeof CustomEvent === "function") globalThis.dispatchEvent?.(new CustomEvent(${JSON.stringify(OFFLINE_FORGET_EVENT)}, { detail: record }));`,
    `  });`,
    `  const outside = !(globalThis.location?.pathname ?? home).startsWith(home);`,
    `  tell(outside ? "outside" : navigator.serviceWorker.controller ? "ready" : "saving");`,
    `  navigator.serviceWorker.register(${JSON.stringify(home + SERVICE_WORKER_FILE)}, { scope: home }).then((registration) => {`,
    `    if (outside || !registration) return;`,
    `    const watch = (worker) => worker?.addEventListener?.("statechange", () => { if (worker.state === "redundant" && !registration.active) tell("failed"); });`,
    `    watch(registration.installing);`,
    `    registration.addEventListener?.("updatefound", () => watch(registration.installing));`,
    `    if (registration.active) tell("ready");`,
    `    else navigator.serviceWorker.ready?.then(() => tell("ready"));`,
    `  }).catch((error) => {`,
    `    if (!outside) tell("failed");`,
    `    console.warn("The offline copy of the site is not ready:", error);`,
    `  });`,
    `}`,
    `}`,
  ].join(String.fromCharCode(10));
}
