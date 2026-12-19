// The rules of telemetry on fixture repositories: telemetry-tested, service-otel, service-context and otel-one-context, and their
// ratchet (the option known). Each rule has a fixture that fails, a fixture that passes, and a known break.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { hasPropagationGate, otelRegistrations, parseKnown, runChecks, runStartFault, startsContext, type RuleResult } from "./index.ts";

const temp = mkdtempSync(join(tmpdir(), "conventions-telemetry-"));
afterAll(() => rmSync(temp, { recursive: true, force: true }));
let fixtures = 0;

/** The day of each check: after the day failsFrom of the four rules, so a break fails. */
const TODAY = "2027-01-12";

const SERVER = { name: "api", dependencies: { "@mark1russell7/service": "^1.0.0", "@mark1russell7/otel-ts": "^0.16.0" } };
const PROCEDURES = { name: "@procedures/thing", client: { procedures: "./dist/register.js" } };
const MAIN = 'import { startNodeTelemetry } from "@mark1russell7/otel-ts/node";\nstartNodeTelemetry();\n';
const OTEL_TEST = 'import { captureTelemetry } from "@mark1russell7/rigor-testkit/otel";\nconst capture = captureTelemetry();\n';
const PLAIN_TEST = 'import { it } from "vitest";\nit("runs", () => {});\n';

/** This function makes a git repository of one package with the manifest and the files, and gives its root. */
function repository(manifest: Record<string, unknown>, files: Readonly<Record<string, string>>): string {
  const root = join(temp, String(fixtures++));
  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  }
  for (const args of [["init", "-q", "-b", "main"], ["add", "-A"]]) {
    const result = spawnSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: root, encoding: "utf8" });
    if (result.status !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
  }
  return root;
}

function check(root: string, id: string): RuleResult {
  const result = runChecks({ root, only: [id], today: TODAY }).rules[0];
  if (result === undefined) throw new Error("no result");
  return result;
}

/** This function gives a manifest with the option known of a rule. */
const withKnown = (manifest: Record<string, unknown>, id: string, known: readonly string[]): Record<string, unknown> => ({
  ...manifest,
  conventions: { rules: { [id]: { known, reason: "The packages of the list wait for their items." } } },
});

describe("the rule telemetry-tested", () => {
  it("breaks a package with procedures and no test of its telemetry", () => {
    const result = check(repository(PROCEDURES, { "src/index.ts": "export const a = 1;\n", "src/index.test.ts": PLAIN_TEST }), "telemetry-tested");
    expect(result.status).toBe("break");
    expect(result.breaks.map((each) => each.message)).toEqual(["@procedures/thing declares procedures, and no test of it imports captureTelemetry of @mark1russell7/rigor-testkit/otel."]);
  });

  it("breaks a server package with no test of its telemetry", () => {
    const result = check(repository(SERVER, { "src/main.ts": MAIN }), "telemetry-tested");
    expect(result.breaks.map((each) => each.message)).toEqual(["api is a server package, and no test of it imports captureTelemetry of @mark1russell7/rigor-testkit/otel."]);
  });

  it("passes a package with a test that imports the entry, also in a folder test or by a dynamic import", () => {
    expect(check(repository(PROCEDURES, { "src/index.ts": "export const a = 1;\n", "src/index.test.ts": OTEL_TEST }), "telemetry-tested").status).toBe("pass");
    expect(check(repository(SERVER, { "src/main.ts": MAIN, "test/telemetry.ts": OTEL_TEST }), "telemetry-tested").status).toBe("pass");
    const dynamic = 'const { captureTelemetry } = await import("@mark1russell7/rigor-testkit/otel");\n';
    expect(check(repository(SERVER, { "src/main.ts": MAIN, "src/main.test.ts": dynamic }), "telemetry-tested").status).toBe("pass");
  });

  it("does not count an import in a source file that is not a test", () => {
    expect(check(repository(PROCEDURES, { "src/index.ts": OTEL_TEST }), "telemetry-tested").status).toBe("break");
  });

  it("does not examine a package with no procedures and no service", () => {
    expect(check(repository({ name: "lib" }, { "src/index.ts": "export const a = 1;\n" }), "telemetry-tested").status).toBe("pass");
  });
});

describe("the rule service-otel", () => {
  it("breaks a server package with no dependency on otel-ts, also with otel-ts only as a dev dependency", () => {
    const bare = { name: "api", dependencies: { "@mark1russell7/service": "^1.0.0" } };
    const result = check(repository(bare, { "src/main.ts": "export {};\n" }), "service-otel");
    expect(result.breaks.map((each) => [each.file, each.message])).toEqual([["package.json", "api is a server package with no dependency on @mark1russell7/otel-ts."]]);
    const dev = { ...bare, devDependencies: { "@mark1russell7/otel-ts": "^0.16.0" } };
    expect(check(repository(dev, { "src/main.ts": "export {};\n" }), "service-otel").status).toBe("break");
  });

  it("passes a server package with the dependency, and a package with no src/main.ts", () => {
    expect(check(repository(SERVER, { "src/main.ts": MAIN }), "service-otel").status).toBe("pass");
    expect(check(repository({ name: "api", dependencies: { "@mark1russell7/service": "^1.0.0" } }, { "src/index.ts": "export {};\n" }), "service-otel").status).toBe("pass");
  });
});

