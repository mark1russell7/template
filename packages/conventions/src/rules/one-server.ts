/**
 * The rule `one-server`: each app runs on the one server. The procedures of an app have one host, `@procedures/peer`, and
 * one process has one runner, `run()` of `@mark1russell7/service`. The rule reads two kinds of packages:
 *
 * - each package with a server framework (Express, Fastify and others) in its `dependencies`
 * - each server package (`isServerPackage`): its source has no server of its own next to the one server
 *
 * `httpTransport(createServer(), …)` of `@mark1russell7/service/http` is the form of a listener, so a server with no
 * request handler passes. The rule is a ratchet (the option `known`).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { byCode } from "../workspace.ts";
import { codePackages, keyLine, specifiersOf, type Break, type Rule } from "../rule.ts";
import { moduleUses } from "./home-module.ts";
import { applyKnown, KNOWN_OPTION, packageKey } from "./known-packages.ts";
import { maskText } from "./no-raw-loop.ts";
import { isServerPackage, SERVICE_PACKAGE } from "./service-run-main.ts";
import { isTestFile } from "./tsconfig-test.ts";

/** The packages that are a server of their own: a framework, or a WebSocket server. */
export const SERVER_FRAMEWORKS: ReadonlySet<string> = new Set([
  "@hapi/hapi", "@hono/node-server", "@koa/router", "@nestjs/core", "connect", "express", "fastify", "h3", "hono", "koa", "polka", "restify", "socket.io",
]);

/** The modules of Node.js with a server of HTTP. */
const HTTP_MODULE = /^(?:node:)?(?:http|https|http2)$/;

/** The server part of the MCP SDK. The host of procedures has the MCP face. */
const MCP_SERVER = /^@modelcontextprotocol\/(?:sdk\/server(?:\/|$)|server$)/;

/** The source files that the rule reads. */
const SOURCE = /\.(?:[cm]?[jt]s|[jt]sx)$/;

/** The folders that hold no source of the app: tests, fixtures, scripts, benches and examples. */
const NOT_SOURCE_FOLDER = /(?:^|\/)(?:test|tests|__tests__|e2e|fixtures?|scripts?|bench(?:es|marks?)?|examples?)\//;

/** A name of a value that holds the options of a server, and not its handler: `options`, `tlsOptions`, `config`. */
const OPTIONS_NAME = /(?:options|opts|config|tls)$/i;

/** One part of a second server: its line (from 1) and what it is. */
export interface ServerPart {
  readonly line: number;
  readonly what: string;
}

/** This function gives the index of the bracket that closes the bracket at `open`, in a text with no strings and no comments. */
function closeOf(masked: string, open: number): number {
  let depth = 0;
  for (let index = open; index < masked.length; index++) {
    const char = masked[index]!;
    if ("([{".includes(char)) depth++;
    else if (")]}".includes(char) && --depth === 0) return index;
  }
  return masked.length;
}

/** This function tells if the arguments of `createServer` hold a request handler. No argument, one object and one name of options do not. */
function hasHandler(args: string): boolean {
  if (args === "" || (/^[\w$.]+$/.test(args) && OPTIONS_NAME.test(args))) return false;
  if (!args.startsWith("{")) return true;
  return args.slice(closeOf(args, 0) + 1).replace(",", "").trim() !== "";
}

/**
 * This function gives the parts of a second server in a source text, in the order of the lines:
 *
 * - a value import of a server framework, or of the server of the MCP SDK
 * - a server of `node:http`, `node:https` or `node:http2` with a request handler
 * - a listener of `SIGTERM` or `SIGINT`: the runner owns the signals of the process
 */
