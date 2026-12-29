// The rule test-files-run on fixture repositories: a file that looks like a test and that no runner of its package
// reads is a break (the flip), the same file with a name that the runner reads is a pass (the copy with no fault), and
// each runner (Vitest, Jest, Playwright, node --test) gives its own list of files.
import { gitFixtures } from "@mark1russell7/rigor-testkit/git-fixture";
import { afterAll, describe, expect, it } from "vitest";
import { LOOK_ALIKE_WORDS, RULES, looksLikeTest, runChecks, type RuleResult } from "./index.ts";
import { runnerGlob, specsOfPackage, specReads } from "./rules/test-files-run.ts";

const repos = gitFixtures("conventions-test-files-run-");
afterAll(() => repos.remove());

const ID = "test-files-run";

/** This function makes a git repository with the files, and gives its root. */
function repository(files: Record<string, string>, manifest: Record<string, unknown> = { name: "one", scripts: { test: "vitest run" } }): string {
  const root = repos.folder();
  repos.write(root, { "package.json": `${JSON.stringify(manifest)}\n`, ...files });
  repos.stageAll(root);
  return root;
}

function check(root: string, today = "2027-02-01"): RuleResult {
  const result = runChecks({ root, only: [ID], today }).rules[0];
  if (result === undefined) throw new Error("no result");
  return result;
}

const files = (result: RuleResult): string[] => result.breaks.map((item) => item.file);

const TEST = 'import { it } from "vitest";\nit("a", () => {});\n';

/** A workspace of one package under `packages/`, with the scripts of that package. */
function workspace(extra: Record<string, string>, scripts: Record<string, string> = { test: "vitest run" }, root: Record<string, unknown> = { name: "root", private: true, scripts: { test: "pnpm -r run test" } }): string {
  return repository({ "pnpm-workspace.yaml": 'packages:\n  - "packages/*"\n', "packages/a/package.json": JSON.stringify({ name: "a", scripts }), ...extra }, root);
}

describe("the rule test-files-run: the flip", () => {
  it("breaks on a store test that no runner reads, and passes on the same file with the name that Vitest reads", () => {
    const flip = check(repository({ "src/store.unit.ts": TEST, "src/other.test.ts": TEST }));
    expect(flip.status).toBe("break");
    expect(files(flip)).toEqual(["src/store.unit.ts"]);
    expect(flip.breaks[0]?.message).toContain("no runner reads it");
    const copy = check(repository({ "src/store.test.ts": TEST, "src/other.test.ts": TEST }));
    expect(copy.status).toBe("pass");
    expect(copy.breaks).toEqual([]);
  });

  it("passes when the include of the config names the form", () => {
    const config = 'import { defineConfig } from "vitest/config";\nexport default defineConfig({ test: { include: ["src/**/*.{test,unit}.ts"] } });\n';
    expect(check(repository({ "vitest.config.ts": config, "src/store.unit.ts": TEST })).status).toBe("pass");
  });

  it("breaks when the include of the config leaves out a file that the default reads", () => {
    const config = 'export default { test: { include: ["src/**/*.test.ts"] } };\n';
    expect(files(check(repository({ "vitest.config.ts": config, "src/a.test.ts": TEST, "e2e/site.e2e.test.ts": TEST })))).toEqual(["e2e/site.e2e.test.ts"]);
  });

  it("breaks on a file that the exclude of the config leaves out, and on the form with no dot before the word", () => {
    const config = 'export default { test: { exclude: ["e2e/**"] } };\n';
    const result = check(repository({ "vitest.config.ts": config, "e2e/a.test.ts": TEST, "src/b.spec.ts": TEST, "src/c.integration.ts": TEST }));
    expect(files(result)).toEqual(["e2e/a.test.ts", "src/c.integration.ts"]);
  });
});