describe("the rule service-context", () => {
  it("reads no code in a comment that holds a line separator", () => {
    const imports = `import { startNodeContext } from "@mark1russell7/otel-ts/node/context";\n`;
    expect(startsContext(`${imports}startNodeContext();`)).toBe(true);
    expect(startsContext(`${imports}const a = 1; // startNodeContext()\u2028`)).toBe(false);
  });

  const RUNNER = { name: "api", dependencies: { "@mark1russell7/service": "^0.13.9", "@mark1russell7/otel-ts": "^0.16.9" } };
  const RUN = 'import { declare } from "./index.ts";\nawait declare().run();\n';
  const GATE = 'import { propagationGate } from "@mark1russell7/rigor-testkit/propagation";\nawait propagationGate({ key: "request.id", capture, transports });\n';
  const messages = (manifest: Record<string, unknown>, files: Readonly<Record<string, string>>): string[] => check(repository(manifest, files), "service-context").breaks.map((each) => each.message);

  it("passes a server package with a start and a gate: the run of service, or a call of otel-ts", () => {
    expect(messages(RUNNER, { "src/main.ts": RUN, "src/context.test.ts": GATE })).toEqual([]);
    const own = RUN.replace("run()", "run({ telemetry: false })");
    expect(messages(RUNNER, { "src/main.ts": own, "src/telemetry.ts": MAIN, "test/gate.ts": GATE })).toEqual([]);
  });

  it("breaks a server package with no context start", () => {
    const off = RUN.replace("run()", "run({\n  telemetry: false,\n})");
    const root = repository(RUNNER, { "src/main.ts": off, "src/context.test.ts": `${MAIN}${GATE}` });
    const result = check(root, "service-context");
    expect(result.status).toBe("break");
    expect(result.breaks.map((each) => [each.file, each.message])).toEqual([["src/main.ts", "api is a server package with no context start: run() has the option telemetry: false."]]);
  });

  it("breaks a server package with no gate, also with the gate only in a source file or in a comment", () => {
    const fault = ["api is a server package, and no test of it calls propagationGate() of @mark1russell7/rigor-testkit/propagation."];
    expect(messages(RUNNER, { "src/main.ts": RUN, "src/gate.ts": GATE })).toEqual(fault);
    expect(messages(RUNNER, { "src/main.ts": RUN, "src/context.test.ts": GATE.replaceAll(/^/gm, "// ") })).toEqual(fault);
  });

  it("does not examine a package that is not a server package", () => {
    expect(messages({ name: "lib" }, { "src/index.ts": "export {};\n" })).toEqual([]);
  });

  it("tells why run() does not start the context", () => {
    const on = (service: string, otel = true) => ({ dependencies: { "@mark1russell7/service": service, ...(otel ? { "@mark1russell7/otel-ts": "^0.16.9" } : {}) } });
    for (const range of ["^0.13.0", "~0.14.2", "^1.0.0", "workspace:*", "workspace:^"]) expect(runStartFault(RUN, on(range)), range).toBeUndefined();
    expect(runStartFault(RUN, on("^0.12.5"))).toBe("run() starts the context from @mark1russell7/service 0.13.0, and the range is ^0.12.5");
    expect(runStartFault(RUN, on("^0.13.9", false))).toBe("@mark1russell7/otel-ts is not a dependency, and run() then starts nothing");
    expect(runStartFault("// declare().run();\nexport {};\n", on("^0.13.9"))).toBe("src/main.ts has no call of run()");
  });

  it("reads a start only from a call with the import of otel-ts", () => {
    expect(startsContext(MAIN)).toBe(true);
    expect(startsContext(MAIN.replace("otel-ts/node", "otel-ts/node/context").replaceAll("Telemetry", "Context"))).toBe(true);
    expect(startsContext('import { startNodeTelemetry } from "./fake.ts";\nstartNodeTelemetry();\n')).toBe(false);
    expect(startsContext('import { startNodeTelemetry } from "@mark1russell7/otel-ts/node";\n')).toBe(false);
    expect(hasPropagationGate(GATE)).toBe(true);
    expect(hasPropagationGate('import type { PropagationCapture } from "@mark1russell7/rigor-testkit/propagation";\n')).toBe(false);
  });

  it("passes the files of the preset service, so a new service holds the rule", () => {
    const preset = (file: string): string => readFileSync(new URL(`../../cli/src/presets/service/src/${file}`, import.meta.url), "utf8");
    expect(messages(RUNNER, { "src/main.ts": preset("main.ts"), "src/context.test.ts": preset("context.test.ts") })).toEqual([]);
  });

  it("is a ratchet with the option known", () => {
    expect(messages(withKnown(RUNNER, "service-context", ["api ref-1"]), { "src/main.ts": RUN })).toEqual([]);
    expect(messages(withKnown(RUNNER, "service-context", ["api ref-1"]), { "src/main.ts": RUN, "src/context.test.ts": GATE })).toEqual(["api now passes service-context. Remove its entry from service-context.known, and close ref-1."]);
  });
});

