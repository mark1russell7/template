// Tests the action repeat-tests: the test files of a change, the command of each file, and the result of the runs. The
// tests of the runs make a repository in a temporary folder and start the script of the action on it, with the real Vitest.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, describe, it } from "node:test";
import { changedTests, planRuns, reachOf, shellCommands, type Scripts } from "./repeat-tests/commands.ts";
import { optionsOf, summaryOf } from "./repeat-tests/main.ts";

const script = resolve(import.meta.dirname, "repeat-tests", "main.ts");
const vitest = resolve(import.meta.dirname, "..", "..", "packages", "conventions", "node_modules", "vitest");

describe("repeat-tests: the test files of a change", () => {
  it("gives the added and the changed test files, and the new path of a file that moved with a change", () => {
    const diff = ["A", "b/new.test.ts", "M", "a/old.spec.tsx", "R090", "x.test.ts", "y.test.ts", "R100", "p.test.ts", "q.test.ts", "D", "gone.test.ts", "M", "src/code.ts", "M", "test.ts", ""].join("\0");
    assert.deepEqual(changedTests(diff), ["a/old.spec.tsx", "b/new.test.ts", "y.test.ts"]);
    assert.deepEqual(changedTests(""), []);
  });
});

describe("repeat-tests: the command of a test file", () => {
  it("reads the commands of a script with their quotes", () => {
    assert.deepEqual(shellCommands(`A=1 node --test "a b/*.test.ts" 'c d' && pnpm run x; tsc -p . || true`), [
      ["A=1", "node", "--test", "a b/*.test.ts", "c d"],
      ["pnpm", "run", "x"],
      ["tsc", "-p", "."],
      ["true"],
    ]);
  });

  it("follows the scripts that a script starts, and keeps the flags and the variables of the runner", () => {
    const reach = reachOf(
      {
        test: 'pnpm -r run test && pnpm run test:unit && npm run test:node && pnpm --filter "./packages/*" --if-present run check',
        "test:unit": "cross-env TZ=UTC vitest run --config unit.config.ts --coverage",
        "test:node": 'node --import tsx --test --test-timeout=15000 "scripts/**/*.test.ts"',
        "test:e2e": "vitest run --config e2e.config.ts",
      },
      ["test"],
    );
    assert.deepEqual(reach, {
      commands: [
        { runner: "vitest", env: ["TZ=UTC"], argv: ["vitest", "run", "--config", "unit.config.ts"], globs: [] },
        { runner: "node", env: [], argv: ["node", "--import", "tsx", "--test", "--test-timeout=15000"], globs: ["scripts/**/*.test.ts"] },
      ],
      recursive: ["test", "check"],
    });
  });

  it("ends for two scripts that start each other", () => {
    assert.deepEqual(reachOf({ a: "pnpm run b", b: "pnpm run a" }, ["a"]), { commands: [], recursive: [] });
  });

  const plan = (files: readonly string[], packages: Readonly<Record<string, Scripts>>, names: readonly string[], recursive: readonly string[] = []): unknown => {
    const { groups, rest } = planRuns(files, (dir) => packages[dir], names, recursive);
    return { groups: groups.map(({ dir, command, files: local }) => [dir, command.argv.join(" "), ...local]), rest };
  };

  it("runs a file of a package from the root when the CI starts only the Vitest of the root", () => {
    const packages = { ".": { build: 'tsc -b && pnpm --filter "./packages/*" run build', test: "vitest run" }, "packages/a": { build: "tsc", test: "vitest run" } };
    assert.deepEqual(plan(["packages/a/src/x.test.ts", "test/y.test.ts"], packages, ["build", "test"]), {
      groups: [[".", "vitest run", "packages/a/src/x.test.ts", "test/y.test.ts"]],
      rest: [],
    });
  });

  it("runs a file in its package when the CI starts the tests of each package", () => {
    const packages = { ".": { test: "pnpm -r run test && pnpm run test:ci", "test:ci": 'node --test "scripts/*.test.ts"' }, "packages/a": { test: "vitest run" } };
    const files = ["packages/a/src/x.test.ts", "scripts/y.test.ts", "scripts/deep/z.test.ts"];
    assert.deepEqual(plan(files, packages, ["test"]), {
      groups: [
        ["packages/a", "vitest run", "src/x.test.ts"],
        [".", "node --test", "scripts/y.test.ts"],
      ],
      rest: ["scripts/deep/z.test.ts"],
    });
    // The root has no script test, so the CI runs it in each package
    assert.deepEqual(plan(["packages/a/src/x.test.ts"], { "packages/a": { test: "vitest run" } }, ["test"], ["test"]), {
      groups: [["packages/a", "vitest run", "src/x.test.ts"]],
      rest: [],
    });
  });

  it("gives no command to a file of a script that the CI does not start", () => {
    assert.deepEqual(plan(["e2e/x.spec.ts"], { ".": { test: 'node --test "src/*.test.ts"', "test:e2e": "playwright test" } }, ["test"]), { groups: [], rest: ["e2e/x.spec.ts"] });
  });

  it("finds the command of the tests of this repository", () => {
    const root = resolve(import.meta.dirname, "..", "..");
    const scriptsOf = (dir: string): Scripts | undefined => {
      const file = join(root, dir, "package.json");
      return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as { scripts?: Scripts }).scripts : undefined;
    };
    const { groups, rest } = planRuns([".github/actions/repeat-tests.test.ts", "packages/conventions/src/select.test.ts"], scriptsOf, ["typecheck", "test", "build"], ["build"]);
    assert.deepEqual(rest, []);
    assert.deepEqual(
      groups.map(({ dir, command, files }) => [dir, command.runner, ...files]),
      [
        [".", "node", ".github/actions/repeat-tests.test.ts"],
        ["packages/conventions", "vitest", "src/select.test.ts"],
      ],
    );
  });
});

