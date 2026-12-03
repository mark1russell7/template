// The rule setup-pnpm on fixture repositories: the forms of a hand-written install of pnpm, comments, and the shared
// action itself.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { runChecks, type RuleResult } from "./index.ts";
import { pnpmInstalls } from "./rules/setup-pnpm.ts";

const temp = mkdtempSync(join(tmpdir(), "conventions-setup-pnpm-"));
afterAll(() => rmSync(temp, { recursive: true, force: true }));
let fixtures = 0;

const ID = "setup-pnpm";
const PIN = "pnpm/action-setup@73e46992e05b19abd31f2f3c20e0e7370d762115 # v6.1.1";

/** This function makes a git repository with the files, and gives its root. */
function repository(files: Record<string, string>): string {
  const root = join(temp, String(fixtures++));
  for (const [file, text] of Object.entries({ "package.json": '{ "name": "one", "packageManager": "pnpm@11.1.0" }\n', ...files })) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  }
  for (const args of [["init", "-q", "-b", "main"], ["add", "-A"], ["commit", "-q", "-m", "first"]]) {
    const result = spawnSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: root, encoding: "utf8" });
    if (result.status !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
  }
  return root;
}

function check(root: string): RuleResult {
  const result = runChecks({ root, only: [ID], today: "2026-12-21" }).rules[0];
  if (result === undefined) throw new Error("no result");
  return result;
}

/** A job with the steps, as in the bench workflow of packing before the rule. */
function workflow(...steps: string[]): string {
  return ["on: push", "jobs:", "  a:", "    runs-on: ubuntu-latest", "    steps:", ...steps.map((step) => `      ${step}`), ""].join("\n");
}

describe("the rule setup-pnpm", () => {
  it("finds a step pnpm/action-setup with the version of its comment or its ref, and not a comment", () => {
    expect(pnpmInstalls(`steps:\n  - uses: ${PIN}\n`)).toEqual([{ line: 2, command: "pnpm/action-setup", version: "v6.1.1" }]);
    expect(pnpmInstalls("- uses: pnpm/action-setup@v4")).toEqual([{ line: 1, command: "pnpm/action-setup", version: "v4" }]);
    expect(pnpmInstalls('  uses: "pnpm/action-setup@v4.1.0"')).toEqual([{ line: 1, command: "pnpm/action-setup", version: "v4.1.0" }]);
    expect(pnpmInstalls(`  # before: - uses: ${PIN}\n# uses: pnpm/action-setup@v4\n`)).toEqual([]);
    expect(pnpmInstalls("- uses: mark1russell7/template/.github/actions/setup-pnpm@0000000 # main\n- run: pnpm install\n")).toEqual([]);
    expect(pnpmInstalls("- uses: ./.shared-actions/.github/actions/setup-pnpm\n")).toEqual([]);
  });

  it("finds a global npm install of pnpm in each order of its words, and not a local install or another package", () => {
    expect(pnpmInstalls("  run: npm install -g pnpm@11.1.0")).toEqual([{ line: 1, command: "npm install --global", version: "11.1.0" }]);
    expect(pnpmInstalls("  run: npm i pnpm --global")).toEqual([{ line: 1, command: "npm install --global", version: undefined }]);
    expect(pnpmInstalls('  run: sudo npm add --location=global "pnpm@latest" && pnpm --version')).toEqual([{ line: 1, command: "npm install --global", version: undefined }]);
    expect(pnpmInstalls("  run: npm install pnpm")).toEqual([]);
    expect(pnpmInstalls("  run: npm install -g pnpm-lock-check")).toEqual([]);
    expect(pnpmInstalls("  run: npm install -g npm && pnpm install")).toEqual([]);
    expect(pnpmInstalls("  run: npm install -g corepack # pnpm comes later")).toEqual([]);
  });

  it("fails on a step and a global install in workflows, with the line", () => {
    const root = repository({
      ".github/workflows/bench.yml": workflow(`- uses: ${PIN}`, "- run: pnpm install --frozen-lockfile"),
      ".github/workflows/nightly.yml": workflow("- uses: actions/checkout@v6", "- run: npm install --global pnpm@11.1.0"),
    });
    const result = check(root);
    expect(result.status).toBe("break");
    expect(result.breaks.map((each) => [each.file, each.line])).toEqual([
      [".github/workflows/bench.yml", 6],
      [".github/workflows/nightly.yml", 7],
    ]);
    expect(result.breaks[0]?.message).toContain("pnpm/action-setup v6.1.1");
    expect(result.breaks[0]?.message).toContain("the action setup-pnpm of the template");
    expect(result.breaks[1]?.message).toContain("npm install --global 11.1.0");
  });

  it("is a warning before its day", () => {
    const root = repository({ ".github/workflows/bench.yml": workflow(`- uses: ${PIN}`) });
    const result = runChecks({ root, only: [ID], today: "2026-12-20" });
    expect(result.failed).toBe(false);
    expect(result.rules[0]?.status).toBe("warn");
    expect(result.rules[0]?.breaks).toHaveLength(1);
  });

  it("reads a composite action, and not the shared action of the template or another file", () => {
    const step = `    - uses: ${PIN}\n`;
    const action = (name: string): string => `name: ${name}\nruns:\n  using: composite\n  steps:\n${step}`;
    const root = repository({
      ".github/actions/tools/action.yaml": action("tools"),
      ".github/actions/setup-pnpm/action.yml": action("setup-pnpm"),
      "scripts/install.sh": "npm install -g pnpm\n",
      "docs/ci.md": `- uses: ${PIN}\n`,
    });
    expect(check(root).breaks.map((each) => [each.file, each.line])).toEqual([[".github/actions/tools/action.yaml", 5]]);
  });

  it("passes with the shared action, its local copy of shared actions, or no pnpm at all", () => {
    const root = repository({
      ".github/workflows/bench.yml": workflow(
        "- uses: mark1russell7/template/.github/actions/setup-pnpm@0000000000000000000000000000000000000000 # main",
        "- run: pnpm install --frozen-lockfile",
      ),
      ".github/workflows/pages.yml": workflow("- uses: ./.shared-actions/.github/actions/setup-pnpm", "- run: pnpm install --frozen-lockfile"),
    });
    expect(check(root).status).toBe("pass");
    expect(check(repository({})).status).toBe("pass");
  });
});
