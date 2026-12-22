// The precise read of the lockfile, of a manifest with new versions, and of the workflows of a run. A property compares the
// change of a lockfile with a direct compare of the full closure of each package.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { random } from "@mark1russell7/rigor-generators";
import { afterAll, describe, expect, it } from "vitest";
import { stringify } from "yaml";
import { dependencyOnly, lockfileChange, toolJobs, workflowClosure, workflowPath } from "./select-lockfile.ts";
import { select, selectFromGit, type Selection, selectionSummary, type WorkspacePackage } from "./select.ts";

type Deps = Record<string, string>;
interface Lock {
  importers: Record<string, Deps>;
  /** The dependencies of each \`name@version\`. */
  snapshots: Record<string, Deps>;
  integrity?: Record<string, string>;
  settings?: Record<string, unknown>;
}

/** This function writes a lockfile in the format of pnpm. With `manager`, the first document has the package manager. */
function lockText(lock: Lock, manager?: string): string {
  const importers = Object.fromEntries(
    Object.entries(lock.importers).map(([id, deps]) => [id, { dependencies: Object.fromEntries(Object.entries(deps).map(([name, version]) => [name, { specifier: "*", version }])) }]),
  );
  const packages = Object.fromEntries(Object.keys(lock.snapshots).map((key) => [key.replace(/\(.*/, ""), { resolution: { integrity: lock.integrity?.[key] ?? "sha512-a" } }]));
  const snapshots = Object.fromEntries(Object.entries(lock.snapshots).map(([key, deps]) => [key, Object.keys(deps).length === 0 ? {} : { dependencies: deps }]));
  const project = stringify({ lockfileVersion: "9.0", settings: lock.settings ?? { autoInstallPeers: true }, importers, packages, snapshots });
  return manager === undefined ? project : `---\n${stringify({ lockfileVersion: "9.0", importers: { ".": { packageManagerDependencies: { pnpm: { specifier: manager, version: manager } } } } })}\n---\n${project}`;
}

const LOCK: Lock = {
  importers: { ".": { vitest: "5.0.0" }, "packages/app": { "@x/core": "link:../core", left: "1.0.0" }, "packages/core": { right: "2.0.0" } },
  snapshots: { "vitest@5.0.0": {}, "left@1.0.0": { deep: "1.0.0" }, "right@2.0.0": {}, "deep@1.0.0": {}, "deep@1.0.1": {} },
};
const BASE = lockText(LOCK);

describe("lockfileChange", () => {
  it("gives no package for the same lockfile", () => {
    expect(lockfileChange(BASE, BASE)).toEqual({ everything: null, importers: [] });
  });
  it("gives only the package whose dependency at a depth changed, with its direct dependency", () => {
    const head = lockText({ ...LOCK, snapshots: { ...LOCK.snapshots, "left@1.0.0": { deep: "1.0.1" } } });
    expect(lockfileChange(BASE, head)).toEqual({ everything: null, importers: [{ id: "packages/app", deps: ["left"] }] });
  });
  it("sees a new content of the same version", () => {
    const head = lockText({ ...LOCK, integrity: { "deep@1.0.0": "sha512-b" } });
    expect(lockfileChange(BASE, head).importers).toEqual([{ id: "packages/app", deps: ["left"] }]);
  });
  it("sees a direct dependency that comes or goes", () => {
    const head = lockText({ ...LOCK, importers: { ...LOCK.importers, "packages/core": { left: "1.0.0" } } });
    expect(lockfileChange(BASE, head).importers).toEqual([{ id: "packages/core", deps: ["left", "right"] }]);
  });
  it("follows an alias, whose version is the full key", () => {
    const alias = (integrity: string): string => lockText({ importers: { "packages/a": { alias: "deep@1.0.0" } }, snapshots: { "deep@1.0.0": {} }, integrity: { "deep@1.0.0": integrity } });
    expect(lockfileChange(alias("sha512-a"), alias("sha512-b")).importers).toEqual([{ id: "packages/a", deps: ["alias"] }]);
  });
  it("ends on a cycle, and each package of the cycle has the change", () => {
    const cycle = (deep: string): string => lockText({ importers: { "packages/a": { a: "1.0.0" }, "packages/b": { b: "1.0.0" } }, snapshots: { "a@1.0.0": { b: "1.0.0" }, "b@1.0.0": { a: "1.0.0", deep }, "deep@1.0.0": {}, "deep@1.0.1": {} } });
    expect(lockfileChange(cycle("1.0.0"), cycle("1.0.1")).importers.map((item) => item.id)).toEqual(["packages/a", "packages/b"]);
  });
  it.each([
    ["a new lockfile", undefined, BASE, /new or removed/],
    ["a setting", BASE, lockText({ ...LOCK, settings: { autoInstallPeers: false } }), /settings/],
    ["the package manager", lockText(LOCK, "12.0.0"), lockText(LOCK, "12.1.0"), /package manager/],
    ["a text that is not YAML", BASE, "a: [", /not valid YAML/],
    ["a text with no importers", BASE, "lockfileVersion: '9.0'\n", /no importers/],
  ])("selects everything on %s", (_name, base, head, reason) => {
    expect(lockfileChange(base, head)).toMatchObject({ everything: expect.stringMatching(reason) as string, importers: [] });
  });

  it("agrees with a direct compare of the closure of each package, on 300 random pairs", () => {
    const names = ["a", "b", "c", "d", "e"];
    const keys = names.flatMap((name) => [`${name}@1.0.0`, `${name}@1.0.1`]);
    /** The full closure of a package as text: each direct dependency, and each entry that it reaches. */
    const closure = (from: Lock, id: string): string => {
      const direct = Object.entries(from.importers[id] ?? {}).map(([name, item]) => `${name}@${item}`).sort();
      const seen = new Set(direct);
      for (const key of seen) for (const [name, item] of Object.entries(from.snapshots[key] ?? {})) seen.add(`${name}@${item}`);
      return JSON.stringify([direct, [...seen].sort().map((key) => [key, from.integrity?.[key], Object.entries(from.snapshots[key] ?? {}).sort()])]);
    };
    let equal = 0;
    let different = 0;
    for (let seed = 0; seed < 300; seed++) {
      const r = random(`lockfile-${String(seed)}`);
      const deps = (): Deps => Object.fromEntries(names.filter(() => r.chance(0.35)).map((name) => [name, r.chance(0.5) ? "1.0.0" : "1.0.1"]));
      const base: Lock = {
        importers: { "packages/p": deps(), "packages/q": deps() },
        snapshots: Object.fromEntries(keys.map((key) => [key, deps()])),
        integrity: Object.fromEntries(keys.map((key) => [key, "x"])),
      };
      // The head has one or two changed parts, so many pairs have a package with no change.
      const key = r.pick(keys);
      const head: Lock = {
        importers: r.chance(0.3) ? { ...base.importers, "packages/q": deps() } : base.importers,
        snapshots: r.chance(0.5) ? { ...base.snapshots, [key]: deps() } : base.snapshots,
        integrity: r.chance(0.5) ? { ...base.integrity, [key]: "y" } : (base.integrity ?? {}),
      };
      const expected = ["packages/p", "packages/q"].filter((id) => closure(base, id) !== closure(head, id));
      equal += 2 - expected.length;
      different += expected.length;
      expect(lockfileChange(lockText(base), lockText(head)).importers.map((item) => item.id), `seed ${String(seed)}`).toEqual(expected);
    }
    // Each side has enough pairs, so the compare is not empty.
    expect(Math.min(equal, different)).toBeGreaterThan(100);
  });
});

describe("dependencyOnly", () => {
  const manifest = (over: object): string => JSON.stringify({ name: "x", scripts: { test: "vitest" }, dependencies: { a: "^1.0.0" }, ...over });
  it("is true only for a change of the versions that the lockfile resolves", () => {
    expect(dependencyOnly("package.json", manifest({}), manifest({ dependencies: { a: "^1.0.1" }, devDependencies: { b: "1" } }))).toBe(true);
    expect(dependencyOnly("package.json", manifest({}), manifest({ scripts: { test: "vitest run" } }))).toBe(false);
    expect(dependencyOnly("package.json", manifest({}), manifest({ peerDependencies: { a: "1" } }))).toBe(false);
    expect(dependencyOnly("package.json", undefined, manifest({}))).toBe(false);
    expect(dependencyOnly("package.json", "{", "{")).toBe(false);
  });
  it("reads the catalogs and the overrides of the workspace file", () => {
    const base = "packages:\n  - packages/*\ncatalog:\n  a: ^1.0.0\n";
    expect(dependencyOnly("pnpm-workspace.yaml", base, base.replace("^1.0.0", "^1.0.1"))).toBe(true);
    expect(dependencyOnly("pnpm-workspace.yaml", base, base.replace("packages/*", "libs/*"))).toBe(false);
  });
});

describe("workflowClosure and workflowPath", () => {
  const texts = new Map([
    [".github/workflows/ci.yml", "jobs:\n  ci:\n    uses: ./.github/workflows/shared.yml\n"],
    [".github/workflows/shared.yml", "steps:\n  - uses: owner/repo/.github/actions/setup@abc\n"],
    [".github/workflows/pages.yml", "steps:\n  - uses: ./.github/actions/local\n"],
  ]);
  it("gives the local workflows at each depth, and tells if one names a local action", () => {
    expect(workflowClosure(".github/workflows/ci.yml", texts)).toEqual({ workflows: [".github/workflows/ci.yml", ".github/workflows/shared.yml"], actions: false });
    expect(workflowClosure(".github/workflows/pages.yml", texts)).toEqual({ workflows: [".github/workflows/pages.yml"], actions: true });
  });
  it("gives no read for a workflow with no text", () => {
    expect(workflowClosure(".github/workflows/gone.yml", texts)).toBeUndefined();
  });
  it("reads the path of the workflow from the ref of the run", () => {
    expect(workflowPath("owner/repo/.github/workflows/ci.yml@refs/pull/1/merge")).toBe(".github/workflows/ci.yml");
    expect(workflowPath("ci.yml")).toBeUndefined();
    expect(workflowPath(undefined)).toBeUndefined();
  });
});

describe("toolJobs", () => {
  it("gives the jobs of the known tools, and no read when one dependency is not a tool", () => {
    expect(toolJobs(["@changesets/cli", "oxlint"])).toEqual(["checks", "release-check"]);
    expect(toolJobs(["oxlint", "vitest"])).toBeUndefined();
    expect(toolJobs([])).toEqual([]);
  });
});

describe("select with a precise lockfile and a precise run", () => {
  const packages: WorkspacePackage[] = [
    { id: ".", name: "root", private: true, deps: [] },
    { id: "packages/app", name: "@x/app", private: false, deps: ["packages/core"] },
    { id: "packages/core", name: "@x/core", private: false, deps: [] },
    { id: "site", name: "site", private: true, deps: [] },
  ];
  const run = (paths: readonly string[], over: Partial<Parameters<typeof select>[0]>): Selection =>
    select({ base: "0", head: "1", files: paths.map((path) => ({ path, status: "M" })), root: "", packages, ...over });
  const runs = (selection: Selection): string[] => selection.jobs.filter((choice) => choice.run).map((choice) => choice.job);

  it("selects only the packages whose dependencies changed, and their dependents", () => {
    const selection = run(["pnpm-lock.yaml", "package.json"], { lockfile: { everything: null, importers: [{ id: "packages/core", deps: ["right"] }] }, versions: ["package.json"] });
    expect(selection.everything).toBe(false);
    expect(selection.packages.affected).toEqual([
      { id: "packages/app", via: "packages/core" },
      { id: "packages/core", via: "lockfile" },
    ]);
    expect(selectionSummary(selection).join("\n")).toContain("`packages/core` (by its dependencies)");
  });
  it("skips the release jobs when only a private package has new dependencies", () => {
    expect(runs(run(["pnpm-lock.yaml"], { lockfile: { everything: null, importers: [{ id: "site", deps: ["right"] }] } }))).toEqual(["checks", "coverage"]);
  });
  it("selects only the jobs of a root tool", () => {
    const selection = run(["pnpm-lock.yaml", "package.json"], { lockfile: { everything: null, importers: [{ id: ".", deps: ["oxlint"] }] }, versions: ["package.json"] });
    expect(runs(selection)).toEqual(["checks"]);
    expect(selection.jobs[0]?.because).toEqual({ kind: "tools", files: ["pnpm-lock.yaml"] });
    expect(selectionSummary(selection).join("\n")).toContain("| checks | runs | a file that only some jobs read: `pnpm-lock.yaml` |");
  });
  it("runs the job checks on a lockfile whose change comes to no package", () => {
    expect(runs(run(["pnpm-lock.yaml"], { lockfile: { everything: null, importers: [] } }))).toEqual(["checks"]);
  });
  it.each([
    ["a root dependency that is not a tool", { everything: null, importers: [{ id: ".", deps: ["vitest"] }] }, /root dependencies vitest/],
    ["a package that the workspace does not have", { everything: null, importers: [{ id: "gone", deps: ["a"] }] }, /gone is not a package/],
    ["a lockfile with no read", { everything: "the field settings of the lockfile", importers: [] }, /field settings/],
  ])("selects everything on %s", (_name, lockfile, reason) => {
    const selection = run(["pnpm-lock.yaml"], { lockfile });
    expect(selection.everything).toBe(true);
    expect(selection.global[0]?.reason).toMatch(reason);
  });
  it("selects everything on a manifest whose lockfile did not change", () => {
    expect(run(["package.json"], { versions: ["package.json"] }).everything).toBe(true);
  });
  it("selects only the check of the workflows for a workflow of another run", () => {
    const closure = { workflows: [".github/workflows/ci.yml"], actions: false };
    expect(runs(run([".github/workflows/pages.yml"], { run: closure }))).toEqual(["checks", "release-check"]);
    expect(runs(run([".github/actions/x/action.yml"], { run: closure }))).toEqual(["checks"]);
    expect(run([".github/workflows/ci.yml"], { run: closure }).everything).toBe(true);
    expect(run([".github/actions/x/action.yml"], { run: { ...closure, actions: true } }).everything).toBe(true);
  });
  it("selects only the job checks for the config of a lint", () => {
    expect(runs(run(["ste.config.json", "eslint.config.js"], {}))).toEqual(["checks"]);
  });
});

describe("selectFromGit on a lockfile change", () => {
  const repo = mkdtempSync(join(tmpdir(), "conventions-select-lockfile-"));
  afterAll(() => rmSync(repo, { recursive: true, force: true }));
  const git = (...args: string[]): string =>
    execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false", ...args], { cwd: repo, encoding: "utf8" }).trim();
  const commit = (files: Record<string, string>): string => {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(repo, path)), { recursive: true });
      writeFileSync(join(repo, path), text);
    }
    git("add", "-A");
    git("commit", "-q", "-m", "a commit");
    return git("rev-parse", "HEAD");
  };
  git("init", "-q", "-b", "main");
  const app = (left: string): string => JSON.stringify({ name: "@x/app", version: "1.0.0", dependencies: { left } });
  const base = commit({
    "pnpm-workspace.yaml": "packages:\n  - packages/*\n",
    "package.json": JSON.stringify({ name: "root", private: true }),
    "pnpm-lock.yaml": BASE,
    "packages/app/package.json": app("^1.0.0"),
    "packages/app/src/use.ts": 'import { left } from "left";\nexport const use = left;\n',
    "packages/app/src/other.ts": "export const other = 1;\n",
    "packages/app/src/use.test.ts": 'import { use } from "./use.ts";\n',
    "packages/core/package.json": JSON.stringify({ name: "@x/core", version: "1.0.0" }),
    "packages/core/src/a.test.ts": "export {};\n",
    "packages/core/src/cross.test.ts": 'import { use } from "../../app/src/use.ts";\n',
    "packages/core/src/plain.test.ts": 'import { other } from "../../app/src/other.ts";\n',
    "packages/core/src/lock.test.ts": 'readFileSync("pnpm-lock.yaml");\n',
    ".github/workflows/ci.yml": "jobs: {}\n",
    ".github/workflows/pages.yml": "jobs: {}\n",
  });
  const head = commit({ "pnpm-lock.yaml": lockText({ ...LOCK, snapshots: { ...LOCK.snapshots, "left@1.0.0": { deep: "1.0.1" } } }), "packages/app/package.json": app("^1.0.1") });
  const rules = { tests: ["**/*.test.ts"], inert: ["**/*.md"], global: [] };

  it("selects the package, its tests, and each test that loads the dependency or reads the lockfile", () => {
    const selection = selectFromGit({ cwd: repo, base, head, root: ".", tests: rules });
    expect(selection.everything).toBe(false);
    expect(selection.packages.affected).toEqual([{ id: "packages/app", via: "changed" }]);
    expect(selection.lockfile).toEqual([{ id: "packages/app", deps: ["left"] }]);
    expect(selection.tests).toMatchObject({ everything: false, count: 5 });
    expect(selection.tests?.selected.map((test) => test.path)).toEqual(["packages/app/src/use.test.ts", "packages/core/src/cross.test.ts", "packages/core/src/lock.test.ts"]);
  });
  it("takes a workflow of another run as a file of the check, and with no run as a global file", () => {
    const next = commit({ ".github/workflows/pages.yml": "jobs:\n  a: {}\n" });
    const input = { cwd: repo, base: head, head: next, root: "." };
    expect(selectFromGit({ ...input, workflow: ".github/workflows/ci.yml" }).everything).toBe(false);
    expect(selectFromGit({ ...input, workflow: ".github/workflows/pages.yml" }).everything).toBe(true);
    expect(selectFromGit(input).everything).toBe(true);
  });
});
