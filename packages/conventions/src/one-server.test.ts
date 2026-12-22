// The rule one-server on fixture repositories: the reference form of a server passes, and each part of a second server
// breaks. A list of known packages holds the breaks of today.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { gitFixtures } from "@mark1russell7/rigor-testkit/git-fixture";
import { afterAll, describe, expect, it } from "vitest";
import { runChecks, serverParts, type RuleResult } from "./index.ts";

const repos = gitFixtures("conventions-one-server-");
afterAll(() => repos.remove());

const ID = "one-server";
const SERVER = { name: "api", dependencies: { "@mark1russell7/service": "^1.0.0", "@procedures/peer": "^1.0.0" } };
const MAIN = 'import { api } from "./api.ts";\nawait api().run();\n';
const API = [
  'import { createServer } from "node:http";',
  'import { httpTransport } from "@mark1russell7/service/http";',
  "export const http = httpTransport(createServer(), KNOBS, { listen: { port: 80 } });",
  "",
].join("\n");
const whats = (text: string): string[] => serverParts(text).map((part) => `${part.line}: ${part.what}`);

function repository(manifest: Record<string, unknown>, files: Readonly<Record<string, string>>): string {
  const root = repos.folder();
  writeFileSync(join(root, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  repos.write(root, files);
  repos.stageAll(root);
  return root;
}

function check(root: string, today = "2027-02-01"): RuleResult {
  const result = runChecks({ root, only: [ID], today }).rules[0];
  if (result === undefined) throw new Error("no result");
  return result;
}

describe("serverParts", () => {
  const http = 'import { createServer } from "node:http";\n';

  it("passes a listener with no handler: no argument, one object or one name of options", () => {
    for (const call of ["createServer()", "createServer({ key: read(\"k\"), cert })", "createServer(tlsOptions)", "createServer({ key, }, )"]) expect(whats(`${http}httpTransport(${call}, KNOBS);\n`), call).toEqual([]);
  });

  it("finds a request handler in each form", () => {
    for (const call of ["createServer((req, res) => res.end())", "createServer({ key }, (req, res) => res.end())", "createServer(app)", "createServer(\n  handler,\n)"]) expect(whats(`${http}const s = ${call};\n`), call).toEqual(["2: gives a request handler to `createServer()`"]);
    expect(whats(`import http2 from "node:http2";\nhttp2.createSecureServer({ cert }, onRequest);\n`)).toEqual(["2: gives a request handler to `createSecureServer()`"]);
    expect(whats(`${http}const s = createServer();\ns.on("request", handler);\n`)).toEqual(["3: listens for the event `request` of a server"]);
  });

  it("does not read a server of node:net, a comment, a string or a type import", () => {
    expect(whats('import { createServer } from "node:net";\ncreateServer((socket) => socket.end());\n')).toEqual([]);
    expect(whats(`${http}// createServer((req, res) => res.end())\nconst text = "createServer(app)";\n`)).toEqual([]);
    expect(whats('import type { Express } from "express";\n')).toEqual([]);
  });

  it("finds a framework, the server of the MCP SDK and a listener of a stop signal", () => {
    expect(whats('import express from "express";\nimport { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";\nprocess.once("SIGTERM", stop);\nprocess.on("warning", log);\n')).toEqual([
      "1: imports the server of `express`",
      "2: imports the server of `@modelcontextprotocol/sdk/server/mcp.js`",
      "3: listens for the signal `SIGTERM`",
    ]);
    expect(whats('import { Client } from "@modelcontextprotocol/sdk/client/index.js";\nimport { serve } from "@hono/node-server/serve-static";\n')).toEqual(["2: imports the server of `@hono/node-server/serve-static`"]);
  });
});

describe("the rule one-server", () => {
  it("passes the reference form, and a second server in a test or a script", () => {
    const second = 'import { createServer } from "node:http";\ncreateServer((req, res) => res.end());\n';
    expect(check(repository(SERVER, { "src/main.ts": MAIN, "src/api.ts": API, "src/api.test.ts": second, "scripts/shot.ts": second })).status).toBe("pass");
  });

  it("breaks a server package with a second server, with its file and line", () => {
    const result = check(repository(SERVER, { "src/main.ts": `${MAIN}process.on("SIGINT", stop);\n`, "src/api.ts": API, "src/health.ts": 'import { createServer } from "node:http";\nexport const health = createServer((req, res) => res.end("ok"));\n' }));
    expect(result.status).toBe("break");
    expect(result.breaks.map((each) => [each.file, each.line])).toEqual([["src/health.ts", 2], ["src/main.ts", 3]]);
    expect(result.breaks[0]?.message).toBe("src/health.ts gives a request handler to `createServer()`, and api runs on the one server of @mark1russell7/service.");
  });

  it("breaks an app on a framework one time, also with no service, and not a dev or peer dependency", () => {
    // test-ports: the port is text in a fixture that no process starts.
    const result = check(repository({ name: "web", dependencies: { express: "^5.0.0" } }, { "src/index.ts": 'import express from "express";\nexpress().listen(80);\n' }));
    expect(result.breaks.map((each) => each.message)).toEqual(["web depends on the server `express`. An app runs on the one server: @procedures/peer on @mark1russell7/service."]);
    expect(result.breaks[0]).toMatchObject({ file: "package.json", line: 4 });
    expect(check(repository({ name: "adapter", devDependencies: { express: "^5.0.0" }, peerDependencies: { express: "^5.0.0" } }, { "src/index.ts": 'import express from "express";\n' })).status).toBe("pass");
  });

  it("holds a known package, and breaks a known package that passes", () => {
    const known = (dependencies: Record<string, string>): Record<string, unknown> => ({ name: "web", dependencies, conventions: { rules: { [ID]: { known: ["web TK-1"], reason: "The move to the one server has an item." } } } });
    const files = { "src/main.ts": MAIN };
    expect(check(repository(known({ express: "^5.0.0" }), files)).status).toBe("pass");
    expect(check(repository(known(SERVER.dependencies), files)).breaks.map((each) => each.message)).toEqual(["web now passes one-server. Remove its entry from one-server.known, and close TK-1."]);
  });

  it("warns before its day", () => {
    expect(check(repository({ name: "web", dependencies: { koa: "^3.0.0" } }, { "src/index.ts": "export {};\n" }), "2027-01-25").status).toBe("warn");
  });
});
