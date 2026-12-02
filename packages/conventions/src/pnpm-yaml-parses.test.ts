// The rule pnpm-yaml-parses on fixture repositories: a good lockfile, a lockfile with a duplicate key after a merge, and a
// workspace file.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { runChecks, type RuleResult } from "./index.ts";
import { PNPM_YAML } from "./rules/pnpm-yaml-parses.ts";

const temp = mkdtempSync(join(tmpdir(), "conventions-pnpm-yaml-"));
afterAll(() => rmSync(temp, { recursive: true, force: true }));
let fixtures = 0;

const ID = "pnpm-yaml-parses";

/** This function makes a git repository with the files, and gives its root. */
function repository(files: Readonly<Record<string, string>>): string {
  const root = join(temp, String(fixtures++));
  for (const [file, text] of Object.entries({ "package.json": '{ "name": "one" }\n', ...files })) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  }
  for (const args of [["init", "-q", "-b", "main"], ["add", "-A"], ["commit", "-q", "-m", "first"]]) {
    const result = spawnSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: root, encoding: "utf8" });
    if (result.status !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
  }
  return root;
}

function check(root: string, today = "2026-12-16"): RuleResult {
  const result = runChecks({ root, only: [ID], today }).rules[0];
  if (result === undefined) throw new Error("no result");
  return result;
}

const PACKAGE = ["  '@a/b@1.0.0':", "    resolution: {integrity: sha512-x}", ""];
const SNAPSHOT = ["  '@a/b@1.0.0': {}", ""];

/** A lockfile of pnpm 9 with the package `@a/b`, one time or two times in `packages` and in `snapshots`. */
function lockfile(times: 1 | 2): string {
  return [
    "lockfileVersion: '9.0'",
    "",
    "importers:",
    "  .:",
    "    dependencies:",
    "      '@a/b':",
    "        specifier: ^1.0.0",
    "        version: 1.0.0",
    "",
    "packages:",
    "",
    ...Array.from({ length: times }, () => PACKAGE).flat(),
    "snapshots:",
    "",
    ...Array.from({ length: times }, () => SNAPSHOT).flat(),
  ].join("\n");
}

describe("the rule pnpm-yaml-parses", () => {
  it("reads the lockfiles and the workspace files of pnpm, in the root and in a folder, and no other file", () => {
    for (const file of ["pnpm-lock.yaml", "pnpm-workspace.yaml", "apps/site/pnpm-lock.yaml"]) expect(PNPM_YAML.test(file), file).toBe(true);
    for (const file of ["pnpm-lock.yml", "package-lock.json", "my-pnpm-lock.yaml", "pnpm-lock.yaml.orig", "docs/pnpm-lock.md"]) expect(PNPM_YAML.test(file), file).toBe(false);
  });

  it("passes on a good lockfile and a good workspace file", () => {
    expect(check(repository({ "pnpm-lock.yaml": lockfile(1), "pnpm-workspace.yaml": "packages:\n  - packages/*\n" })).breaks).toEqual([]);
  });

  it("fails on a lockfile that holds the block of a package two times, with one break at the line of the first copy", () => {
    const result = check(repository({ "pnpm-lock.yaml": lockfile(2) }));
    expect(result.status).toBe("break");
    expect(result.breaks.map((each) => [each.file, each.line])).toEqual([["pnpm-lock.yaml", 15]]);
    expect(result.breaks[0]?.message).toMatch(/^pnpm-lock\.yaml does not parse as YAML, so pnpm refuses it: Map keys must be unique at line 15, column 3\. The parser finds 1 more fault after it\.$/);
  });

  it("gives a warning only, before its day failsFrom", () => {
    const result = check(repository({ "pnpm-lock.yaml": lockfile(2) }), "2026-12-15");
    expect(result.status).toBe("warn");
    expect(result.breaks).toHaveLength(1);
  });

  it("fails on a workspace file in a folder that does not parse", () => {
    const breaks = check(repository({ "tools/pnpm-workspace.yaml": "packages:\n  - packages/*\n bad: [\n" })).breaks;
    expect(breaks.map((each) => each.file)).toEqual(["tools/pnpm-workspace.yaml"]);
  });

  it("does not read a file that git does not keep", () => {
    const root = repository({ "pnpm-lock.yaml": lockfile(1) });
    mkdirSync(join(root, "other"));
    writeFileSync(join(root, "other/pnpm-lock.yaml"), lockfile(2));
    expect(check(root).breaks).toEqual([]);
  });
});
