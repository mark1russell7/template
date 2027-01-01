// The rule job-install on fixture repositories: a job that starts a script with an import of a package, with and
// without an install step before it, the imports through a relative path, the flags that load a module, and the readers of the rule.
import { gitFixtures } from "@mark1russell7/rigor-testkit/git-fixture";
import { afterAll, describe, expect, it } from "vitest";
import { RULES, runChecks, type RuleResult } from "./index.ts";
import { commandsOf, importsOf, installs, nodeScript, packageOf } from "./rules/job-install.ts";

const repos = gitFixtures("conventions-job-install-");
afterAll(() => repos.remove());

const ID = "job-install";
const PIN = "1111111111111111111111111111111111111111";
const INSTALL = `      - uses: mark1russell7/template/.github/actions/pnpm-install@${PIN} # main`;

/** This function makes a workflow with one job whose steps are the lines. */
const workflow = (...steps: string[]): string =>
  ["name: CI", "on:", "  pull_request:", "jobs:", "  summary:", "    runs-on: ubuntu-latest", "    steps:", "      - uses: actions/checkout@v7", ...steps, ""].join("\n");

const run = (command: string): string => `      - run: ${command}`;

/** This function makes a git repository with the files, and gives its root. */
function repository(files: Record<string, string>): string {
  return repos.shared(JSON.stringify(files), () => {
    const root = repos.folder();
    repos.write(root, { "package.json": '{ "name": "one" }\n', ...files });
    repos.stageAll(root);
    return root;
  });
}

function check(root: string, today = "2027-01-05"): RuleResult {
  const result = runChecks({ root, only: [ID], today }).rules[0];
  if (result === undefined) throw new Error("no result");
  return result;
}

const SCRIPT = 'import { escapeHtml } from "@mark1russell7/text";\nconsole.log(escapeHtml("<"));\n';
const SUMMARY = ".github/workflows/summary.yml";

describe("the rule job-install", () => {
  it("is in the list of the rules", () => {
    expect(RULES.some((rule) => rule.id === ID)).toBe(true);
  });

  it("finds the summary job of 2026-11-26: a script with an import of a package and no install", () => {
    const result = check(repository({ [SUMMARY]: workflow(run("node scripts/summarize.ts")), "scripts/summarize.ts": SCRIPT }));
    expect(result.breaks).toHaveLength(1);
    expect(result.breaks[0]?.file).toBe(SUMMARY);
    expect(result.breaks[0]?.line).toBe(9);
    expect(result.breaks[0]?.message).toContain("@mark1russell7/text");
  });

  it("passes when a step before the script installs", () => {
    for (const install of [INSTALL, run("pnpm install --frozen-lockfile"), run("npm ci"), run("corepack pnpm i"), run("yarn")]) {
      const result = check(repository({ [SUMMARY]: workflow(install, run("node scripts/summarize.ts")), "scripts/summarize.ts": SCRIPT }));
      expect(result.breaks, install).toEqual([]);
    }
  });

  it("finds a script when the install comes after it, and passes when the install is in the same step before it", () => {
    const files = { "scripts/summarize.ts": SCRIPT };
    expect(check(repository({ [SUMMARY]: workflow(run("node scripts/summarize.ts"), INSTALL), ...files })).breaks).toHaveLength(1);
    expect(check(repository({ [SUMMARY]: workflow(run("pnpm install && node scripts/summarize.ts")), ...files })).breaks).toEqual([]);
    expect(check(repository({ [SUMMARY]: workflow(run("node scripts/summarize.ts && pnpm install")), ...files })).breaks).toHaveLength(1);
  });

  it("passes a script that imports only modules of Node.js, and a script that is not in the repository", () => {
    const own = 'import { readFileSync } from "node:fs";\nimport path from "path";\nimport("fs/promises");\n';
    expect(check(repository({ [SUMMARY]: workflow(run("node scripts/own.mjs")), "scripts/own.mjs": own })).breaks).toEqual([]);
    expect(check(repository({ [SUMMARY]: workflow(run("node .shared-actions/x.ts")) })).breaks).toEqual([]);
  });

  it("finds a package that a relative import of the script needs", () => {
    const files = { "scripts/a.ts": 'import { b } from "./lib/b.js";\n', "scripts/lib/b.ts": 'export { x } from "yaml";\n' };
    const result = check(repository({ [SUMMARY]: workflow(run("node scripts/a.ts")), ...files }));
    expect(result.breaks).toHaveLength(1);
    expect(result.breaks[0]?.message).toContain("the package yaml");
  });

  it("does not read a comment, an import type or a cycle of imports", () => {
    const text = '// import x from "left-pad";\n/* import y from "left-pad"; */\nimport type { T } from "typescript";\nimport "./a.ts";\n';
    expect(check(repository({ [SUMMARY]: workflow(run("node scripts/a.ts")), "scripts/a.ts": text })).breaks).toEqual([]);
  });

  it("reads the folder of a cd and the default folder of the job", () => {
    const cd = repository({ [SUMMARY]: workflow(run("cd tools && node summarize.ts")), "tools/summarize.ts": SCRIPT });
    expect(check(cd).breaks).toHaveLength(1);
    const defaults = workflow(run("node summarize.ts")).replace("    steps:", "    defaults:\n      run:\n        working-directory: tools\n    steps:");
    expect(check(repository({ [SUMMARY]: defaults, "tools/summarize.ts": SCRIPT })).breaks).toHaveLength(1);
  });

  it("finds a module that the flag --import loads, and a job with an action that it does not know passes", () => {
    const loader = repository({ [SUMMARY]: workflow(run("node --import tsx scripts/own.mjs")), "scripts/own.mjs": 'import "node:fs";\n' });
    expect(check(loader).breaks).toHaveLength(1);
    const unknown = workflow("      - uses: ./.github/actions/prepare", run("node scripts/summarize.ts"));
    expect(check(repository({ [SUMMARY]: unknown, "scripts/summarize.ts": SCRIPT })).breaks).toEqual([]);
  });

  it("warns before 2027-01-05 and fails from that day", () => {
    const root = repository({ [SUMMARY]: workflow(run("node scripts/summarize.ts")), "scripts/summarize.ts": SCRIPT });
    expect(check(root, "2027-01-04").status).toBe("warn");
    expect(check(root, "2027-01-05").status).toBe("break");
  });
});

