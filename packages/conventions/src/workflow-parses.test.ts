// The rule workflow-parses on fixture repositories: a workflow, a composite action, and the files that GitHub does not read.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { gitFixtures } from "@mark1russell7/rigor-testkit/git-fixture";
import { afterAll, describe, expect, it } from "vitest";
import { runChecks, type RuleResult } from "./index.ts";
import { GITHUB_YAML, githubYamlFaults, yamlFaults } from "./rules/workflow-parses.ts";
import { stepFaults, usesFault } from "./workflow.ts";

const repos = gitFixtures("conventions-yaml-");
afterAll(() => repos.remove());

const ID = "workflow-parses";

/** This function makes a git repository with the files, and gives its root. */
function repository(files: Readonly<Record<string, string>>): string {
  const root = repos.folder();
  repos.write(root, { "package.json": '{ "name": "one" }\n', ...files });
  repos.stageAll(root);
  return root;
}

function check(root: string): RuleResult {
  const result = runChecks({ root, only: [ID] }).rules[0];
  if (result === undefined) throw new Error("no result");
  return result;
}

const GOOD = ["on: workflow_dispatch", "jobs:", "  a:", "    runs-on: ubuntu-latest", "    steps:", "      - run: |", "          echo one", "", "          echo two", ""].join("\n");

// The form of memory-probe.yml of layout-contract in run 42172612147: a script wrote the `\n` of a printf as real line
// breaks, so the rest of the string starts at column 1 and ends the block `run: |`.
const BROKEN = [
  "on:",
  "  schedule:",
  '    - cron: "17 3 * * 1"',
  "jobs:",
  "  a:",
  "    runs-on: ubuntu-latest",
  "    steps:",
  "      - run: |",
  "          printf '%s",
  "",
  `' "$line" >> "$GITHUB_STEP_SUMMARY"`,
  "          echo done",
  "",
].join("\n");

const ACTION = ["name: Stamp", "runs:", "  using: composite", "  steps:", "    - shell: bash", "      run: echo stamp", ""].join("\n");

// Line 34 of .github/actions/apt-install/action.yml in systems 2b71e30d, as it was
const PLAIN_RUN = `      run: if node -e 'process.exit(process.features.typescript ? 0 : 1)'; then echo "ready=true" >> "$GITHUB_OUTPUT"; else echo "ready=false" >> "$GITHUB_OUTPUT"; fi`;

/** This function gives an action file with the line `run` at line 34, its place in the file of systems. */
const aptActionOf = (run: string): string => ["name: Install packages", "runs:", "  using: composite", "  steps:", ...Array.from({ length: 27 }, () => "    # a line of the file"), "    - id: node", "      shell: bash", run, ""].join("\n");