describe("the rule test-files-run: what a runner reads", () => {
  it("does not count the include of the coverage block as a list of tests", () => {
    const config = 'export default { test: { coverage: { include: ["src/**/*.unit.ts"] } } };\n';
    expect(files(check(repository({ "vitest.config.ts": config, "src/a.unit.ts": TEST })))).toEqual(["src/a.unit.ts"]);
  });

  it("reads the default list of Vitest through a spread of configDefaults", () => {
    const config = 'import { configDefaults } from "vitest/config";\nexport default { test: { exclude: [...configDefaults.exclude, "**/.tmp/**"] } };\n';
    const result = check(repository({ "vitest.config.ts": config, "src/a.test.ts": TEST, ".tmp/b.test.ts": TEST }));
    expect(files(result)).toEqual([".tmp/b.test.ts"]);
    expect(result.noRead).toBeUndefined();
  });

  it("reads each inline project with its own include and exclude", () => {
    const config = [
      "export default { test: { projects: [",
      '  { test: { name: "browser", include: ["test/**/*.test.ts"], exclude: ["test/node/**"] } },',
      '  { test: { name: "node", include: ["test/node/**/*.test.ts"] } },',
      "] } };",
      "",
    ].join("\n");
    const result = check(repository({ "vitest.config.ts": config, "test/a.test.ts": TEST, "test/node/b.test.ts": TEST, "test/c.unit.ts": TEST }));
    expect(files(result)).toEqual(["test/c.unit.ts"]);
  });

  it("reads the config of a script with --config, and a file that only a script of another config reads", () => {
    const manifest = { name: "one", scripts: { test: "vitest run", "test:e2e": "vitest run --config vitest.e2e.config.ts" } };
    const unit = 'export default { test: { include: ["src/**/*.test.ts"] } };\n';
    const e2e = 'export default { test: { include: ["e2e/**/*.e2e.test.ts"] } };\n';
    const result = check(repository({ "vitest.config.ts": unit, "vitest.e2e.config.ts": e2e, "src/a.test.ts": TEST, "e2e/a.e2e.test.ts": TEST }, manifest));
    expect(result.status).toBe("pass");
    // With no script for the second config, the e2e file has no runner
    const alone = check(repository({ "vitest.config.ts": unit, "vitest.e2e.config.ts": e2e, "e2e/a.e2e.test.ts": TEST }));
    expect(files(alone)).toEqual(["e2e/a.e2e.test.ts"]);
  });

  it("reads the testMatch of Jest and the default of Jest", () => {
    const jest = { name: "one", scripts: { test: "jest" } };
    expect(check(repository({ "src/__tests__/a.ts": TEST, "src/b.spec.ts": TEST }, jest)).status).toBe("pass");
    expect(files(check(repository({ "src/a.unit.ts": TEST }, jest)))).toEqual(["src/a.unit.ts"]);
    const config = 'module.exports = { testMatch: ["**/*.unit.ts"] };\n';
    expect(check(repository({ "jest.config.js": config, "src/a.unit.ts": TEST }, jest)).status).toBe("pass");
  });

  it("reads the testDir and the testMatch of Playwright", () => {
    const manifest = { name: "one", scripts: { e2e: "playwright test" } };
    const config = 'export default { testDir: "./e2e", testMatch: ["**/*.e2e.ts"] };\n';
    expect(check(repository({ "playwright.config.ts": config, "e2e/a.e2e.ts": TEST }, manifest)).status).toBe("pass");
    expect(files(check(repository({ "playwright.config.ts": config, "src/a.e2e.ts": TEST }, manifest)))).toEqual(["src/a.e2e.ts"]);
    expect(check(repository({ "tests/a.spec.ts": TEST }, manifest)).status).toBe("pass");
  });

  it("reads the default patterns of node --test and the globs of its command", () => {
    const plain = { name: "one", scripts: { test: "node --test --test-timeout=15000" } };
    expect(check(repository({ "a.test.ts": TEST, "b-test.ts": TEST }, plain)).status).toBe("pass");
    expect(files(check(repository({ "a.unit.ts": TEST }, plain)))).toEqual(["a.unit.ts"]);
    const globs = { name: "one", scripts: { test: "node --test --import tsx 'scripts/**/*.unit.ts'" } };
    expect(check(repository({ "scripts/a.unit.ts": TEST }, globs)).status).toBe("pass");
    expect(files(check(repository({ "src/a.unit.ts": TEST }, globs)))).toEqual(["src/a.unit.ts"]);
  });

  it("takes a runner of the package above, and the scripts of each package of a workspace", () => {
    expect(check(workspace({ "packages/a/src/x.test.ts": TEST })).status).toBe("pass");
    expect(files(check(workspace({ "packages/a/src/x.unit.ts": TEST })))).toEqual(["packages/a/src/x.unit.ts"]);
    // A runner of the root reads the files of each package under it
    const root = { name: "root", private: true, scripts: { test: "vitest run" } };
    expect(check(workspace({ "packages/a/src/x.test.ts": TEST }, {}, root)).status).toBe("pass");
  });

  it("starts the runner after a package launcher, and an environment variable", () => {
    const spec = (script: string) => specsOfPackage({ files: new Set(), text: () => undefined }, { folder: "", manifest: { scripts: { test: script } } });
    expect(spec("pnpm exec vitest run")).toHaveLength(1);
    expect(spec("CI=1 vitest run && tsc")).toHaveLength(1);
    expect(spec("tsc --noEmit")).toHaveLength(0);
    expect(spec("eslint --plugin vitest .")).toHaveLength(0);
    expect(spec("vitest bench")[0]?.unreadable).toBeDefined();
  });
});

