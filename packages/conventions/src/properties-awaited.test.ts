// The rule properties-awaited on small repositories. The test gives the list of the files to the rule, so no case starts git.
import { gitFixtures } from "@mark1russell7/rigor-testkit/git-fixture";
import { afterAll, describe, expect, it } from "vitest";
import { breaksOnFiles, type Files } from "../test/rule-on-files.ts";
import { createContext, defaultOptions, propertiesAwaited, RULES, runChecks, type Break, type RuleContext } from "./index.ts";

const repos = gitFixtures("conventions-properties-awaited-");
afterAll(() => repos.remove());

const ENTRY = "@mark1russell7/rigor-testkit/awaits";
/** The test that the repositories have. */
const GATE = `import { join } from "node:path";
import { unawaitedProperties } from "${ENTRY}";
import { expect, it } from "vitest";

const FLOOR: number = 3;

it("waits for each property", () => {
  const { calls, lost } = unawaitedProperties(join(import.meta.dirname, "../.."));
  expect(lost).toEqual([]);
  expect(calls).toBeGreaterThanOrEqual(FLOOR);
});
`;
const ROOT = { name: "lib", devDependencies: { "fast-check": "^5.0.1" } };
const MESSAGE = `lib has fast-check 5 or later, and no test of the repository calls unawaitedProperties of ${ENTRY}.`;

const breaksOf = (files: Files, manifest: Readonly<Record<string, unknown>> = ROOT): readonly Break[] => breaksOnFiles(repos, propertiesAwaited, manifest, files);

/** This function gives the breaks for one test file with a text. */
const withTest = (text: string, path = "src/property-awaits.test.ts"): readonly Break[] => breaksOf({ [path]: text });

/** This function gives the files of a workspace, by the manifests of its packages. */
const workspace = (packages: Readonly<Record<string, object>>, files: Files = {}): Files => ({
  ...Object.fromEntries(Object.entries(packages).map(([folder, manifest]) => [`${folder}/package.json`, `${JSON.stringify(manifest, null, 2)}\n`])),
  ...files,
});
const WORKSPACE_ROOT = { name: "root", private: true, workspaces: ["packages/*"] };

