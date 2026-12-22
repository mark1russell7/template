// The key of a test result. The main property: the key changes for each change that selects the test, and for no other.
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { type TestKeyInput, testKeys } from "./select-keys.ts";
import { selectTests, type TestRules } from "./select-tests.ts";

const RULES: TestRules = { tests: ["**/*.test.ts"], inert: ["**/*.md"], global: ["fixtures/**"] };
const PACKAGES = [
  { folder: "", name: "root" },
  { folder: "packages/a", name: "@x/a" },
  { folder: "packages/b", name: "@x/b" },
];
const TREE: Record<string, string> = {
  "package.json": "{}",
  "vitest.config.ts": "export default {};\n",
  "fixtures/one.ts": "export const one = 1;\n",
  "README.md": "text\n",
  "packages/a/src/a.ts": "export const a = 1;\n",
  "packages/a/src/a.test.ts": 'import { a } from "./a.ts";\n',
  "packages/a/src/lone.ts": "export const lone = 1;\n",
  "packages/b/src/b.ts": 'import { a } from "../../a/src/a.ts";\nexport const b = a;\n',
  "packages/b/src/b.test.ts": 'import { b } from "./b.ts";\n',
};
const lock = (yaml: string, left: string): string => `lockfileVersion: '9.0'
importers:
  .: {}
  packages/a:
    dependencies:
      yaml: { specifier: ^2.0.0, version: ${yaml} }
  packages/b:
    dependencies:
      left: { specifier: ^1.0.0, version: ${left} }
packages:
  yaml@${yaml}: { resolution: { integrity: y${yaml} } }
  left@${left}: { resolution: { integrity: l${left} } }
snapshots:
  yaml@${yaml}: {}
  left@${left}: {}
`;

const blob = (text: string): string => createHash("sha1").update(text).digest("hex");
const inputOf = (tree: Record<string, string>, over: Partial<TestKeyInput> = {}): TestKeyInput => ({
  paths: Object.keys(tree).sort(),
  texts: new Map(Object.entries(tree)),
  ids: new Map(Object.entries(tree).map(([path, text]) => [path, blob(text)])),
  packages: PACKAGES,
  rules: RULES,
  env: { node: "26" },
  ...over,
});
const keys = (tree: Record<string, string>, over: Partial<TestKeyInput> = {}): Map<string, string> => new Map(testKeys(inputOf(tree, over)).map((item) => [item.path, item.key]));
/** The tests whose key is not the same in the two maps. */
const moved = (before: Map<string, string>, after: Map<string, string>): string[] => [...after].filter(([path, key]) => before.get(path) !== key).map(([path]) => path);

describe("testKeys", () => {
  it("changes the key of a test for each file whose change selects it, and for no other file", () => {
    const before = keys(TREE);
    for (const path of Object.keys(TREE)) {
      const after = { ...TREE, [path]: `${TREE[path] ?? ""}\n` };
      const { paths, texts } = inputOf(after);
      const choice = selectTests({ changes: [{ path, status: "M" }], paths, texts, packages: PACKAGES, rules: RULES });
      expect(moved(before, keys(after)), path).toEqual(choice.everything ? [...before.keys()] : choice.selected.map((test) => test.path));
    }
  });

  it("gives the same key for the same tree in another order", () => {
    const { paths, texts } = inputOf(TREE);
    expect(moved(keys(TREE), keys(TREE, { paths: [...paths].reverse(), texts: new Map([...texts].reverse()) }))).toEqual([]);
  });

  it("names the inputs of a test", () => {
    expect(testKeys(inputOf(TREE)).find((item) => item.path === "packages/b/src/b.test.ts")?.files).toEqual([
      "fixtures/one.ts",
      "package.json",
      "packages/a/src/a.ts",
      "packages/b/src/b.test.ts",
      "packages/b/src/b.ts",
      "vitest.config.ts",
    ]);
  });

  it("reads the lockfile by the packages that the test loads", () => {
    const at = (text: string): Map<string, string> => keys({ ...TREE, "pnpm-lock.yaml": text }, { lockfile: { path: "pnpm-lock.yaml", text } });
    const before = at(lock("2.0.0", "1.0.0"));
    expect(moved(before, at(lock("2.0.0", "1.0.1")))).toEqual(["packages/b/src/b.test.ts"]);
    // The test of b loads a file of a, so a new dependency of a is an input of it
    expect(moved(before, at(lock("2.0.1", "1.0.0")))).toEqual(["packages/a/src/a.test.ts", "packages/b/src/b.test.ts"]);
    expect(moved(before, at(`${lock("2.0.0", "1.0.0")}\n# a comment\n`))).toEqual([]);
    expect(moved(before, at(`${lock("2.0.0", "1.0.0")}settings: { autoInstallPeers: true }\n`))).toHaveLength(2);
  });

  it("has the declared environment and the traced inputs", () => {
    const before = keys(TREE);
    expect(moved(before, keys(TREE, { env: { node: "27" } }))).toHaveLength(2);
    const traced = new Map([["packages/a/src/a.test.ts", { files: new Set(["README.md"]), folders: new Set<string>() }]]);
    const changed = { ...TREE, "README.md": "new\n" };
    expect(moved(keys(TREE, { traced }), keys(changed, { traced }))).toEqual(["packages/a/src/a.test.ts"]);
    expect(moved(before, keys(changed))).toEqual([]);
  });

  it("has the names in each folder that a traced test lists, and not the content of the files", () => {
    const test = "packages/a/src/a.test.ts";
    const at = (folder: string, tree: Record<string, string>): Map<string, string> => keys(tree, { traced: new Map([[test, { files: new Set<string>(), folders: new Set([folder]) }]]) });
    const before = { ...TREE, "docs/one.md": "1\n" };
    const move = (folder: string, tree: Record<string, string>): string[] => moved(at(folder, before), at(folder, tree));
    expect(move("docs", { ...before, "docs/two.md": "2\n" })).toEqual([test]);
    expect(move("docs", { ...before, "docs/deep/two.md": "2\n" })).toEqual([test]);
    expect(move("docs", { ...before, "docs/one.md": "new\n" })).toEqual([]);
    expect(move("", { ...before, "docs/two.md": "2\n" })).toEqual([]);
    expect(move("", TREE)).toEqual([test]);
  });

  it("has the text of the lockfile for a test that reads it", () => {
    const test = "packages/a/src/a.test.ts";
    const traced = new Map([[test, { files: new Set(["pnpm-lock.yaml"]), folders: new Set<string>() }]]);
    const at = (text: string): Map<string, string> => keys({ ...TREE, "pnpm-lock.yaml": text }, { traced, lockfile: { path: "pnpm-lock.yaml", text } });
    expect(moved(at(lock("2.0.0", "1.0.0")), at(`${lock("2.0.0", "1.0.0")}\n# a comment\n`))).toEqual([test]);
  });

  it("refuses a file with no content id", () => {
    expect(() => testKeys(inputOf(TREE, { ids: new Map() }))).toThrow(/has no content id/);
  });
});