export function serverParts(text: string): ServerPart[] {
  const parts: ServerPart[] = [];
  const uses = moduleUses(text);
  for (const { specifier, line } of uses) {
    const name = specifier.startsWith("@") ? specifier.split("/").slice(0, 2).join("/") : specifier.split("/")[0]!;
    if (SERVER_FRAMEWORKS.has(name) || MCP_SERVER.test(specifier)) parts.push({ line, what: `imports the server of \`${specifier}\`` });
  }
  const masked = maskText(text);
  const lineAt = (index: number): number => text.slice(0, index).split("\n").length;
  if (uses.some(({ specifier }) => HTTP_MODULE.test(specifier))) {
    for (const match of masked.matchAll(/(?<![\w$])(createServer|createSecureServer)\s*\(/g)) {
      const open = match.index + match[0].length - 1;
      if (hasHandler(masked.slice(open + 1, closeOf(masked, open)).trim())) parts.push({ line: lineAt(match.index), what: `gives a request handler to \`${match[1]}()\`` });
    }
    for (const match of masked.matchAll(/\.(?:on|once|addListener)\s*\(\s*(?=["'`])/g)) {
      if (/^["'`]request["'`]/.test(text.slice(match.index + match[0].length))) parts.push({ line: lineAt(match.index), what: "listens for the event `request` of a server" });
    }
  }
  for (const match of masked.matchAll(/\bprocess\s*\.\s*(?:on|once|addListener)\s*\(\s*(?=["'`])/g)) {
    const signal = /^["'`](SIGTERM|SIGINT)["'`]/.exec(text.slice(match.index + match[0].length))?.[1];
    if (signal !== undefined) parts.push({ line: lineAt(match.index), what: `listens for the signal \`${signal}\`` });
  }
  return parts.sort((a, b) => a.line - b.line);
}

export const oneServer: Rule = {
  id: "one-server",
  title: "Each app runs on the one server: its procedures have the host `@procedures/peer`, and its process has the runner `run()` of `@mark1russell7/service`.",
  reason:
    "A second server in an app has its own routes, checks, limits, stop and telemetry. Then a fix of the one server does not reach it, and the two disagree at a deploy or under load. One host and one runner give each app the same probes, drain, back-pressure, trace context and typed calls over HTTP, WebSocket and MCP.",
  fix: "Make the route a procedure of `createProcedureHost()` of @procedures/peer, or an HTTP handler of the listener `httpTransport(createServer(), …)` of @mark1russell7/service/http. Start the process with `run()` in src/main.ts: it reads the signals and stops each part. Until then, add the package to the option known with the id of its item. A server that must stay (for example, a listener that answers before the service starts) goes in `ignore` with a reason.",
  sources: [
    { repo: "private", rule: "one-server", doc: "a decision of 2026-10-26: one runner in systems and one procedures server in client" },
    { repo: "systems", rule: "one-server", doc: "packages/reference/src/main.ts:2: one process, one service, and one listener for HTTP and WebSocket" },
    { repo: "client", rule: "one-server", doc: "packages/client-server/README.md: one procedures host, with no framework; the listener is the httpTransport of @mark1russell7/service/http" },
  ],
  options: { known: KNOWN_OPTION },
  failsFrom: "2027-01-26",
  check(context, options) {
    const files = context.gitFiles();
    if (files === undefined) return { skipped: "the root is not in a git repository" };
    const byPackage = new Map<string, Break[]>();
    const all = codePackages(context);
    for (const info of all) {
      const key = packageKey(info);
      const own: Break[] = specifiersOf(info.manifest, "dependencies")
        .filter(([name]) => SERVER_FRAMEWORKS.has(name))
        .map(([name]) => ({ file: info.file, line: keyLine(info.text, "dependencies", name) ?? 1, message: `${key} depends on the server \`${name}\`. An app runs on the one server: @procedures/peer on ${SERVICE_PACKAGE}.` }));
      if (own.length === 0 && !isServerPackage(info)) continue;
      const prefix = info.folder === "" ? "" : `${info.folder}/`;
      const nested = all.filter((other) => other.folder !== info.folder && other.folder.startsWith(prefix)).map((other) => `${other.folder}/`);
      // A package with a framework has one break for the dependency: its source has a call of it in many files
      for (const file of own.length > 0 ? [] : files.filter((path) => path.startsWith(prefix) && SOURCE.test(path) && !/\.d\.[cm]?ts$/.test(path)).sort(byCode)) {
        const rest = file.slice(prefix.length);
        if (isTestFile(rest) || NOT_SOURCE_FOLDER.test(rest) || nested.some((folder) => file.startsWith(folder))) continue;
        let text: string;
        try {
          text = readFileSync(join(context.root, file), "utf8");
        } catch {
          continue;
        }
        for (const { line, what } of serverParts(text)) own.push({ file, line, message: `${file} ${what}, and ${key} runs on the one server of ${SERVICE_PACKAGE}.` });
      }
      byPackage.set(key, own);
    }
    return applyKnown("one-server", options, context.rootPackage.text, byPackage);
  },
};
