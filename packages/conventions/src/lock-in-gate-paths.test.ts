// The rule lock-in-gate-paths on fixture repositories: a gate with and without the lock file, the fix, and the exceptions.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gitFixtures } from "@mark1russell7/rigor-testkit/git-fixture";
import { afterAll, describe, expect, it } from "vitest";
import { RULES, runChecks, runFix, type RuleResult } from "./index.ts";
import { addLock, lacksLock, lockInGatePaths, pathsMatch } from "./rules/lock-in-gate-paths.ts";
import { yamlFaults } from "./workflow.ts";

const repos = gitFixtures("conventions-lock-in-gate-paths-");
afterAll(() => repos.remove());

const ID = "lock-in-gate-paths";
const FILE = ".github/workflows/speed.yml";
const PIN = "a".repeat(40);
const INSTALL = `      - uses: mark1russell7/template/.github/actions/pnpm-install@${PIN} # main`;

/** This function gives a gate: the job `changes` with the lines of its input `paths`, and the job `speed` with its steps. */
const gate = (paths: readonly string[], steps: readonly string[] = [INSTALL, "      - run: pnpm bench"], action = "changes"): string =>
  [
    "name: Speed",
    "on:",
    "  pull_request:",
    "jobs:",
    "  changes:",
    "    runs-on: ubuntu-latest",
    "    steps:",
    "      - id: changes",
    `        uses: mark1russell7/template/.github/actions/${action}@${PIN} # main`,
    ...(paths.length === 0 ? [] : ["        with:", ...paths]),
    "  speed:",
    "    needs: changes",
    "    runs-on: ubuntu-latest",
    "    steps:",
    ...steps,
    "",
  ].join("\n");
const block = (...patterns: readonly string[]): string[] => ["          paths: |", ...patterns.map((pattern) => `            ${pattern}`)];

function repository(files: Record<string, string>): string {
  const root = repos.folder();
  repos.write(root, { "package.json": `${JSON.stringify({ name: "one" }, null, 2)}\n`, ...files });
  repos.stageAll(root);
  return root;
}

function check(root: string, today = "2027-02-01"): RuleResult {
  const result = runChecks({ root, only: [ID], today }).rules[0];
  if (result === undefined) throw new Error("no result");
  return result;
}