describe("the rule test-files-run: files that a script starts by their names", () => {
  const E2E = "import assert from \"node:assert/strict\";\nassert.ok(true);\n";
  const unit = 'export default { test: { include: ["src/**/*.test.ts"] } };\n';

  it("reads the file of a program in a script, and breaks when no script names it", () => {
    const body = { "vitest.config.ts": unit, "src/e2e/page.e2e.ts": E2E, "src/e2e/look.e2e.ts": E2E };
    const scripts = { test: "vitest run", e2e: "tsdown && tsx src/e2e/page.e2e.ts && xvfb-run --auto-servernum node --import ./hook.ts ./src/e2e/look.e2e.ts" };
    expect(check(repository(body, { name: "one", scripts })).breaks).toEqual([]);
    expect(files(check(repository(body, { name: "one", scripts: { test: "vitest run" } })))).toEqual(["src/e2e/look.e2e.ts", "src/e2e/page.e2e.ts"]);
  });

  it("does not take a file that a linter or a build names as a started file", () => {
    const scripts = { test: "vitest run", lint: "eslint src/e2e/page.e2e.ts", build: "tsdown src/e2e/page.e2e.ts" };
    expect(files(check(repository({ "vitest.config.ts": unit, "src/e2e/page.e2e.ts": E2E }, { name: "one", scripts })))).toEqual(["src/e2e/page.e2e.ts"]);
  });

  it("reads the entry of a build whose output the same script starts, and breaks with no start", () => {
    const body = { "vitest.config.ts": unit, "tsdown.e2e.config.ts": 'export default { entry: { capture: "src/e2e/capture.e2e.ts" }, outDir: "build/e2e" };\n', "src/e2e/capture.e2e.ts": E2E };
    const scripts = { test: "vitest run", e2e: "tsdown -c tsdown.e2e.config.ts && electron build/e2e/capture.js" };
    expect(check(repository(body, { name: "one", scripts })).breaks).toEqual([]);
    expect(files(check(repository(body, { name: "one", scripts: { test: "vitest run", e2e: "tsdown -c tsdown.e2e.config.ts" } })))).toEqual(["src/e2e/capture.e2e.ts"]);
  });

  it("does not take a string of the build config that is no entry as a started file", () => {
    const config = (entry: string) => `export default { build: { rollupOptions: { input: ${entry} } }, test: { include: ["src/**/*.test.ts"], exclude: ["src/flaky.test.ts"] } };\n`;
    const scripts = { test: "vitest run", start: "vite build && node dist/server.js" };
    const found = (entry: string) => files(check(repository({ "vite.config.ts": config(entry), "src/flaky.test.ts": TEST, "src/a.e2e.ts": E2E }, { name: "one", scripts })));
    expect(found('"src/a.e2e.ts"')).toEqual(["src/flaky.test.ts"]);
    expect(found('["src/a.e2e.ts"]')).toEqual(["src/flaky.test.ts"]);
    expect(found('"src/server.ts"')).toEqual(["src/a.e2e.ts", "src/flaky.test.ts"]);
  });

  it.each([
    ["dev:store", "tsx src/store.unit.ts"],
    ["store", "tsx watch src/store.unit.ts"],
    ["store", "node --watch src/store.unit.ts"],
  ])("does not take the script %s (%s) as a runner, because a person uses it at work", (name, command) => {
    const body = { "vitest.config.ts": unit, "src/store.unit.ts": E2E };
    expect(files(check(repository(body, { name: "one", scripts: { test: "vitest run", [name]: command } })))).toEqual(["src/store.unit.ts"]);
  });
});

