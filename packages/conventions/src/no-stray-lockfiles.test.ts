// The rule no-stray-lockfiles on fixture repositories: a stray lock file of npm or Yarn in a pnpm repository, an npm
// repository, a file in node_modules, and the exception with a reason.
import { gitFixtures } from "@mark1russell7/rigor-testkit/git-fixture";
import { afterAll, describe, expect, it } from "vitest";
import { runChecks, type RuleResult } from "./index.ts";

const repos = gitFixtures("conventions-stray-lock-");
afterAll(() => repos.remove());

const ID = "no-stray-lockfiles";

/** This function makes a folder with the files, and gives its root. A value that is not a text becomes JSON. */
function fixture(files: Readonly<Record<string, unknown>>): string {
  const root = repos.folder();
  repos.write(root, Object.fromEntries(Object.entries(files).map(([path, value]) => [path, typeof value === "string" ? value : JSON.stringify(value)])));
  return root;
}

function rule(root: string, today = "2027-01-15"): RuleResult {
  const result = runChecks({ root, only: [ID], today }).rules[0];
  if (result === undefined) throw new Error("no result");
  return result;
}

describe("no-stray-lockfiles", () => {
  const PNPM = { "package.json": { name: "one", packageManager: "pnpm@12.10.1" }, "pnpm-lock.yaml": "lockfileVersion: '9.0'\n" };

  /** This function makes a git repository of `files`, and gives its root. */
  const committed = (files: Record<string, unknown>): string => {
    const root = fixture(files);
    repos.stageAll(root);
    return root;
  };

  it("reports a stray package-lock.json in a pnpm repository by its path, with the fix", () => {
    const result = rule(committed({ ...PNPM, "packages/a/package-lock.json": "{}\n" }));
    expect(result.status).toBe("break");
    expect(result.breaks).toEqual([
      {
        file: "packages/a/package-lock.json",
        message: "Git keeps the lock file packages/a/package-lock.json in a repository that uses pnpm.",
        fix: "Remove packages/a/package-lock.json: this repository uses pnpm",
      },
    ]);
  });

  it("reports a stray yarn.lock in a pnpm repository, and each stray file", () => {
    const result = rule(committed({ ...PNPM, "yarn.lock": "", "tools/package-lock.json": "{}\n" }));
    expect(result.status).toBe("break");
    expect(result.breaks.map((item) => item.file)).toEqual(["tools/package-lock.json", "yarn.lock"]);
  });

  it("finds pnpm from the root pnpm-lock.yaml alone, and from the field packageManager alone", () => {
    const byLock = committed({ "package.json": { name: "one" }, "pnpm-lock.yaml": "", "package-lock.json": "{}\n" });
    expect(rule(byLock).breaks.map((item) => item.file)).toEqual(["package-lock.json"]);
    const byField = committed({ "package.json": { name: "one", packageManager: "pnpm@12.10.1" }, "yarn.lock": "" });
    expect(rule(byField).breaks.map((item) => item.file)).toEqual(["yarn.lock"]);
  });

  it("gives a warning only, before its day failsFrom", () => {
    const result = rule(committed({ ...PNPM, "yarn.lock": "" }), "2027-01-14");
    expect(result.status).toBe("warn");
    expect(result.breaks).toHaveLength(1);
  });

  it("passes a clean pnpm repository", () => {
    expect(rule(committed({ ...PNPM, "src/index.ts": "export {};\n" }))).toMatchObject({ status: "pass", breaks: [] });
  });

  it("passes an npm repository with a package-lock.json", () => {
    const named = committed({ "package.json": { name: "one", packageManager: "npm@11.0.0" }, "package-lock.json": "{}\n" });
    expect(rule(named)).toMatchObject({ status: "pass", breaks: [] });
    const unnamed = committed({ "package.json": { name: "one" }, "package-lock.json": "{}\n" });
    expect(rule(unnamed)).toMatchObject({ status: "pass", breaks: [] });
  });

  it("does not take a pnpm-lock.yaml in a package folder as the use of pnpm", () => {
    const root = committed({ "package.json": { name: "one" }, "package-lock.json": "{}\n", "examples/a/pnpm-lock.yaml": "" });
    expect(rule(root)).toMatchObject({ status: "pass", breaks: [] });
  });

  it("ignores a file inside node_modules", () => {
    const root = committed(PNPM);
    const inside = ["node_modules/a/package-lock.json", "packages/a/node_modules/b/yarn.lock"];
    repos.write(root, Object.fromEntries(inside.map((file) => [file, ""])));
    // A global ignore file of git can hide node_modules, so the test adds the files by force and shows that git has them
    repos.git(root, "add", "-f", ...inside);
    expect(repos.git(root, "ls-files", "--", ...inside).trim().split("\n")).toEqual(inside);
    expect(rule(root)).toMatchObject({ status: "pass", breaks: [] });
  });

  it("keeps an exception with a reason, and an entry that matches no break is stale", () => {
    const manifest = (glob: string) => ({ name: "one", conventions: { rules: { "no-stray-lockfiles": { ignore: [glob], reason: "a fixture of an npm project" } } } });
    const files = { "pnpm-lock.yaml": "", "test/fixtures/npm/package-lock.json": "{}\n" };
    expect(rule(committed({ ...files, "package.json": manifest("test/fixtures/**") }))).toMatchObject({ status: "pass", ignored: 1 });
    const stale = rule(committed({ ...files, "package.json": manifest("other/**") }));
    expect(stale.breaks.map((item) => item.file)).toEqual(["test/fixtures/npm/package-lock.json", "package.json"]);
  });

  it("skips a pnpm repository that is not in git", () => {
    expect(rule(fixture({ ...PNPM, "package-lock.json": "{}\n" }))).toMatchObject({ status: "skipped", note: "the root is not in a git repository" });
  });
});
