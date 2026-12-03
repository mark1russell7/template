// Tests of scripts/workflows/update-bisect.ts and of the LockReader of .github/actions/pull-of-run/locked-version.ts. Start
// them with "pnpm test:workflows". They use no network.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { type LockFacts, LockReader, packageOfKey } from "../../.github/actions/pull-of-run/locked-version.ts";
import {
  addOverride,
  addOverrides,
  appliedState,
  branchOf,
  entriesOf,
  familyOf,
  movesOf,
  type Plan,
  planUpdates,
  releaseLine,
  repositoryOfUrl,
  REQUEST_FILE,
  requestOf,
  requestOutputs,
  type Result,
  staleBranches,
  timeOfBranch,
  unitText,
  verdictOf,
} from "./update-bisect.ts";

const here = dirname(fileURLToPath(import.meta.url));
const script = join(here, "update-bisect.ts");

/** A lockfile of pnpm 12: the document of pnpm itself, then the document of the project. */
const lock = (packages: readonly string[], direct: readonly string[] = []): string =>
  [
    "---",
    "lockfileVersion: '9.0'",
    "",
    "importers:",
    "",
    "  .:",
    "    packageManagerDependencies:",
    "      pnpm:",
    "        specifier: 12.0.0",
    "        version: 12.0.0",
    "",
    "packages:",
    "",
    "  pnpm@12.0.0:",
    "    resolution: {integrity: sha512-p}",
    "",
    "---",
    "lockfileVersion: '9.0'",
    "",
    "settings:",
    "  autoInstallPeers: true",
    "",
    "overrides:",
    "  minimatch@>=7.0.0 <11.0.1: ^11.0.5",
    "",
    "importers:",
    "",
    "  .:",
    "    devDependencies:",
    ...direct.flatMap((name) => [`      '${name}':`, "        specifier: ^1.0.0", "        version: 1.0.0(typescript@6.0.2)"]),
    "",
    "  packages/inner:",
    "    dependencies:",
    "      inner-dep:",
    "        specifier: workspace:*",
    "        version: link:../inner-dep",
    "",
    "packages:",
    "",
    ...packages.flatMap((key) => [`  ${key.startsWith("@") ? `'${key}'` : key}:`, "    resolution: {integrity: sha512-x}", ""]),
    "snapshots:",
    "",
    "  snapshot-only@9.9.9:",
    "    dependencies:",
    "      deep: 1.0.0",
    "",
  ].join("\n");

/** This function reads a text in chunks of a given size. */
function read(text: string, size = text.length): LockFacts {
  const reader = new LockReader();
  for (let at = 0; at < text.length; at += Math.max(1, size)) reader.push(text.slice(at, at + Math.max(1, size)));
  return reader.end();
}

/** This function gives the facts of a list of name@version keys, with no file. */
const facts = (keys: readonly string[], direct: readonly string[] = []): LockFacts => read(lock(keys, direct));

/** This function gives the facts as plain data, for a compare. */
const plain = (value: LockFacts): { packages: Record<string, string[]>; direct: string[] } => ({
  packages: Object.fromEntries([...value.packages].map(([name, versions]) => [name, [...versions].sort()])),
  direct: [...value.direct].sort(),
});

describe("LockReader", () => {
  const text = lock(["@scope/a@1.0.0", "@scope/a@2.1.0", "b@0.3.1", "c@https://codeload.github.com/x/c/tar.gz/1"], ["@scope/a", "b"]);

  it("reads the packages and the direct dependencies of the document of the project, and not of the document of pnpm", () => {
    assert.deepEqual(plain(read(text)), { packages: { "@scope/a": ["1.0.0", "2.1.0"], b: ["0.3.1"] }, direct: ["@scope/a", "b", "inner-dep"] });
  });

  it("gives the same facts for each size of chunk, so a line can end in a later chunk", () => {
    const whole = plain(read(text));
    for (const size of [1, 2, 3, 7, 64, 1000]) assert.deepEqual(plain(read(text, size)), whole, String(size));
  });

  it("reads Windows line ends and a last line with no line end", () => {
    assert.deepEqual(plain(read(text.replaceAll("\n", "\r\n"), 5)), plain(read(text)));
    assert.deepEqual(plain(read("packages:\n  x@1.2.3:")).packages, { x: ["1.2.3"] });
  });

  it("reads the keys of a lockfile 6 and leaves out a peer suffix, a tarball and a link", () => {
    assert.deepEqual(packageOfKey("/@scope/a@1.0.0(react@19.0.0)"), { name: "@scope/a", version: "1.0.0" });
    assert.deepEqual(packageOfKey("b@1.0.0-rc.1+build.5"), { name: "b", version: "1.0.0-rc.1+build.5" });
    for (const key of ["@scope/a", "c@https://x/c.tgz", "d@link:../d", "e@file:e.tgz", "f@1.0"]) assert.equal(packageOfKey(key), undefined, key);
  });
});

