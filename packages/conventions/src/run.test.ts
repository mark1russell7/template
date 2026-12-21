// The configuration, the output and the bin on fixture repositories.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { builtOutputGlobs } from "./built-output.ts";
import { parseConfig, RULES, runChecks, runCli, summaryMarkdown, type CliIo } from "./index.ts";

const temp = mkdtempSync(join(tmpdir(), "conventions-run-"));
afterAll(() => rmSync(temp, { recursive: true, force: true }));
let fixtures = 0;

function fixture(files: Record<string, unknown>): string {
  const root = join(temp, String(fixtures++));
  mkdirSync(root, { recursive: true });
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), typeof text === "string" ? text : `${JSON.stringify(text, null, 2)}\n`);
  }
  return root;
}

/** A workspace with one package that breaks the rule tsconfig-test. */
const broken = (conventions?: unknown): string =>
  fixture({
    "package.json": { name: "root", private: true, scripts: { "lint:ste": "ste-lint", typecheck: "pnpm -r typecheck" }, ...(conventions === undefined ? {} : { conventions }) },
    "pnpm-workspace.yaml": "packages:\n  - packages/*\n",
    "packages/a/package.json": { name: "a", private: true, main: "./src/index.ts" },
    "packages/a/tsconfig.json": { extends: "@mark1russell7/cue/ts/config/node.json" },
  });

/** This function starts runCli in `cwd`, and gives the exit code and the output. */
function cli(cwd: string, args: string[], env: Record<string, string> = {}): { code: number; stdout: string; stderr: string } {
  let stdout = "";
  let stderr = "";
  const io: CliIo = { cwd, env, stdout: (text) => (stdout += text), stderr: (text) => (stderr += text) };
  const code = runCli(args, io);
  return { code, stdout, stderr };
}

describe("the rules", () => {
  it("have unique ids, a reason, a fix and audit sources", () => {
    const ids = RULES.map((rule) => rule.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const rule of RULES) {
      expect(rule.id).toMatch(/^[a-z]+(-[a-z]+)*$/);
      expect(rule.reason.length).toBeGreaterThan(20);
      expect(rule.fix.length).toBeGreaterThan(10);
      // Each rule comes from a convention that 3 or more repositories tell
      expect(new Set(rule.sources.map((source) => source.repo)).size, rule.id).toBeGreaterThanOrEqual(rule.id === "no-build-output" || rule.sources.some((source) => source.repo === "private" && source.doc.startsWith("a decision of ")) ? 1 : 3);
    }
  });
});

