// The test selection: the import graph, barrels, walkers, pages with routes, commands of `bin`, and the fail-open causes.
import { describe, expect, it } from "vitest";
import { barrelOf, namedImports, pageAddress, parseRoutes, selectTests, testSummary, type TestChoice, type TestRules } from "./select-tests.ts";

const RULES: TestRules = {
  tests: ["**/*.test.ts"],
  inert: ["**/*.md", "docs/**"],
  global: ["fixtures/**"],
  routes: ["pages/*/index.html /a/*/"],
};

/** This function gives the test choice of a change to a tree of files. */
function choose(files: Record<string, string>, changed: readonly string[], rules: TestRules = RULES): TestChoice {
  const paths = Object.keys(files).sort();
  return selectTests({
    changes: changed.map((path) => ({ path, status: path in files ? "M" : "D" })),
    paths,
    texts: new Map(Object.entries(files)),
    packages: [{ folder: "packages/lib", name: "@x/lib" }],
    rules,
  });
}

const picked = (choice: TestChoice): string[] => choice.selected.map((test) => test.path);

describe("selectTests: the import graph", () => {
  const tree = {
    "package.json": "{}",
    "src/a.ts": "export const a = 1;\n",
    "src/b.ts": 'import { a } from "./a.ts";\nexport const b = a;\n',
    "src/b.test.ts": 'import { b } from "./b.ts";\n',
    "src/c.ts": "export const c = 2;\n",
    "src/c.test.ts": 'import { c } from "./c.js";\n',
    "README.md": "src/a.ts\n",
  };

  it("selects each test that loads the change, also through other modules", () => {
    const choice = choose(tree, ["src/a.ts"]);
    expect(choice.everything).toBe(false);
    expect(picked(choice)).toEqual(["src/b.test.ts"]);
    expect(choice.count).toBe(2);
  });

  it("places an import of a .js file on its TypeScript source", () => {
    expect(picked(choose(tree, ["src/c.ts"]))).toEqual(["src/c.test.ts"]);
  });

  it("selects a changed test file, and no test for an inert file", () => {
    expect(picked(choose(tree, ["src/c.test.ts"]))).toEqual(["src/c.test.ts"]);
    expect(choose(tree, ["README.md"])).toMatchObject({ everything: false, selected: [] });
  });

  it("does not follow a name in a comment or a type import", () => {
    const files = {
      ...tree,
      "src/d.test.ts": '// The module src/a.ts is old.\nimport type { a } from "./a.ts";\n',
    };
    expect(picked(choose(files, ["src/a.ts"]))).toEqual(["src/b.test.ts"]);
  });
});

describe("selectTests: the causes that select each test", () => {
  const tree = {
    "package.json": "{}",
    "vitest.config.ts": "export default {};\n",
    "src/a.ts": "export const a = 1;\n",
    "src/a.test.ts": 'import "./a.ts";\n',
    "src/data.json": "{}",
    "fixtures/one.txt": "x\n",
    "pages/free/index.html": '<script type="module" src="../../src/a.js"></script>',
    "other/index.html": '<script type="module" src="../src/a.js"></script>',
  };

  it("selects each test for a config of the test runner or a global glob of the rules", () => {
    expect(choose(tree, ["vitest.config.ts"]).because).toEqual({ kind: "global", files: ["vitest.config.ts"] });
    expect(choose(tree, ["fixtures/one.txt"]).because).toEqual({ kind: "global", files: ["fixtures/one.txt"] });
  });

  it("selects each test for a changed file that is not code", () => {
    expect(choose(tree, ["src/data.json"]).because).toEqual({ kind: "not-code", files: ["src/data.json"] });
  });

  it("selects each test for a config of the test runner that loads the change", () => {
    const files = { ...tree, "vitest.config.ts": 'export default { test: { setupFiles: ["./src/setup.ts"] } };\n', "src/setup.ts": "export {};\n" };
    const choice = choose(files, ["src/setup.ts"]);
    expect(choice.everything).toBe(true);
    expect(choice.because).toEqual({ kind: "loader", file: "vitest.config.ts", chain: ["src/setup.ts"] });
    expect(testSummary(choice)[0]).toMatch(/^Tests: each of the 1 test files, because `vitest.config.ts` loads `src\/setup.ts`/);
  });

  it("follows a page with no route to the tests that name its path", () => {
    const files = { ...tree, "src/page.test.ts": 'const page = "other/index.html";\n' };
    expect(picked(choose(files, ["src/a.ts"]))).toEqual(["src/a.test.ts", "src/page.test.ts"]);
  });
});