describe("the release line of a version", () => {
  it("is the caret range of the major, of 0.minor, or the tilde range of 0.0", () => {
    assert.equal(releaseLine("8.1.0"), "^8.0.0");
    assert.equal(releaseLine("0.12.4"), "^0.12.0");
    assert.equal(releaseLine("0.0.19"), "~0.0.0");
    assert.equal(releaseLine("2.0.0-beta.2"), "^2.0.0");
  });
});

describe("the family of a name", () => {
  it("is the scope, or the part before the first hyphen", () => {
    assert.equal(familyOf("@vitest/spy"), "vitest");
    assert.equal(familyOf("vitest"), "vitest");
    assert.equal(familyOf("playwright-core"), "playwright");
    assert.equal(familyOf("@rolldown/binding-linux-x64-gnu"), "rolldown");
  });
});

describe("planUpdates", () => {
  it("makes one move of a package with one version before and after, with the name as the key of the override", () => {
    const { moves, untested } = movesOf(facts(["a@1.0.0"], ["a"]), facts(["a@1.0.3"], ["a"]));
    assert.deepEqual(moves, [{ name: "a", from: ["1.0.0"], to: "1.0.3", key: "a", direct: true }]);
    assert.deepEqual(untested, []);
  });

  it("uses a key with the release line when the name has more versions, and moves only the line that changed", () => {
    const { moves } = movesOf(facts(["a@1.0.0", "a@2.0.0"]), facts(["a@1.0.0", "a@2.0.4"]));
    assert.deepEqual(moves, [{ name: "a", from: ["2.0.0"], to: "2.0.4", key: "a@^2.0.0", direct: false }]);
  });

  it("moves all versions of a line to its one new version", () => {
    const { moves } = movesOf(facts(["a@0.9.11", "a@0.9.12"]), facts(["a@0.9.15"]));
    assert.deepEqual(moves, [{ name: "a", from: ["0.9.11", "0.9.12"], to: "0.9.15", key: "a@^0.9.0", direct: false }]);
  });

  it("does not test a new package, a package that went, or a line with two new versions", () => {
    const { moves, untested } = movesOf(facts(["gone@1.0.0", "two@1.0.0", "two@3.0.0"]), facts(["new@1.0.0", "two@3.1.0", "two@3.2.0"]));
    assert.deepEqual(moves, []);
    assert.deepEqual(untested, [
      { name: "gone", left: ["1.0.0"], came: [], reason: "removed" },
      { name: "new", left: [], came: ["1.0.0"], reason: "added" },
      { name: "two", left: ["1.0.0"], came: [], reason: "removed" },
      { name: "two", left: ["3.0.0"], came: ["3.1.0", "3.2.0"], reason: "several" },
    ]);
  });

  it("pairs one version that went with one that came on another line: a major update", () => {
    assert.deepEqual(movesOf(facts(["a@7.2.0"]), facts(["a@8.0.1"])).moves, [{ name: "a", from: ["7.2.0"], to: "8.0.1", key: "a", direct: false }]);
  });

  it("makes one unit of the moves of one family to one version, and puts the units with a direct dependency first", () => {
    const base = facts(["@vitest/spy@5.1.0", "vitest@5.1.0", "@vitest/utils@5.1.0", "zz@1.0.0", "other@2.0.0"], ["zz"]);
    const head = facts(["@vitest/spy@5.1.2", "vitest@5.1.2", "@vitest/utils@5.1.2", "zz@1.0.1", "other@2.0.1"], ["zz"]);
    const { units } = planUpdates(base, head, 40);
    assert.deepEqual(
      units.map((unit) => unitText(unit.moves)),
      ["zz 1.0.0 → 1.0.1", "vitest → 5.1.2 (3 packages: @vitest/spy, @vitest/utils, vitest)", "other 2.0.0 → 2.0.1"],
    );
    assert.equal(planUpdates(base, head, 40, false).units.length, 5);
  });

  it("does not test the units after the limit, and names each of their packages", () => {
    const updates = planUpdates(facts(["a@1.0.0", "b@1.0.0", "c@1.0.0"]), facts(["a@1.0.1", "b@1.0.1", "c@1.0.1"]), 1);
    assert.deepEqual(updates.units.map((unit) => unitText(unit.moves)), ["a 1.0.0 → 1.0.1"]);
    assert.deepEqual(updates.untested.map((change) => `${change.name}:${change.reason}`), ["b:limit", "c:limit"]);
  });
});

