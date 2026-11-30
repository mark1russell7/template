/**
 * The rule `changesets-config` on fixture repositories: a repository that publishes from its release workflow uses
 * Changesets, and `conventions fix` writes its first `.changeset/config.json`.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { runChecks, runFix, type RuleResult } from "./index.ts";
import { withRootGlob } from "./rules/changesets-config.ts";

const temp = mkdtempSync(join(tmpdir(), "conventions-changesets-"));
afterAll(() => rmSync(temp, { recursive: true, force: true }));
let count = 0;

/** This function writes a repository, and gives its root. A value that is not a string is written as JSON. */
function repo(files: Record<string, unknown>): string {
  const root = join(temp, String(count++));
  for (const [file, value] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), typeof value === "string" ? value : `${JSON.stringify(value, null, 2)}\n`);
  }
  return root;
}

const RELEASE = { ".github/workflows/release.yml": "name: Release\non: { push: { branches: [main] } }\njobs: {}\n" };
const CLI = { devDependencies: { "@changesets/cli": "^2.29.7" } };

function check(root: string, today = "2026-12-14"): RuleResult {
  const result = runChecks({ root, only: ["changesets-config"], today }).rules[0];
  if (result === undefined) throw new Error("no result");
  return result;
}

describe("changesets-config", () => {
  it("passes a repository with the config and the CLI", () => {
    const root = repo({ ...RELEASE, "package.json": { name: "@x/lib", version: "1.0.0", ...CLI }, ".changeset/config.json": { baseBranch: "main" } });
    expect(check(root).breaks).toEqual([]);
  });

  it("skips a repository with no release workflow, and one that publishes nothing", () => {
    expect(check(repo({ "package.json": { name: "@x/lib", version: "1.0.0" } })).note).toMatch(/no \.github\/workflows\/release\.yml/);
    expect(check(repo({ ...RELEASE, "package.json": { name: "app", private: true } })).note).toMatch(/publishes no package/);
  });

  it("breaks on a published repository with no config and no CLI, as alerts before AL-232", () => {
    const root = repo({ ...RELEASE, "package.json": { name: "@x/lib", version: "0.6.2", devDependencies: { vitest: "^4.1.12" } } });
    const result = check(root);
    expect(result.breaks.map((b) => b.file)).toEqual([".changeset/config.json", "package.json"]);
    expect(result.breaks[1]?.line).toBe(4);
    expect(result.status).toBe("break");
  });

  it("fix does not write the config while the root has no CLI, as cue#135 on 11-30", () => {
    const root = repo({ ...RELEASE, "package.json": { name: "@x/lib", version: "2.1.4", devDependencies: { vitest: "^4.1.12" } } });
    expect(check(root).breaks[0]?.edits).toBeUndefined();
    expect(check(root).breaks[0]?.fix).toMatch(/Add @changesets\/cli first/);
    runFix({ root, only: ["changesets-config"], today: "2026-12-14" });
    expect(() => readFileSync(join(root, ".changeset/config.json"), "utf8")).toThrow();
  });

  it("warns before its day failsFrom", () => {
    const root = repo({ ...RELEASE, "package.json": { name: "@x/lib", version: "1.0.0", ...CLI } });
    expect(check(root, "2026-12-01").status).toBe("warn");
  });

  it("fix writes a config that ignores each private package of the workspace", () => {
    const root = repo({
      ...RELEASE,
      "package.json": { name: "root", private: true, ...CLI },
      "pnpm-workspace.yaml": "packages:\n  - packages/*\n",
      "packages/core/package.json": { name: "@x/core", version: "0.1.0" },
      "packages/site/package.json": { name: "@x/site", private: true },
    });
    expect(check(root).breaks.map((b) => b.file)).toEqual([".changeset/config.json"]);
    runFix({ root, only: ["changesets-config"], today: "2026-12-14" });
    const config = JSON.parse(readFileSync(join(root, ".changeset/config.json"), "utf8")) as Record<string, unknown>;
    expect(config).toMatchObject({ access: "public", baseBranch: "main", commit: false, ignore: ["@x/site"] });
    expect(check(root).breaks).toEqual([]);
  });

  it("breaks when the root goes to npm and the globs of the workspace do not name it, as optional on 11-29", () => {
    const files = {
      ...RELEASE,
      "package.json": { name: "@x/optional", version: "1.5.1", ...CLI },
      ".changeset/config.json": { baseBranch: "main" },
      "pnpm-workspace.yaml": '# The site is private.\npackages:\n  - "site"\n\nallowBuilds:\n  esbuild: true\n',
      "site/package.json": { name: "site", private: true },
    };
    const root = repo(files);
    const result = check(root);
    expect(result.breaks.map((b) => b.file)).toEqual(["pnpm-workspace.yaml"]);
    expect(result.breaks[0]?.line).toBe(2);
    runFix({ root, only: ["changesets-config"], today: "2026-12-14" });
    expect(readFileSync(join(root, "pnpm-workspace.yaml"), "utf8")).toBe('# The site is private.\npackages:\n  - "."\n  - "site"\n\nallowBuilds:\n  esbuild: true\n');
    expect(check(root).breaks).toEqual([]);
    // A private root, and a root that a glob names, need no glob
    expect(check(repo({ ...files, "package.json": { name: "root", private: true, ...CLI } })).breaks).toEqual([]);
    expect(check(repo({ ...files, "pnpm-workspace.yaml": "packages: ['.', site]\n" })).breaks).toEqual([]);
  });

  it("withRootGlob keeps the indent and the line ends, and gives undefined for a flow list", () => {
    expect(withRootGlob("packages:\r\n    - a\r\n")).toBe('packages:\r\n    - "."\r\n    - a\r\n');
    expect(withRootGlob("packages: [a]\n")).toBeUndefined();
    expect(withRootGlob("other: 1\n")).toBeUndefined();
  });
});