describe("selectTests: barrels", () => {
  const tree = {
    "package.json": "{}",
    "packages/lib/package.json": JSON.stringify({ name: "@x/lib", main: "./src/index.ts" }),
    "packages/lib/src/index.ts": 'export { fa } from "./a.ts";\nexport { fb } from "./b.ts";\n',
    "packages/lib/src/a.ts": "export const fa = 1;\n",
    "packages/lib/src/b.ts": "export const fb = 2;\n",
    "src/one.test.ts": 'import { fa } from "@x/lib";\n',
    "src/two.test.ts": 'import { fb } from "@x/lib";\n',
    "src/all.test.ts": 'import * as lib from "@x/lib";\n',
  };

  it("selects only the tests that import a name of the changed module", () => {
    expect(picked(choose(tree, ["packages/lib/src/a.ts"]))).toEqual(["src/all.test.ts", "src/one.test.ts"]);
  });

  it("selects each importer for a change of the barrel itself", () => {
    expect(picked(choose(tree, ["packages/lib/src/index.ts"]))).toEqual(["src/all.test.ts", "src/one.test.ts", "src/two.test.ts"]);
  });

  it("reads the re-exports and the named imports of a text", () => {
    const barrel = barrelOf('export { a, b as c } from "./x.ts";\nexport * from "./y.ts";\nexport const d = 1;\nexport type { T } from "./t.ts";\n');
    expect(barrel?.sources).toEqual(new Map([["a", "./x.ts"], ["c", "./x.ts"]]));
    expect(barrel?.all).toEqual(["./y.ts"]);
    expect([...(barrel?.local ?? [])]).toEqual(["d"]);
    expect(barrelOf("export const a = 1;\n")).toBeUndefined();
    expect(namedImports('import { a, type B, c as d } from "./m.ts";\nimport e from "./e.ts";\n')).toEqual([{ spec: "./m.ts", names: ["a", "c"] }]);
  });
});

describe("selectTests: walkers, pages and commands", () => {
  it("selects a test that lists the folder of the change", () => {
    const tree = {
      "package.json": "{}",
      "gates/rule.ts": "export const rule = 1;\n",
      "gates/all.test.ts": 'import { readdirSync } from "node:fs";\nreaddirSync(".");\n',
      "src/x.test.ts": "export {};\n",
    };
    expect(picked(choose(tree, ["gates/rule.ts"]))).toEqual(["gates/all.test.ts"]);
  });

  it("selects a test that opens the address of a page that loads the change", () => {
    const tree = {
      "package.json": "{}",
      "pages/hub/index.html": '<script type="module" src="./app.js"></script>',
      "pages/hub/app.js": "export {};\n",
      "src/hub.test.ts": 'const page = "/a/hub/";\n',
      "src/other.test.ts": 'const page = "/a/other/";\n',
    };
    expect(picked(choose(tree, ["pages/hub/app.js"]))).toEqual(["src/hub.test.ts"]);
  });

  it("selects a test that starts a command of the field bin, not a test that only names it", () => {
    const tree = {
      "package.json": JSON.stringify({ name: "x", bin: { tool: "./cli.ts" } }),
      "cli.ts": 'import "./lib.ts";\n',
      "lib.ts": "export {};\n",
      "src/run.test.ts": 'import { execFileSync } from "node:child_process";\nexecFileSync("tool", []);\n',
      "src/name.test.ts": 'const words = ["tool"];\n',
    };
    expect(picked(choose(tree, ["lib.ts"]))).toEqual(["src/run.test.ts"]);
  });
});

describe("parseRoutes and pageAddress", () => {
  it("maps each star of the glob to a segment of the address", () => {
    const routes = parseRoutes(["pages/*/index.html /a/*/", "pages/*/*.html /a/*/*.html"]);
    expect(pageAddress("pages/hub/index.html", routes)).toBe("/a/hub/");
    expect(pageAddress("pages/hub/view.html", routes)).toBe("/a/hub/view.html");
    expect(pageAddress("other/index.html", routes)).toBeUndefined();
  });

  it("refuses a route with no address from the root", () => {
    expect(() => parseRoutes(["pages/*/index.html a/*/"])).toThrow(/a route is/);
  });
});
