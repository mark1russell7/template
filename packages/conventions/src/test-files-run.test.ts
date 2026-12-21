// The rule test-files-run on fixture repositories: a file that looks like a test and that no runner of its package
// reads is a break (the flip), the same file with a name that the runner reads is a pass (the copy with no fault), and
// each runner (Vitest, Jest, Playwright, node --test) gives its own list of files.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { LOOK_ALIKE_WORDS, RULES, looksLikeTest, runChecks, type RuleResult } from "./index.ts";
import { runnerGlob, specsOfPackage, specReads } from "./rules/test-files-run.ts";

const temp = mkdtempSync(join(tmpdir(), "conventions-test-files-run-"));
afterAll(() => rmSync(temp, { recursive: true, force: true }));
let fixtures = 0;

const ID = "test-files-run";

/** This function makes a git repository with the files, and gives its root. */
function repository(files: Record<string, string>, manifest: Record<string, unknown> = { name: "one", scripts: { test: "vitest run" } }): string {
  const root = join(temp, String(fixtures++));
  for (const [file, text] of Object.entries({ "package.json": `${JSON.stringify(manifest)}\n`, ...files })) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  }
  for (const args of [["init", "-q", "-b", "main"], ["add", "-A"], ["commit", "-q", "-m", "first"]]) {
    const result = spawnSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: root, encoding: "utf8" });
    if (result.status !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
  }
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

describe("the rule test-files-run: what the rule does not read", () => {
  it("gives no read, and no break, for a runner that the rule cannot read", () => {
    const projects = 'export default { test: { projects: ["packages/*"] } };\n';
    const result = check(repository({ "vitest.config.ts": projects, "src/a.unit.ts": TEST }));
    expect(result.status).toBe("pass");
    expect(result.noRead).toContain("projects by path");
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
    const root = mkdtempSync(join(temp, "nogit-"));
    writeFileSync(join(root, "package.json"), '{"name":"one"}\n');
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
    expect(runnerGlob("**/*.?(c|m)[jt]s").test("a/b.mjs")).toBe(false);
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