describe("addOverride", () => {
  it("adds a block to a file with no overrides, and makes a file that does not exist", () => {
    assert.equal(addOverride("packages:\n  - packages/*\n", "a@^1.0.0", "1.0.3"), 'packages:\n  - packages/*\noverrides:\n  "a@^1.0.0": "1.0.3"\n');
    assert.equal(addOverride("", "a", "1.0.3"), 'overrides:\n  "a": "1.0.3"\n');
  });

  it("fills an empty map, adds to a block with its indent, and replaces an override with the same key", () => {
    assert.equal(addOverride("overrides: {}\nx: 1\n", "a", "2.0.0"), 'overrides:\n  "a": "2.0.0"\nx: 1\n');
    const block = "overrides:\n    # pinned\n    'b@^2.0.0': 2.0.1\n    c: 3.0.0\nlast: true\n";
    assert.equal(addOverride(block, "a", "1.0.0"), "overrides:\n    \"a\": \"1.0.0\"\n    # pinned\n    'b@^2.0.0': 2.0.1\n    c: 3.0.0\nlast: true\n");
    assert.equal(addOverride(block, "b@^2.0.0", "2.0.9"), 'overrides:\n    # pinned\n    "b@^2.0.0": "2.0.9"\n    c: 3.0.0\nlast: true\n');
    assert.equal(addOverride(block, "c", "3.1.0"), "overrides:\n    # pinned\n    'b@^2.0.0': 2.0.1\n    \"c\": \"3.1.0\"\nlast: true\n");
  });

  it("keeps Windows line ends, adds each move of a unit, and refuses overrides as a flow map", () => {
    assert.equal(addOverrides("a: 1\r\n", [{ key: "x", to: "1.0.0" }, { key: "y", to: "2.0.0" }]), 'a: 1\r\noverrides:\r\n  "y": "2.0.0"\r\n  "x": "1.0.0"\r\n');
    assert.throws(() => addOverride("overrides: {a: 1.0.0}\n", "b", "1.0.0"), /block map/);
  });
});

describe("appliedState", () => {
  const after = facts(["a@1.0.3", "b@2.0.0", "b@2.0.4"]);

  it("tells if the lockfile has only the new versions, also a version that went, or not a new version", () => {
    assert.equal(appliedState(after, [{ name: "a", from: ["1.0.0"], to: "1.0.3" }]), "applied");
    assert.equal(appliedState(after, [{ name: "a", from: ["1.0.0"], to: "1.0.3" }, { name: "b", from: ["2.0.0"], to: "2.0.4" }]), "partly");
    assert.equal(appliedState(after, [{ name: "a", from: ["1.0.0"], to: "1.0.3" }, { name: "c", from: ["1.0.0"], to: "1.0.1" }]), "absent");
  });
});