describe("properties-awaited", () => {
  it("is a rule of the check, and gives each repository three weeks", () => {
    expect(RULES).toContain(propertiesAwaited);
    expect(propertiesAwaited.failsFrom).toBe("2027-01-25");
  });

  it("finds a repository with fast-check 5 and no check, at the line of the specifier", () => {
    expect(breaksOf({ "src/a.test.ts": 'import * as fc from "fast-check";\nfc.assert(fc.property(fc.nat(), (n) => n < 0));\n' })).toEqual([{ file: "package.json", line: 4, message: MESSAGE }]);
  });

  it("passes the test that the repositories have, and fails when its call goes", () => {
    expect(withTest(GATE)).toEqual([]);
    const noCall = GATE.replace(/unawaitedProperties\(join.*\)\);/u, "{ calls: 3, lost: [] };");
    expect(noCall).not.toBe(GATE);
    expect(withTest(noCall)).toHaveLength(1);
  });

  it.each([
    ["another local name", `import { unawaitedPropertiesOf as lost } from "${ENTRY}";\nlost({});\n`],
    ["a namespace", `import * as awaits from "${ENTRY}";\nawaits.unawaitedProperties(".");\n`],
    ["a dynamic import", `const { unawaitedProperties } = await import("${ENTRY}");\nunawaitedProperties(".");\n`],
    ["a dynamic import with another local name", `const { unawaitedProperties: lost } = await import("${ENTRY}");\nlost(".");\n`],
    ["a dynamic import with a member", `(await import("${ENTRY}")).unawaitedProperties(".");\n`],
  ])("reads %s", (_form, text) => {
    expect(withTest(text)).toEqual([]);
  });

  it.each([
    ["an import with no call", `import { unawaitedProperties } from "${ENTRY}";\nexport const f = unawaitedProperties;\n`],
    ["a comment", `// import { unawaitedProperties } from "${ENTRY}";\n// unawaitedProperties(".");\n`],
    ["a string", `export const text = 'import { unawaitedProperties } from "${ENTRY}"; unawaitedProperties(".");';\n`],
    ["a local function with the same name", "const unawaitedProperties = (folder: string) => folder;\nunawaitedProperties('.');\n"],
    ["a member of another object", `import { unawaitedProperties } from "${ENTRY}";\nimport * as own from "./own.ts";\nown.unawaitedProperties(unawaitedProperties);\n`],
    ["a comment in a file that does not parse", `// unawaitedProperties(".") of "${ENTRY}"\nexport const view = <p>text</p>;\n`],
    ["an import of another entry", 'import { unawaitedProperties } from "./awaits.ts";\nunawaitedProperties(".");\n'],
  ])("does not count %s", (_form, text) => {
    expect(withTest(text)).toHaveLength(1);
  });

  it("counts only a test file", () => {
    expect(withTest(GATE, "src/property-awaits.ts")).toHaveLength(1);
    expect(withTest(GATE, "src/__tests__/awaits.ts")).toEqual([]);
  });

  it.each(["^5.0.0", "5.1.2", ">=5", "^6.0.0", "^5.0.0 || ^6.0.0", "^4.0.0 || ^5.0.0", ">=3", "*"])("examines the range %s", (range) => {
    expect(breaksOf({}, { name: "lib", devDependencies: { "fast-check": range } })).toHaveLength(1);
  });

  it.each(["^4.11.0", "4.11.0", ">=3 <5"])("passes the range %s, which gives a version before 5", (range) => {
    expect(breaksOf({}, { name: "lib", devDependencies: { "fast-check": range } })).toEqual([]);
  });

  it("passes a peer range that also accepts version 4, because another field gives the version", () => {
    const peer = { "fast-check": "^4.0.0 || ^5.0.0" };
    expect(breaksOf({}, { name: "lib", peerDependencies: peer, devDependencies: { "fast-check": "^4.11.0" } })).toEqual([]);
    expect(breaksOf({}, { name: "lib", peerDependencies: peer, devDependencies: { "fast-check": "^5.0.0" } })).toHaveLength(1);
  });

  it("counts such a peer range when no other field gives the version", () => {
    expect(breaksOf({}, { name: "lib", peerDependencies: { "fast-check": "^4.0.0 || ^5.0.0" } })).toHaveLength(1);
    expect(breaksOf({}, { name: "lib", peerDependencies: { "fast-check": "^4.0.0" } })).toEqual([]);
  });

  it.each(["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"])("reads the field %s", (field) => {
    expect(breaksOf({}, { name: "lib", [field]: { "fast-check": "^5.0.0" } })).toHaveLength(1);
  });

  it("passes a repository with no fast-check", () => {
    expect(breaksOf({}, { name: "lib", devDependencies: { "fast-check-helper": "^5.0.0" } })).toEqual([]);
  });

  it("gives one break for a workspace, and one test in any package is sufficient", () => {
    const packages = { "packages/a": { name: "a" }, "packages/b": { name: "b", dependencies: { "fast-check": "^5.0.0" } }, "packages/c": { name: "c", devDependencies: { "fast-check": "^5.0.0" } } };
    expect(breaksOf(workspace(packages), WORKSPACE_ROOT)).toEqual([{ file: "packages/b/package.json", line: 4, message: MESSAGE.replace("lib", "b") }]);
    expect(breaksOf(workspace(packages, { "packages/a/src/property-awaits.test.ts": GATE }), WORKSPACE_ROOT)).toEqual([]);
  });

  it("accepts the source file of the entry only in the package of the check", () => {
    const own = 'import { unawaitedProperties } from "./awaits.ts";\nunawaitedProperties(".");\n';
    const packages = { "packages/testkit": { name: "@mark1russell7/rigor-testkit", devDependencies: { "fast-check": "^5.0.0" } }, "packages/testkit-b": { name: "b" } };
    expect(breaksOf(workspace(packages, { "packages/testkit/src/awaits.test.ts": own }), WORKSPACE_ROOT)).toEqual([]);
    expect(breaksOf(workspace(packages, { "packages/testkit-b/src/awaits.test.ts": own }), WORKSPACE_ROOT)).toHaveLength(1);
  });

  it("is a warning before its day, and then it fails", () => {
    const root = repos.folder();
    repos.write(root, { "package.json": `${JSON.stringify(ROOT, null, 2)}\n` });
    const files = { ...propertiesAwaited, check: (context: RuleContext) => propertiesAwaited.check({ ...context, gitFiles: () => ["package.json"] }, {}) };
    expect(runChecks({ root, rules: [files], today: "2027-01-24" })).toMatchObject({ failed: false, rules: [{ status: "warn" }] });
    expect(runChecks({ root, rules: [files], today: "2027-01-25" })).toMatchObject({ failed: true, rules: [{ status: "break" }] });
  });

  it("skips a folder that is not in a git repository", () => {
    expect(propertiesAwaited.check(contextOf({}, () => undefined), defaultOptions(propertiesAwaited))).toEqual({ skipped: "the root is not in a git repository" });
  });
});

