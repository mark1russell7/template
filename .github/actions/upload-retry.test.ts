// Tests the action "upload-retry" (upload-retry/action.yml). It decides the steps from their conditions, with a list of
// outcomes of the uploads, and it starts the script wait.sh with bash. A computer with no bash skips the cases of the
// script (on Windows, only the bash of Git for Windows counts). CI skips none.
// It does not start actions/upload-artifact.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import { runInNewContext } from "node:vm";

const actionDir = join(import.meta.dirname, "upload-retry");
const action = readFileSync(join(actionDir, "action.yml"), "utf8").replaceAll("\r\n", "\n");

const ci = process.env["CI"] !== undefined;
const uname = spawnSync("bash", ["-c", "uname -s"], { encoding: "utf8" });
const hasBash = uname.status === 0 && (process.platform !== "win32" || /^(MINGW|MSYS|CYGWIN)/u.test(uname.stdout));
const skip = !hasBash && !ci ? "bash is not installed" : false;

interface Step {
  readonly id: string;
  readonly text: string;
  readonly condition: string;
  readonly upload: boolean;
  readonly continues: boolean;
}

/** The steps of the action, in their order. */
const steps: readonly Step[] = action.split("\n    - id: ").slice(1).map((text) => ({
  id: text.slice(0, text.indexOf("\n")),
  text,
  condition: /\n {6}if: \$\{\{ (.*) \}\}\n/u.exec(text)?.[1] ?? "",
  upload: text.includes("uses: actions/upload-artifact@"),
  continues: text.includes("\n      continue-on-error: true\n"),
}));

type Outcome = "success" | "failure" | "skipped";

/** This function starts the steps as the runner does. `uploads` has the outcome of each upload that starts. */
function play(uploads: readonly Outcome[], { cancelled = false, wait = "success" as Outcome } = {}): { ran: string[]; failed: boolean } {
  const left = [...uploads];
  const state: Record<string, { outcome: Outcome }> = {};
  const ran: string[] = [];
  let failed = false;
  for (const { id, condition, upload, continues } of steps) {
    // The operators of these conditions have the same meaning in JavaScript.
    if (runInNewContext(condition, { steps: state, cancelled: () => cancelled }) !== true) {
      state[id] = { outcome: "skipped" };
      continue;
    }
    ran.push(id);
    const outcome = upload ? left.shift() : wait;
    assert.ok(outcome !== undefined, `The step ${id} started one more upload than the case has.`);
    state[id] = { outcome };
    if (outcome === "failure" && !continues) failed = true;
  }
  return { ran, failed };
}

describe("upload-retry: the tries", () => {
  it("uploads one time when the first try passes", () => {
    assert.deepEqual(play(["success"]), { ran: ["first"], failed: false });
  });

  it("passes when the second or the third try passes", () => {
    assert.deepEqual(play(["failure", "success"]), { ran: ["first", "wait_second", "second"], failed: false });
    assert.deepEqual(play(["failure", "failure", "success"]), { ran: ["first", "wait_second", "second", "wait_third", "third"], failed: false });
  });

  it("fails when each of the 3 tries fails", () => {
    assert.equal(play(["failure", "failure", "failure"]).failed, true);
  });

  it("fails with no second upload when the wait fails, for example on a bad input", () => {
    assert.deepEqual(play(["failure"], { wait: "failure" }), { ran: ["first", "wait_second"], failed: true });
  });

  it("starts nothing in a cancelled job", () => {
    assert.deepEqual(play([], { cancelled: true }).ran, []);
  });

  it("gives each try the same pinned action and the same inputs", () => {
    const uploads = steps.filter(({ upload }) => upload).map(({ text }) => text.slice(text.indexOf("      uses: ")).split("\n").filter((line) => /^ {6,8}\S/u.test(line) && !line.trim().startsWith("#")).join("\n"));
    assert.equal(uploads.length, 3);
    assert.equal(new Set(uploads).size, 1);
    assert.match(uploads[0] ?? "", /uses: actions\/upload-artifact@[0-9a-f]{40} # v/u);
    for (const input of ["name", "path", "if-no-files-found", "retention-days", "compression-level", "include-hidden-files", "overwrite"]) {
      assert.ok(uploads[0]?.includes(`\n        ${input}: \${{ inputs.${input} }}`), `Each try gets the input ${input}.`);
    }
  });

  // Two jobs with one name are a fault of the workflow. A default of true deletes the records of the first job.
  it("does not replace an artifact of the same name by default", () => {
    assert.match(action, /\n {2}overwrite:\n(?: {4}.*\n)*? {4}default: "false"\n/u);
  });
});

const dirs: string[] = [];
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

/** This function starts wait.sh with a sleep that only writes its time, and gives the log, the outputs and the summary. */
function wait(env: Readonly<Record<string, string>>): { status: number | null; log: string; output: string; summary: string } {
  const dir = mkdtempSync(join(tmpdir(), "upload-retry-"));
  dirs.push(dir);
  // The working directory of the script is the folder, so the names of the files have no path of the OS.
  for (const file of ["output", "summary"]) writeFileSync(join(dir, file), "");
  writeFileSync(join(dir, "wait.sh"), readFileSync(join(actionDir, "wait.sh"), "utf8").replaceAll("\r\n", "\n"));
  const result = spawnSync("bash", ["-c", 'sleep() { echo "slept $1"; }; export -f sleep; bash wait.sh'], {
    cwd: dir,
    encoding: "utf8",
    env: { PATH: process.env["PATH"], NAME: "lab-a-1", GITHUB_OUTPUT: "output", GITHUB_STEP_SUMMARY: "summary", ...env },
  });
  return { status: result.status, log: `${result.stdout}${result.stderr}`, output: readFileSync(join(dir, "output"), "utf8"), summary: readFileSync(join(dir, "summary"), "utf8") };
}

describe("upload-retry: the wait", { skip }, () => {
  it("waits, warns, and gives the number of the next try", () => {
    const run = wait({ WAIT_SECONDS: "15", TRY: "2" });
    assert.equal(run.status, 0, run.log);
    assert.match(run.log, /^::warning title=upload-retry::The upload of the artifact lab-a-1 failed\. Try 2 of 3 starts in 15 s\.$/mu);
    assert.match(run.log, /^slept 15$/mu);
    assert.equal(run.output, "try=2\n");
    assert.match(run.summary, /`lab-a-1` failed\. Try 2 of 3/u);
  });

  it("waits 3 times as long before the third try, and reads 08 as 8", () => {
    assert.match(wait({ WAIT_SECONDS: "15", TRY: "3" }).log, /^slept 45$/mu);
    assert.match(wait({ WAIT_SECONDS: "08", TRY: "2" }).log, /^slept 8$/mu);
  });

  it("refuses a wait that is not a number", () => {
    for (const bad of ["", "-1", "1.5", "a[$(echo 1)]"]) {
      const run = wait({ WAIT_SECONDS: bad, TRY: "2" });
      assert.equal(run.status, 1, `${bad}: ${run.log}`);
      assert.match(run.log, /^::error title=upload-retry::/mu);
    }
  });
});