describe("repeat-tests: the settings and the summary", () => {
  it("takes 5 runs, 5 minutes and the first parent by default, and refuses a value that is not a number", () => {
    assert.deepEqual(optionsOf({ SCRIPTS: "build test" }), { count: 5, minutes: 5, deadline: "", base: "HEAD^1", scripts: ["build", "test"], recursive: [] });
    assert.equal(optionsOf({ COUNT: "0" }).count, 0);
    assert.throws(() => optionsOf({ COUNT: "1.5" }), /not a whole number/u);
    assert.throws(() => optionsOf({ MINUTES: "0" }), /above 0/u);
  });

  it("gives one row for each file, with the failed tests", () => {
    const table = summaryOf(
      [
        { file: "a.test.ts", runs: 5, failures: 0, failed: new Map() },
        { file: "b.test.ts", runs: 5, failures: 2, failed: new Map([["reads a | b", 2]]) },
        { file: "c.test.ts", runs: 0, failures: 0, failed: new Map() },
      ],
      5,
      "v24.0.0",
    );
    assert.match(table, /\(Node\.js v24\.0\.0\)/u);
    assert.match(table, /\| a\.test\.ts \| 5 of 5 \| passed \|/u);
    assert.match(table, /\| b\.test\.ts \| 5 of 5 \| failed 2 of 5: reads a \\\| b \(2\) \|/u);
    assert.match(table, /\| c\.test\.ts \| 0 of 5 \| no run \|/u);
  });
});

/** A test body that counts its runs in a file and passes or fails by the number of the run. */
const counted = (dir: string, name: string, body: string): string =>
  `import { existsSync, readFileSync, writeFileSync } from "node:fs";\nconst file = ${JSON.stringify(join(dir, `${name}.count`))};\nconst run = (existsSync(file) ? Number(readFileSync(file, "utf8")) : 0) + 1;\nwriteFileSync(file, String(run));\n${body}\n`;