describe("the configuration", () => {
  it("gives the defaults when the field does not exist", () => {
    const config = parseConfig(undefined, RULES);
    expect(config.rules["source-main"]).toEqual({ ignore: [], options: { main: "src/index.ts", publishConfig: true } });
  });

  it("refuses an exception without a reason, an unknown rule, an unknown option and a wrong type", () => {
    expect(() => parseConfig({ rules: { "no-build-output": { off: "" } } }, RULES)).toThrow(/off must be the reason/);
    expect(() => parseConfig({ rules: { "no-build-output": false } }, RULES)).toThrow(/must be an object/);
    expect(() => parseConfig({ rules: { nope: { off: "x" } } }, RULES)).toThrow(/unknown rule: nope/);
    expect(() => parseConfig({ rules: { "cue-preset": { ignore: ["packages/web/**"] } } }, RULES)).toThrow(/needs a reason/);
    expect(() => parseConfig({ rules: { "cue-preset": { prefx: "x" } } }, RULES)).toThrow(/unknown field: prefx/);
    expect(() => parseConfig({ rules: { "required-scripts": { scripts: ["typecheck"] } } }, RULES)).toThrow(/changes the option scripts, and needs a reason/);
    expect(() => parseConfig({ rules: { "release-files": { paths: [], trailer: "X" } } }, RULES)).toThrow(/changes the options paths, trailer, and needs a reason/);
    expect(() => parseConfig({ rules: { "no-build-output": { folders: "dist" } } }, RULES)).toThrow(/must be an array of strings/);
    expect(() => parseConfig({ other: 1 }, RULES)).toThrow(/unknown fields: other/);
    expect(() => parseConfig([], RULES)).toThrow(/must be an object/);
  });

  it("accepts a changed option with a reason, or on a rule that is off", () => {
    const config = parseConfig({ rules: { "required-scripts": { scripts: ["typecheck", "test"], reason: "the tests are a gate" }, "no-build-output": { off: "git installs", folders: ["dist"] } } }, RULES);
    expect(config.rules["required-scripts"]).toEqual({ ignore: [], reason: "the tests are a gate", options: { scripts: ["typecheck", "test"], steScripts: ["lint:ste"] } });
    expect(config.rules["no-build-output"]?.off).toBe("git installs");
  });

  it("drops the breaks in the files of ignore, and counts them", () => {
    const root = broken({ rules: { "tsconfig-test": { ignore: ["packages/a/**"], reason: "a has no tests" } } });
    const result = runChecks({ root, only: ["tsconfig-test"] });
    expect(result.rules[0]).toMatchObject({ status: "pass", ignored: 1, note: "a has no tests" });
    expect(result.failed).toBe(false);
  });

  it("fails on an entry of ignore that matches no break, and keeps the entries that match", () => {
    const root = broken({ rules: { "tsconfig-test": { ignore: ["packages/a/**", "packages/gone/**"], reason: "a has no tests" } } });
    const rule = runChecks({ root, only: ["tsconfig-test"] }).rules[0];
    expect(rule).toMatchObject({ status: "break", ignored: 1 });
    expect(rule?.breaks).toEqual([
      { file: "package.json", message: "The entry `packages/gone/**` of `ignore` matches no break of this rule. Remove it from the field `conventions`." },
    ]);
  });

  it("does not ignore a file that the change adds, and ignores the files that exist and a renamed file", () => {
    const conventions = { rules: { "typed-scripts": { ignore: ["scripts/*.mjs"], reason: "old scripts" } } };
    const root = fixture({ "package.json": { name: "root", private: true, conventions }, "scripts/old.mjs": "export {};\n", "scripts/moved.mjs": "export const moved = \"a script that moves\";\n" });
    const git = (...args: string[]): string =>
      spawnSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: root, encoding: "utf8" }).stdout.trim();
    git("init", "-q");
    git("add", ".");
    git("commit", "-q", "-m", "base");
    const base = git("rev-parse", "HEAD");
    // Each file has its own text, so git does not pair two files of the same text as a rename
    writeFileSync(join(root, "scripts/new.mjs"), "export const added = 1;\n");
    git("mv", "scripts/moved.mjs", "scripts/renamed.mjs");
    git("add", ".");
    git("commit", "-q", "-m", "change");
    const rule = runChecks({ root, only: ["typed-scripts"], base }).rules[0];
    expect(rule?.breaks.map((item) => item.file)).toEqual(["scripts/new.mjs"]);
    expect(rule?.breaks[0]?.message).toMatch(/The change adds this file, so `ignore` does not cover it\.$/);
    expect(rule).toMatchObject({ status: "break", ignored: 2 });
    // With no change, `ignore` covers each file of its globs
    expect(runChecks({ root, only: ["typed-scripts"] }).rules[0]).toMatchObject({ status: "pass", ignored: 3 });
  });

  it("ignores build output in `generated`, also a file that the change adds", () => {
    const conventions = { rules: { "typed-scripts": { generated: ["dist/**"], reason: "tsc -b writes dist/ from src/" } } };
    const root = fixture({ "package.json": { name: "root", private: true, conventions }, "dist/old.js": "export {};\n" });
    const git = (...args: string[]): string =>
      spawnSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: root, encoding: "utf8" }).stdout.trim();
    git("init", "-q");
    git("add", ".");
    git("commit", "-q", "-m", "base");
    const base = git("rev-parse", "HEAD");
    writeFileSync(join(root, "dist/new.js"), "export const added = 1;\n");
    writeFileSync(join(root, "new.mjs"), "export const script = 1;\n");
    git("add", ".");
    git("commit", "-q", "-m", "change");
    const rule = runChecks({ root, only: ["typed-scripts"], base }).rules[0];
    expect(rule?.breaks.map((item) => item.file)).toEqual(["new.mjs"]);
    expect(rule).toMatchObject({ status: "break", ignored: 2 });
  });

  describe("build output that a tsconfig declares", () => {
    /** A repository with a committed `dist/`, and a change that adds `dist/x.js` and `new.mjs`. */
    function withChange(files: Record<string, unknown>): ReturnType<typeof runChecks>["rules"][number] | undefined {
      const root = fixture({ "dist/old.js": "export {};\n", ...files });
      const git = (...args: string[]): string =>
        spawnSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: root, encoding: "utf8" }).stdout.trim();
      git("init", "-q");
      git("add", ".");
      git("commit", "-q", "-m", "base");
      const base = git("rev-parse", "HEAD");
      writeFileSync(join(root, "dist/x.js"), "export const built = 1;\n");
      writeFileSync(join(root, "new.mjs"), "export const script = 1;\n");
      git("add", ".");
      git("commit", "-q", "-m", "change");
      return runChecks({ root, only: ["typed-scripts"], base }).rules[0];
    }
    const ignoreDist = { rules: { "typed-scripts": { ignore: ["dist/**"], reason: "dist is in git" } } };

    it("does not report a new file of the outDir, with `ignore` or with no line", () => {
      const tsconfig = { compilerOptions: { outDir: "dist" } };
      const ignored = withChange({ "package.json": { name: "root", private: true, conventions: ignoreDist }, "tsconfig.json": tsconfig });
      expect(ignored?.breaks.map((item) => item.file)).toEqual(["new.mjs"]);
      const bare = withChange({ "package.json": { name: "root", private: true }, "tsconfig.json": tsconfig });
      expect(bare?.breaks.map((item) => item.file)).toEqual(["new.mjs"]);
    });

    it("finds the outDir of a package, of a build config and of a config that it extends", () => {
      const root = fixture({
        "package.json": { name: "root", private: true },
        "base.json": { compilerOptions: { outDir: "./out" } },
        "packages/a/tsconfig.build.json": { extends: "../../base.json" },
        "packages/b/tsconfig.json": { compilerOptions: { outDir: "${configDir}/lib" } },
        "packages/c/tsconfig.json": { compilerOptions: { outDir: "dist", noEmit: true } },
        "packages/d/tsconfig.json": { compilerOptions: { outDir: "../../.." } },
      });
      spawnSync("git", ["init", "-q"], { cwd: root });
      spawnSync("git", ["add", "."], { cwd: root });
      const globs = builtOutputGlobs({ root, gitFiles: () => ["base.json", "packages/a/tsconfig.build.json", "packages/b/tsconfig.json", "packages/c/tsconfig.json", "packages/d/tsconfig.json"] });
      expect(globs).toEqual(["out/**", "packages/b/lib/**"]);
    });

    it("names `generated` when the repository declares no build to the folder", () => {
      const rule = withChange({ "package.json": { name: "root", private: true, conventions: ignoreDist } });
      expect(rule?.breaks.map((item) => item.file)).toEqual(["dist/x.js", "new.mjs"]);
      expect(rule?.breaks[0]?.message).toMatch(/put its glob in `generated`, not in `ignore`\.$/);
      expect(rule?.breaks[1]?.message).not.toMatch(/generated/);
    });
  });

  it("reports an entry of `generated` that matches no break, and `generated` without a reason", () => {
    const root = broken({ rules: { "tsconfig-test": { generated: ["packages/a/**", "build/**"], reason: "a build" } } });
    const rule = runChecks({ root, only: ["tsconfig-test"] }).rules[0];
    expect(rule).toMatchObject({ status: "break", ignored: 1 });
    expect(rule?.breaks).toEqual([
      { file: "package.json", message: "The entry `build/**` of `generated` matches no break of this rule. Remove it from the field `conventions`." },
    ]);
    expect(() => parseConfig({ rules: { "typed-scripts": { generated: ["dist/**"] } } }, RULES)).toThrow(/generated needs a reason/);
  });
});

