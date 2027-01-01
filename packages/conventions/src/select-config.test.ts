import { describe, expect, it } from "vitest";
import { configFacts } from "./select-config.ts";

const lock = (version: string): string => `lockfileVersion: '9.0'
importers:
  .:
    devDependencies:
      tool:
        specifier: ^1.0.0
        version: 1.0.0
  packages/a:
    dependencies:
      lib:
        specifier: ^1.0.0
        version: 1.0.0
packages:
  tool@1.0.0: {}
  lib@1.0.0: {}
  deep@${version}: {}
snapshots:
  tool@1.0.0: {}
  lib@1.0.0:
    dependencies:
      deep: ${version}
  deep@${version}: {}
`;

const json = (value: unknown): string => JSON.stringify(value);

describe("configFacts", () => {
  it("gives the direct dependencies that a lockfile changes at a depth", () => {
    expect(configFacts({ path: "pnpm-lock.yaml", before: lock("1.0.0"), after: lock("1.1.0") })).toEqual({ path: "pnpm-lock.yaml", dependencies: ["lib"], scripts: [], fields: [], words: ["lib"] });
  });

  it("selects each test for a config that it cannot read", () => {
    expect(configFacts({ path: "pnpm-lock.yaml", after: lock("1.0.0") })?.every).toBe("the lockfile is new or removed");
    expect(configFacts({ path: "a/package.json", before: "{", after: "{}" })?.every).toBe("a package.json that is not valid JSON");
    expect(configFacts({ path: "pnpm-workspace.yaml", before: "a: 1", after: "a: 2" })?.every).toBe("the packages and the settings of the workspace");
  });

  it("selects each test for a package.json with no text on the two sides", () => {
    expect(configFacts({ path: "a/package.json" })?.every).toBe("a package.json with no text");
    expect(configFacts({ path: "a/package.json", after: "{}" })?.every).toBeUndefined();
  });

  it("gives the dependencies, the scripts and the fields of a package.json", () => {
    const before = json({ name: "a", version: "1.0.0", dependencies: { lib: "1", same: "1" }, scripts: { lint: "a", test: "b" }, tool: { rule: 1 } });
    const after = json({ name: "a", version: "1.0.1", dependencies: { lib: "2", same: "1" }, scripts: { lint: "c", test: "b" }, tool: { rule: 2 } });
    expect(configFacts({ path: "packages/a/package.json", before, after })).toEqual({ path: "packages/a/package.json", dependencies: ["lib"], scripts: ["lint"], fields: ["tool"], words: ["lib", "lint", "tool"] });
  });

  it("gives the commands of a changed field bin as words", () => {
    const words = (before: unknown, after: unknown) => configFacts({ path: "a/package.json", before: json(before), after: json(after) })?.words;
    expect(words({ name: "@s/a", bin: { run: "./a.js", same: "./s.js" } }, { name: "@s/a", bin: { run: "./b.js", same: "./s.js" } })).toEqual(["bin", "run"]);
    expect(words({ name: "@s/tool", bin: "./a.js" }, { name: "@s/tool", bin: "./b.js" })).toEqual(["bin", "tool"]);
  });

  it("gives the folder of a change of the module resolution", () => {
    expect(configFacts({ path: "packages/a/package.json", before: json({ exports: "./a.js" }), after: json({ exports: "./b.js" }) })?.folder).toBe("packages/a");
    expect(configFacts({ path: "package.json", before: json({ name: "a" }), after: json({ name: "b" }) })?.folder).toBe("");
    expect(configFacts({ path: "packages/a/package.json", after: json({ type: "module" }) })?.folder).toBe("packages/a");
  });

  it("gives the name of a workflow, and nothing for another file", () => {
    expect(configFacts({ path: ".github/workflows/ci.yml" })?.words).toEqual(["ci.yml"]);
    expect(configFacts({ path: "src/a.ts" })).toBeUndefined();
  });
});
