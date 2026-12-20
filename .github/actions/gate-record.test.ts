// Tests the steps of the action "gate-record" (gate-record/action.yml) with bash and temporary folders. A computer with
// no bash skips the cases that start a script (on Windows, only the bash of Git for Windows counts). CI skips none.
// The job gate-record of actions-test.yml tests the upload: it is actions/upload-artifact, and this test does not start it.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";

const here = import.meta.dirname;
const actionDir = join(here, "gate-record");
const action = readFileSync(join(actionDir, "action.yml"), "utf8").replaceAll("\r\n", "\n");
const fixture = join(actionDir, "fixtures", "speed-block.json");

const ci = process.env["CI"] !== undefined;
const uname = spawnSync("bash", ["-c", "uname -s"], { encoding: "utf8" });
const hasBash = uname.status === 0 && (process.platform !== "win32" || /^(MINGW|MSYS|CYGWIN)/u.test(uname.stdout));
const skip = !hasBash && !ci ? "bash is not installed" : false;

/** This function gives the text of a step: from its first line to the next step. */
function step(start: string): string {
  const from = action.indexOf(`\n    - ${start}\n`);
  assert.ok(from >= 0, `The action has the step "${start}".`);
  const to = action.indexOf("\n    - ", from + 1);
  return action.slice(from, to < 0 ? undefined : to);
}

/** This function gives the script of the step `id`: the block of its key run, with the indent of the block removed. */
function stepScript(id: string): string {
  const text = step(`id: ${id}`);
  const key = "\n      run: |\n";
  const run = text.indexOf(key);
  assert.ok(run >= 0, `The step ${id} has a run block.`);
  return text.slice(run + key.length).split("\n").map((line) => line.slice(8)).join("\n");
}

const dirs: string[] = [];
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

const bashPath = (path: string): string => (process.platform === "win32" ? spawnSync("cygpath", ["-u", path], { encoding: "utf8" }).stdout.trim() || path : path);

const temporary = (): string => {
  const dir = mkdtempSync(join(tmpdir(), "gate-record-"));
  dirs.push(dir);
  return dir;
};

interface Run {
  readonly status: number | null;
  readonly log: string;
  readonly outputs: Record<string, string>;
  readonly env: Record<string, string>;
}

/** This function starts the script of a step as the runner does, and gives its log, its outputs and its variables. */
function start(id: string, env: Readonly<Record<string, string>>): Run {
  const dir = temporary();
  const output = join(dir, "output");
  const variables = join(dir, "env");
  writeFileSync(output, "");
  writeFileSync(variables, "");
  const result = spawnSync("bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", stepScript(id)], {
    encoding: "utf8",
    env: { PATH: process.env["PATH"], GITHUB_OUTPUT: bashPath(output), GITHUB_ENV: bashPath(variables), ...env },
  });
  const pairs = (file: string): Record<string, string> => Object.fromEntries(readFileSync(file, "utf8").split("\n").filter((line) => line !== "").map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]));
  return { status: result.status, log: `${result.stdout}${result.stderr}`, outputs: pairs(output), env: pairs(variables) };
}

/** This function makes a folder of records with the fixture record when `records` is true. */
function recordFolder(records: boolean): string {
  const dir = join(temporary(), "gate-records");
  mkdirSync(dir);
  if (records) copyFileSync(fixture, join(dir, "fixture-speed.json"));
  return dir;
}

const JOB = { JOB: "bench", WORKFLOW_REF: "owner/repo/.github/workflows/speed.yml@refs/heads/main", INDEX: "0", NAME: "", PREFIX: "gate-run" };

describe("gate-record: the mode start", { skip }, () => {
  it("sets GATE_RECORD_DIR to an empty folder, also after an earlier job", () => {
    const temp = temporary();
    mkdirSync(join(temp, "gate-records"));
    writeFileSync(join(temp, "gate-records", "old.json"), "{}");
    const run = start("start", { RUNNER_TEMP: bashPath(temp) });
    assert.equal(run.status, 0, run.log);
    assert.equal(run.env["GATE_RECORD_DIR"], `${bashPath(temp)}/gate-records`);
    assert.equal(run.outputs["dir"], run.env["GATE_RECORD_DIR"]);
    assert.ok(existsSync(join(temp, "gate-records")));
    assert.ok(!existsSync(join(temp, "gate-records", "old.json")));
  });
});

describe("gate-record: the mode upload", { skip }, () => {
  const find = (env: Readonly<Record<string, string>>): Run => start("find", { ...JOB, GATE_RECORD_DIR: bashPath(recordFolder(true)), ...env });

  it("names the artifact with the prefix, the job, the workflow file and the matrix index", () => {
    assert.equal(find({}).outputs["artifact"], "gate-run-bench-speed-0");
    assert.equal(find({ INDEX: "3" }).outputs["artifact"], "gate-run-bench-speed-3");
  });

  it("takes the input name in place of the default, and removes each character that an artifact name refuses", () => {
    assert.equal(find({ NAME: "page load: node 26/linux" }).outputs["artifact"], "gate-run-page-load--node-26-linux");
  });

  it("gives no artifact and a notice when the job wrote no record", () => {
    const run = find({ GATE_RECORD_DIR: bashPath(recordFolder(false)) });
    assert.equal(run.status, 0, run.log);
    assert.equal(run.outputs["artifact"], undefined);
    assert.match(run.log, /^::notice title=gate-record::/m);
  });

  it("fails when no step of the mode start set the folder", () => {
    const run = find({ GATE_RECORD_DIR: "" });
    assert.equal(run.status, 1, run.log);
    assert.match(run.log, /^::error title=gate-record::GATE_RECORD_DIR is empty/m);
  });
});

describe("gate-record: the steps", () => {
  it("uploads also after a bench that failed, and a second attempt replaces the artifact", () => {
    const upload = step("name: Upload the gate records");
    assert.match(upload, /if: always\(\) && inputs\.mode == 'upload'/);
    assert.match(upload, /uses: actions\/upload-artifact@[0-9a-f]{40} # v/);
    assert.match(upload, /overwrite: true/);
    assert.match(step("id: find"), /if: always\(\)/);
  });

  // The reader of the records lists each artifact whose name starts with GATE_RECORD_ARTIFACT of rigor-bench.
  it("has the prefix of the readers as its default", () => {
    assert.match(action, /\n {2}prefix:\n(?: {4}.*\n)*? {4}default: gate-run\n/);
  });
});