describe("the rule test-files-run: the lists of a config", () => {
  it("does not take the lists of css and optimizeDeps as lists of tests", () => {
    // visuals, 2026-12-29: the include of css made the config unreadable, and test/less-motion.test.ts had no runner
    const config = 'export default { optimizeDeps: { include: ["react"] }, test: { include: ["src/**/*.test.ts"], css: { include: [/styles\\/(labels|floor)\\.css/] } } };\n';
    const result = check(repository({ "vitest.config.ts": config, "src/a.test.ts": TEST, "test/less-motion.test.ts": TEST }));
    expect(files(result)).toEqual(["test/less-motion.test.ts"]);
    expect(result.noRead).toBeUndefined();
  });

  it("reads projects by a glob of folders next to an inline project", () => {
    const config = 'export default { test: { projects: [{ test: { name: "scripts", include: ["scripts/**/*.test.ts"] } }, "packages/*", "!packages/old"] } };\n';
    const own = 'export default { test: { include: ["src/**/*.test.ts"] } };\n';
    const result = check(
      workspace(
        { "vitest.config.ts": config, "packages/a/vitest.config.ts": own, "scripts/a.test.ts": TEST, "packages/a/src/b.test.ts": TEST, "packages/a/e2e/c.test.ts": TEST, "packages/old/d.test.ts": TEST, "loose.test.ts": TEST },
        {},
        { name: "root", private: true, scripts: { test: "vitest run" } },
      ),
    );
    expect(files(result)).toEqual(["loose.test.ts", "packages/a/e2e/c.test.ts", "packages/old/d.test.ts"]);
    expect(result.noRead).toBeUndefined();
  });

  it("breaks on a file next to a project of a different folder that the rule cannot read", () => {
    const body = { "vitest.config.ts": 'export default { test: { projects: ["packages/*"] } };\n', "packages/a/vitest.config.ts": 'export default { root: "x" };\n', "packages/a/src/d.unit.ts": TEST, "packages/b/vitest.config.ts": 'export default {};\n', "packages/b/src/c.unit.ts": TEST };
    const result = check(workspace(body, {}, { name: "root", private: true, scripts: { test: "vitest run" } }));
    expect(files(result)).toEqual(["packages/b/src/c.unit.ts"]);
    expect(result.noRead).toContain("the config sets a root");
  });

  it.each([".", "unit"])("gives no read for a project %j that matches no folder, also next to an inline project", (name) => {
    const config = `export default { test: { projects: [{ test: { name: "node", include: ["scripts/**/*.test.ts"] } }, "${name}"] } };\n`;
    const result = check(repository({ "vitest.config.ts": config, "src/a.test.ts": TEST }));
    expect(result.breaks).toEqual([]);
    expect(result.noRead).toContain(`the project "${name}" of the config matches no folder`);
  });

  it("starts the globs in the folder of the command, not in the folder of the config", () => {
    const manifest = { name: "one", scripts: { test: "vitest run --config config/unit.config.ts" } };
    const result = check(repository({ "config/unit.config.ts": 'export default { test: { include: ["src/**/*.test.ts"] } };\n', "src/a.test.ts": TEST, "config/src/b.test.ts": TEST }, manifest));
    expect(files(result)).toEqual(["config/src/b.test.ts"]);
  });

  it("reads a merge with a base that has no tests, and gives no read for a base with tests", () => {
    const config = 'import { defineConfig, mergeConfig } from "vitest/config";\nimport site, { PORT } from "./vite.config";\nexport default mergeConfig(site, defineConfig({ test: { include: ["src/**/*.test.ts"] } }));\n';
    const body = { "vitest.config.ts": config, "src/a.test.ts": TEST, "src/b.unit.ts": TEST };
    expect(files(check(repository({ ...body, "vite.config.ts": 'export default { base: "/x/" };\n' })))).toEqual(["src/b.unit.ts"]);
    for (const base of ['export default { test: { include: ["src/**/*.unit.ts"] } };\n', 'export default { root: "app" };\n']) {
      const result = check(repository({ ...body, "vite.config.ts": base }));
      expect(result.breaks).toEqual([]);
      expect(result.noRead).toContain("a merge");
    }
  });

  it("adds the lists of the root to a project with extends", () => {
    const config = 'export default { test: { include: ["src/**/*.test.ts"], projects: [{ extends: true, test: { name: "a", exclude: ["src/slow/**"] } }] } };\n';
    expect(files(check(repository({ "vitest.config.ts": config, "src/a.test.ts": TEST, "src/slow/b.test.ts": TEST, "e2e/c.test.ts": TEST })))).toEqual(["e2e/c.test.ts", "src/slow/b.test.ts"]);
  });

  it("names the list that misses the file, and the exclude that takes it out", () => {
    const config = 'export default { test: { include: ["src/**/*.test.ts"], exclude: ["src/slow/**"] } };\n';
    const [out, form] = check(repository({ "vitest.config.ts": config, "src/slow/a.test.ts": TEST, "src/z.unit.ts": TEST })).breaks.map((item) => item.message);
    expect(out).toContain("config vitest.config.ts, whose exclude `src/slow/**` takes the file out");
    expect(form).toContain("config vitest.config.ts, whose list is `src/**/*.test.ts`");
  });
});

