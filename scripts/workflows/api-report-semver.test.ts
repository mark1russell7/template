// The tests of the step "Version bump of the API change" of the job checks of reusable-ci.yml. Start them with
// "pnpm test:workflows". Each test makes a git repository with one package and its API report, and runs the script of
// the step with bash. A false `pnpm` starts the real command `api-report` of this repository from its source.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { after, describe, it } from "node:test";
import { parseWorkflow } from "../../packages/conventions/src/workflow.ts";
import { runBlock } from "./run-block.ts";

const root = resolve(import.meta.dirname, "..", "..");
const FILE = ".github/workflows/reusable-ci.yml";
const NAME = "Version bump of the API change";
const text = readFileSync(join(root, FILE), "utf8");
const step = parseWorkflow(FILE, text).jobs.find((job) => job.id === "checks")?.steps.find((each) => each.label === NAME);

const folder = mkdtempSync(join(tmpdir(), "api-report-semver-step-"));
after(() => rmSync(folder, { recursive: true, force: true }));

/** The report of an API with these constants, in the form of `api-report update`. */
const report = (names: readonly string[]): string =>
  ["# The public API of @demo/lib", "", "## . (build/index.d.ts): names", "", ...names.map((name) => `${name}: .#${name}`), "", "## Declarations", "", ...names.flatMap((name) => [`### .#${name}`, `export declare const ${name}: number;`, ""])].join("\n");

/** The result of the step for a head with a version and a report. The base has the version 1.2.0 and the exports `a` and `b`. */
function run(name: string, head: { readonly version: string; readonly exports: readonly string[] }, options: { readonly failsFrom?: string; readonly check?: string; readonly pnpm?: string } = {}) {
  const work = join(folder, name);
  const bin = join(work, "bin");
  const repo = join(work, "repo");
  mkdirSync(join(repo, "packages", "lib", "test", "api"), { recursive: true });
  mkdirSync(bin);
  const env = { ...process.env, PATH: `${bin}${delimiter}${process.env["PATH"] ?? ""}`, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: join(work, "gitconfig") };
  writeFileSync(join(work, "gitconfig"), "[user]\n\tname = Test\n\temail = test@example.test\n");
  const git = (...args: string[]): void => assert.equal(spawnSync("git", args, { cwd: repo, env }).status, 0, `git ${args.join(" ")}`);
  const write = (version: string, exports: readonly string[]): void => {
    writeFileSync(join(repo, "packages", "lib", "package.json"), JSON.stringify({ name: "@demo/lib", version }));
    writeFileSync(join(repo, "packages", "lib", "test", "api", "public-api.txt"), report(exports));
  };
  writeFileSync(join(repo, "package.json"), JSON.stringify({ name: "demo-monorepo", private: true, scripts: { "check:api": options.check ?? "api-report check" } }));
  writeFileSync(join(repo, "pnpm-workspace.yaml"), "packages:\n  - packages/*\n");
  write("1.2.0", ["a", "b"]);
  git("init", "--quiet");
  git("add", "-A");
  git("commit", "--quiet", "-m", "base");
  write(head.version, head.exports);
  git("commit", "--quiet", "-am", "head");
  const cli = join(root, "packages", "api-report", "src", "cli.ts");
  writeFileSync(join(bin, "pnpm"), options.pnpm ?? `#!/usr/bin/env bash\nshift 2\nexec "${process.execPath}" "${cli}" "$@"\n`, { mode: 0o755 });
  const summary = join(work, "summary.md");
  writeFileSync(summary, "");
  const result = spawnSync("bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", runBlock(text, `      - name: ${NAME}\n`)], {
    cwd: repo,
    encoding: "utf8",
    env: { ...env, PULL_BASE: "", FAILS_FROM: options.failsFrom ?? "2000-01-01", RUNNER_TEMP: work, GITHUB_STEP_SUMMARY: summary },
  });
  return { status: result.status, out: `${result.stdout}${result.stderr}`, summary: readFileSync(summary, "utf8") };
}

const REMOVED = ["a"];

describe("the step of the semver gate in reusable-ci.yml", { skip: process.platform === "win32" }, () => {
  it("is in the job checks, for a pull request with check:api in the scripts, also after a failed script", () => {
    assert.ok(step !== undefined, `the job checks has the step ${NAME}`);
    for (const part of ["!cancelled()", "' check:api '", "github.event_name == 'pull_request'", "needs.pull.outputs.found == 'true'", "strategy.job-index == 0"]) assert.ok(step.if.includes(part), part);
  });

  it("fails for a removed export with a PATCH bump, and names the package and the export", () => {
    const { status, out, summary } = run("patch", { version: "1.2.1", exports: REMOVED });
    assert.equal(status, 1, out);
    assert.match(out, /::error title=Version bump of the API change::@demo\/lib \(packages\/lib\): FAIL: /);
    assert.match(out, /removed: b\b/);
    assert.match(summary, /removed: b\b/);
  });

  it("passes for the same change with a MAJOR bump", () => {
    const { status, out, summary } = run("major", { version: "2.0.0", exports: REMOVED });
    assert.equal(status, 0, out);
    assert.doesNotMatch(out, /::(error|warning)/);
    assert.equal(summary, "");
  });

  it("warns before its day, and does not fail", () => {
    const { status, out } = run("warn", { version: "1.2.1", exports: REMOVED }, { failsFrom: "2999-01-01" });
    assert.equal(status, 0, out);
    assert.match(out, /::warning title=Version bump of the API change::@demo\/lib .* It fails from 2999-01-01\./);
  });

  it("does nothing for a check:api of another tool, and gives a notice for an api-report with no semver", () => {
    assert.deepEqual(run("other", { version: "1.2.1", exports: REMOVED }, { check: "node scripts/api.ts" }), { status: 0, out: "", summary: "" });
    const old = run("old", { version: "1.2.1", exports: REMOVED }, { pnpm: "#!/usr/bin/env bash\nexit 2\n" });
    assert.equal(old.status, 0, old.out);
    assert.match(old.out, /::notice title=Version bump of the API change::No read: the installed api-report has no command semver/);
  });

  it("gives a notice for api-report 0.5.40, which answers semver --help with its general help and the exit code 0", () => {
    const help = "Usage: api-report <check | update> [options] [<package folder>...]";
    const pnpm = `#!/usr/bin/env bash\nfor each in "$@"; do if [ "$each" = "--help" ]; then echo "${help}"; exit 0; fi; done\necho "An unknown option: --base" >&2\nexit 2\n`;
    const { status, out, summary } = run("general-help", { version: "1.2.1", exports: REMOVED }, { pnpm });
    assert.equal(status, 0, out);
    assert.match(out, /::notice title=Version bump of the API change::No read: the installed api-report has no command semver/);
    assert.equal(summary, "");
  });
});