describe("verdictOf", () => {
  const updates = planUpdates(facts(["a@1.0.0", "b@1.0.0"]), facts(["a@1.0.1", "b@1.0.1"]), 40);
  const plan: Plan = { repository: "acme/lib", pr: 7, mergeBase: "m", head: "h", updates };
  const ok = (id: string): Result => ({ id, install: "success", applied: id.startsWith("u") ? "applied" : "skipped", check: "success" });
  const bad = (id: string): Result => ({ ...ok(id), check: "failure" });

  it("names the units that fail alone when the merge base passes and the head fails", () => {
    const verdict = verdictOf(plan, [ok("base"), bad("head"), ok("u1"), bad("u2")]);
    assert.equal(verdict.kind, "cause");
    assert.deepEqual(verdict.failing.map((entry) => entry.id), ["u2"]);
    assert.match(verdict.markdown, /fail the check alone, on the merge base: u2 \(b 1\.0\.0 → 1\.0\.1\)/);
  });

  it("counts a failed install of a unit as a failure alone, and not a unit whose update is absent", () => {
    const verdict = verdictOf(plan, [ok("base"), bad("head"), { ...ok("u1"), install: "failure", check: "skipped" }, { ...bad("u2"), applied: "absent" }]);
    assert.deepEqual(verdict.failing.map((entry) => entry.id), ["u1"]);
  });

  it("tells when no unit fails alone, when the merge base fails, when the head passes, and when a result is missing", () => {
    assert.equal(verdictOf(plan, [ok("base"), bad("head"), ok("u1"), ok("u2")]).kind, "together");
    assert.equal(verdictOf(plan, [bad("base"), bad("head"), ok("u1"), ok("u2")]).kind, "base");
    assert.equal(verdictOf(plan, [ok("base"), ok("head"), ok("u1"), ok("u2")]).kind, "head");
    const incomplete = verdictOf(plan, [ok("base"), bad("head"), bad("u1")]);
    assert.equal(incomplete.kind, "incomplete");
    assert.deepEqual(incomplete.missing, ["u2"]);
    assert.match(incomplete.markdown, /These updates fail alone: u1/);
  });

  it("gives the ids of the jobs in the order of the plan, with the controls first", () => {
    assert.deepEqual(entriesOf(plan).map((entry) => `${entry.id}:${entry.ref}`), ["base:m", "head:h", "u1:m", "u2:m"]);
  });
});

describe("the request", () => {
  const request = { repository: "mark1russell7/lib", pr: 7, command: "pnpm exec tsc -p tsconfig.build.json" };

  it("gives the defaults, and refuses each wrong field", () => {
    assert.deepEqual(requestOf(request), { ...request, maxUnits: 40, group: true, nodeVersion: "26" });
    assert.deepEqual(requestOf({ ...request, maxUnits: 0, group: false, nodeVersion: "24.1" }), { ...request, maxUnits: 0, group: false, nodeVersion: "24.1" });
    const wrong: Record<string, unknown>[] = [
      { repository: "someone-else/lib" },
      { repository: "mark1russell7/lib/x" },
      { repository: 7 },
      { pr: 0 },
      { pr: "7" },
      { pr: 1.5 },
      { command: " " },
      { command: "a\0b" },
      { maxUnits: -1 },
      { maxUnits: 255 },
      { group: "false" },
      { nodeVersion: "lts" },
    ];
    for (const change of wrong) assert.throws(() => requestOf({ ...request, ...change }), /update-bisect:/, JSON.stringify(change));
    assert.throws(() => requestOf(null), /update-bisect:/);
    assert.throws(() => requestOf([request]), /update-bisect:/);
  });

  it("writes the outputs of a step, with a command of more lines", () => {
    const text = requestOutputs(requestOf({ ...request, command: "pnpm build\npnpm test" }), "END");
    assert.equal(text, "repository=mark1russell7/lib\npr=7\nmax-units=40\ngroup=true\nnode-version=26\ncommand<<END\npnpm build\npnpm test\nEND\n");
    assert.throws(() => requestOutputs(requestOf({ ...request, command: "echo END" }), "END"), /delimiter/);
    assert.match(requestOutputs(requestOf(request)), /^command<<BISECT_[\da-f-]{36}$/m);
  });

  it("names a branch with its time, and finds the stale branches", () => {
    const now = new Date("2026-12-03T21:16:08.123Z");
    const branch = branchOf({ repository: "mark1russell7/a..b", pr: 89 }, now);
    assert.equal(branch, "bisect/mark1russell7-a.b-89-20261203T211608Z");
    assert.equal(timeOfBranch(branch)?.toISOString(), "2026-12-03T21:16:08.000Z");
    assert.equal(timeOfBranch("bisect/notes"), undefined);
    assert.equal(timeOfBranch("bisect/a-1-20261399T000000Z"), undefined);
    const old = "bisect/mark1russell7-lib-1-20261126T211607Z";
    const kept = "bisect/mark1russell7-lib-2-20261126T211609Z";
    assert.deepEqual(staleBranches([old, kept, "bisect/notes", branch], now), [old]);
  });

  it("reads the repository of a remote on GitHub", () => {
    assert.equal(repositoryOfUrl("https://github.com/mark1russell7/template.git"), "mark1russell7/template");
    assert.equal(repositoryOfUrl("git@github.com:mark1russell7/template"), "mark1russell7/template");
    assert.equal(repositoryOfUrl("/tmp/remote.git"), undefined);
  });
});