describe("lock-in-gate-paths", () => {
  it("reports a gate whose paths have no lock file, and the fix adds it (the flip)", () => {
    const root = repository({ [FILE]: gate(block("src/**", "bench/**")) });
    const found = check(root).breaks;
    expect(found.map((item) => [item.file, item.line])).toEqual([[FILE, 8]]);
    expect(found[0]?.message).toContain("the paths of the action changes in the job changes have no pnpm-lock.yaml");
    expect(runFix({ root, only: [ID] }).changed).toEqual([FILE]);
    expect(readFileSync(join(root, FILE), "utf8")).toBe(gate(block("src/**", "bench/**", "pnpm-lock.yaml")));
    expect(check(root).breaks).toEqual([]);
    expect(runFix({ root, only: [ID] }).changed).toEqual([]);
  });

  it("passes each form that a lock file change starts, and each gate that it cannot read or change (the copies with no fault)", () => {
    const passes: Record<string, string> = {
      "the lock file": gate(block("src/**", "pnpm-lock.yaml")),
      "a pattern of the lock file": gate(block("src/**", "**/*.yaml")),
      "each file": gate(block("**")),
      "no paths": gate([]),
      "an expression": gate(block("src/**", "${{ inputs.paths }}")),
      "no install": gate(block("docs/**"), ["      - run: node scripts/docs.mjs"]),
      "a different action": gate(block("src/**"), undefined, "gate-summary"),
    };
    const files = Object.fromEntries(Object.values(passes).map((text, index) => [`.github/workflows/w${String(index)}.yml`, text]));
    expect(check(repository(files)).breaks).toEqual([]);
  });

  it("reads each kind of install: the action, a command, a called workflow and an action of the repository", () => {
    const paths = block("src/**");
    const files: Record<string, string> = {
      ".github/workflows/a.yml": gate(paths),
      ".github/workflows/b.yml": gate(paths, ["      - run: |", "          cd bench", "          pnpm --dir bench install --frozen-lockfile"]),
      ".github/workflows/c.yml": gate(paths, ["      - run: echo"]).replace("  speed:\n", "  called:\n    uses: ./.github/workflows/other.yml\n  speed:\n"),
      ".github/workflows/d.yml": gate(paths, ["      - uses: ./.github/actions/prepare"]),
      ".github/workflows/e.yml": gate(paths, ["      - uses: ./.github/actions/print"]),
      ".github/actions/prepare/action.yml": `name: prepare\nruns:\n  using: composite\n  steps:\n${INSTALL.slice(2)}\n`,
      ".github/actions/print/action.yml": "name: print\nruns:\n  using: composite\n  steps:\n    - run: echo\n      shell: bash\n",
    };
    expect(check(repository(files)).breaks.map((item) => item.file)).toEqual(["a", "b", "c", "d"].map((name) => `.github/workflows/${name}.yml`));
  });

  it("does not read a job that a condition stops in this repository, for example a job of the template in a copy", () => {
    const text = (owner: string): string => gate(block("src/**")).replace("  changes:\n", `  changes:\n    if: github.repository == '${owner}'\n`);
    const root = repository({ ".github/workflows/copy.yml": text("made-up/template"), ".github/workflows/own.yml": text("made-up/one") });
    const found = runChecks({ root, only: [ID], today: "2027-02-01", env: { GITHUB_REPOSITORY: "made-up/one" } }).rules[0];
    expect(found?.breaks.map((item) => item.file)).toEqual([".github/workflows/own.yml"]);
  });

  it("reads the action pass-stamp, and fixes two steps of one file", () => {
    const step = (action: string): string[] => [`      - uses: mark1russell7/template/.github/actions/${action}@${PIN}`, "        with:", "          paths: |", "            src/**", ""];
    const text = ["on: pull_request", "jobs:", "  a:", "    runs-on: ubuntu-latest", "    steps:", ...step("changes"), ...step("pass-stamp"), INSTALL, ""].join("\n");
    const root = repository({ [FILE]: text });
    expect(check(root).breaks.map((item) => item.line)).toEqual([6, 11]);
    runFix({ root, only: [ID] });
    runFix({ root, only: [ID] });
    expect(check(root).breaks).toEqual([]);
    expect(readFileSync(join(root, FILE), "utf8")).toBe(text.replaceAll("            src/**\n", "            src/**\n            pnpm-lock.yaml\n"));
  });

  it("gives no edit for paths on one line, and does not change the file", () => {
    const text = gate(["          paths: src/**"]);
    const root = repository({ [FILE]: text });
    expect(check(root).breaks.map((item) => item.edits)).toEqual([undefined]);
    expect(runFix({ root, only: [ID] }).changed).toEqual([]);
  });

  it("is a warning before its day and a failure from it", () => {
    const root = repository({ [FILE]: gate(block("src/**")) });
    expect(check(root, "2027-01-10").status).toBe("warn");
    expect(check(root, "2027-01-11").status).toBe("break");
    expect(RULES.map((rule) => rule.id)).toContain(ID);
    expect(new Set(lockInGatePaths.sources.map((source) => source.repo)).size).toBeGreaterThanOrEqual(3);
  });
});

describe("the helpers of lock-in-gate-paths", () => {
  it("the last pattern that matches decides", () => {
    expect(pathsMatch(["**", "!pnpm-lock.yaml"], "pnpm-lock.yaml")).toBe(false);
    expect(pathsMatch(["!pnpm-lock.yaml", "**"], "pnpm-lock.yaml")).toBe(true);
    expect(lacksLock("src/**\n# pnpm-lock.yaml")).toBe(true);
    expect(lacksLock("\n  \n")).toBe(false);
    expect(lacksLock(undefined)).toBe(false);
  });

  it("writes the line before the comment of the next job, so the workflow stays correct YAML", () => {
    const comment = (text: string): string => text.replace("  speed:\n", "\n  # The next job reads no output.\n  speed:\n");
    const after = addLock(comment(gate(block("src/**"))), 8) ?? "";
    expect(after).toBe(comment(gate(block("src/**", "pnpm-lock.yaml"))));
    expect(yamlFaults(after)).toEqual([]);
  });

  it("addLock keeps the line ends, and gives undefined for a line with no paths", () => {
    const text = gate(block("src/**")).replaceAll("\n", "\r\n");
    expect(addLock(text, 8)).toBe(gate(block("src/**", "pnpm-lock.yaml")).replaceAll("\n", "\r\n"));
    expect(addLock(text, 6)).toBeUndefined();
    expect(addLock(gate([]), 8)).toBeUndefined();
  });
});