describe("the rule otel-one-context", () => {
  it("finds each registration, and not one in a comment", () => {
    const text = [
      "trace.setGlobalTracerProvider(provider);",
      "propagation.setGlobalPropagator(new W3CTraceContextPropagator());",
      "context.setGlobalContextManager(manager); // the manager",
      "const sdk = new NodeSDK({});",
      "const provider = new  NodeTracerProvider();",
      "// trace.setGlobalTracerProvider(provider);",
      " * new NodeSDK() in a doc comment",
      "const ok = trace.getTracer('a'); // setGlobalPropagator(x)",
    ].join("\n");
    expect(otelRegistrations(text)).toEqual([
      { line: 1, what: "setGlobalTracerProvider" },
      { line: 2, what: "setGlobalPropagator" },
      { line: 3, what: "setGlobalContextManager" },
      { line: 4, what: "new NodeSDK" },
      { line: 5, what: "new NodeTracerProvider" },
    ]);
  });

  it("breaks a source that registers a provider, and not a test or a script", () => {
    const own = 'import { trace } from "@opentelemetry/api";\ntrace.setGlobalTracerProvider(provider);\n';
    const result = check(repository({ name: "lib" }, { "src/telemetry.ts": own, "src/telemetry.test.ts": own, "scripts/setup.ts": own }), "otel-one-context");
    expect(result.breaks.map((each) => [each.file, each.line])).toEqual([["src/telemetry.ts", 2]]);
  });

  it("passes the home otel-ts, the capture of the test kit, and a package that registers nothing", () => {
    const own = "trace.setGlobalTracerProvider(provider);\n";
    expect(check(repository({ name: "@mark1russell7/otel-ts" }, { "src/tracing.ts": own }), "otel-one-context").status).toBe("pass");
    expect(check(repository({ name: "@mark1russell7/rigor-testkit" }, { "src/otel.ts": own }), "otel-one-context").status).toBe("pass");
    expect(check(repository({ name: "lib" }, { "src/index.ts": MAIN }), "otel-one-context").status).toBe("pass");
  });
});

describe("the ratchet known", () => {
  it("passes a known break, and fails a new break in another package", () => {
    const manifest = withKnown({ ...PROCEDURES, private: true, workspaces: ["packages/*"] }, "telemetry-tested", ["@procedures/a TK-1"]);
    const root = repository(manifest, {
      "pnpm-workspace.yaml": "packages:\n  - packages/*\n",
      "packages/a/package.json": JSON.stringify({ name: "@procedures/a", client: { procedures: "./dist/register.js" } }),
      "packages/b/package.json": JSON.stringify({ name: "@procedures/b", client: { procedures: "./dist/register.js" } }),
      "packages/b/src/b.test.ts": OTEL_TEST,
    });
    expect(check(root, "telemetry-tested").status).toBe("pass");
    const later = repository(manifest, {
      "pnpm-workspace.yaml": "packages:\n  - packages/*\n",
      "packages/a/package.json": JSON.stringify({ name: "@procedures/a", client: { procedures: "./dist/register.js" } }),
      "packages/b/package.json": JSON.stringify({ name: "@procedures/b", client: { procedures: "./dist/register.js" } }),
    });
    expect(check(later, "telemetry-tested").breaks.map((each) => each.file)).toEqual(["packages/b/package.json"]);
  });

  it("fails a known package that now passes, and a known package that does not exist", () => {
    const fixed = repository(withKnown(SERVER, "service-otel", ["api TK-2"]), { "src/main.ts": MAIN });
    expect(check(fixed, "service-otel").breaks.map((each) => each.message)).toEqual(["api now passes service-otel. Remove its entry from service-otel.known, and close TK-2."]);
    const gone = repository(withKnown({ name: "lib" }, "otel-one-context", ["other TK-3"]), { "src/index.ts": "export {};\n" });
    expect(check(gone, "otel-one-context").breaks.map((each) => each.message)).toEqual(["otel-one-context.known lists other (TK-3), but the repository has no such package that the rule examines. Remove the entry."]);
  });

  it("refuses an entry with no item id", () => {
    const { known, breaks } = parseKnown("service-otel", { known: ["api", "api TK-2", "api TK-2 extra", "api strategy/d112-three-part-gate"] }, "");
    expect(known).toEqual([{ key: "api", item: "TK-2" }, { key: "api", item: "strategy/d112-three-part-gate" }]);
    expect(breaks).toHaveLength(2);
  });

  it("is a warning before the day failsFrom", () => {
    const root = repository({ name: "api", dependencies: { "@mark1russell7/service": "^1.0.0" } }, { "src/main.ts": "export {};\n" });
    const result = runChecks({ root, only: ["service-otel"], today: "2026-12-20" });
    expect(result.rules[0]?.status).toBe("warn");
    expect(result.failed).toBe(false);
  });
});