describe("the readers of the rule", () => {
  it("splits a script into commands", () => {
    const script = "set -e\ncd a && node b.ts \\\n  --flag; echo done | cat\n";
    expect(commandsOf(script).map((command) => command.words.join(" "))).toEqual(["set -e", "cd a", "node b.ts --flag", "echo done", "cat"]);
  });

  it("knows the install commands", () => {
    expect(installs(["pnpm", "install", "--frozen-lockfile"])).toBe(true);
    expect(installs(["pnpm", "--filter", "x", "i"])).toBe(true);
    expect(installs(["CI=1", "npm", "ci"])).toBe(true);
    expect(installs(["bun", "install"])).toBe(true);
    expect(installs(["pnpm", "run", "build"])).toBe(false);
    expect(installs(["pnpm", "exec", "tsc"])).toBe(false);
    expect(installs(["echo", "pnpm", "install"])).toBe(false);
  });

  it("reads the file of a node command", () => {
    expect(nodeScript(["node", "a.ts"])).toEqual({ file: "a.ts", loads: [] });
    expect(nodeScript(["timeout", "5m", "node", "--import", "tsx", "--no-warnings", "dir/a.mjs", "x"])).toEqual({ file: "dir/a.mjs", loads: ["tsx"] });
    expect(nodeScript(["node", "-e", "console.log(1)"])).toBeUndefined();
    expect(nodeScript(["node", "$FILE"])).toBeUndefined();
    expect(nodeScript(["node", "--version"])).toBeUndefined();
    expect(nodeScript(["pnpm", "node", "a.ts"])).toBeUndefined();
  });

  it("gives the package of a specifier", () => {
    expect(packageOf("@a/b/sub")).toBe("@a/b");
    expect(packageOf("yaml/dist")).toBe("yaml");
    for (const none of ["./x.js", "../y", "node:fs", "fs", "fs/promises", "#internal", "https://x.y/z"]) expect(packageOf(none), none).toBeUndefined();
  });

  it("finds each form of an import", () => {
    const text = 'import a from "x1";\nimport { b } from \'x2\';\nimport "x3";\nexport * from "x4";\nconst c = await import("x5");\nconst d = require("x6");\nimport type { E } from "x7";\n';
    expect(importsOf(text).sort()).toEqual(["x1", "x2", "x3", "x4", "x5", "x6"]);
  });

  // The case of 2027-01-01: a helper file held the text of a test file in a string. The rule then asked for an install that the job did not need.
  it("finds no import in a string, in a template or in a comment", () => {
    const quoted = 'const rows = [{ file: "a.ts", text: \'import { A } from "y1";\\n\' }, { text: "import(\'y2\')" }];\n';
    const template = "const page = `\nimport b from \"y3\";\n`;\n";
    const comments = '/* import "y4"; */\nconst c = 1; // import d from "y5";\n';
    expect(importsOf(quoted + template + comments)).toEqual([]);
    // An import after such a text, and an import in the expression of a template, still count
    expect(importsOf(`${quoted}${template}${comments}import e from "x1";\n`)).toEqual(["x1"]);
    expect(importsOf('const f = `${await import("x2")}`;\n')).toEqual(["x2"]);
  });

  it("reads an import with options, and no specifier that has more than one part", () => {
    expect(importsOf('const a = await import("x1/data.json", { with: { type: "json" } });\n')).toEqual(["x1/data.json"]);
    expect(importsOf('const b = await import("y1/" + name);\n')).toEqual([]);
  });
});
