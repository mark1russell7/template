// The pick of a free port in the rule test-ports: a function listens on port 0, reads the port, closes the server and
// gives the port away. The samples are the three old helpers of the package otel-sink, more forms of the same fault, and
// correct code that must pass.
import { gitFixtures } from "@mark1russell7/rigor-testkit/git-fixture";
import { afterAll, describe, expect, it } from "vitest";
import { runChecks, type RuleResult } from "./index.ts";
import { portPicks } from "./rules/port-picks.ts";

const repos = gitFixtures("conventions-port-picks-");
afterAll(() => repos.remove());

/** The start of a marker. This file has no marker of its own, so the text is in two parts. */
const MARKER = ["//", "test-ports:"].join(" ");

/** An old shape of the rule, a port from the process ID. The text is in two parts, so this file has no such line. */
const OLD_SHAPE = ["const port = process.pid", "% 1000;\n"].join(" ");

/** The repository of each set of files, so that the checks of more days share it. */
const roots = new Map<string, string>();

/** This function makes a git repository with the files, and gives its root. */
function repository(files: Record<string, string>): string {
  const root = repos.folder();
  repos.write(root, { "package.json": '{ "name": "one" }\n', ...files });
  repos.stageAll(root);
  return root;
}

/** This function gives the result of the rule for the files on one day. */
function check(files: Record<string, string>, today = "2027-01-13"): RuleResult {
  const key = JSON.stringify(files);
  const root = roots.get(key) ?? repository(files);
  roots.set(key, root);
  const result = runChecks({ root, only: ["test-ports"], today }).rules[0];
  if (result === undefined) throw new Error("no result");
  return result;
}

/** This function gives the text of each line with a pick. */
const picked = (text: string, file = "a.ts"): string[] | undefined => {
  const lines = text.split("\n");
  return portPicks(text, file)?.map(({ line }) => (lines[line - 1] ?? "").trim());
};

/** The three old files of otel-sink: the imports, the helper and one use of each file, with no other change. */
const OLD_FILES = {
  "packages/otel-sink/bench/seed-store.test.ts": `import { createServer, type AddressInfo } from "node:net";
import { expect, it } from "vitest";

const freePort = (): Promise<number> =>
  new Promise((resolve) => {
    const server = createServer().listen(0, "127.0.0.1", () => {
      const { port } = server.address() as AddressInfo;
      server.close(() => resolve(port));
    });
  });

it("starts on the port", async () => {
  expect(await freePort()).toBeGreaterThan(0);
});
`,
  "packages/otel-sink/src/fixtures.test-util.ts": `import { spawn, type ChildProcess } from "node:child_process";
import { createServer, type AddressInfo } from "node:net";

/** This function gives a free TCP port of the loopback interface. */
export const freePort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => resolve(port));
    });
  });

/** A time in milliseconds as OTLP JSON gives it: nanoseconds in a string */
export const nanos = (ms: number): string => (BigInt(ms) * 1_000_000n).toString();
`,
  "packages/otel-sink/src/page-health.test.ts": `import { createServer } from "node:net";
import type { AddressInfo } from "node:net";
import { declare } from "./index.ts";

/** This function gives a free TCP port of the loopback interface. */
const freePort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => resolve(port));
    });
  });

it("go in through POST /v1/logs", async () => {
  const port = await freePort();
  const life = await declare({ port, path: ":memory:" }).run();
});
`,
};

