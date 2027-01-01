// Tests of the check of the runner tools (runner-tools.ts): the OS set of a job and of a step, the tools of earlier
// steps and of callers, the fixture of setup-cue at 5adf787 (unzip on Windows), the gate on the template itself, the
// exceptions of the data, the list of an own runner, and the compare with the readme of each image.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  ALL_OS,
  checkRepo,
  compareReadme,
  findingText,
  lineName,
  localAction,
  main,
  osOfIf,
  osOfJob,
  ownTools,
  readAction,
  readData,
  readmeNames,
  readmeRequest,
  readRepo,
  readWorkflow,
  type Repo,
  type RunnerTools,
} from "./runner-tools.ts";

const HERE = fileURLToPath(new URL(".", import.meta.url));
const ROOT = join(HERE, "..", "..");
const DATA = readData();

/** This function gives a repository of workflows and actions from their texts. */
function repoOf(workflows: Record<string, string>, actions: Record<string, string>): Repo {
  return {
    workflows: Object.entries(workflows).map(([name, text]) => ({ file: `.github/workflows/${name}`, jobs: readWorkflow(text) })),
    actions: new Map(Object.entries(actions).map(([name, text]) => [name, { file: `.github/actions/${name}/action.yml`, steps: readAction(text) }])),
  };
}

/** A workflow with one job on the three OS, which calls the action setup-cue. */
const MATRIX_CALLER = [
  "on: push",
  "jobs:",
  "  cue:",
  "    runs-on: ${{ matrix.os }}",
  "    strategy:",
  "      matrix:",
  "        os: [ubuntu-latest, macos-latest, windows-latest]",
  "    steps:",
  "      - uses: ./.github/actions/setup-cue",
  "        with:",
  "          version: v0.15.1",
  "      - run: cue version",
  "        shell: bash",
  "",
].join("\n");

describe("the OS set of a job and of a step", () => {
  it("reads runs-on, a matrix and an input", () => {
    assert.deepEqual(osOfJob("ubuntu-latest", undefined), ["Linux"]);
    assert.deepEqual(osOfJob("${{ matrix.os }}", ["windows-latest", "ubuntu-24.04"]), ["Linux", "Windows"]);
    assert.deepEqual(osOfJob("${{ matrix.os }}", "${{ fromJSON(inputs.os) }}"), [...ALL_OS]);
    assert.deepEqual(osOfJob("${{ fromJSON(inputs.os)[0] }}", undefined), [...ALL_OS]);
    assert.deepEqual(osOfJob("${{ fromJSON(inputs.runners || '{}')['ubuntu-latest'] || 'ubuntu-latest' }}", undefined), ["Linux"]);
    assert.deepEqual(osOfJob(["self-hosted", "macOS"], undefined), ["macOS"]);
  });

  it("reads runner.os and matrix.os in an if", () => {
    assert.deepEqual(osOfIf("runner.os == 'Windows'", ALL_OS), ["Windows"]);
    assert.deepEqual(osOfIf("${{ runner.os != 'windows' && inputs.x }}", ALL_OS), ["Linux", "macOS"]);
    assert.deepEqual(osOfIf("runner.os == 'Linux' || runner.os == 'macOS'", ALL_OS), ["Linux", "macOS"]);
    assert.deepEqual(osOfIf("matrix.os == 'macos-latest'", ALL_OS), ["macOS"]);
    assert.deepEqual(osOfIf("steps.a.outputs.b == 'true'", ["Linux"]), ["Linux"]);
  });

  it("knows an action of the repository in each form of uses", () => {
    assert.equal(localAction("./.github/actions/setup-cue"), "setup-cue");
    assert.equal(localAction("./template/.github/actions/release-check"), "release-check");
    assert.equal(localAction("mark1russell7/template/.github/actions/setup-pnpm@e925b4eafad204447aa33c6073a737e81e16be57"), "setup-pnpm");
    assert.equal(localAction("actions/checkout@v7"), undefined);
  });
});