describe("the rule test-files-run: what the rule does not read", () => {
  it("gives no read, and no break, for a runner that the rule cannot read", () => {
    const projects = 'export default { test: { projects: ["./unit.config.ts"] } };\n';
    const result = check(repository({ "vitest.config.ts": projects, "src/a.unit.ts": TEST }));
    expect(result.status).toBe("pass");
    expect(result.noRead).toContain("projects by a file or by a name");
  });

  it("gives no read for a package with no known runner", () => {
    const result = check(repository({ "src/a.unit.ts": TEST }, { name: "one", scripts: { test: "bun test" } }));
    expect(result.status).toBe("pass");
    expect(result.noRead).toContain("no script of the package");
  });

  it("does not read files in a folder of fixtures, and names of rule files that end with -test", () => {
    const result = check(repository({ "test/fixtures/a.unit.ts": TEST, "src/rules/tsconfig-test.ts": "export {};\n", "src/rules/select-tests.ts": "export {};\n", "src/a.test.ts": TEST }));
    expect(result.status).toBe("pass");
  });

  it("skips a repository with no git", () => {
    const root = repos.fixture({ "package.json": { name: "one" } });
    expect(check(root).status).toBe("skipped");
  });
});

describe("the rule test-files-run: the allow list", () => {
  const unit = { "src/store.unit.ts": TEST };

  it("passes for a file of the field ignore with its reason", () => {
    const manifest = { name: "one", scripts: { test: "vitest run" }, conventions: { rules: { [ID]: { ignore: ["src/store.unit.ts"], reason: "A CI job starts this file with its own command." } } } };
    expect(check(repository(unit, manifest)).status).toBe("pass");
  });

  it("fails for an entry that is not true: the file has the name that the runner reads, or does not exist", () => {
    const entry = { ignore: ["src/store.unit.ts"], reason: "A CI job starts this file with its own command." };
    const manifest = { name: "one", scripts: { test: "vitest run" }, conventions: { rules: { [ID]: entry } } };
    const result = check(repository({ "src/store.test.ts": TEST }, manifest));
    expect(result.status).not.toBe("pass");
    expect(JSON.stringify(result)).toContain("src/store.unit.ts");
  });

  it("needs a reason for the field ignore", () => {
    const manifest = { name: "one", scripts: { test: "vitest run" }, conventions: { rules: { [ID]: { ignore: ["src/store.unit.ts"] } } } };
    expect(() => check(repository(unit, manifest))).toThrow(/needs a reason/u);
  });
});