describe("the bin", () => {
  it("fails with the file, the rule and the fix of each break", () => {
    const { code, stdout } = cli(broken(), ["check"]);
    expect(code).toBe(1);
    expect(stdout).toMatch(/BREAK {2}tsconfig-test: 1 break\(s\)/);
    expect(stdout).toContain("packages/a/tsconfig.test.json  The package has a tsconfig.json and no tsconfig.test.json.");
    expect(stdout).toMatch(/fix: Add `tsconfig.test.json`/);
    expect(stdout).toMatch(/pass {3}required-scripts/);
  });

  it("passes when the only break is in a rule that is off", () => {
    const { code, stdout } = cli(broken({ rules: { "tsconfig-test": { off: "a migration in progress" } } }), ["check"]);
    expect(code).toBe(0);
    expect(stdout).toMatch(/off +tsconfig-test \(a migration in progress\)/);
  });

  it("writes annotations and the summary in GitHub Actions", () => {
    const root = broken();
    const summary = join(root, "summary.md");
    const { stdout } = cli(root, ["check"], { GITHUB_ACTIONS: "true", GITHUB_STEP_SUMMARY: summary });
    expect(stdout).toMatch(/^::error file=packages\/a\/tsconfig.test.json,title=conventions tsconfig-test::The package/m);
    const text = readFileSync(summary, "utf8");
    expect(text).toContain("### Conventions");
    expect(text).toContain("| `tsconfig-test` | 1 break(s) |  |");
    expect(text).toContain("- `packages/a/tsconfig.test.json`: The package has a tsconfig.json and no tsconfig.test.json.");
  });

  it("writes JSON, and starts only the rules of --rule", () => {
    const { code, stdout } = cli(broken(), ["check", "--json", "--rule", "required-scripts"]);
    expect(code).toBe(0);
    const result = JSON.parse(stdout) as { rules: { id: string; status: string }[] };
    expect(result.rules).toEqual([expect.objectContaining({ id: "required-scripts", status: "pass" })]);
  });

  it("lists each rule with its state, options and audit sources", () => {
    const { code, stdout } = cli(broken({ rules: { "no-build-output": { off: "a reason" } } }), ["--list"]);
    expect(code).toBe(0);
    for (const rule of RULES) expect(stdout).toContain(`${rule.id} (`);
    expect(stdout).toContain("no-build-output (off: a reason)");
    expect(stdout).toContain('option folders = ["dist","build"]');
    expect(stdout).toContain("from: coeval pinned-deps (CLAUDE.md:41)");
  });

  it("gives exit code 2 for wrong arguments and 1 for a wrong configuration", () => {
    expect(cli(broken(), []).code).toBe(2);
    expect(cli(broken(), ["check", "--root"]).code).toBe(2);
    expect(cli(broken(), ["check", "--nope"]).code).toBe(2);
    expect(cli(broken(), ["check", "--rule", "nope"])).toMatchObject({ code: 1, stderr: expect.stringMatching(/Unknown rule: nope/) as unknown });
    expect(cli(broken({ rules: { x: {} } }), ["check"]).code).toBe(1);
    expect(cli(broken(), ["--help"])).toMatchObject({ code: 0, stdout: expect.stringMatching(/^Usage: conventions check/) as unknown });
  });

  it("gives a summary table with each rule", () => {
    const text = summaryMarkdown(runChecks({ root: broken(), only: ["required-scripts", "source-main"] }));
    expect(text).toContain("| `source-main` | pass |  |");
    expect(text).toContain("| `required-scripts` | pass |  |");
  });

  it("shows no read in the text, the summary and an annotation in CI, and nothing more in a local run", () => {
    const root = fixture({ "package.json": { name: "one" }, "notes.md": "clean\n" });
    const git = (...args: string[]): void => void spawnSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: root, encoding: "utf8" });
    git("init", "-q", "-b", "main");
    git("add", "-A");
    git("commit", "-q", "-m", "first");
    const reason = "CI gives no CONVENTIONS_PRIVATE_PATTERNS, so the rule did not look for private names. It looked only for home folders and the patterns of its options.";
    const summary = join(root, "..", `summary-${String(fixtures++)}.md`);
    const { code, stdout } = cli(root, ["check", "--rule", "no-local-paths"], { GITHUB_ACTIONS: "true", GITHUB_STEP_SUMMARY: summary });
    // The no read does not fail the check: the status stays a pass
    expect(code).toBe(0);
    expect(stdout).toContain(`::warning title=conventions no-local-paths::No read: ${reason}`);
    expect(stdout).toContain("conventions: 1 rules: 1 pass, 0 with 0 break(s), 0 warn, 0 off, 0 skipped, 0 error(s), 1 with no read.");
    expect(stdout).toContain(`pass   no-local-paths\n       NO READ: ${reason}\n`);
    expect(readFileSync(summary, "utf8")).toContain(`| \`no-local-paths\` | pass, no read | no read: ${reason} |`);
    const local = cli(root, ["check", "--rule", "no-local-paths"]);
    expect(local.code).toBe(0);
    expect(local.stdout).toBe("conventions: 1 rules: 1 pass, 0 with 0 break(s), 0 warn, 0 off, 0 skipped, 0 error(s).\n\npass   no-local-paths\n");
    // CI with a private pattern reads the private text, so it shows no note
    expect(cli(root, ["check", "--rule", "no-local-paths"], { CI: "true", CONVENTIONS_PRIVATE_PATTERNS: "zorbit" }).stdout).not.toMatch(/no read/i);
  });
});