describe("the check", () => {
  it("fails on setup-cue at 5adf787: unzip on Windows, from the matrix of its caller", () => {
    const old = readFileSync(join(HERE, "fixtures", "setup-cue-5adf787.yml"), "utf8");
    const findings = checkRepo(DATA, repoOf({ "actions-test.yml": MATRIX_CALLER }, { "setup-cue": old }));
    assert.deepEqual(
      findings.map((each) => [each.file, each.step, each.tool, each.os]),
      [[".github/actions/setup-cue/action.yml", "check", "unzip", "Windows"]],
    );
    const text = findingText(DATA, findings[0]!);
    assert.match(text, /setup-cue\/action\.yml:\d+: the step "check" calls unzip, and the Windows image \(windows-latest\) does not promise it/);
    assert.match(text, /actions-test\.yml job cue/);
    // The line is the line of the call in the file
    assert.match(old.split("\n")[findings[0]!.line - 1] ?? "", /unzip -q -o/);
  });

  it("fails on the same step with the real callers of the template", () => {
    const repo = readRepo(ROOT);
    const old = readFileSync(join(HERE, "fixtures", "setup-cue-5adf787.yml"), "utf8");
    const actions = new Map(repo.actions);
    actions.set("setup-cue", { file: ".github/actions/setup-cue/action.yml", steps: readAction(old) });
    const findings = checkRepo(DATA, { ...repo, actions });
    assert.ok(findings.some((each) => each.tool === "unzip" && each.os === "Windows" && each.step === "check"));
    assert.ok(!findings.some((each) => each.tool === "unzip" && each.os !== "Windows"));
  });

  it("passes on the workflows and the actions of the template", () => {
    const findings = checkRepo(DATA, readRepo(ROOT));
    assert.deepEqual(findings.map((each) => findingText(DATA, each)), []);
  });

  it("takes the tools of earlier steps of the job, and of the callers of an action", () => {
    const workflow = ["on: push", "jobs:", "  a:", "    runs-on: ubuntu-latest", "    steps:", "      - run: pnpm -v", "      - uses: ./.github/actions/setup-pnpm", "      - run: pnpm -v", "      - uses: ./.github/actions/install", ""].join("\n");
    const action = (run: string): string => `name: x\nruns:\n  using: composite\n  steps:\n    - id: s\n      shell: bash\n      run: ${run}\n`;
    const findings = checkRepo(DATA, repoOf({ "ci.yml": workflow }, { "setup-pnpm": action("echo"), install: action("pnpm install") }));
    assert.deepEqual(findings.map((each) => [each.file, each.line, each.tool]), [[".github/workflows/ci.yml", 6, "pnpm"]]);
  });

  it("reads a step with no shell as PowerShell on Windows, and skips a job in a container", () => {
    const workflow = ["on: push", "jobs:", "  a:", "    runs-on: windows-latest", "    steps:", "      - run: unzip a", "      - run: unzip b", "        shell: bash", "  b:", "    runs-on: ubuntu-latest", "    container: alpine", "    steps:", "      - run: apk add x", ""].join("\n");
    const findings = checkRepo(DATA, repoOf({ "ci.yml": workflow }, {}));
    assert.deepEqual(findings.map((each) => [each.line, each.tool, each.os]), [[7, "unzip", "Windows"]]);
  });

  it("keeps each exception of the data only while it hides a call", () => {
    const repo = readRepo(ROOT);
    for (const exception of DATA.exceptions) {
      const without: RunnerTools = { ...DATA, exceptions: DATA.exceptions.filter((each) => each !== exception) };
      const findings = checkRepo(without, repo);
      for (const os of exception.os) {
        assert.ok(
          findings.some((each) => each.file === exception.file && each.step === exception.step && each.tool === exception.tool && each.os === os),
          `the exception ${exception.tool} of ${exception.file} step ${exception.step} hides no call on ${os}`,
        );
      }
      assert.ok(exception.note.length > 20);
    }
  });
});