describe("the rule test-files-run: names and globs", () => {
  it("reads each name of a look-alike file, and no other name", () => {
    for (const base of ["store", "a-b", "x.y", "run_1"]) {
      for (const ext of ["ts", "mts", "tsx", "js", "mjs", "jsx"]) {
        for (const word of LOOK_ALIKE_WORDS) expect(looksLikeTest(`pkg/src/${base}.${word}.${ext}`), `${base}.${word}.${ext}`).toBe(true);
        expect(looksLikeTest(`pkg/src/${base}.${ext}`)).toBe(false);
        expect(looksLikeTest(`pkg/src/${base}-test.${ext}`)).toBe(false);
        expect(looksLikeTest(`pkg/src/${base}.test.d.${ext}`)).toBe(false);
      }
    }
    for (const path of ["src/a.test.json", "src/a.test.d.ts", "src/test.ts", "src/.test.ts", "a/fixtures/b.test.ts", "node_modules/x/a.test.js"]) expect(looksLikeTest(path), path).toBe(false);
  });

  it("makes a regular expression of a glob with the extended forms of a runner", () => {
    // The glob function of the home also reads the sets of characters
    expect(runnerGlob("**/*.?(c|m)[jt]s").test("a/b.mjs")).toBe(true);
    expect(runnerGlob("**/*.?(c|m)[jt]s").test("a/b.mrs")).toBe(false);
    expect(runnerGlob("**/*.@(spec|test).ts").test("src/a.spec.ts")).toBe(true);
    expect(runnerGlob("**/*.@(spec|test).ts").test("src/a.unit.ts")).toBe(false);
    expect(runnerGlob("**/*.{test,spec}.?(c|m)ts").test("src/a.test.cts")).toBe(true);
    expect(runnerGlob("./src/**/*.test.ts").test("src/a/b.test.ts")).toBe(true);
  });

  it("reads a file in the folder of the spec only", () => {
    const [spec] = specsOfPackage({ files: new Set(), text: () => undefined }, { folder: "packages/a", manifest: { scripts: { test: "vitest run" } } });
    expect(spec).toBeDefined();
    if (spec === undefined) return;
    expect(specReads(spec, "packages/a/src/x.test.ts")).toBe(true);
    expect(specReads(spec, "packages/b/src/x.test.ts")).toBe(false);
    expect(specReads(spec, "packages/a/node_modules/p/x.test.ts")).toBe(false);
  });
});

describe("the rule test-files-run: the rule", () => {
  it("warns for 14 days from its release, and the audit runs it in that time", () => {
    const rule = RULES.find((each) => each.id === ID);
    expect(rule?.failsFrom).toBe("2027-01-05");
    const root = repository({ "src/store.unit.ts": TEST });
    const before = check(root, "2026-12-22");
    expect(before.status).toBe("warn");
    expect(before.breaks).toHaveLength(1);
    expect((Date.parse(rule?.failsFrom ?? "") - Date.parse("2026-12-22")) / 86_400_000).toBe(14);
  });

  it("names no private repository in its text and in its sources", () => {
    const rule = RULES.find((each) => each.id === ID);
    const text = JSON.stringify(rule);
    expect(rule?.sources).toHaveLength(3);
    expect(rule?.sources.every((source) => source.repo !== "private")).toBe(true);
    expect(text).not.toMatch(/private|fleet|jarvis/iu);
  });
});
