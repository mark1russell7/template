// The rule pnpm-install on fixture repositories: the forms of a bare pnpm install, comments, quotes, names, the shared
// action and its input args.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { PNPM_INSTALL_COMMIT, runChecks, runFix, useInstallAction, type RuleResult } from "./index.ts";
import { filteredInstalls } from "./rules/filtered-install.ts";
import { SHARED_ACTIONS } from "./rules/shared-ci.ts";
import { bareInstalls, lostFolders } from "./rules/pnpm-install.ts";

const temp = mkdtempSync(join(tmpdir(), "conventions-pnpm-install-"));
afterAll(() => rmSync(temp, { recursive: true, force: true }));
let fixtures = 0;

const ID = "pnpm-install";
const ACTION = "mark1russell7/template/.github/actions/pnpm-install@0000000000000000000000000000000000000000 # main";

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
  const result = runChecks({ root, only: [ID], today: "2027-01-11" }).rules[0];
  if (result === undefined) throw new Error("no result");
  return result;
}

/** A job with the steps. */
function workflow(...steps: string[]): string {
  return ["on: push", "jobs:", "  a:", "    runs-on: ubuntu-latest", "    steps:", ...steps.map((step) => `      ${step}`), ""].join("\n");
}

describe("the rule pnpm-install", () => {
  it("finds each form of a bare install, with the line of the word pnpm", () => {
    const text = workflow(
      "- run: pnpm install --frozen-lockfile",
      "- run: pnpm i",
      "- run: |",
      "    corepack enable",
      "    pnpm -C site install --frozen-lockfile && pnpm build",
      "- run: CI=1 timeout 10m pnpm install",
      '- run: pnpm --filter "@x/app..." install',
    );
    expect(bareInstalls(text)).toEqual([
      { line: 6, command: "pnpm install --frozen-lockfile" },
      { line: 7, command: "pnpm i" },
      { line: 10, command: "pnpm -C site install --frozen-lockfile" },
      { line: 11, command: "pnpm install" },
      { line: 12, command: "pnpm --filter @x/app... install" },
    ]);
  });

  it("does not read a comment, a name, a quote, another command of pnpm or the shared action", () => {
    const text = workflow(
      "# - run: pnpm install",
      "- name: pnpm install",
      "  run: |",
      "    # pnpm install --frozen-lockfile",
      '    echo "::error::Start pnpm install first."',
      "    pnpm run build",
      "    pnpm exec playwright install chromium",
      "    pnpm add -D vitest",
      `- uses: ${ACTION}`,
      "  with:",
      "    args: --frozen-lockfile",
    );
    expect(bareInstalls(text)).toEqual([]);
  });

  it("fails on a bare install in a workflow and in a composite action, and not in the shared action of the template", () => {
    const action = (name: string): string => `name: ${name}\nruns:\n  using: composite\n  steps:\n    - shell: bash\n      run: pnpm install --frozen-lockfile\n`;
    const root = repository({
      ".github/workflows/ci.yml": workflow("- uses: actions/checkout@v6", "- run: pnpm install --frozen-lockfile"),
      ".github/actions/tools/action.yml": action("tools"),
      ".github/actions/pnpm-install/action.yml": action("pnpm-install"),
      "scripts/install.sh": "pnpm install\n",
    });
    const result = check(root);
    expect(result.status).toBe("break");
    expect(result.breaks.map((each) => [each.file, each.line])).toEqual([
      [".github/actions/tools/action.yml", 6],
      [".github/workflows/ci.yml", 7],
    ]);
    expect(result.breaks[1]?.message).toContain('starts "pnpm install --frozen-lockfile" in a step of its own');
    expect(result.breaks[1]?.message).toContain("the action pnpm-install of the template");
  });

  it("is a warning before its day", () => {
    const root = repository({ ".github/workflows/ci.yml": workflow("- run: pnpm install") });
    const result = runChecks({ root, only: [ID], today: "2027-01-10" });
    expect(result.failed).toBe(false);
    expect(result.rules[0]?.status).toBe("warn");
    expect(result.rules[0]?.breaks).toHaveLength(1);
  });

  it("passes with the shared action, its local copy, or no install at all", () => {
    const root = repository({
      ".github/workflows/ci.yml": workflow(`- uses: ${ACTION}`, "  with:", "    args: --frozen-lockfile --prefer-offline", "- run: pnpm test"),
      ".github/workflows/pages.yml": workflow("- uses: ./.shared-actions/.github/actions/pnpm-install"),
    });
    expect(check(root).status).toBe("pass");
    expect(check(repository({})).status).toBe("pass");
  });

  it("finds a step of the action with no input working-directory in a job with a default folder", () => {
    const job = (id: string, folder: string | undefined, ...steps: string[]): string[] => [
      `  ${id}:`,
      "    runs-on: ubuntu-latest",
      ...(folder === undefined ? [] : ["    defaults:", "      run:", "        shell: bash", `        working-directory: ${folder}`]),
      "    steps:",
      ...steps.map((step) => `      ${step}`),
    ];
    const text = [
      "on: push",
      "jobs:",
      ...job("lost", "${{ inputs.working-directory }}", "- uses: actions/checkout@v6", `- uses: ${ACTION}`),
      ...job("given", "site", `- uses: ${ACTION}`, "  with:", "    working-directory: site"),
      ...job("root", ".", "- uses: ./.github/actions/pnpm-install"),
      ...job("none", undefined, `- uses: ${ACTION}`),
      ...job("copy", "app", "- name: Install", "  uses: ./.shared-actions/.github/actions/pnpm-install"),
      "",
    ].join("\n");
    expect(lostFolders("ci.yml", text)).toEqual([
      { line: 11, job: "lost", folder: "${{ inputs.working-directory }}" },
      { line: 41, job: "copy", folder: "app" },
    ]);
    expect(lostFolders("ci.yml", "on: push\njobs: [\n")).toEqual([]);
  });

  it("fails on the lost folder in a workflow, and takes the default folder of the workflow", () => {
    const text = ["on: push", "defaults:", "  run:", "    working-directory: site", "jobs:", "  a:", "    runs-on: ubuntu-latest", "    steps:", `      - uses: ${ACTION}`, ""].join("\n");
    const result = check(repository({ ".github/workflows/ci.yml": text }));
    expect(result.status).toBe("break");
    expect(result.breaks.map((each) => [each.file, each.line])).toEqual([[".github/workflows/ci.yml", 9]]);
    expect(result.breaks[0]?.message).toContain("does not take the default folder site of the job");
  });
});

