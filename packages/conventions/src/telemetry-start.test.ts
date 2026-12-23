// The read of the entry of a server package: which code starts the telemetry. Each case is a set of files in memory.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { telemetryStartFault } from "./rules/telemetry-start.ts";

const ENTRY = "src/main.ts";
const NODE = 'import { startNodeTelemetry } from "@mark1russell7/otel-ts/node";\n';
const CONTEXT = 'import { startNodeContext } from "@mark1russell7/otel-ts/node/context";\n';
const NO_START = "no code that it reaches calls startNodeTelemetry(), and it has no call of run().";

/** This function gives the cause of the fault of an entry, or undefined when the entry starts the telemetry. */
const causeOf = (main: string, files: Readonly<Record<string, string>> = {}, serviceRange = "^0.13.0"): string | undefined => {
  const all: Readonly<Record<string, string>> = { [ENTRY]: main, ...files };
  return telemetryStartFault({ entry: ENTRY, read: (path) => all[path], serviceRange })?.cause;
};

describe("a start in the entry", () => {
  it.each([
    ["a named import", `${NODE}startNodeTelemetry({ serviceName: "api" });\n`],
    ["an import with another name", 'import { startNodeTelemetry as start } from "@mark1russell7/otel-ts/node";\nstart();\n'],
    ["an import of the whole module", 'import * as otel from "@mark1russell7/otel-ts/node";\notel.startNodeTelemetry();\n'],
    ["a dynamic import", 'const { startNodeTelemetry } = await import("@mark1russell7/otel-ts/node");\nstartNodeTelemetry();\n'],
    ["a call on a dynamic import", '(await import("@mark1russell7/otel-ts/node")).startNodeTelemetry();\n'],
    ["a call in a function that the entry uses", `#!/usr/bin/env node\n${NODE}async function main(port: number): Promise<void> {\n  startNodeTelemetry();\n}\nawait main(1 as number);\n`],
    ["the context with an export", `${CONTEXT}startNodeContext({ serviceName: "api", spanProcessors });\n`],
    ["the context with options from a value", `${CONTEXT}startNodeContext(options);\nstartNodeContext({ ...options });\n`],
  ])("passes %s", (_, main) => {
    expect(causeOf(main)).toBeUndefined();
  });

  it.each([
    ["an import with no call", NODE],
    ["a call in a comment and in a string", `${NODE}// startNodeTelemetry();\n/* startNodeTelemetry(); */\nconst text = "startNodeTelemetry()";\n`],
    ["a call of another function with the name", 'import { startNodeTelemetry } from "./fake.ts";\nstartNodeTelemetry();\n'],
    ["a call in a function that nothing uses", `${NODE}export function start(): void {\n  startNodeTelemetry();\n}\nconst log = { start: 1 };\nvoid log.start;\n`],
    ["a call after a line separator in a comment", `${NODE}const a = 1; // startNodeTelemetry()\u2028`],
    ["run() in a comment", "// declare().run();\nexport {};\n"],
    ["the context with no export", `${CONTEXT}startNodeContext();\nstartNodeContext({ serviceName: "api" });\n`],
  ])("finds a fault in %s", (_, main) => {
    expect(causeOf(main, { "src/fake.ts": "export const startNodeTelemetry = (): void => {};\n" })).toBe(NO_START);
  });
});

describe("a start in a module of the package", () => {
  const TELEMETRY = `${NODE}export const start = (): void => {\n  startNodeTelemetry();\n};\nexport const other = 1;\n`;

  it.each([
    ["its named import", 'import { start } from "./telemetry.ts";\nstart();\n', {}],
    ["the name of its output file", 'import { start } from "./telemetry.js";\nstart();\n', {}],
    ["an import of the whole module", 'import * as telemetry from "./telemetry.ts";\ntelemetry.start();\n', {}],
    ["a dynamic import", 'const { start } = await import("./telemetry.ts");\nstart();\n', {}],
    ["a dynamic import with a callback", 'import("./telemetry.ts").then((telemetry) => telemetry.start());\n', {}],
    ["a module that gives its name again", 'import { begin } from "./all.ts";\nbegin();\n', { "src/all.ts": 'export { start as begin } from "./telemetry.ts";\n' }],
    ["a module that gives each name again", 'import { start } from "./all.ts";\nstart();\n', { "src/all.ts": 'export * from "./telemetry.ts";\n' }],
    ["a function of another module", 'import run from "./app/index.ts";\nrun();\n', { "src/app/index.ts": 'import { start } from "../telemetry.ts";\nexport default function run(): void {\n  start();\n}\n' }],
  ])("passes a call through %s", (_, main, files) => {
    expect(causeOf(main, { "src/telemetry.ts": TELEMETRY, ...files })).toBeUndefined();
  });

  it("passes a module that starts the telemetry at its import, also in a cycle of imports", () => {
    expect(causeOf('import "./telemetry.ts";\n', { "src/telemetry.ts": `import "./main.ts";\n${NODE}startNodeTelemetry();\n` })).toBeUndefined();
  });

  it("finds a fault when the entry imports the module and does not use its start", () => {
    expect(causeOf('import { other } from "./telemetry.ts";\nconsole.log(other);\n', { "src/telemetry.ts": TELEMETRY })).toBe(NO_START);
    expect(causeOf('import type { start } from "./telemetry.ts";\nexport type Start = typeof start;\n', { "src/telemetry.ts": TELEMETRY })).toBe(NO_START);
  });

  it("names a file that it cannot parse", () => {
    expect(causeOf('import "./bad.ts";\n', { "src/bad.ts": "const = 1;\n" })).toMatch(/has no call of run\(\)\. The check could not parse src\/bad\.ts \(.+\)\.$/);
  });
});

