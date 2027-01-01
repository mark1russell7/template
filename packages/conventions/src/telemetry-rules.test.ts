// The rules of direction 112 on fixture repositories: telemetry-tested, context-gated, service-otel and otel-one-context, and their
// ratchet (the option known). Each rule has a fixture that fails, a fixture that passes, and a known break.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gitFixtures } from "@mark1russell7/rigor-testkit/git-fixture";
import { afterAll, describe, expect, it } from "vitest";
import { breaksOnFiles } from "../test/rule-on-files.ts";
import { HOME_EXPORTS, otelRegistrations, parseKnown, runChecks, type Break, type RuleResult } from "./index.ts";
import { contextRange, raisedRange } from "./rules/context-range.ts";

const repos = gitFixtures("conventions-telemetry-");
afterAll(() => repos.remove());

/** The day of each check: after the day failsFrom of the three rules, so a break fails. */
const TODAY = "2027-01-05";

const SERVER = { name: "api", dependencies: { "@mark1russell7/service": "^1.0.0", "@mark1russell7/otel-ts": "^0.16.0" } };
const PROCEDURES = { name: "@procedures/thing", client: { procedures: "./dist/register.js" } };
const MAIN = 'import { startNodeTelemetry } from "@mark1russell7/otel-ts/node";\nstartNodeTelemetry();\n';
const OTEL_TEST = 'import { captureTelemetry } from "@mark1russell7/rigor-testkit/otel";\nconst capture = captureTelemetry();\n';
const PLAIN_TEST = 'import { it } from "vitest";\nit("runs", () => {});\n';
const GATE_TEST = 'import { propagationGate } from "@mark1russell7/rigor-testkit/propagation";\nawait propagationGate(options);\n';

/** A day after the day failsFrom of the rule context-gated, so a break fails. */
const GATE_DAY = "2027-01-12";

