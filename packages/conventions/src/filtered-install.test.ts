// The rule filtered-install on fixture repositories: the forms of a filtered pnpm install, the selectors that pass,
// the fix and its second run.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { runChecks, runFix, type RuleResult } from "./index.ts";
import { dependencySelector, filteredInstalls } from "./rules/filtered-install.ts";
import { shellTokens } from "./workflow.ts";

const temp = mkdtempSync(join(tmpdir(), "conventions-filtered-install-"));
afterAll(() => rmSync(temp, { recursive: true, force: true }));
let fixtures = 0;

const ID = "filtered-install";
const FILE = ".github/workflows/gate.yml";

/** This function gives a workflow with the steps of one job. */
const workflow = (steps: readonly string[]): string => ["on: push", "jobs:", "  a:", "    runs-on: ubuntu-latest", "    steps:", ...steps.map((line) => `      ${line}`), ""].join("\n");

/** The packages of the workspace: `@x/app` uses `@x/lib` (`workspace:*`), and `@x/lib` uses no workspace package. */
const PACKAGES: Readonly<Record<string, object>> = {
  "packages/app/package.json": { name: "@x/app", version: "1.0.0", dependencies: { "@x/lib": "workspace:*", yaml: "^2.0.0" } },
  "packages/lib/package.json": { name: "@x/lib", version: "1.0.0", dependencies: { yaml: "^2.0.0" } },
  "packages/dev/package.json": { name: "@x/dev", version: "1.0.0", devDependencies: { "@x/lib": "workspace:^" } },
  "packages/peer/package.json": { name: "@x/peer", version: "1.0.0", peerDependencies: { "@x/lib": "workspace:*" } },
};

/** This function makes a git repository with the workspace and the workflow, and gives its root. */
function repository(text: string): string {
  const root = join(temp, String(fixtures++));
  const files: Record<string, string> = {
    "package.json": '{ "name": "root", "private": true }\n',
    "pnpm-workspace.yaml": "packages:\n  - packages/*\n",
    [FILE]: text,
    ...Object.fromEntries(Object.entries(PACKAGES).map(([file, manifest]) => [file, `${JSON.stringify(manifest, null, 2)}\n`])),
  };
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), content);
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

/** This function gives the selectors of the filtered installs of a workflow with one step `run: <command>`. */
const selectors = (command: string): string[] => filteredInstalls(workflow([`- run: ${command}`])).map((install) => install.selector);

describe("the reader of filtered installs", () => {
  it("reads each form of a filter and of the install command", () => {
    expect(selectors("pnpm install --frozen-lockfile --filter @x/app")).toEqual(["@x/app"]);
    expect(selectors("pnpm install --filter=@x/app")).toEqual(["@x/app"]);
    expect(selectors("pnpm i -F @x/app")).toEqual(["@x/app"]);
    expect(selectors('pnpm install --filter "@x/app"')).toEqual(["@x/app"]);
    expect(selectors("pnpm install --filter '@x/app'")).toEqual(["@x/app"]);
    expect(selectors('pnpm --filter "@x/app" install --frozen-lockfile')).toEqual(["@x/app"]);
    expect(selectors("pnpm install --filter @x/app --filter @x/dev")).toEqual(["@x/app", "@x/dev"]);
    expect(selectors("CI=1 timeout 10m pnpm install --filter @x/app")).toEqual(["@x/app"]);
    expect(selectors("cd data && pnpm install --filter @x/app; echo done")).toEqual(["@x/app"]);
  });

  it("reads the selector as it is: a suffix, a prefix and a folder stay in the selector", () => {
    expect(selectors('pnpm install --filter "@x/app..." --filter "@x/app^..." --filter "...@x/app" --filter ./packages/app')).toEqual([
      "@x/app...",
      "@x/app^...",
      "...@x/app",
      "./packages/app",
    ]);
  });

  it("reads a block of text, a subshell and a command that continues after a backslash", () => {
    const text = workflow([
      "- name: Install",
      "  run: |",
      '    dir="$DIR"',
      "    if [ ! -f x ]; then",
      "      (cd data && pnpm install --frozen-lockfile --filter @x/app)",
      "    fi",
      "    pnpm install \\",
      "      --frozen-lockfile \\",
      "      -F @x/dev",
    ]);
    expect(filteredInstalls(text).map((install) => [install.line, install.selector])).toEqual([
      [10, "@x/app"],
      [14, "@x/dev"],
    ]);
  });

  it("does not read a comment, a quote, a name, or another command of pnpm", () => {
    const text = workflow([
      "# pnpm install --filter @x/app",
      "- name: pnpm install --filter @x/app",
      "  run: |",
      "    # pnpm install --filter @x/app",
      '    echo "pnpm install --filter @x/app"',
      "    echo pnpm install --filter @x/app",
      "    pnpm --filter @x/app run build",
      "    pnpm --filter @x/app exec playwright install",
      "    pnpm install --frozen-lockfile # --filter @x/app",
      "- run: pnpm install",
    ]);
    expect(filteredInstalls(text)).toEqual([]);
  });

  it("gives the place of the selector in its line, and no edit in a quoted YAML value", () => {
    const line = "      - run: pnpm install --filter=@x/app";
    expect(filteredInstalls(`${line}\n`)).toEqual([{ line: 1, selector: "@x/app", start: line.indexOf("@"), end: line.length, editable: true }]);
    expect(filteredInstalls('- run: "pnpm install --filter @x/app"\n').map((install) => install.editable)).toEqual([false]);
  });

  it("splits a line at the operators of the shell, and keeps a redirection in its word", () => {
    expect(shellTokens("a && b 2>&1 | c", 0).tokens.map((token) => token.text)).toEqual(["a", "&&", "b", "2>&1", "|", "c"]);
    expect(shellTokens("pnpm install \\", 0)).toEqual({ tokens: [expect.objectContaining({ text: "pnpm" }), expect.objectContaining({ text: "install" })], continues: true });
  });

  it("writes the selector with the dependencies in the quotes of the old selector", () => {
    expect(dependencySelector("@x/app", "@x/app")).toBe('"@x/app..."');
    expect(dependencySelector('"@x/app"', "@x/app")).toBe('"@x/app..."');
    expect(dependencySelector("'@x/app'", "@x/app")).toBe("'@x/app...'");
    expect(dependencySelector('"@x/"app', "@x/app")).toBeUndefined();
  });
});

