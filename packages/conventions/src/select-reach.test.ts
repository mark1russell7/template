import { seedOf } from "@mark1russell7/rigor-generators";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { configFacts } from "./select-config.ts";
import { isReachTable, reachOfTable, reachTable, type ReachChange, type ReachTest, selectReach, testOfSnapshot } from "./select-reach.ts";

const TESTS: readonly ReachTest[] = [
  { path: "a/one.test.ts", loads: new Set(["a/one.ts", "b/shared.ts"]), text: 'import "./one.ts";\nrun("lint:text");\n' },
  { path: "a/two.test.ts", loads: new Set(["a/two.ts"]), inputs: ["data/*.json"], text: "" },
  { path: "b/scan.test.ts", loads: new Set(), scans: { globs: ["src/!(data)/**", "a/**"], excludes: ["a/**/*.md"] }, text: "" },
];

const reach = (changes: readonly ReachChange[], more: { readonly always?: readonly string[]; readonly known?: readonly string[] } = {}) => selectReach({ tests: TESTS, changes, ...more });

describe("selectReach", () => {
  it("gives each test with the change and the way", () => {
    const { everything, selected, count } = reach([{ path: "b/shared.ts" }, { path: "data/x.json" }, { path: "a/one.ts" }]);
    expect(everything).toBe(false);
    expect(count).toBe(3);
    expect(selected).toEqual([
      { path: "a/one.test.ts", via: "a/one.ts", way: "import" },
      { path: "a/two.test.ts", via: "data/x.json", way: "input", match: "data/*.json" },
      { path: "b/scan.test.ts", via: "a/one.ts", way: "scan", match: "a/**" },
    ]);
  });

  it("selects everything for a file with no place, and a scan gives no place", () => {
    expect(reach([{ path: "src/new/x.bin" }])).toMatchObject({ everything: true, because: { kind: "unplaced", files: ["src/new/x.bin"] }, unplaced: ["src/new/x.bin"], selected: [{ path: "b/scan.test.ts", way: "scan" }] });
    expect(reach([{ path: "src/new/x.bin" }], { known: ["src/**"] })).toMatchObject({ everything: false, because: { kind: "files" }, selected: [{ path: "b/scan.test.ts" }] });
    expect(reach([{ path: "src/data/x.bin" }], { known: ["src/**"] }).selected).toEqual([]);
  });

  it("selects everything for a file that each test reads, and for a fact of the caller", () => {
    expect(reach([{ path: "runner.config.ts" }], { always: ["*.config.ts"] }).because).toEqual({ kind: "global", files: [{ path: "runner.config.ts", reason: "each test reads *.config.ts" }] });
    expect(reach([{ path: "x", every: "no text" }]).because).toEqual({ kind: "global", files: [{ path: "x", reason: "no text" }] });
    expect(reach([{ path: "runner.config.ts" }, { path: "strange" }], { always: ["*.config.ts"] }).unplaced).toEqual(["strange"]);
  });

  it("takes the users of the changed part and not the import closure", () => {
    expect(reach([{ path: "b/shared.ts", users: new Set() }])).toMatchObject({ everything: false, selected: [] });
    expect(reach([{ path: "b/shared.ts", users: new Set(["a/two.test.ts"]) }]).selected).toEqual([{ path: "a/two.test.ts", via: "b/shared.ts", way: "user" }]);
  });

  it("selects each test for a changed dependency, unless the caller gives its users", () => {
    const facts = configFacts({ path: "package.json", before: '{"devDependencies":{"tool":"1"}}', after: '{"devDependencies":{"tool":"2"}}' });
    if (facts === undefined) throw new Error("the file package.json is a config");
    expect(reach([facts]).because).toEqual({ kind: "global", files: [{ path: "package.json", reason: "the caller gives no users of the dependency tool" }] });
    expect(reach([{ ...facts, users: new Set(["a/two.test.ts"]) }])).toMatchObject({ everything: false, selected: [{ path: "a/two.test.ts", way: "user" }] });
    const script = configFacts({ path: "package.json", before: "{}", after: '{"scripts":{"lint:text":"x"}}' });
    expect(script === undefined ? undefined : reach([script])).toMatchObject({ everything: false, selected: [{ path: "a/one.test.ts", way: "word" }] });
  });

  it("reads the words, the folder and the snapshot of a change", () => {
    expect(reach([{ path: "package.json", words: ["lint", "lint:text"] }]).selected).toEqual([{ path: "a/one.test.ts", via: "package.json", way: "word", match: "lint:text" }]);
    expect(reach([{ path: "b/package.json", folder: "b" }]).selected.map((pick) => [pick.path, pick.way])).toEqual([["a/one.test.ts", "folder"], ["b/scan.test.ts", "folder"]]);
    expect(reach([{ path: "package.json", folder: "" }]).selected).toHaveLength(3);
    expect(reach([{ path: "a/__snapshots__/two.test.ts.snap" }]).selected.map((pick) => [pick.path, pick.way])).toEqual([["a/two.test.ts", "snapshot"], ["b/scan.test.ts", "scan"]]);
    expect(testOfSnapshot("a/two.test.ts.snap")).toBeUndefined();
  });

  it("reads a table from JSON", () => {
    const table: unknown = JSON.parse(JSON.stringify(reachTable(TESTS, ["*.lock"])));
    if (!isReachTable(table)) throw new Error("the table has no form of a table");
    const of = reachOfTable(table);
    expect([...of("b/shared.ts")]).toEqual(["a/one.test.ts"]);
    expect(of("x.lock").size).toBe(3);
    expect([...of("nobody.bin")]).toEqual([]);
    expect(isReachTable({ tests: [], sets: [], gates: [], files: [], globs: {} })).toBe(false);
    expect(isReachTable(null)).toBe(false);
  });

  it("refuses a table with a part that is not there", () => {
    const table = reachTable(TESTS, ["*.lock"]);
    expect(isReachTable(table)).toBe(true);
    for (const cut of [{ files: { "a.ts": table.sets.length } }, { globs: { "*.lock": -1 } }, { sets: table.sets.map(() => "") }, { sets: table.sets.slice(1) }, { gates: [{}] }, { gates: [{ file: "a", globs: [1], excludes: [] }] }, { tests: [1] }]) {
      expect(isReachTable({ ...table, ...cut }), JSON.stringify(cut)).toBe(false);
    }
  });

  it("gives the same choice for two changes of one path in each order", () => {
    const twice: readonly ReachChange[] = [{ path: "b/shared.ts", users: new Set(["a/one.test.ts"]) }, { path: "b/shared.ts" }, { path: "b/shared.ts", folder: "b" }];
    expect(reach([...twice].reverse())).toEqual(reach(twice));
  });
});