/** This function gives the root of a git repository of one package. The cases with the same manifest and files share it. */
function repository(manifest: Record<string, unknown>, files: Readonly<Record<string, string>>): string {
  return repos.shared(JSON.stringify([manifest, files]), () => {
    const root = repos.folder();
    writeFileSync(join(root, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
    repos.write(root, files);
    repos.stageAll(root);
    return root;
  });
}

function check(root: string, id: string, today = TODAY): RuleResult {
  const result = runChecks({ root, only: [id], today }).rules[0];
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

describe("the rule context-gated", () => {
  it("breaks a server package with a test of its telemetry and no context gate", () => {
    const result = check(repository(SERVER, { "src/main.ts": MAIN, "src/main.test.ts": OTEL_TEST }), "context-gated", GATE_DAY);
    expect(result.status).toBe("break");
    expect(result.breaks.map((each) => each.message)).toEqual(["api is a server package, and no test of it imports propagationGate of @mark1russell7/rigor-testkit/propagation."]);
  });

  it("warns before its day failsFrom", () => {
    expect(check(repository(SERVER, { "src/main.ts": MAIN }), "context-gated", "2027-01-10").status).toBe("warn");
  });

  it("passes a server package with a test that imports the gate, also in a folder test or by a dynamic import", () => {
    expect(check(repository(SERVER, { "src/main.ts": MAIN, "src/context.test.ts": GATE_TEST }), "context-gated", GATE_DAY).status).toBe("pass");
    expect(check(repository(SERVER, { "src/main.ts": MAIN, "test/context.ts": GATE_TEST }), "context-gated", GATE_DAY).status).toBe("pass");
    const dynamic = 'const { propagationGate } = await import("@mark1russell7/rigor-testkit/propagation");\n';
    expect(check(repository(SERVER, { "src/main.ts": MAIN, "src/main.test.ts": dynamic }), "context-gated", GATE_DAY).status).toBe("pass");
  });

  it("does not count an import in a source file that is not a test, or the entry /otel", () => {
    expect(check(repository(SERVER, { "src/main.ts": MAIN, "src/gate.ts": GATE_TEST }), "context-gated", GATE_DAY).status).toBe("break");
    expect(check(repository(SERVER, { "src/main.ts": MAIN, "src/main.test.ts": GATE_TEST.replace("/propagation", "/otel") }), "context-gated", GATE_DAY).status).toBe("break");
  });

  it("does not examine a package that is not a server, also with procedures", () => {
    expect(check(repository(PROCEDURES, { "src/index.ts": "export const a = 1;\n" }), "context-gated", GATE_DAY).status).toBe("pass");
  });

  it("is a ratchet with the option known: a listed package passes with no gate, and fails when it has one", () => {
    const manifest = (name: string): string => `${JSON.stringify({ ...SERVER, name }, null, 2)}\n`;
    const root = repository(withKnown({ name: "root", private: true }, "context-gated", ["bare ref-1", "gated ref-2"]), {
      "pnpm-workspace.yaml": "packages:\n  - packages/*\n",
      "packages/bare/package.json": manifest("bare"),
      "packages/bare/src/main.ts": MAIN,
      "packages/gated/package.json": manifest("gated"),
      "packages/gated/src/main.ts": MAIN,
      "packages/gated/src/context.test.ts": GATE_TEST,
    });
    expect(check(root, "context-gated", GATE_DAY).breaks.map((each) => each.message)).toEqual(["gated now passes context-gated. Remove its entry from context-gated.known, and close ref-2."]);
  });

  it("passes the gate of the preset service, so a new service holds the rule", () => {
    const gate = readFileSync(new URL("../../cli/src/presets/service/src/context-gate.test.ts.tmpl", import.meta.url), "utf8");
    expect(check(repository(SERVER, { "src/main.ts": MAIN, "src/context-gate.test.ts": gate }), "context-gated", GATE_DAY).status).toBe("pass");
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

  it("breaks a server package that has the dependency, and whose entry never starts the telemetry", () => {
    const result = check(repository(SERVER, { "src/main.ts": 'import { listen } from "./server.ts";\nlisten();\n', "src/server.ts": "export const listen = (): void => {};\n" }), "service-otel");
    expect(result.status).toBe("break");
    expect(result.breaks.map((each) => [each.file, each.line, each.message])).toEqual([
      ["src/main.ts", 1, "api is a server package, and src/main.ts does not start the telemetry: no code that it reaches calls startNodeTelemetry(), and it has no call of run()."],
    ]);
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

  it("breaks a source that registers a provider, and not a test, a page host of a browser test or a script", () => {
    const own = 'import { trace } from "@opentelemetry/api";\ntrace.setGlobalTracerProvider(provider);\n';
    const result = check(repository({ name: "lib" }, { "src/telemetry.ts": own, "src/telemetry.test.ts": own, "scripts/setup.ts": own, "e2e/host.ts": own, "src/e2e.ts": own }), "otel-one-context");
    expect(result.breaks.map((each) => [each.file, each.line])).toEqual([
      ["src/e2e.ts", 2],
      ["src/telemetry.ts", 2],
    ]);
  });

  it("passes the home otel-ts, the capture of the test kit, and a package that registers nothing", () => {
    const own = "trace.setGlobalTracerProvider(provider);\n";
    expect(check(repository({ name: "@mark1russell7/otel-ts" }, { "src/tracing.ts": own }), "otel-one-context").status).toBe("pass");
    expect(check(repository({ name: "@mark1russell7/rigor-testkit" }, { "src/otel.ts": own }), "otel-one-context").status).toBe("pass");
    expect(check(repository({ name: "lib" }, { "src/index.ts": MAIN }), "otel-one-context").status).toBe("pass");
  });
});

describe("the rule context-range", () => {
  const ranges = (manifest: Record<string, unknown>, files: Readonly<Record<string, string>> = {}): RuleResult => check(repository(manifest, files), "context-range");

  it("breaks the ranges of the old service preset, also in the root of a workspace", () => {
    const old = { "@mark1russell7/otel-ts": "^0.10.3", "@mark1russell7/service": "^0.9.3" };
    const result = ranges(
      { name: "root", private: true, devDependencies: old },
      { "pnpm-workspace.yaml": "packages:\n  - packages/*\n", "packages/api/package.json": `${JSON.stringify({ name: "api", dependencies: { "@mark1russell7/service": "0.12.4" } }, null, 2)}\n` },
    );
    expect(result.status).toBe("break");
    expect(result.breaks.map((each) => [each.file, each.line, each.message.split(".")[0]?.split(":")[0]])).toEqual([
      ["package.json", 5, "@mark1russell7/otel-ts"],
      ["package.json", 6, "@mark1russell7/service"],
      ["packages/api/package.json", 4, "@mark1russell7/service"],
    ]);
    expect(result.breaks[1]?.message).toBe(
      "@mark1russell7/service: the range ^0.9.3 in devDependencies cannot reach 0.13, the first version that starts the context of telemetry. A service with it drops the trace of each caller. Raise the range to the newest version.",
    );
  });

  it("passes the first version, a later version, a range that it does not read and a package with no dependency on them", () => {
    const pass = { "@mark1russell7/otel-ts": "^0.11.0", "@mark1russell7/service": "^0.13.0" };
    expect(ranges({ name: "a", dependencies: pass, devDependencies: { "@mark1russell7/service": "^1.0.0" }, peerDependencies: { "@mark1russell7/otel-ts": "^0.7.6 || ^0.16.9" } }).status).toBe("pass");
    expect(ranges({ name: "b", dependencies: { "@mark1russell7/service": "workspace:*", "@mark1russell7/lag": "^0.1.0" } }).status).toBe("pass");
  });

  it("gives the range of the index of the homes as the fix, and no fix for a range of peerDependencies", () => {
    const old = { "@mark1russell7/service": "^0.9.3" };
    const read = (manifest: Record<string, unknown>): readonly Break[] => breaksOnFiles(repos, contextRange, manifest, {});
    const breaks = read({ name: "a", devDependencies: { "@mark1russell7/lag": "^0.1.0", ...old }, peerDependencies: old });
    const newest = `"@mark1russell7/service": "^${String(HOME_EXPORTS["@mark1russell7/service"]?.version)}"`;
    const edits = breaks.map((each) => each.edits);
    expect(edits).toHaveLength(2);
    expect(edits.filter((each) => each === undefined)).toHaveLength(1);
    const edit = edits.flatMap((each) => each ?? [])[0];
    // Only the line of devDependencies changes
    expect(edit?.after).toBe(edit?.before.replace('"@mark1russell7/service": "^0.9.3"', newest));
    expect(read(JSON.parse(edit?.after ?? "{}") as Record<string, unknown>)).toHaveLength(1);
  });

  it("gives no fix from an index that is older than the first version, and for a manifest on one line", () => {
    const name = "@mark1russell7/service";
    const text = `{\n  "devDependencies": {\n    "${name}": "^0.9.3"\n  }\n}\n`;
    expect(raisedRange({ text }, "devDependencies", name, "^0.9.3", [0, 13], "0.14.2")).toBe(text.replace("^0.9.3", "^0.14.2"));
    expect(raisedRange({ text }, "devDependencies", name, "^0.9.3", [0, 13], "0.12.9")).toBeUndefined();
    expect(raisedRange({ text }, "devDependencies", "@mark1russell7/otel-ts", "^0.9.3", [0, 11])).toBeUndefined();
    expect(raisedRange({ text: JSON.stringify({ devDependencies: { [name]: "^0.9.3" } }) }, "devDependencies", name, "^0.9.3", [0, 13], "0.14.2")).toBeUndefined();
  });

  it("keeps a known break until its package passes, and warns before its day", () => {
    const manifest = { name: "api", dependencies: { "@mark1russell7/service": "^0.9.3" } };
    expect(ranges(withKnown(manifest, "context-range", ["api TK-4"])).status).toBe("pass");
    expect(ranges(withKnown({ name: "api" }, "context-range", ["api TK-4"])).breaks[0]?.message).toContain("api now passes context-range");
    expect(check(repository(manifest, {}), "context-range", "2027-01-04").status).toBe("warn");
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