/** More forms of the same fault. No helper has the name \`freePort\`. Each form has the text of its line with the pick. */
const FAULTS: readonly { readonly name: string; readonly line: string; readonly text: string }[] = [
  {
    name: "a close in sequence, then a return",
    line: "await new Promise((done) => server.close(done));",
    text: `async function pick() {
  const server = createServer();
  await new Promise((done) => server.listen(0, done));
  const address = server.address();
  await new Promise((done) => server.close(done));
  return typeof address === "object" && address ? address.port : 0;
}`,
  },
  {
    name: "a close through promisify",
    line: "await promisify(server.close.bind(server))();",
    text: `async function pick() {
  const server = createServer().listen(0);
  await once(server, "listening");
  const { port } = server.address();
  await promisify(server.close.bind(server))();
  return String(port);
}`,
  },
  {
    name: "a resolve of Promise.withResolvers",
    line: "s.close(() => ready.resolve(port));",
    text: `function pick() {
  const ready = Promise.withResolvers();
  const s = createServer();
  s.listen(0, () => {
    const port = s.address().port;
    s.close(() => ready.resolve(port));
  });
  return ready.promise;
}`,
  },
  {
    name: "a wait for the event close",
    line: 's.once("close", () => resolve(port));',
    text: `const pick = () => new Promise((resolve) => {
  const s = createServer().listen(0, () => {
    const { port } = s.address();
    s.once("close", () => resolve(port));
    s.close();
  });
});`,
  },
  {
    name: "a callback of the caller",
    line: "s.close(() => use(port));",
    text: `function pick(use) {
  const s = createServer();
  s.listen(0, () => {
    const { port } = s.address();
    s.close(() => use(port));
  });
}`,
  },
  {
    name: "a close in finally",
    line: "await server.close();",
    text: `async function pick() {
  const server = createServer();
  try {
    await listen(server, 0);
    return server.address().port;
  } finally {
    await server.close();
  }
}`,
  },
  {
    name: "a variable of the file",
    line: "server.close();",
    text: `let port;
beforeAll(async () => {
  const server = createServer().listen(0);
  await once(server, "listening");
  port = server.address().port;
  server.close();
});`,
  },
  {
    name: "a list of servers",
    line: "await Promise.all(servers.map((server) => new Promise((done) => server.close(done))));",
    text: `async function two() {
  const servers = [createServer(), createServer()];
  const ports = await Promise.all(servers.map((server) => new Promise((done) => server.listen(0, () => done(server.address().port)))));
  await Promise.all(servers.map((server) => new Promise((done) => server.close(done))));
  return [ports[0], ports[1]];
}`,
  },
  {
    name: "a server object with a port",
    line: "await probe.close();",
    text: `async function pick() {
  const probe = await start({ port: 0 });
  await probe.close();
  return probe.port;
}`,
  },
  {
    name: "a local function that closes",
    line: "await stop(server);",
    text: `const stop = (one) => new Promise((done) => one.close(done));
async function pick() {
  const server = createServer().listen(0);
  await once(server, "listening");
  const { port } = server.address();
  await stop(server);
  return port;
}`,
  },
  { name: "a package that picks", line: 'import getPort from "get-port";', text: 'import getPort from "get-port";\nconst port = await getPort();' },
  { name: "a require of a package that picks", line: 'const { getPort } = require("portfinder");', text: 'const { getPort } = require("portfinder");' },
];

/** Correct code: the server holds its port for each reader. */
const CORRECT: readonly { readonly name: string; readonly text: string }[] = [
  {
    name: "a test that uses the port while its server listens",
    text: `it("answers", async () => {
  const server = createServer(handler);
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address();
  try {
    expect((await fetch(\`http://127.0.0.1:\${port}/\`)).status).toBe(200);
  } finally {
    await new Promise((done) => server.close(done));
  }
});`,
  },
  {
    name: "a helper that gives the port together with a close for later",
    text: `async function start() {
  const server = createServer(handler);
  await new Promise((done) => server.listen(0, done));
  const { port } = server.address();
  return { port, close: () => new Promise((done) => server.close(done)) };
}`,
  },
  {
    name: "a helper that records the close, then gives the port",
    text: `const undo = [];
async function start() {
  const server = createServer(handler);
  undo.push(() => new Promise((done) => server.close(done)));
  await new Promise((done) => server.listen(0, done));
  return server.address().port;
}
afterEach(async () => { for (const each of undo.splice(0)) await each(); });`,
  },
  {
    name: "a helper that closes the server after the work of its callback",
    text: `async function withServer(use) {
  const server = createServer(handler);
  await new Promise((done) => server.listen(0, done));
  try {
    await use(server.address().port);
  } finally {
    await new Promise((done) => server.close(done));
  }
}`,
  },
  {
    name: "a close only in the branch that fails",
    text: `async function start(server) {
  const held = createServer();
  await listen(held, 0);
  const address = held.address();
  if (address === null) {
    held.close();
    throw new Error("no address");
  }
  return address.port;
}`,
  },
  {
    name: "a port of a server that a hook closes at the end",
    text: `let server;
const started = new Promise((resolve) => {
  server = createServer().listen(0, () => resolve(server.address().port));
});
afterAll(() => server.close());`,
  },
  {
    name: "a proxy that gives its port to its caller and closes when the caller aborts",
    text: `const proxy = (signal) => new Promise((resolve) => {
  const server = createServer().listen(0, () => resolve(server.address().port));
  signal.addEventListener("abort", () => server.close());
});`,
  },
  {
    name: "two servers: one is closed, and the port is of the other",
    text: `async function restart() {
  const old = createServer().listen(0);
  const next = createServer().listen(0);
  await once(next, "listening");
  await new Promise((done) => old.close(done));
  return next.address().port;
}`,
  },
];