describe("a start by run() of the service", () => {
  const RUN = 'import { declare } from "./index.ts";\n\nawait declare().run();\n';

  it("passes run() from service 0.13, and a range with no plain version", () => {
    for (const range of ["^0.13.0", "^0.13.9", "~0.14.2", "^1.0.0", "workspace:*", "workspace:^"]) expect(causeOf(RUN, {}, range), range).toBeUndefined();
  });

  it("finds a fault for an older service, for telemetry: false and for run() of this", () => {
    expect(telemetryStartFault({ entry: ENTRY, read: (path) => (path === ENTRY ? RUN : undefined), serviceRange: "^0.12.5" })).toEqual({
      line: 3,
      cause: "run() starts the telemetry from @mark1russell7/service 0.13.0, and the range is ^0.12.5.",
    });
    const off = RUN.replace("run()", "run({ logger, telemetry: false })");
    expect(causeOf(off)).toBe("run() has the option telemetry: false, and no code that it reaches calls startNodeTelemetry().");
    expect(causeOf(`${NODE}startNodeTelemetry();\n${off}`)).toBeUndefined();
    expect(causeOf("this.run();\n")).toBe(NO_START);
  });

  it("finds the option telemetry: false on a line of its own", () => {
    const off = RUN.replace("run()", "run({\n  telemetry: false,\n})");
    expect(causeOf(off)).toBe("run() has the option telemetry: false, and no code that it reaches calls startNodeTelemetry().");
  });

  it("passes telemetry: false when a module of the package starts the telemetry", () => {
    const own = `import "./telemetry.ts";\n${RUN.replace("run()", "run({ telemetry: false })")}`;
    expect(causeOf(own, { "src/telemetry.ts": `${NODE}startNodeTelemetry();\n` })).toBeUndefined();
  });

  it("does not count run() of another module", () => {
    expect(causeOf('import "./pool.ts";\n', { "src/pool.ts": "pool.run();\n" })).toBe(NO_START);
  });

  it("passes the entry of the preset service, so a new service holds the rule", () => {
    const main = readFileSync(new URL("../../cli/src/presets/service/src/main.ts.tmpl", import.meta.url), "utf8");
    expect(causeOf(main)).toBeUndefined();
  });
});

describe("a start that turns off the context keys", () => {
  const OFF = /^startNodeTelemetry\(\) in src\/main\.ts has the option contextAttributes: false, so the spans and the log records get no context keys/;

  it.each([
    ["startNodeTelemetry() in the entry", `${NODE}startNodeTelemetry({ serviceName: "api", contextAttributes: false });\n`],
    ["startNodeTelemetry() next to run()", `${NODE}import { declare } from "./index.ts";\nstartNodeTelemetry({ contextAttributes: false });\nawait declare().run();\n`],
  ])("finds a fault in %s", (_, main) => {
    expect(causeOf(main)).toMatch(OFF);
  });

  it("names the file and the line of a start in a module of the package", () => {
    const files = { "src/telemetry.ts": `${CONTEXT}\nstartNodeContext({ spanProcessors, contextAttributes: false });\n` };
    const read = (path: string): string | undefined => ({ [ENTRY]: 'import "./telemetry.ts";\n', ...files })[path];
    expect(telemetryStartFault({ entry: ENTRY, read, serviceRange: "^0.13.0" })).toMatchObject({ file: "src/telemetry.ts", line: 3, cause: expect.stringMatching(/^startNodeContext\(\) in src\/telemetry\.ts has the option contextAttributes: false/) });
  });

  it("passes a start with contextAttributes: true, or with a value that the read cannot know", () => {
    expect(causeOf(`${NODE}startNodeTelemetry({ contextAttributes: true });\n`)).toBeUndefined();
    expect(causeOf(`${NODE}startNodeTelemetry({ contextAttributes: options.context });\n`)).toBeUndefined();
  });
});