describe("repeat-tests: the runs", () => {
  const made: string[] = [];
  afterEach(() => {
    for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  interface Made {
    readonly repo: string;
    readonly counts: string;
  }

  /** A repository whose HEAD is the merge commit of a pull request that adds the files. */
  function pullRequest(packageScripts: Scripts, files: (counts: string) => Readonly<Record<string, string>>): Made {
    const base = mkdtempSync(join(tmpdir(), "repeat-tests-"));
    made.push(base);
    const repo = join(base, "repo");
    const counts = join(base, "counts");
    mkdirSync(join(repo, "node_modules", ".bin"), { recursive: true });
    mkdirSync(counts);
    symlinkSync(vitest, join(repo, "node_modules", "vitest"), "junction");
    writeFileSync(join(repo, "node_modules", ".bin", "vitest"), '#!/bin/sh\nexec node "$(dirname "$0")/../vitest/vitest.mjs" "$@"\n', { mode: 0o755 });
    const git = (...args: readonly string[]): void => {
      const result = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", ...args], { cwd: repo, encoding: "utf8" });
      assert.equal(result.status, 0, result.stderr);
    };
    const write = (name: string, text: string): void => {
      mkdirSync(dirname(join(repo, name)), { recursive: true });
      writeFileSync(join(repo, name), text);
    };
    write(".gitignore", "node_modules\n");
    write("package.json", JSON.stringify({ name: "fixture", private: true, type: "module", scripts: packageScripts }));
    write("test/old.test.ts", 'throw new Error("The action starts only the files of the change.");\n');
    git("init", "-q", "-b", "main");
    git("add", "-A");
    git("commit", "-q", "-m", "base");
    git("switch", "-q", "-c", "change");
    for (const [name, text] of Object.entries(files(counts))) write(name, text);
    git("add", "-A");
    git("commit", "-q", "-m", "change");
    git("switch", "-q", "main");
    git("merge", "-q", "--no-ff", "-m", "merge", "change");
    return { repo, counts };
  }

  function start({ repo, counts }: Made, env: Readonly<Record<string, string>> = {}): { status: number | null; out: string; summary: string; runs: (name: string) => number } {
    const summary = join(counts, "summary.md");
    writeFileSync(summary, "");
    // The variable of node --test would make the inner node --test report to this one
    const { NODE_TEST_CONTEXT: _, ...rest } = process.env;
    const result = spawnSync(process.execPath, [script], { cwd: repo, encoding: "utf8", env: { ...rest, SCRIPTS: "build test", GITHUB_STEP_SUMMARY: summary, ...env }, timeout: 90_000 });
    return {
      status: result.status,
      out: `${result.stdout}${result.stderr}`,
      summary: readFileSync(summary, "utf8"),
      runs: (name) => (existsSync(join(counts, `${name}.count`)) ? Number(readFileSync(join(counts, `${name}.count`), "utf8")) : 0),
    };
  }

  const vitestBody = (dir: string, name: string, check: string): string => `import { expect, it } from "vitest";\n${counted(dir, name, `it("reads a sample", () => { ${check} });`)}`;

  it("fails for a Vitest file that passes its first runs and fails a later one, and names the test", () => {
    const repo = pullRequest({ test: "vitest run" }, (dir) => ({
      "test/flaky.test.ts": vitestBody(dir, "flaky", "expect(run).not.toBe(4);"),
      "test/stable.test.ts": vitestBody(dir, "stable", "expect(run).toBeGreaterThan(0);"),
    }));
    const result = start(repo);
    assert.equal(result.status, 1, result.out);
    assert.match(result.out, /::error file=test\/flaky\.test\.ts,title=Repeat runs::test\/flaky\.test\.ts failed 1 of 5 runs on Node\.js v[\d.]+: reads a sample\./u);
    assert.match(result.summary, /\| test\/flaky\.test\.ts \| 5 of 5 \| failed 1 of 5: reads a sample \(1\) \|/u);
    assert.match(result.summary, /\| test\/stable\.test\.ts \| 5 of 5 \| passed \|/u);
    assert.equal(result.runs("flaky"), 5);
  });

  it("passes for a stable file after 5 runs, and gives a notice for a file that the config of Vitest leaves out", () => {
    const repo = pullRequest({ test: "vitest run --exclude test/left-out.test.ts" }, (dir) => ({
      "test/stable.test.ts": vitestBody(dir, "stable", "expect(run).toBeGreaterThan(0);"),
      "test/left-out.test.ts": vitestBody(dir, "left-out", "expect(run).toBe(0);"),
    }));
    const result = start(repo);
    assert.equal(result.status, 0, result.out);
    assert.equal(result.runs("stable"), 5);
    assert.equal(result.runs("left-out"), 0);
    assert.match(result.out, /::notice file=test\/left-out\.test\.ts,title=Repeat runs::No script of the CI runs/u);
  });

  it("fails for a Vitest file that cannot load in one of its runs", () => {
    const repo = pullRequest({ test: "vitest run" }, (dir) => ({ "test/load.test.ts": vitestBody(dir, "load", "").replace("it(", 'if (run === 2) throw new Error("no load");\nit(') }));
    const result = start(repo, { COUNT: "2" });
    assert.equal(result.status, 1, result.out);
    assert.match(result.out, /test\/load\.test\.ts failed 1 of 2 runs on Node\.js v[\d.]+: \(the file\)\./u);
  });

  it("starts each file of node --test alone, and the tests do not see the settings of the step", () => {
    const repo = pullRequest({ test: 'node --test "test/*.test.ts"' }, (dir) => ({
      "test/flaky.test.ts": `import { it } from "node:test";\n${counted(dir, "flaky", 'it("x", () => { if (run === 3) throw new Error("third"); });')}`,
      "test/stable.test.ts": `import { it } from "node:test";\n${counted(dir, "stable", 'it("x", () => { if (process.env.SCRIPTS !== undefined) throw new Error("settings"); });')}`,
    }));
    const result = start(repo, { COUNT: "3" });
    assert.equal(result.status, 1, result.out);
    assert.match(result.summary, /\| test\/flaky\.test\.ts \| 3 of 3 \| failed 1 of 3: \(the file\) \(1\) \|/u);
    assert.match(result.summary, /\| test\/stable\.test\.ts \| 3 of 3 \| passed \|/u);
  });

  const slow = (body: string): ((dir: string) => Record<string, string>) => (dir) => ({ "test/slow.test.ts": `import { it } from "node:test";\n${counted(dir, "slow", body)}` });

  it("fails when a later run hangs", () => {
    const repo = pullRequest({ test: 'node --test "test/*.test.ts"' }, slow('it("x", () => new Promise((end) => { setTimeout(end, run === 2 ? 60_000 : 0); }));'));
    const result = start(repo, { MINUTES: "0.15" });
    assert.equal(result.status, 1, result.out);
    assert.match(result.out, /::error title=Repeat runs::Round 2 did not end in two times the time of the slowest round/u);
  });

  it("gives a warning, not a failure, when the first round reaches the limit", () => {
    const repo = pullRequest({ test: 'node --test "test/*.test.ts"' }, slow('it("x", () => new Promise((end) => { setTimeout(end, 60_000); }));'));
    const result = start(repo, { MINUTES: "0.03" });
    assert.equal(result.status, 0, result.out);
    assert.match(result.out, /::warning title=Repeat runs::The step ended 0 of 5 rounds before its time limit\./u);
  });

  it("starts nothing with the count 0 or for a change with no test file, and fails when git cannot read the base", () => {
    const repo = pullRequest({ test: "vitest run" }, () => ({ "src/code.ts": "export {};\n" }));
    assert.match(start(repo, { COUNT: "0" }).out, /The step starts no test\./u);
    const none = start(repo);
    assert.equal(none.status, 0);
    assert.match(none.out, /adds or changes no test file/u);
    const unread = start(repo, { BASE: "0123456789012345678901234567890123456789" });
    assert.equal(unread.status, 1);
    assert.match(unread.out, /git diff .* failed/u);
  });
});
