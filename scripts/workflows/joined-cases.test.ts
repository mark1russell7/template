// Tests of the last steps of two jobs of actions-test.yml: setup-pnpm and release-check. Each job starts the action for all
// its cases with continue-on-error, so only its last step makes the job red. These tests start that step with the
// outcomes of the cases, and they show that one wrong outcome fails the step and that the step names its case.
import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";
import { runBlock } from "./run-block.ts";

const root = resolve(import.meta.dirname, "..", "..");
const workflow = readFileSync(join(root, ".github/workflows/actions-test.yml"), "utf8");

// CI has the tools, so a missing tool is a failure there and not a skip
const has = (tool: string): boolean => spawnSync(tool, ["--version"]).status === 0;
const missing = process.env["CI"] ? [] : ["bash", "jq"].filter((tool) => !has(tool));
const skip = missing.length === 0 ? false : `${missing.join(" and ")} not installed`;

interface Step {
  readonly outcome: string;
  readonly outputs: Readonly<Record<string, string>>;
}
type Steps = Readonly<Record<string, Step>>;

/** This function starts a script as a step does, with the steps of the job and the variables. */
function start(script: string, steps: Steps, env: Readonly<Record<string, string>> = {}): { status: number | null; text: string } {
  const { status, stdout, stderr } = spawnSync("bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", script], { cwd: root, encoding: "utf8", env: { PATH: process.env["PATH"] ?? "", STEPS: JSON.stringify(steps), ...env } });
  return { status, text: stdout + stderr };
}

/** The steps with one step changed. */
const change = (steps: Steps, id: string, part: { outcome?: string; outputs?: Record<string, string> }): Steps => {
  const step = steps[id]!;
  return { ...steps, [id]: { outcome: part.outcome ?? step.outcome, outputs: { ...step.outputs, ...part.outputs } } };
};

describe("the result of the job setup-pnpm", { skip }, () => {
  const script = runBlock(workflow, "      - name: The result of each case\n");
  const { packageManager } = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { packageManager: string };
  const version = packageManager.split("@")[1]!.split("+")[0]!;
  const end: Step = { outcome: "success", outputs: { version } };
  const good: Steps = {
    "first-try": { outcome: "success", outputs: { tries: "1" } },
    "first-try-end": end,
    "install-fails": { outcome: "success", outputs: { tries: "2" } },
    "install-fails-end": end,
    "start-fails": { outcome: "success", outputs: { tries: "2" } },
    "start-fails-end": end,
    "no-package-json": { outcome: "failure", outputs: {} },
  };

  it("passes when each case has its outcome", () => {
    const { status, text } = start(script, good);
    assert.equal(status, 0, text);
  });

  it("fails for each wrong outcome, count of tries and version, and names the case", () => {
    const wrong: readonly (readonly [string, Steps])[] = [
      ...["first-try", "install-fails", "start-fails"].flatMap((id) => [
        [id, change(good, id, { outcome: "failure" })] as const,
        [id, change(good, id, { outputs: { tries: "3" } })] as const,
        [id, change(good, `${id}-end`, { outputs: { version: "none" } })] as const,
      ]),
      ["no-package-json", change(good, "no-package-json", { outcome: "success" })],
      ["start-fails", Object.fromEntries(Object.entries(good).filter(([id]) => !id.startsWith("start-fails")))],
    ];
    for (const [id, steps] of wrong) {
      const { status, text } = start(script, steps);
      assert.equal(status, 1, text);
      assert.deepEqual(new Set([...text.matchAll(/::error title=setup-pnpm \(([\w-]+)\)/gu)].map((match) => match[1])), new Set([id]));
    }
  });

  it("examines each case that the job starts", () => {
    const job = workflow.slice(workflow.indexOf("\n  setup-pnpm:\n"), workflow.indexOf("\n      - name: The result of each case\n"));
    const started = [...job.matchAll(/\n {8}uses: \.\/\.github\/actions\/setup-pnpm-([\w-]+)\n/gu)].map((match) => match[1]);
    assert.deepEqual([...script.matchAll(/^result ([\w-]+) /gmu)].map((match) => match[1]), started);
    assert.deepEqual([...job.matchAll(/\n {10}copy ([\w-]+) /gu)].map((match) => match[1]), started);
  });
});

