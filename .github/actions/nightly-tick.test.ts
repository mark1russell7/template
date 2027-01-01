// Tests tick.jq and the step of the action "nightly-tick". The runners of GitHub have jq. A computer with no jq skips
// the tests of tick.jq, but CI does not.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { parse } from "yaml";

const here = join(import.meta.dirname, "nightly-tick");
const hasJq = spawnSync("jq", ["--version"]).status === 0;
const skip = !hasJq && process.env["CI"] === undefined ? "jq is not installed" : false;
const hasBash = spawnSync("bash", ["-c", "true"]).status === 0;

type Job = { name: string; status: string; conclusion: string | null };
type Run = { id: number; created_at: string; jobs: Job[] };

/** This function gives the due and the reason of tick.jq for a tick at `now` of the run 9, with the runs `runs`. */
function tick(now: string, runs: readonly Run[], after = "07:35", job = "start-gate"): { due: string; reason: string } {
  const input = JSON.stringify({ now, after, self: 9, job, runs });
  const result = spawnSync("jq", ["-r", "-f", join(here, "tick.jq")], { input, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  const [due = "", reason = ""] = result.stdout.trim().split("\t");
  return { due, reason };
}

const job = (name: string, status: string, conclusion: string | null): Job => ({ name, status, conclusion });
const run = (id: number, at: string, ...jobs: Job[]): Run => ({ id, created_at: at, jobs });
const plan = (conclusion: string | null, status = "completed"): Job => job("start-gate / plan", status, conclusion);

describe("nightly-tick: tick.jq", { skip }, () => {
  it("gives false before the time of the night run of the UTC day", () => {
    assert.equal(tick("2026-12-04T07:34:59Z", []).due, "false");
  });

  it("gives true at the first tick after the time when no run of the day ran the job", () => {
    const { due, reason } = tick("2026-12-04T08:35:10Z", []);
    assert.equal(due, "true");
    assert.match(reason, /2026-12-04T07:35:00Z/);
  });

  // On 12-01 and 12-04 GitHub dropped the cron 35 7 of a workflow. The tick of 08:35 then starts the night run.
  it("gives true when the runs of the day skipped the job", () => {
    assert.equal(tick("2026-12-04T09:35:00Z", [run(7, "2026-12-04T08:35:20Z", plan("skipped"), job("changes", "completed", "success"))]).due, "true");
  });

  it("gives false after a run of the day that passed, failed or still runs the job", () => {
    for (const ran of [plan("success"), plan("failure"), plan("timed_out"), plan(null, "in_progress"), plan(null, "queued")]) {
      const { due, reason } = tick("2026-12-04T10:35:00Z", [run(7, "2026-12-04T08:35:20Z", ran)]);
      assert.equal(due, "false", JSON.stringify(ran));
      assert.match(reason, /The run 7 /);
    }
  });

  it("starts the night run again after a cancel, because a cancel decides nothing", () => {
    assert.equal(tick("2026-12-04T10:35:00Z", [run(7, "2026-12-04T08:35:20Z", plan("cancelled"))]).due, "true");
  });

  it("does not count this run, a run before the time, or a job with a longer name", () => {
    const runs = [
      run(9, "2026-12-04T08:35:20Z", plan("success")),
      run(6, "2026-12-04T06:35:20Z", plan("success")),
      run(7, "2026-12-04T08:35:20Z", job("start-gate-tail / plan", "completed", "success")),
    ];
    assert.equal(tick("2026-12-04T08:36:00Z", runs).due, "true");
  });

  it("counts the job by its own name, and each job of a shared workflow by its prefix", () => {
    assert.equal(tick("2026-12-04T08:36:00Z", [run(7, "2026-12-04T08:00:00Z", job("measure", "completed", "success"))], "07:35", "measure").due, "false");
    assert.equal(tick("2026-12-04T08:36:00Z", [run(7, "2026-12-04T08:00:00Z", job("start-gate / lab (a, 1)", "completed", "failure"))]).due, "false");
  });
});

describe("nightly-tick: the step", () => {
  type Step = { id?: string; run?: string };
  const action = parse(readFileSync(join(here, "action.yml"), "utf8")) as {
    inputs: Record<string, { required?: boolean }>;
    outputs: Record<string, { value?: string }>;
    runs: { steps: Step[] };
  };
  const step = action.runs.steps.find((s) => s.id === "tick");
  const start = (env: Record<string, string>): { status: number | null; out: string; output: string } => {
    const output = join(mkdtempSync(join(tmpdir(), "nightly-tick-")), "output");
    const result = spawnSync("bash", ["-c", `: > "$GITHUB_OUTPUT"; ${step?.run ?? "exit 2"}`], { env: { ...process.env, GITHUB_OUTPUT: output, GH_TOKEN: "", ...env }, encoding: "utf8" });
    return { status: result.status, out: result.stdout, output: readFileSync(output, "utf8") };
  };

  it("has the inputs after and job, and gives the output due of the step tick", () => {
    assert.equal(action.inputs["after"]?.required, true);
    assert.equal(action.inputs["job"]?.required, true);
    assert.equal(action.outputs["due"]?.value, "${{ steps.tick.outputs.due }}");
  });

  it("gives true with no read for each event other than a schedule", { skip: hasBash ? false : "bash is not installed" }, () => {
    for (const event of ["push", "pull_request", "workflow_dispatch"]) {
      const { status, output } = start({ EVENT: event, AFTER: "", JOB: "" });
      assert.equal(status, 0, event);
      assert.equal(output, "due=true\n", event);
    }
  });

  it("fails a schedule tick with a wrong time or no job, so a wrong input does not hide the night run", { skip: hasBash ? false : "bash is not installed" }, () => {
    for (const [after, name] of [["7:35", "start-gate"], ["24:00", "start-gate"], ["07:35 ", "start-gate"], ["07:35", ""]]) {
      const { status, out } = start({ EVENT: "schedule", AFTER: after ?? "", JOB: name ?? "" });
      assert.equal(status, 1, `${after}|${name}`);
      assert.match(out, /^::error title=nightly-tick::/m);
    }
  });
});
