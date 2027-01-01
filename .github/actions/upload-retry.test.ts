// Tests the action "upload-retry" (upload-retry/action.yml). It decides the steps from their conditions, with a list of
// outcomes of the uploads, and it starts the script wait.ts. It does not start actions/upload-artifact.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { runInNewContext } from "node:vm";
import { plan } from "./upload-retry/wait.ts";

const actionDir = join(import.meta.dirname, "upload-retry");
const action = readFileSync(join(actionDir, "action.yml"), "utf8").replaceAll("\r\n", "\n");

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

describe("upload-retry: the wait", () => {
  it("waits, warns, and gives the number of the next try", () => {
    assert.deepEqual(plan({ NAME: "lab-a-1", WAIT_SECONDS: "15", TRY: "2" }), {
      seconds: 15,
      output: "try=2\n",
      warning: "The upload of the artifact lab-a-1 failed. Try 2 of 3 starts in 15 s.",
      summary: "The upload of the artifact `lab-a-1` failed. Try 2 of 3 started after 15 s.\n",
    });
  });

  it("waits 3 times as long before the third try, and reads 08 as 8", () => {
    const seconds = (WAIT_SECONDS: string, TRY: string): unknown => ({ ...plan({ NAME: "a", WAIT_SECONDS, TRY }) } as { seconds?: number }).seconds;
    assert.equal(seconds("15", "3"), 45);
    assert.equal(seconds("08", "2"), 8);
  });

  it("refuses a wait that is not a number, and a try that the action does not have", () => {
    for (const bad of ["", "-1", "1.5", "1000", "a[$(echo 1)]"]) assert.ok("error" in plan({ NAME: "a", WAIT_SECONDS: bad, TRY: "2" }), bad);
    for (const bad of ["", "1", "4"]) assert.ok("error" in plan({ NAME: "a", WAIT_SECONDS: "1", TRY: bad }), bad);
  });

  it("starts as the step starts it: the log, the output, the summary and the exit code", () => {
    const dir = mkdtempSync(join(tmpdir(), "upload-retry-"));
    try {
      const start = (WAIT_SECONDS: string): { status: number | null; stdout: string } => {
        for (const file of ["output", "summary"]) writeFileSync(join(dir, file), "");
        // Two lines in the name: the second line must not start a workflow command of its own
        return spawnSync(process.execPath, [join(actionDir, "wait.ts")], {
          encoding: "utf8",
          env: { ...process.env, NAME: "lab\n::error::x", WAIT_SECONDS, TRY: "3", GITHUB_OUTPUT: join(dir, "output"), GITHUB_STEP_SUMMARY: join(dir, "summary") },
        });
      };
      const passed = start("0");
      assert.equal(passed.status, 0, passed.stdout);
      assert.equal(passed.stdout, "::warning title=upload-retry::The upload of the artifact lab%0A::error::x failed. Try 3 of 3 starts in 0 s.\n");
      assert.equal(readFileSync(join(dir, "output"), "utf8"), "try=3\n");
      assert.match(readFileSync(join(dir, "summary"), "utf8"), /failed\. Try 3 of 3 started after 0 s\.\n$/u);
      const refused = start("soon");
      assert.equal(refused.status, 1);
      assert.match(refused.stdout, /^::error title=upload-retry::/u);
      assert.equal(readFileSync(join(dir, "output"), "utf8"), "");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
