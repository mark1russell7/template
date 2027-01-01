// The process starts of one check. A rule that reads git for each commit or each package starts a process for each
// one, and each process start leaks kernel memory on Windows. The rules version-title and unreleased-change read all the
// commits and all the packages of a change with a fixed count of git starts: the count for 20 commits and for 10
// packages is the count for 1.
import { gitFixtures } from "@mark1russell7/rigor-testkit/git-fixture";
import { countProcessStarts, startsIn } from "@mark1russell7/rigor-testkit/process-starts";
import { afterAll, describe, expect, it } from "vitest";
import { parseCatFileBatch, RULES, runChecks, type RegistryAnswer } from "./index.ts";
import { sharedDocsRule } from "./rules/shared-docs.ts";
import { unreleasedChangeRule } from "./rules/unreleased-change.ts";
import { versionTitle } from "./rules/version-title.ts";

const counts = countProcessStarts();
const repos = gitFixtures("conventions-starts-");
afterAll(() => repos.remove());

/** This function writes each file and commits the change with the title. */
function commit(root: string, title: string, files: Record<string, unknown>): void {
  repos.write(root, files);
  repos.commitAll(root, title);
}

/** The manifests of `packages` packages, each at `version`. */
function manifests(packages: number, version: string): Record<string, unknown> {
  return Object.fromEntries(Array.from({ length: packages }, (_, index) => [`packages/p${String(index)}/package.json`, { name: `@x/p${String(index)}`, version }]));
}

/** A fake registry with no versions: each package is new. */
const lookup = (names: readonly string[]): ReadonlyMap<string, RegistryAnswer> => new Map(names.map((name): [string, RegistryAnswer] => [name, { versions: [] }]));

/**
 * This function makes a workspace with `packages` packages and a change of `commits` commits after its base. Each
 * commit raises the version of each package and names it in its title. It gives the git starts of a check of the
 * change by the two rules.
 */
function startsOfCheck(commits: number, packages: number): number {
  const root = repos.folder();
  commit(root, "first", { "pnpm-workspace.yaml": "packages:\n  - packages/*\n", "package.json": { name: "root", private: true }, ...manifests(packages, "0.1.0") });
  const base = repos.commitOf(root);
  for (let index = 1; index <= commits; index++) commit(root, `feat: change ${String(index)} (0.1.${String(index)}) (#${String(index)})`, manifests(packages, `0.1.${String(index)}`));
  counts.clear();
  const result = runChecks({ root, base, env: {}, only: ["version-title", "unreleased-change"], rules: [versionTitle, unreleasedChangeRule(lookup)] });
  const starts = startsIn(counts, "git");
  for (const rule of result.rules) expect(rule.status, `${rule.id}: ${JSON.stringify(rule)}`).toBe("pass");
  return starts;
}

describe("the process starts of a check", () => {
  it("are the same for 1 and for 20 commits", () => {
    const one = startsOfCheck(1, 1);
    expect(one).toBeGreaterThan(0);
    expect(startsOfCheck(20, 1)).toBe(one);
  });

  it("are the same for 1 and for 10 packages", () => {
    expect(startsOfCheck(3, 10)).toBe(startsOfCheck(3, 1));
  });
});

/** The rules of a check, with no network: a registry with no versions, and no shared document. */
const offline = RULES.map((rule) => (rule.id === "unreleased-change" ? unreleasedChangeRule(lookup) : rule.id === "shared-docs" ? sharedDocsRule(() => new Map()) : rule));

/**
 * This function makes a workspace with a change of `commits` commits, and runs each rule on it. Each package has a
 * source file, a tsconfig and a typecheck. It gives the starts of each program, by command.
 */
function startsOfFullCheck(commits: number, packages: number): Record<string, number> {
  const root = repos.folder();
  const names = Array.from({ length: packages }, (_, index) => `packages/p${String(index)}`);
  const files = (version: string): Record<string, unknown> =>
    Object.fromEntries(
      names.flatMap((name, index) => [
        [`${name}/package.json`, { name: `@x/p${String(index)}`, version, scripts: { typecheck: "tsc -p tsconfig.json" } }],
        [`${name}/tsconfig.json`, { compilerOptions: { noEmit: true, types: [] }, include: ["src"] }],
        [`${name}/src/index.ts`, `export const version = "${version}";\n`],
      ]),
    );
  commit(root, "first", { "pnpm-workspace.yaml": "packages:\n  - packages/*\n", "package.json": { name: "root", private: true }, ...files("0.1.0") });
  const base = repos.commitOf(root);
  for (let index = 1; index <= commits; index++) commit(root, `feat: change ${String(index)} (0.1.${String(index)}) (#${String(index)})`, files(`0.1.${String(index)}`));
  repos.git(root, "remote", "add", "origin", "https://github.com/octo/one.git");
  counts.clear();
  const result = runChecks({ root, base, env: {}, rules: offline });
  const status = (id: string): string | undefined => result.rules.find((rule) => rule.id === id)?.status;
  // The rules that read the most from git and the compiler ran, so the count is not the count of a skipped check
  expect([status("version-title"), status("typed-files"), status("unreleased-change")]).toEqual(["pass", "pass", "pass"]);
  return Object.fromEntries(counts);
}

describe("a check with each rule", () => {
  // git ls-files, git log, git diff, git cat-file and one compiler
  const LIMIT = 5;
  const sum = (starts: Record<string, number>): number => Object.values(starts).reduce((total, count) => total + count, 0);

  it("starts at most 5 processes, for each count of commits and of packages", () => {
    const small = startsOfFullCheck(1, 1);
    const large = startsOfFullCheck(12, 10);
    expect(sum(small), JSON.stringify(small)).toBeLessThanOrEqual(LIMIT);
    expect(sum(large), JSON.stringify(large)).toBeLessThanOrEqual(LIMIT);
    expect(sum(small)).toBeGreaterThan(1);
  }, 60_000);
});

describe("parseCatFileBatch", () => {
  const out = (...parts: string[]): Buffer => Buffer.from(parts.join(""), "utf8");

  it("gives the text of each blob, and undefined for a name that git does not have", () => {
    expect(parseCatFileBatch(out("a1b2 blob 5\nhello\n", "HEAD:x y missing\n", "c3d4 blob 2\nhi\n"), 3)).toEqual(["hello", undefined, "hi"]);
  });

  it("skips the content of an object that is not a blob", () => {
    expect(parseCatFileBatch(out("e5f6 tree 4\nabcd\n", "a1b2 blob 3\nend\n"), 2)).toEqual([undefined, "end"]);
  });

  it("counts the size in bytes, not in characters", () => {
    expect(parseCatFileBatch(out("a1b2 blob 3\né!\n", "c3d4 blob 1\nz\n"), 2)).toEqual(["é!", "z"]);
  });

  it("gives fewer entries when the output ends early", () => {
    expect(parseCatFileBatch(out("a1b2 blob 1\nq\n"), 3)).toEqual(["q"]);
  });
});