describe("an own runner", () => {
  const action = (run: string): string => `name: x\nruns:\n  using: composite\n  steps:\n    - id: s\n      shell: bash\n      run: |\n${run.replace(/^/gm, "        ")}\n`;
  const calls = (repo: Repo): unknown[][] => checkRepo(DATA, repo).map((each) => [each.file, each.line, each.tool, each.own]);

  it("has no gh, no Node and no sudo, and has the tools that each action can use", () => {
    const tools = ownTools(DATA);
    for (const tool of ["gh", "node", "npm", "npx", "pnpm", "sudo", "yq", "docker"]) assert.ok(!tools.has(tool), tool);
    for (const tool of ["bash", "git", "curl", "jq", "tar", "sed"]) assert.ok(tools.has(tool), tool);
  });

  it("fails on an action with gh, as the action changes had on 2026-12-23", () => {
    assert.deepEqual(calls(repoOf({}, { changes: action('head=$(gh api "repos/x" --jq .sha)') })), [[".github/actions/changes/action.yml", 8, "gh", true]]);
    const [finding] = checkRepo(DATA, repoOf({}, { changes: action("gh api x") }));
    assert.match(findingText(DATA, finding!), /changes\/action\.yml:8: the step "s" calls gh, and an own runner does not have it/);
  });

  it("fails on a job that reads the input runners, and not on a job that stays on a runner of GitHub", () => {
    const job = (runsOn: string): string => ["on: push", "jobs:", "  a:", `    runs-on: ${runsOn}`, "    steps:", "      - run: gh api x", ""].join("\n");
    assert.deepEqual(calls(repoOf({ "ci.yml": job("${{ fromJSON(inputs.runners || '{}')['ubuntu-latest'] || 'ubuntu-latest' }}") }, {})), [[".github/workflows/ci.yml", 6, "gh", true]]);
    assert.deepEqual(calls(repoOf({ "ci.yml": job("ubuntu-latest") }, {})), []);
  });

  it("keeps each exception of the list only while it hides a call", () => {
    const repo = readRepo(ROOT);
    for (const exception of DATA.own.exceptions) {
      const without: RunnerTools = { ...DATA, own: { ...DATA.own, exceptions: DATA.own.exceptions.filter((each) => each !== exception) } };
      assert.ok(checkRepo(without, repo).some((each) => each.own && each.file === exception.file && each.tool === exception.tool), `the exception ${exception.tool} of ${exception.file} step ${exception.step} hides no call`);
      assert.ok(exception.note.length > 20);
    }
  });
});

describe("the compare with the readmes", () => {
  const README = ["# Ubuntu", "### Tools", "- jq 1.8.1", "- GitHub CLI 2.107.0", "- Clang: 20.1.8, 21.1.8", "- Vcpkg (build from commit 912a0edc0f)", "- bsdtar 3.5.3 - available by 'tar' alias", "### Installed apt packages", "| Name | Version |", "| ---- | ------- |", "| unzip | 6.0 |", "| xz-utils | 5.8 |", ""].join("\n");

  it("reads the names of the lines and of the apt packages", () => {
    assert.equal(lineName("GitHub CLI 2.107.0"), "GitHub CLI");
    assert.equal(lineName("7zip 26.06"), "7zip");
    assert.equal(lineName("Bash 5.3.9(1)-release"), "Bash");
    assert.equal(lineName("gpg (GnuPG) 2.5.24"), "gpg");
    const names = readmeNames(README);
    assert.deepEqual([...names.documented].sort(), ["Clang", "GitHub CLI", "Vcpkg", "bsdtar", "jq"]);
    assert.deepEqual([...names.apt].sort(), ["unzip", "xz-utils"]);
  });

  it("names each line of the list that the readme drops", () => {
    const data: RunnerTools = {
      ...DATA,
      images: { ...DATA.images, Linux: { ...DATA.images.Linux, documented: { jq: ["jq"], "GitHub CLI": ["gh"], Kubectl: ["kubectl"] }, apt: { unzip: ["unzip"], zip: ["zip"] }, base: [{ with: "Git", tools: ["sed"], note: "x" }] } },
    };
    assert.deepEqual(
      compareReadme(data, "Linux", README).map((each) => [each.kind, each.name]),
      [["documented", "Kubectl"], ["apt", "zip"], ["with", "Git"]],
    );
  });

  it("passes on the readmes of the images of the list, and fails when an image drops a tool", async () => {
    const lines: string[] = [];
    const readmes: Record<string, string> = {};
    for (const os of ALL_OS) {
      const image = DATA.images[os];
      const names = [...Object.keys(image.documented).map((name) => `- ${name} 1.0`), ...image.base.flatMap((each) => (each.with === undefined ? [] : [`- ${each.with} 1.0`])), "### Installed apt packages", ...Object.keys(image.apt ?? {}).map((name) => `| ${name} | 1.0 |`)];
      readmes[readmeRequest(image).url] = names.join("\n");
    }
    const fetchText = async (url: string): Promise<string> => readmes[url] ?? "";
    assert.equal(await main(["compare"], (line) => lines.push(line), fetchText), 0);
    const windows = readmeRequest(DATA.images.Windows).url;
    readmes[windows] = (readmes[windows] ?? "").replace("- jq 1.0", "");
    lines.length = 0;
    assert.equal(await main(["compare"], (line) => lines.push(line), fetchText), 1);
    assert.match(lines.join("\n"), /Windows2025-VS2026-Readme\.md has no line "jq" \(documented\) any more\. The list gives jq for Windows/);
  });

  it("asks for the raw readme of each image on the main branch of runner-images", () => {
    assert.equal(readmeRequest(DATA.images.Windows).url, "https://raw.githubusercontent.com/actions/runner-images/main/images/windows/Windows2025-VS2026-Readme.md");
  });
});