describe("the read of a pick of a free port", () => {
  it("finds the close in each of the three old files", () => {
    expect(Object.entries(OLD_FILES).map(([file, text]) => picked(text, file))).toEqual([["server.close(() => resolve(port));"], ["probe.close(() => resolve(port));"], ["probe.close(() => resolve(port));"]]);
  });

  it.each(FAULTS)("finds $name", ({ line, text }) => {
    expect(picked(text)).toEqual([line]);
  });

  it.each(CORRECT)("finds no fault in $name", ({ text }) => {
    expect(picked(text)).toEqual([]);
  });

  it("does not read a pick in a comment or in a text", () => {
    expect(picked(`// const { port } = s.address(); s.close(() => resolve(port));\nconst text = ${JSON.stringify(FAULTS[0]?.text)};`)).toEqual([]);
  });

  it("gives undefined for a script that it cannot parse", () => {
    expect(portPicks("const port = <a>{server.close()}</a>;", "a.tsx")).toBeUndefined();
  });

  it("reads a long chain of names and calls in a short time", () => {
    const steps = Array.from({ length: 400 }, (_, index) => `const f${index + 1} = () => { const port = f${index}() ?? f${index}(); return port ?? f${index}(); };`);
    const text = ["const f0 = () => { const s = createServer().listen(0); const { port } = s.address(); s.close(); return port; };", ...steps].join("\n");
    expect(portPicks(text, "a.js")).toHaveLength(1);
  });
});

describe("the rule test-ports on a pick of a free port", () => {
  it("is red on the three old files, also on the helper file that is not a test", () => {
    const result = check(OLD_FILES);
    expect(result.status).toBe("break");
    expect(result.breaks.map(({ file, line }) => [file, line])).toEqual([
      ["packages/otel-sink/bench/seed-store.test.ts", 8],
      ["packages/otel-sink/src/fixtures.test-util.ts", 11],
      ["packages/otel-sink/src/page-health.test.ts", 12],
    ]);
    expect(result.breaks[0]?.message).toContain("a port that goes out after its server closes");
    expect(result.breaks[0]?.fix).toContain("while the server listens");
  });

  it("is green on correct code", () => {
    expect(check(Object.fromEntries(CORRECT.map(({ text }, index) => [`src/case-${index}.test.ts`, `${text}\n`]))).status).toBe("pass");
  });

  it("warns until its own day, and names the day", () => {
    for (const today of ["2026-12-23", "2027-01-02", "2027-01-12"]) {
      const result = check(OLD_FILES, today);
      expect(result.status, today).toBe("warn");
      expect(result.breaks, today).toHaveLength(3);
      expect(result.note, today).toContain("fails from 2027-01-13");
    }
    expect(check(OLD_FILES, "2027-01-13").status).toBe("break");
  });

  it("does not move the day of the old shapes", () => {
    const files = { ...OLD_FILES, "src/a.test.ts": OLD_SHAPE };
    const before = check(files, "2027-01-01");
    expect(before.status).toBe("warn");
    expect(before.note).toContain("fails from 2027-01-02");
    expect(check(files, "2027-01-02").status).toBe("break");
  });

  it("takes a marker with a reason, for a test that needs a port with no server", () => {
    const text = (marker: string): string => `const dead = async () => {\n  const s = await start(0);\n  ${marker}\n  await s.close();\n  return s.port;\n};\n`;
    expect(check({ "src/dead.ts": text(`${MARKER} the client must see a refused connection`) }).status).toBe("pass");
    expect(check({ "src/dead.ts": text(MARKER) }).breaks.map(({ line, message }) => [line, message])).toEqual([[3, expect.stringContaining("with no reason")]]);
  });

  it("gives a break for a marker with no pick after it, and the break waits for the day of the picks", () => {
    const files = { "src/server.ts": `${MARKER} the server has no port at all\nconst a = 1;\n` };
    expect(check(files).breaks.map(({ line, message }) => [line, message])).toEqual([[1, expect.stringContaining("with no port shape")]]);
    expect(check(files, "2027-01-12").status).toBe("warn");
  });

  it("tells that it did not read a file with a server that it cannot parse", () => {
    const result = check({ "src/a.test.tsx": "const a = <b />;\nserver.listen(0, () => { const { port } = server.address(); server.close(() => resolve(port)); });\n" });
    expect(result.status).toBe("pass");
    expect(result.noRead).toContain("src/a.test.tsx");
    expect(check({ "src/b.tsx": "const port = <b onClick={close} />;\n" }).noRead).toBeUndefined();
  });
});