describe("the end of a case of the job setup-pnpm", { skip }, () => {
  /** This function starts the script end-case.sh with a pnpm in a folder, which the case removes or not. */
  function endCase(folder: "setup-pnpm" | "other"): { status: number | null; text: string; output: string } {
    const block = runBlock(workflow, "      - name: A copy of the action for each case, with its fault\n");
    const script = /<<'SH'\n([\s\S]*?)\nSH\n/u.exec(block)?.[1] ?? "";
    assert.match(script, /rm -rf "\$HOME\/setup-pnpm"/u);
    const dir = mkdtempSync(join(tmpdir(), "end-case-"));
    try {
      const bin = join(dir, folder);
      mkdirSync(bin);
      writeFileSync(join(bin, "pnpm"), "#!/bin/sh\necho 1.2.3\n", { mode: 0o755 });
      // The machine of the test can have a pnpm too
      writeFileSync(join(dir, "pnpm-before"), spawnSync("/bin/bash", ["-c", "command -v pnpm"], { encoding: "utf8", env: { PATH: "/usr/bin:/bin" } }).stdout);
      writeFileSync(join(dir, "end-case.sh"), script);
      const { status, stdout, stderr } = spawnSync("/bin/bash", [join(dir, "end-case.sh"), "a-case"], { encoding: "utf8", env: { PATH: `${bin}:/usr/bin:/bin`, HOME: dir, RUNNER_TEMP: dir, GITHUB_WORKSPACE: dir, GITHUB_OUTPUT: join(dir, "out") } });
      return { status, text: stdout + stderr, output: readFileSync(join(dir, "out"), "utf8") };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  it("gives the version and removes the pnpm of the case", () => {
    const { status, text, output } = endCase("setup-pnpm");
    assert.equal(status, 0, text);
    assert.equal(output, "version=1.2.3\n");
  });

  it("fails when the pnpm of the case stays for the next case", () => {
    const { status, text } = endCase("other");
    assert.equal(status, 1);
    assert.match(text, /::error title=setup-pnpm::the pnpm of the case a-case stays after it/u);
  });
});

describe("the result of the job release-check", { skip }, () => {
  const step = "      - name: The outcome, the message and the outputs of each case\n";
  const script = runBlock(workflow, step);
  const CASES = /\n {10}CASES: (.+)\n/u.exec(workflow.slice(workflow.indexOf(step)))?.[1] ?? "";
  const name = "@acme/pack";
  const message = `The release skips a version that is on npm\n${name}@1.0.0 is on npm\nREADME.md (changed)`;
  const none = "no changeset raises a version";
  const pass = (outputs: Record<string, string> = {}): Step => ({ outcome: "success", outputs: { run: "true", ...outputs } });
  const good: Steps = {
    cases: { outcome: "success", outputs: Object.fromEntries(CASES.split(" ").flatMap((id) => [[`name-${id}`, name], [`version-${id}`, "1.0.0"]])) },
    same: pass(),
    changed: { outcome: "failure", outputs: { run: "true", message } },
    greater: pass(),
    none: pass({ run: "false", notice: "The repository has no published package." }),
    "changesets-pending": pass({ pending: name, notice: "The repository uses Changesets." }),
    "changesets-missing": { outcome: "failure", outputs: { run: "true", message, notice: none } },
    "changesets-drift": pass({ drift: name, notice: none }),
    "changesets-unread": { outcome: "failure", outputs: { run: "true", message, notice: none } },
  };
  const read = (steps: Steps): { status: number | null; text: string } => start(script, steps, { CASES });

  it("passes when each case has its outcome, its message and its outputs", () => {
    const { status, text } = read(good);
    assert.equal(status, 0, text);
    for (const id of CASES.split(" ")) assert.ok(text.includes(`The case ${id} gives the expected result.`), id);
  });

  it("fails for a wrong outcome of each case, names only that case, and examines the other cases", () => {
    for (const id of CASES.split(" ")) {
      const { status, text } = read(change(good, id, { outcome: good[id]!.outcome === "success" ? "failure" : "success" }));
      assert.equal(status, 1, id);
      assert.ok(text.endsWith(`These cases failed: ${id}\n`), text);
      assert.equal(text.match(/gives the expected result/gu)?.length, CASES.split(" ").length - 1);
    }
  });

  it("fails for a wrong output", () => {
    const wrong: readonly (readonly [string, Record<string, string>])[] = [
      ["same", { notice: "a notice" }],
      ["same", { message: "a message" }],
      ["changed", { message: "another message" }],
      ["changed", { drift: name }],
      ["none", { run: "true" }],
      ["changesets-pending", { pending: "" }],
      ["changesets-missing", { notice: "" }],
      ["changesets-drift", { drift: "" }],
      ["changesets-unread", { pending: name }],
      ["cases", { "name-greater": "" }],
    ];
    for (const [id, outputs] of wrong) {
      const { status, text } = read(change(good, id, { outputs }));
      assert.equal(status, 1, `${id} ${JSON.stringify(outputs)}`);
      assert.ok(text.endsWith(`These cases failed: ${id === "cases" ? "greater" : id}\n`), text);
    }
  });
});