describe("the laws of selectReach", () => {
  const PATHS = ["a/one.ts", "a/two.ts", "a/x.md", "b/shared.ts", "b/deep/y.ts", "c/z.bin", "data/x.json", "src/data/k", "src/new/k", "a/__snapshots__/t0.test.ts.snap", "package.json", "a/t0.test.ts"];
  const GLOBS = ["a/**", "**/*.ts", "data/*.json", "src/!(data)/**", "{a,b}/*", "./a/*.ts", "c/z.bin", "**"];
  const path = fc.constantFrom(...PATHS);
  const globs = fc.uniqueArray(fc.constantFrom(...GLOBS), { maxLength: 2 });
  const tests = fc.array(fc.record({ loads: fc.uniqueArray(path, { maxLength: 4 }), inputs: globs, scans: fc.option(fc.record({ globs, excludes: globs }), { nil: undefined }), text: fc.constantFrom("", '"alpha"', "`beta`") }), { minLength: 1, maxLength: 5 }).map((list) =>
    list.map(({ scans, ...test }, index): ReachTest => ({ ...test, path: `a/t${String(index)}.test.ts`, loads: new Set(test.loads), ...(scans === undefined ? {} : { scans }) })),
  );
  const change = fc.oneof(
    path.map((item): ReachChange => ({ path: item })),
    fc.record({ path, users: fc.uniqueArray(fc.constantFrom("a/t0.test.ts", "a/t1.test.ts")).map((list) => new Set(list)) }),
    fc.record({ path, words: fc.uniqueArray(fc.constantFrom("alpha", "beta", "gamma")) }),
    fc.record({ path, folder: fc.constantFrom("", "a", "b") }),
    fc.record({ path, dependencies: fc.uniqueArray(fc.constantFrom("alpha", "beta")) }),
  );
  const changes = fc.array(change, { maxLength: 5 });
  const rules = fc.record({ always: globs, known: globs });
  const running = (input: Parameters<typeof selectReach>[0]): Set<string> => {
    const choice = selectReach(input);
    return new Set(choice.everything ? input.tests.map((test) => test.path) : choice.selected.map((pick) => pick.path));
  };

  it("never selects less for more changes, and the order changes nothing", () => {
    fc.assert(
      fc.property(tests, changes, fc.nat(5), rules, (list, all, count, more) => {
        const large = running({ tests: list, changes: all, ...more });
        for (const name of running({ tests: list, changes: all.slice(0, count), ...more })) expect(large).toContain(name);
        expect(selectReach({ tests: list, changes: [...all].reverse(), ...more })).toEqual(selectReach({ tests: list, changes: all, ...more }));
      }),
      { seed: seedOf("select-reach: more changes"), numRuns: 500 },
    );
  });

  it("gives the tests of the table for each path", () => {
    fc.assert(
      fc.property(tests, rules, path, (list, { always }, item) => {
        const { selected, because } = selectReach({ tests: list, changes: [{ path: item }], always, known: ["**"] });
        const own = because.kind === "global" ? list.map((test) => test.path) : selected.map((pick) => pick.path);
        expect(new Set(reachOfTable(reachTable(list, always))(item))).toEqual(new Set(own));
      }),
      { seed: seedOf("select-reach: the table"), numRuns: 500 },
    );
  });
});
