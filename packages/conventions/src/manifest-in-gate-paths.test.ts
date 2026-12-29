// The rule manifest-in-gate-paths on fixture repositories: a gate with and without the manifest of its package, the fix, and the exceptions.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gitFixtures } from "@mark1russell7/rigor-testkit/git-fixture";
import { afterAll, describe, expect, it } from "vitest";
import { RULES, runChecks, runFix, type RuleResult } from "./index.ts";
import type { PackageInfo } from "./rule.ts";
import { manifestGaps, manifestInGatePaths, manifestPatterns } from "./rules/manifest-in-gate-paths.ts";
import { yamlFaults } from "./workflow.ts";

const repos = gitFixtures("conventions-manifest-in-gate-paths-");
afterAll(() => repos.remove());

const ID = "manifest-in-gate-paths";
const FILE = ".github/workflows/speed.yml";
const PIN = "a".repeat(40);
const INSTALL = `      - uses: mark1russell7/template/.github/actions/pnpm-install@${PIN} # main`;
const SKIP = "          version-bumps: skip";

/** This function gives a gate: the job `changes` with the lines of its inputs, and the job `speed` with its steps. */
const gate = (inputs: readonly string[], steps: readonly string[] = [INSTALL, "      - run: pnpm bench"], action = "changes"): string =>
  [
    "name: Speed",
    "on:",
    "  pull_request:",
    "jobs:",
    "  changes:",
    "    runs-on: ubuntu-latest",
    "    steps:",
    "      - id: changes",
    `        uses: mark1russell7/template/.github/actions/${action}@${PIN} # main`,
    ...(inputs.length === 0 ? [] : ["        with:", ...inputs]),
    "  speed:",
    "    needs: changes",
    "    runs-on: ubuntu-latest",
    "    steps:",
    ...steps,
    "",
  ].join("\n");
const block = (...patterns: readonly string[]): string[] => ["          paths: |", ...patterns.map((pattern) => `            ${pattern}`)];
const manifest = (name: string): string => `${JSON.stringify({ name, version: "0.1.0" }, null, 2)}\n`;

/** This function gives a repository with the packages `core`, `store` and `site`, each with one source file. */
function repository(files: Record<string, string>): string {
  const root = repos.folder();
  repos.write(root, {
    "package.json": `${JSON.stringify({ name: "one", private: true }, null, 2)}\n`,
    "pnpm-workspace.yaml": "packages:\n  - packages/*\n",
    ...Object.fromEntries(["core", "store", "site"].flatMap((name) => [[`packages/${name}/package.json`, manifest(name)], [`packages/${name}/src/index.ts`, "export const one = 1;\n"]])),
    "packages/core/bench/run.ts": "export const run = 1;\n",
    "packages/core/data/table.json": "{}\n",
    ...files,
  });
  repos.stageAll(root);
  return root;
}

function check(root: string, today = "2027-02-01"): RuleResult {
  const result = runChecks({ root, only: [ID], today }).rules[0];
  if (result === undefined) throw new Error("no result");
  return result;
}