describe("the command", () => {
  const start = (...args: string[]) => spawnSync(process.execPath, [script, ...args], { encoding: "utf8" });

  it("reads a request file into the outputs of a step", () => {
    const dir = mkdtempSync(join(tmpdir(), "update-bisect-"));
    try {
      const file = join(dir, REQUEST_FILE);
      const output = join(dir, "output");
      writeFileSync(file, JSON.stringify({ repository: "mark1russell7/lib", pr: 7, command: "pnpm test" }));
      assert.equal(start("request", "--file", file, "--output", output).status, 0);
      assert.match(readFileSync(output, "utf8"), /^repository=mark1russell7\/lib\npr=7\nmax-units=40\ngroup=true\nnode-version=26\ncommand<<(\S+)\npnpm test\n\1\n$/);
      writeFileSync(file, "{ not json");
      assert.equal(start("request", "--file", file).status, 2);
      writeFileSync(file, JSON.stringify({ repository: "someone-else/lib", pr: 7, command: "pnpm test" }));
      assert.equal(start("request", "--file", file).status, 2);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("pushes the branch of a request on main of the remote, and deletes the stale branches", () => {
    const dir = mkdtempSync(join(tmpdir(), "update-bisect-"));
    try {
      const empty = join(dir, "gitconfig");
      writeFileSync(empty, "");
      const env = { ...process.env, GIT_CONFIG_GLOBAL: empty, GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };
      const remote = join(dir, "remote.git");
      const work = join(dir, "work");
      const git = (cwd: string, ...args: string[]): string => {
        const run = spawnSync("git", args, { cwd, env, encoding: "utf8" });
        assert.equal(run.status, 0, run.stderr);
        return run.stdout.trim();
      };
      git(dir, "init", "--quiet", "--bare", "--initial-branch=main", remote);
      git(dir, "init", "--quiet", "--initial-branch=main", work);
      writeFileSync(join(work, "README.md"), "main\n");
      git(work, "add", "README.md");
      git(work, "commit", "--quiet", "-m", "main");
      git(work, "remote", "add", "origin", remote);
      const stale = "bisect/mark1russell7-lib-1-20200101T000000Z";
      git(work, "push", "--quiet", "origin", "main", `main:refs/heads/${stale}`, "main:refs/heads/bisect/notes");
      writeFileSync(join(work, "README.md"), "changed in the working tree\n");

      const run = spawnSync(process.execPath, [script, "start", "--repository", "mark1russell7/lib", "--pr", "7", "--command", "pnpm test", "--group", "false"], { cwd: work, env, encoding: "utf8" });
      assert.equal(run.status, 0, run.stderr);
      const branch = /starts on the branch (\S+)\.$/m.exec(run.stdout)?.[1] ?? "";
      assert.match(branch, /^bisect\/mark1russell7-lib-7-\d{8}T\d{6}Z$/);
      assert.match(run.stdout, /deleted 1 branches older than 7 days: bisect\/mark1russell7-lib-1-20200101T000000Z/);
      const heads = git(work, "ls-remote", "--heads", "origin").split("\n").map((line) => line.split("\t")[1]);
      assert.deepEqual(heads.sort(), [`refs/heads/${branch}`, "refs/heads/bisect/notes", "refs/heads/main"].sort());
      git(work, "fetch", "--quiet", "origin", branch);
      assert.deepEqual(JSON.parse(git(work, "show", `FETCH_HEAD:${REQUEST_FILE}`)), { repository: "mark1russell7/lib", pr: 7, command: "pnpm test", maxUnits: 40, group: false, nodeVersion: "26" });
      assert.equal(git(work, "rev-parse", "FETCH_HEAD^"), git(work, "rev-parse", "main"));
      assert.equal(git(work, "show", "FETCH_HEAD:README.md"), "main");
      assert.equal(git(work, "status", "--porcelain"), "M README.md");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("plans, applies, checks and reports one bisect from files", () => {
    const dir = mkdtempSync(join(tmpdir(), "update-bisect-"));
    try {
      const base = join(dir, "base.yaml");
      const head = join(dir, "head.yaml");
      writeFileSync(base, lock(["a@1.0.0", "b@1.0.0"], ["a"]));
      writeFileSync(head, lock(["a@1.0.1", "b@1.0.1"], ["a"]));
      const planFile = join(dir, "plan.json");
      const common = ["--base", base, "--head", head, "--pr", "7", "--merge-base", "m", "--head-sha", "h", "--out", planFile];
      const planned = start("plan", "--repository", "mark1russell7/lib", ...common);
      assert.equal(planned.status, 0, planned.stderr);
      const matrix = JSON.parse(planned.stdout) as { include: { id: string; moves: unknown[] }[] };
      assert.deepEqual(matrix.include.map((entry) => entry.id), ["base", "head", "u1", "u2"]);
      assert.equal(start("plan", "--repository", "someone-else/lib", ...common).status, 2);

      const unit = JSON.stringify(matrix.include[2]);
      const workspace = join(dir, "pnpm-workspace.yaml");
      assert.equal(start("apply", "--workspace", workspace, "--entry", unit).status, 0);
      assert.equal(readFileSync(workspace, "utf8"), 'overrides:\n  "a": "1.0.1"\n');
      const applied = start("applied", "--lock", head, "--entry", unit);
      assert.deepEqual([applied.status, applied.stdout], [0, "applied\n"]);
      assert.equal(start("applied", "--lock", base, "--entry", unit).status, 1);

      const results = join(dir, "results");
      mkdirSync(results);
      const outcomes: Record<string, [string, string, string]> = { base: ["success", "", "success"], head: ["success", "", "failure"], u1: ["success", "applied", "failure"] };
      for (const entry of matrix.include.slice(0, 3)) {
        const [install, state, check] = outcomes[entry.id] ?? ["", "", ""];
        assert.equal(start("result", "--entry", JSON.stringify(entry), "--install", install, "--applied", state, "--check", check, "--out", join(results, `${entry.id}.json`)).status, 0);
      }
      const missing = start("report", "--plan", planFile, "--results", results);
      assert.equal(missing.status, 1);
      assert.match(missing.stdout, /These jobs have no result: u2/);
      start("result", "--entry", JSON.stringify(matrix.include[3]), "--install", "success", "--applied", "applied", "--check", "success", "--out", join(results, "u2.json"));
      const out = join(dir, "report.json");
      const done = start("report", "--plan", planFile, "--results", results, "--out", out);
      assert.equal(done.status, 0, done.stderr);
      assert.deepEqual(JSON.parse(readFileSync(out, "utf8")), { kind: "cause", failing: ["u1"], missing: [] });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("exits with code 2 for a wrong command", () => {
    assert.equal(start().status, 2);
    assert.equal(start("plan").status, 2);
    assert.equal(start("apply", "--workspace", "x", "--entry", "{}").status, 2);
  });
});
