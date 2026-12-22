// The traced inputs: the records of a run, and the tests that they add to a selection.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";
import { selectTests, testSummary, type TestChoice } from "./select-tests.ts";
import { parseTraced, readTraced } from "./select-traced.ts";

const record = (test: string, files: string[], folders: string[] = []): string => JSON.stringify({ format: "test-inputs/1", test, files, folders });

const FILES: Record<string, string> = {
  "src/a.ts": "export const a = 1;\n",
  "src/a.test.ts": 'import { a } from "./a.ts";\n',
  // The name of the fixture is computed, so the import graph does not find it
  "src/b.test.ts": "import { readFileSync } from \"node:fs\";\nreadFileSync(new URL(['one', 'json'].join('.'), base));\n",
  "data/one.json": "{}",
  "data/two.json": "{}",
};

function choose(changes: { path: string; status: string }[], traced?: string[]): TestChoice {
  return selectTests({
    changes,
    paths: Object.keys(FILES).sort(),
    texts: new Map(Object.entries(FILES)),
    packages: [],
    rules: { tests: ["**/*.test.ts"], inert: ["data/**"], global: [] },
    ...(traced === undefined ? {} : { traced: parseTraced(traced) }),
  });
}

const picked = (choice: TestChoice): string[] => choice.selected.map((test) => test.path);
const CHANGE = [{ path: "data/one.json", status: "M" }];

describe("selectTests with traced inputs", () => {
  it("selects a test that read the changed file, which the import graph misses", () => {
    expect(picked(choose(CHANGE))).toEqual([]);
    const choice = choose(CHANGE, [record("src/b.test.ts", ["data/one.json"])]);
    expect(choice.selected).toEqual([{ path: "src/b.test.ts", via: "data/one.json" }]);
    expect(testSummary(choice)[0]).toBe("Tests: 1 of 2 test files. 1 of them have a trace of the files that they read.");
  });

  it("selects a test that listed the folder of a new or a removed file, and not of a modified file", () => {
    const traced = [record("src/b.test.ts", [], ["data"])];
    expect(picked(choose([{ path: "data/two.json", status: "A" }], traced))).toEqual(["src/b.test.ts"]);
    expect(picked(choose([{ path: "data/three.json", status: "D" }], traced))).toEqual(["src/b.test.ts"]);
    expect(picked(choose(CHANGE, traced))).toEqual([]);
  });

  it("selects a test that listed the parent of a new folder or of a folder that is gone", () => {
    const listed = (folder: string): string[] => [record("src/b.test.ts", [], [folder])];
    // The folder data/new/deep comes with its first file, so the list of data changes
    const change = { path: "data/new/deep/three.json", status: "A" };
    for (const status of ["A", "D"]) {
      expect(picked(choose([{ ...change, status }], listed("data"))), status).toEqual(["src/b.test.ts"]);
      // The folder data was there before, so the list of the root does not change
      expect(picked(choose([{ ...change, status }], listed(""))), status).toEqual([]);
    }
    expect(picked(choose([{ path: "data/two.json", status: "A" }], listed("")))).toEqual([]);
  });

  it("only adds tests: the choice of the import graph stays", () => {
    const change = [{ path: "src/a.ts", status: "M" }];
    expect(picked(choose(change, [record("src/a.test.ts", []), record("src/b.test.ts", ["data/one.json"])]))).toEqual(["src/a.test.ts"]);
  });

  it("does not select a test that the tree does not have any more", () => {
    expect(picked(choose(CHANGE, [record("src/old.test.ts", ["data/one.json"])]))).toEqual([]);
  });
});

describe("parseTraced and readTraced", () => {
  it("joins the records of the processes of one test", () => {
    const traced = parseTraced([record("t.test.ts", ["a"]), record("t.test.ts", ["b"], [""])]);
    expect([...(traced.get("t.test.ts")?.files ?? [])]).toEqual(["a", "b"]);
    expect([...(traced.get("t.test.ts")?.folders ?? [])]).toEqual([""]);
  });

  it("gives no inputs for a text that is not a record", () => {
    expect(parseTraced(["{", "null", "[]", '{"format":"test-inputs/2","test":"t","files":[],"folders":[]}', '{"format":"test-inputs/1","test":"t","files":[1],"folders":[]}']).size).toBe(0);
  });

  it("reads each record of a folder, and gives nothing for a folder that does not exist", () => {
    const folder = mkdtempSync(join(tmpdir(), "conventions-traced-"));
    onTestFinished(() => rmSync(folder, { recursive: true, force: true }));
    writeFileSync(join(folder, "1.json"), record("t.test.ts", ["a"]));
    writeFileSync(join(folder, "notes.txt"), "no record");
    expect([...readTraced(folder).keys()]).toEqual(["t.test.ts"]);
    expect(readTraced(join(folder, "none")).size).toBe(0);
  });
});