describe("manifest-in-gate-paths", () => {
  it("reports a gate whose paths have the code of a package but not its manifest, and the fix adds it (the flip)", () => {
    const root = repository({ [FILE]: gate(block("packages/core/src/**", "pnpm-lock.yaml")) });
    const found = check(root).breaks;
    expect(found.map((item) => [item.file, item.line])).toEqual([[FILE, 8]]);
    expect(found[0]?.message).toContain("the job changes have the code of packages/core, but not packages/core/package.json");
    expect(runFix({ root, only: [ID] }).changed).toEqual([FILE]);
    const after = readFileSync(join(root, FILE), "utf8");
    expect(after).toBe(gate([...block("packages/core/src/**", "pnpm-lock.yaml", "packages/core/package.json"), SKIP]));
    expect(yamlFaults(after)).toEqual([]);
    expect(check(root).breaks).toEqual([]);
    expect(runFix({ root, only: [ID] }).changed).toEqual([]);
  });

  it("passes each form that a manifest starts, and each gate that it cannot read or change (the copies with no fault)", () => {
    const passes: Record<string, string> = {
      "the manifest": gate(block("packages/core/src/**", "packages/core/package.json")),
      "a glob of the manifests": gate(block("packages/*/src/**", "packages/*/package.json")),
      "the package folder": gate(block("packages/core/**")),
      "each file": gate(block("**")),
      "no paths": gate([]),
      "an expression": gate(block("packages/core/src/**", "${{ inputs.paths }}")),
      "one file by its name": gate(block("packages/core/bench/run.ts")),
      "a glob with no code": gate(block("packages/core/data/**")),
      "a package that a pattern takes out": gate(block("packages/core/**", "packages/*/src/**", "!packages/s*/**")),
      "no install": gate(block("packages/core/src/**"), ["      - run: node scripts/docs.mjs"]),
      "a different action": gate(block("packages/core/src/**"), undefined, "gate-summary"),
    };
    const files = Object.fromEntries(Object.values(passes).map((text, index) => [`.github/workflows/w${String(index)}.yml`, text]));
    expect(check(repository(files)).breaks).toEqual([]);
  });

  it("names each package of one filter, and writes no version-bumps for a gate that has a manifest or its own choice", () => {
    const files: Record<string, string> = {
      ".github/workflows/a.yml": gate(block("packages/core/src/**", "packages/store/src/**", "packages/store/package.json")),
      ".github/workflows/b.yml": gate([...block("packages/core/src/**"), "          version-bumps: count"]),
      ".github/workflows/c.yml": gate(block("packages/core/src/**", "packages/site/src/**")),
      ".github/workflows/d.yml": gate(block("packages/core/src/**"), undefined, "pass-stamp"),
    };
    const root = repository(files);
    expect(check(root).breaks.map((item) => /the code of (.*), but/.exec(item.message)?.[1])).toEqual(["packages/core", "packages/core", "packages/core, packages/site", "packages/core"]);
    runFix({ root, only: [ID] });
    expect(check(root).breaks).toEqual([]);
    const lines = (name: string): string[] => readFileSync(join(root, `.github/workflows/${name}.yml`), "utf8").split("\n").filter((line) => line.includes("version-bumps"));
    expect(["a", "b", "c", "d"].map(lines)).toEqual([[], ["          version-bumps: count"], [SKIP], []]);
  });

  it("reads a repository of one package, and gives no edit for paths on one line", () => {
    const root = repos.folder();
    repos.write(root, { "package.json": manifest("one"), "src/index.ts": "export const one = 1;\n", [FILE]: gate(["          paths: src/**"]) });
    repos.stageAll(root);
    const found = check(root).breaks;
    expect(found.map((item) => item.edits)).toEqual([undefined]);
    expect(found[0]?.message).toContain("the code of the root package, but not package.json");
    expect(runFix({ root, only: [ID] }).changed).toEqual([]);
  });

  it("takes an exception with a reason, and an exception that matches no break fails", () => {
    const rules = (ignore: string): string => `${JSON.stringify({ name: "one", private: true, conventions: { rules: { [ID]: { ignore: [ignore], reason: "The gate reads only the text of the files." } } } }, null, 2)}\n`;
    const text = gate(block("packages/core/src/**"));
    expect(check(repository({ [FILE]: text, "package.json": rules(FILE) })).status).toBe("pass");
    expect(check(repository({ [FILE]: gate(block("packages/core/**")), "package.json": rules(FILE) })).status).toBe("break");
  });

  it("is a warning before its day and a failure from it", () => {
    const root = repository({ [FILE]: gate(block("packages/core/src/**")) });
    expect(check(root, "2027-01-14").status).toBe("warn");
    expect(check(root, "2027-01-15").status).toBe("break");
    expect(RULES.map((rule) => rule.id)).toContain(ID);
    expect(new Set(manifestInGatePaths.sources.map((source) => source.repo)).size).toBeGreaterThanOrEqual(3);
  });
});

describe("the helpers of manifest-in-gate-paths", () => {
  const info = (folder: string): PackageInfo => ({ folder, dir: `/made-up/${folder}`, file: folder === "" ? "package.json" : `${folder}/package.json`, text: "{}", manifest: {} });
  const packages = ["packages/a", "packages/b", "packages/b/sample", "packages/c"].map(info);
  const files = ["packages/a/src/x.ts", "packages/b/src/x.mjs", "packages/b/sample/x.tsx", "packages/c/src/x.d.ts", "packages/c/readme.md", "scripts/x.ts"];

  it("a file belongs to the package with the longest folder, and a declaration file is not code", () => {
    expect(manifestGaps(["packages/b/**/*.tsx", "packages/c/**/*.ts", "scripts/**"], files, packages).map((gap) => gap.folder)).toEqual(["packages/b/sample"]);
  });

  it("keeps the glob of the folder only when it adds no manifest that the gate leaves out", () => {
    const two = packages.slice(0, 2);
    const patterns = ["packages/*/src/**"];
    expect(manifestPatterns(manifestGaps(patterns, files, two), patterns, two)).toEqual(["packages/*/package.json"]);
    // The package c has no code, so the gate leaves it out
    expect(manifestPatterns(manifestGaps(patterns, files, packages), patterns, packages)).toEqual(["packages/a/package.json", "packages/b/package.json"]);
    const deep = ["**/*.mjs"];
    expect(manifestPatterns(manifestGaps(deep, files, two), deep, two)).toEqual(["packages/b/package.json"]);
  });
});