describe("the rule workflow-parses", () => {
  it("reads the workflows and each action file of the repository, and no other file", () => {
    for (const file of [".github/workflows/ci.yml", ".github/workflows/pages.yaml", ".github/actions/data-stamps/action.yml", ".github/actions/a/b/action.yaml", "action.yml", "packages/one/action.yaml"]) expect(GITHUB_YAML.test(file), file).toBe(true);
    for (const file of [".github/dependabot.yml", ".github/workflows/sub/ci.yml", ".github/actions/data-stamps/other.yml", "docs/transaction.yml", "action.yml.md", "docs/.github/workflows/ci.yml"]) expect(GITHUB_YAML.test(file), file).toBe(false);
  });

  it("gives the line and the column of a fault, and no fault for good YAML", () => {
    expect(yamlFaults(GOOD)).toEqual([]);
    const faults = yamlFaults(BROKEN);
    expect(faults[0]).toEqual({ line: 11, column: 1, message: "Implicit keys need to be on a single line at line 11, column 1" });
  });

  it("passes on good files", () => {
    expect(check(repository({ ".github/workflows/ci.yml": GOOD, ".github/actions/stamp/action.yml": ACTION })).breaks).toEqual([]);
  });

  it("fails on a workflow that starts only on a schedule, with one break at the line of the first fault", () => {
    const breaks = check(repository({ ".github/workflows/probe.yml": BROKEN, ".github/workflows/ci.yml": GOOD })).breaks;
    expect(breaks.map((each) => [each.file, each.line])).toEqual([[".github/workflows/probe.yml", 11]]);
    expect(breaks[0]?.message).toBe(".github/workflows/probe.yml does not parse, so GitHub starts no job of it: Implicit keys need to be on a single line at line 11, column 1. The parser finds 2 more faults after it.");
  });

  it("fails on a composite action that does not parse", () => {
    const action = ACTION.replace("      run: echo stamp", "      run: echo stamp\n   bad: [");
    const breaks = check(repository({ ".github/actions/stamp/action.yml": action })).breaks;
    expect(breaks.map((each) => each.file)).toEqual([".github/actions/stamp/action.yml"]);
  });

  // The action of systems on 2026-12-29: `? 0 : 1` in a plain value starts a map, so GitHub refused the action at line 34
  it("fails on the action that stopped the jobs of systems, and names its file and its line", () => {
    const { breaks } = check(repository({ ".github/actions/apt-install/action.yml": aptActionOf(PLAIN_RUN) }));
    expect(breaks.map((each) => [each.file, each.line])).toEqual([[".github/actions/apt-install/action.yml", 34]]);
    expect(breaks[0]?.message).toBe(".github/actions/apt-install/action.yml does not parse, so GitHub stops each job that uses it: Nested mappings are not allowed in compact mappings at line 34, column 12.");
    // The same command in a block parses
    expect(githubYamlFaults("action.yml", aptActionOf(PLAIN_RUN.replace("run: ", "run: |\n        ")))).toEqual([]);
  });

  it("fails on an action that is not in .github", () => {
    const { breaks } = check(repository({ "action.yml": aptActionOf(PLAIN_RUN), "tools/stamp/action.yaml": `${ACTION}   bad: [\n` }));
    expect(breaks.map((each) => each.file)).toEqual(["action.yml", "tools/stamp/action.yaml"]);
  });

  it("fails on a file that parses as YAML and that GitHub cannot read", () => {
    const { breaks } = check(repository({ ".github/workflows/empty.yml": "", ".github/workflows/two.yml": `${GOOD}---\n${GOOD}`, "action.yml": "- one\n" }));
    expect(breaks.map((each) => [each.file, each.line])).toEqual([[".github/workflows/empty.yml", 1], [".github/workflows/two.yml", 10], ["action.yml", 1]]);
    expect(githubYamlFaults(".github/workflows/empty.yml", "").map((each) => each.message)).toEqual(["The file has no key `on`, and GitHub refuses such a file", "The file has no key `jobs`, and GitHub refuses such a file"]);
    expect(githubYamlFaults("action.yml", "- one\n").map((each) => each.message)).toEqual(["The file has no key `runs.using`, and GitHub refuses such a file"]);
  });

  // The slip of 2026-11-08: a script wrote a backquote for each `@`. The file still parses as YAML.
  it("fails on a broken uses value and a broken run block, with the line of each", () => {
    const sha = "55cc8345863c7cc4c66a329aec7e433d2d1c52a9";
    const workflow = [
      "on: workflow_dispatch",
      "jobs:",
      "  a:",
      "    runs-on: ubuntu-latest",
      "    steps:",
      `      - uses: actions/cache/restore\\\`${sha} # v6.1.0`,
      "      - run: |",
      "          retry=(--retry 3)",
      '          curl "${retry[\\`]}" https://example.com',
      "  b:",
      `    uses: x/y/.github/workflows/ci.yml\\\`${sha}`,
      "",
    ].join("\n");
    expect(yamlFaults(workflow)).toEqual([]);
    expect(check(repository({ ".github/workflows/ci.yml": workflow })).breaks.map((each) => each.line)).toEqual([6, 9, 11]);
    expect(stepFaults(workflow.replaceAll("\\`", "@"))).toEqual([]);
    const action = ACTION.replace("    - shell: bash", "    - uses: actions/checkout\n    - shell: bash");
    expect(check(repository({ ".github/actions/stamp/action.yml": action })).breaks.map((each) => each.line)).toEqual([5]);
  });

  it("knows the forms of a uses value", () => {
    for (const good of ["actions/checkout@v5", "github/codeql-action/init@v4.1.0", "x/y@feature/one", "./.github/actions/a", "./", "docker://alpine:3.22", "docker://ghcr.io/x/y@sha256:0123abcd"]) expect(usesFault(good, "step"), good).toBeUndefined();
    for (const bad of ["actions/checkout", "checkout@v5", "actions/checkout@", "actions/checkout @v5", "../a", "x/y/.github/workflows/ci.yml@v1", "", null, 5]) expect(usesFault(bad, "step"), String(bad)).toBeDefined();
    for (const good of ["x/y/.github/workflows/ci.yml@main", "./.github/workflows/ci.yaml"]) expect(usesFault(good, "job"), good).toBeUndefined();
    for (const bad of ["x/y@main", "./.github/actions/a", "x/y/.github/workflows/ci.yml", "x/y/.github/workflows/ci@v1"]) expect(usesFault(bad, "job"), bad).toBeDefined();
  });

  it("does not read a file that git does not keep", () => {
    const root = repository({ ".github/workflows/ci.yml": GOOD });
    writeFileSync(join(root, ".github/workflows/local.yml"), BROKEN);
    expect(check(root).breaks).toEqual([]);
  });
});