describe("the rule filtered-install", () => {
  it("fails on a filter of a package that uses a workspace package, and the fix passes on its second run", () => {
    const root = repository(
      workflow([
        "- run: pnpm install --frozen-lockfile --filter @x/app",
        "- run: |",
        "    (cd data && pnpm install --frozen-lockfile -F '@x/app')",
        "    pnpm install --filter=@x/app",
      ]),
    );
    const before = check(root);
    expect(before.status).toBe("break");
    expect(before.breaks.map((each) => [each.file, each.line])).toEqual([
      [FILE, 6],
      [FILE, 8],
      [FILE, 9],
    ]);
    expect(before.breaks[0]?.message).toContain("@x/app uses the workspace packages @x/lib");
    expect(before.breaks[0]?.message).toContain('Write "@x/app..."');
    expect(runFix({ root, only: [ID], today: "2026-12-21" }).changed).toEqual([FILE]);
    const fixed = readFileSync(join(root, FILE), "utf8");
    expect(fixed).toContain('- run: pnpm install --frozen-lockfile --filter "@x/app..."');
    expect(fixed).toContain("(cd data && pnpm install --frozen-lockfile -F '@x/app...')");
    expect(fixed).toContain('pnpm install --filter="@x/app..."');
    expect(check(root).breaks).toEqual([]);
  });

  it("counts a workspace package of devDependencies and of peerDependencies", () => {
    const root = repository(workflow(["- run: pnpm install --filter @x/dev --filter @x/peer"]));
    expect(check(root).breaks.map((each) => each.message.slice(0, each.message.indexOf(" uses")))).toEqual([
      `A pnpm install of ${FILE} has the filter @x/dev, and @x/dev`,
      `A pnpm install of ${FILE} has the filter @x/peer, and @x/peer`,
    ]);
  });

  it("passes for a selector with the dependencies, a package with no workspace package, and a name of another workspace", () => {
    const root = repository(
      workflow([
        '- run: pnpm install --frozen-lockfile --filter "@x/app..."',
        "- run: pnpm install --filter @x/app^... --filter ...@x/app",
        "- run: pnpm install --filter @x/lib",
        "- run: pnpm install --filter @other/app",
        "- run: pnpm install --filter ./packages/app",
        "# - run: pnpm install --filter @x/app",
      ]),
    );
    const result = check(root);
    expect(result.status).toBe("pass");
    expect(result.breaks).toEqual([]);
  });

  it("gives no edit for a filter in a quoted YAML value", () => {
    const root = repository(workflow(['- run: "pnpm install --filter @x/app"']));
    const result = check(root);
    expect(result.breaks).toHaveLength(1);
    expect(result.breaks[0]?.edits).toBeUndefined();
  });
});