describe("the fix of the rule pnpm-install", () => {
  const USES = `uses: mark1russell7/template/.github/actions/pnpm-install@${PNPM_INSTALL_COMMIT} # main`;
  const fix = (...steps: string[]): string => useInstallAction("ci.yml", workflow(...steps)).text;

  it("writes the action for a step with one install, and gives its words to args", () => {
    expect(fix("- run: pnpm install --frozen-lockfile", "- run: pnpm test")).toBe(workflow(`- ${USES}`, "- run: pnpm test"));
    expect(fix("- run: pnpm install --no-frozen-lockfile")).toBe(workflow(`- ${USES}`, "  with:", "    args: --no-frozen-lockfile"));
    expect(fix('- run: pnpm install --frozen-lockfile --filter one --filter "@x/app..."')).toBe(
      workflow(`- ${USES}`, "  with:", '    args: --frozen-lockfile --filter one --filter "@x/app..."'),
    );
  });

  it("keeps the name, the condition and the limit of the step, and moves its folder to the input", () => {
    expect(fix("- name: Install", "  if: ${{ inputs.full }}", "  working-directory: site", "  run: pnpm install --frozen-lockfile", "  timeout-minutes: 5", "- run: pnpm test")).toBe(
      workflow("- name: Install", "  if: ${{ inputs.full }}", `  ${USES}`, "  with:", "    working-directory: site", "  timeout-minutes: 5", "- run: pnpm test"),
    );
    expect(fix("- run: pnpm install --frozen-lockfile", "  working-directory: site")).toBe(workflow(`- ${USES}`, "  with:", "    working-directory: site"));
  });

  it("gives the default folder of the job to the input, so the rule finds no lost folder after the fix", () => {
    const text = ["on: push", "jobs:", "  a:", "    runs-on: ubuntu-latest", "    defaults:", "      run:", "        working-directory: app", "    steps:", "      - run: pnpm install --frozen-lockfile", ""].join("\n");
    const after = useInstallAction("ci.yml", text).text;
    expect(after).toContain("          working-directory: app\n");
    expect(lostFolders("ci.yml", after)).toEqual([]);
    expect(bareInstalls(after)).toEqual([]);
  });

  it("does not change a step that needs the shell, a person or its environment", () => {
    for (const steps of [
      ["- run: pnpm install"],
      ["- run: pnpm install --frozen-lockfile && pnpm build"],
      ['- run: pnpm install --frozen-lockfile --dir "$RUNNER_TEMP/tree"'],
      ["- run: pnpm install --frozen-lockfile --filter ${{ matrix.package }}"],
      ["- run: pnpm install --frozen-lockfile # the root"],
      ["- run: pnpm install --frozen-lockfile --filter ./packages/*"],
      ["- run: |", "    pnpm install --frozen-lockfile"],
      ["- run: pnpm install --frozen-lockfile", "  env:", "    CI: 1"],
      ["- run: pnpm install --frozen-lockfile", "  shell: pwsh"],
      ["- working-directory: site", "  run: pnpm install --frozen-lockfile"],
    ]) {
      expect(fix(...steps), steps.join("; ")).toBe(workflow(...steps));
    }
  });

  it("keeps the line ends of the file", () => {
    const text = workflow("- run: pnpm install --frozen-lockfile").replaceAll("\n", "\r\n");
    expect(useInstallAction("ci.yml", text).text).toBe(workflow(`- ${USES}`).replaceAll("\n", "\r\n"));
  });

  it("conventions fix writes the action, and leaves the install that a person must change", () => {
    const mixed = workflow("- run: pnpm install --frozen-lockfile", "- run: cd site && pnpm install --frozen-lockfile", "- run: pnpm install --frozen-lockfile");
    const root = repository({ ".github/workflows/ci.yml": mixed });
    expect(check(root).breaks.map((each) => each.edits !== undefined)).toEqual([true, false, true]);
    runFix({ root, only: [ID], today: "2027-01-11" });
    expect(readFileSync(join(root, ".github/workflows/ci.yml"), "utf8")).toBe(workflow(`- ${USES}`, "- run: cd site && pnpm install --frozen-lockfile", `- ${USES}`));
    expect(check(root).breaks.map((each) => each.line)).toEqual([7]);
  });

  it("pins a commit of the template that has the action", () => {
    expect(PNPM_INSTALL_COMMIT).toMatch(/^[0-9a-f]{40}$/);
    expect(SHARED_ACTIONS).toContain("pnpm-install");
    const clock = readFileSync(new URL("../../../.github/workflows/reusable-clock-forward.yml", import.meta.url), "utf8");
    expect(clock).toMatch(/actions\/pnpm-install@[0-9a-f]{40} # main/);
  });
});

describe("the filters in the input args of the action pnpm-install", () => {
  it("reads a filter of the input args, with its place, after the key uses or before it", () => {
    const after = workflow("- name: Install", `  uses: ${ACTION}`, "  with:", '    args: --frozen-lockfile --filter "@x/app"');
    expect(filteredInstalls(after).map((install) => [install.line, install.selector, install.editable])).toEqual([[9, "@x/app", true]]);
    const before = workflow("- with:", "    args: --filter=@x/app", `  uses: ${ACTION}`);
    expect(filteredInstalls(before).map((install) => install.selector)).toEqual(["@x/app"]);
    const quoted = workflow(`- uses: ${ACTION}`, "  with:", "    args: '--filter @x/app'");
    expect(filteredInstalls(quoted).map((install) => install.editable)).toEqual([false]);
  });

  it("does not read the input args of another action, or a key args in another place", () => {
    const text = workflow(
      "- uses: some/action@v1",
      "  with:",
      "    args: --filter @x/app",
      `- uses: ${ACTION}`,
      "- uses: other/action@v1",
      "  with:",
      "    args: --filter @x/dev",
      "- run: echo done",
      "  env:",
      "    args: --filter @x/web",
    );
    expect(filteredInstalls(text)).toEqual([]);
  });
});
