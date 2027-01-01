/**
 * A static file server for the `check` command. It serves a built site folder at the path of the
 * site home, as GitHub Pages does. Thus the links of the site work as on the live site.
 */

import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { extname, join, normalize, resolve, sep } from "node:path";
import { pipeline } from "node:stream";
import { createGzip } from "node:zlib";
import { withEndSlash } from "@mark1russell7/files/url-path";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".wasm": "application/wasm",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".xml": "application/xml",
  ".webmanifest": "application/manifest+json",
  ".map": "application/json; charset=utf-8",
};

/**
 * This function maps the path of a request to a file of the folder, as GitHub Pages does. A folder
 * gives its `index.html`. For a path with no extension, the function also tries `<path>.html`.
 *
 * @returns the absolute file, or undefined when the path is outside the base or the file is missing
 */
export function resolveFile(root: string, base: string, pathname: string): string | undefined {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return undefined;
  }
  const home = withEndSlash(base);
  if (decoded === home.slice(0, -1)) decoded = home;
  if (!decoded.startsWith(home)) return undefined;
  const top = resolve(root);
  const file = normalize(join(top, decoded.slice(home.length)));
  if (file !== top && !file.startsWith(top + sep)) return undefined;
  const candidates = [file, join(file, "index.html"), `${file}.html`];
  return candidates.find((candidate) => existsSync(candidate) && statSync(candidate).isFile());
}

/** A started server. */
export interface StaticServer {
  /** The URL of the site home, for example `http://127.0.0.1:50123/client/`. */
  url: string;
  close(): Promise<void>;
}

/** A header name: the token characters of RFC 9110. */
const HEADER_NAME = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;

/**
 * This function reads one header of the option `--header`, in the form `name: value`. The name has the token characters of
 * RFC 9110. The value is not empty and has no line break.
 *
 * @returns the name in lower case and the value, or an Error that tells the problem
 */
export function parseHeader(entry: string): readonly [string, string] | Error {
  const at = entry.indexOf(":");
  const name = at < 0 ? "" : entry.slice(0, at).trim();
  const value = at < 0 ? "" : entry.slice(at + 1).trim();
  if (!HEADER_NAME.test(name) || value === "" || /[\r\n]/.test(value)) return new Error(`--header must be <name>: <value>, not "${entry}"`);
  return [name.toLowerCase(), value];
}

/**
 * This function reads the headers of the server of `--out` from the field `sitePages.headers` of the `package.json` in `cwd`.
 * The field is an object of header names and values. Thus the build config of a site and its check can read one policy.
 *
 * @returns the headers by name in lower case (none when the file or the field is missing), or an Error that tells the problem
 */
export function readHeaders(cwd: string): Record<string, string> | Error {
  let manifest: unknown;
  try {
    manifest = JSON.parse(readFileSync(join(cwd, "package.json"), "utf8"));
  } catch {
    return {};
  }
  const pages = typeof manifest === "object" && manifest !== null ? (manifest as { sitePages?: unknown }).sitePages : undefined;
  const value = typeof pages === "object" && pages !== null ? (pages as { headers?: unknown }).headers : undefined;
  if (value === undefined) return {};
  if (typeof value !== "object" || value === null || Array.isArray(value)) return new Error(`the field sitePages.headers of package.json must be an object of header names and values, not ${JSON.stringify(value)}`);
  const headers: Record<string, string> = {};
  for (const [name, text] of Object.entries(value)) {
    const header = typeof text === "string" ? parseHeader(`${name}: ${text}`) : new Error("");
    if (header instanceof Error) return new Error(`the field sitePages.headers of package.json has a bad header ${JSON.stringify(name)}: ${JSON.stringify(text)}`);
    headers[header[0]] = header[1];
  }
  return headers;
}

/** The types that GitHub Pages sends with gzip. */
const GZIP_TYPES = /^(?:text\/|application\/(?:json|xml|wasm|manifest\+json)|image\/svg\+xml)/;

/** The settings of `serve`. */
export interface ServeOptions {
  /**
   * When true, the server answers as GitHub Pages does: gzip for text, and 10 minutes in the cache of the browser. A time
   * measure needs this. When false, the default, the browser keeps no file, so each view gets each file from the server.
   */
  asHost?: boolean | undefined;
}

/**
 * This function serves the folder at `base` on a free port of 127.0.0.1. A missing file gives the
 * status 404 with the `404.html` of the folder, when it has one. The server adds `headers` to each
 * file that it sends, for example the content security policy of the live host.
 */
export async function serve(root: string, base: string, headers: Readonly<Record<string, string>> = {}, options: ServeOptions = {}): Promise<StaticServer> {
  const server: Server = createServer((request, response) => {
    const pathname = new URL(request.url ?? "/", "http://localhost").pathname;
    const home = withEndSlash(base);
    if (pathname === home.slice(0, -1) && home !== "/") {
      response.writeHead(301, { location: home }).end();
      return;
    }
    const file = resolveFile(root, base, pathname);
    const missing = join(resolve(root), "404.html");
    const send = file ?? (existsSync(missing) ? missing : undefined);
    if (send === undefined) {
      response.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end(`404: ${pathname}\n`);
      return;
    }
    const type = TYPES[extname(send).toLowerCase()] ?? "application/octet-stream";
    const gzip = options.asHost === true && GZIP_TYPES.test(type) && /\bgzip\b/.test(String(request.headers["accept-encoding"] ?? ""));
    response.writeHead(file ? 200 : 404, {
      ...headers,
      "content-type": type,
      "cache-control": options.asHost === true ? "max-age=600" : "no-store",
      ...(gzip ? { "content-encoding": "gzip", vary: "Accept-Encoding" } : {}),
    });
    const body = createReadStream(send);
    // A browser can stop a request before its end. The pipeline then closes each stream, and there is nothing to report.
    if (gzip) pipeline(body, createGzip(), response, () => undefined);
    else body.pipe(response);
  });
  await new Promise<void>((done, fail) => {
    server.once("error", fail);
    server.listen(0, "127.0.0.1", () => done());
  });
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("the server has no port");
  return {
    url: `http://127.0.0.1:${address.port}${withEndSlash(base)}`,
    // The server also closes the open connections, so a browser that keeps a connection cannot load a page after the close.
    close: () =>
      new Promise((done) => {
        server.close(() => done());
        server.closeAllConnections();
      }),
  };
}