/** This function gives the context of a repository of one package. */
function contextOf(manifest: object, gitFiles: () => readonly string[] | undefined, files: Files = {}): RuleContext {
  const root = repos.folder();
  repos.write(root, { "package.json": JSON.stringify(manifest), ...files });
  return { ...createContext(root, { rules: {} }, { env: {} }), gitFiles };
}

describe("the part with no read of properties-awaited", () => {
  const noReadOf = (manifest: object, files: Files = {}): string | undefined =>
    propertiesAwaited.noRead?.(contextOf(manifest, () => Object.keys(files), files), {});

  it.each(["catalog:", "latest", "npm:fast-check@^5.0.0"])("names the specifier %s, which gives no version", (specifier) => {
    const manifest = { dependencies: { "fast-check": specifier } };
    expect(noReadOf(manifest)).toBe(`the specifier "${specifier}" of fast-check in package.json is not a version range, so the rule does not know its version`);
    expect(noReadOf(manifest, { "src/property-awaits.test.ts": GATE })).toBeUndefined();
  });

  it.each([
    ["src/gate.test.tsx", `${GATE}export const view = <p>text</p>;\n`],
    ["src/gate.test.ts", `${GATE}enum Kind { One }\n`],
  ])("reads the lines of the test %s, which does not parse", (path, text) => {
    expect(withTest(text, path)).toEqual([]);
    expect(withTest(text.replace("= unawaitedProperties(", "= other("), path)).toHaveLength(1);
  });

  it("reads another local name and the entry of the home package in a test that does not parse", () => {
    const view = "export const view = <p>text</p>;\n";
    expect(withTest(`import { unawaitedProperties as lost } from "${ENTRY}";\nlost(".");\n${view}`, "src/gate.test.tsx")).toEqual([]);
    expect(withTest(`import { unawaitedProperties as lost } from "${ENTRY}";\n${view}`, "src/gate.test.tsx")).toHaveLength(1);
    const own = { "src/gate.test.tsx": `import { unawaitedProperties } from "./awaits.ts";\nunawaitedProperties(".");\n${view}` };
    expect(breaksOf(own, { ...ROOT, name: "@mark1russell7/rigor-testkit" })).toEqual([]);
    expect(breaksOf(own)).toHaveLength(1);
  });

  it("names a test that it cannot read, next to the break", () => {
    const context = contextOf(ROOT, () => ["src/gone.test.ts"]);
    expect(propertiesAwaited.check(context, {})).toHaveLength(1);
    expect(propertiesAwaited.noRead?.(context, {})).toBe("the rule cannot read 1 test file(s) that git tracks, the first is src/gone.test.ts");
  });

  it("gives nothing when the rule reads each specifier, or finds version 5 in another field", () => {
    expect(noReadOf({ devDependencies: { "fast-check": "^4.0.0" } })).toBeUndefined();
    expect(noReadOf({ dependencies: { "fast-check": "catalog:" }, devDependencies: { "fast-check": "^5.0.0" } })).toBeUndefined();
  });
});
