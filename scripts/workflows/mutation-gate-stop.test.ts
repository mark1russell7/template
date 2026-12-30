// The tests of the time limit of the gate of reusable-mutation.yml. GitHub cancels a job at its time limit. A cancelled run is not
// a red run, so its owner gets no notice. The step Gate stops its command before that limit, and the job fails. The first tests start
// the step with bash and a fake pnpm. The step needs bash and timeout, so they do not start on Windows.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { after, before, describe, it } from "node:test";
import { parse } from "yaml";
import { runBlock } from "./run-block.ts";

const text = readFileSync(join(import.meta.dirname, "..", "..", ".github", "workflows", "reusable-mutation.yml"), "utf8");
const gate = (parse(text) as { readonly jobs: Record<string, { readonly "timeout-minutes": number; readonly steps: readonly { readonly name?: string; readonly "timeout-minutes"?: number; readonly env?: Record<string, string> }[] }> }).jobs["gate"];

describe("the step Gate of the job gate", { skip: process.platform === "linux" ? false : "the step needs bash and timeout" }, () => {
  const STEP = runBlock(text, "      - name: Gate\n");
  let folder = "";

  before(() => {
    folder = mkdtempSync(join(tmpdir(), "mutation-gate-"));
    mkdirSync(join(folder, "bin"));
    writeFileSync(join(folder, "bin", "pnpm"), '#!/usr/bin/env bash\nif [ -n "$HANG" ]; then sleep 60; fi\nexit "$CODE"\n');
    chmodSync(join(folder, "bin", "pnpm"), 0o755);
  });
  after(() => rmSync(folder, { recursive: true, force: true }));

  /** This function starts the step with a fake command. It gives the exit code, the log and the summary. */
  const run = (env: Record<string, string>): { readonly status: number | null; readonly log: string; readonly summary: string } => {
    const summary = join(folder, "summary.md");
    writeFileSync(summary, "");
    const result = spawnSync("bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", STEP], {
      cwd: folder,
      encoding: "utf8",
      timeout: 30_000,
      env: {
        PATH: [join(folder, "bin"), dirname(process.execPath), process.env["PATH"] ?? ""].join(delimiter),
        SELECTIONS: '["demo.core","demo.rest"]',
        LANE: "mutation.json",
        REPORTS: join(folder, "reports"),
        REPORT_ONLY: "false",
        TEST_COUNTS: "",
        GITHUB_STEP_SUMMARY: summary,
        RUNNER_TEMP: folder,
        GATE_STOP: "10s",
        HANG: "",
        CODE: "0",
        ...env,
      },
    });
    return { status: result.status, log: `${result.stdout}${result.stderr}`, summary: readFileSync(summary, "utf8") };
  };

  for (const reportOnly of ["false", "true"]) {
    it(`fails with an error when its command does not end, with report-only ${reportOnly}`, () => {
      const result = run({ HANG: "yes", GATE_STOP: "1s", REPORT_ONLY: reportOnly });
      assert.equal(result.status, 1, result.log);
      assert.match(result.log, /::error title=Mutation gate: no verdict::The gate stopped after 1s, before it read 2 selections\./);
      assert.match(result.summary, /It gives no verdict/);
    });
  }

  it("keeps the verdict of a command that ends", () => {
    assert.equal(run({ CODE: "0" }).status, 0);
    assert.equal(run({ CODE: "1" }).status, 1);
    assert.equal(run({ CODE: "1", REPORT_ONLY: "true" }).status, 0);
  });
});

describe("the time limits of the job gate", () => {
  const steps = gate?.steps ?? [];

  it("each step has its own limit, and their sum is below the limit of the job, so GitHub fails a step and does not cancel the job", () => {
    assert.ok(gate !== undefined && steps.length > 0);
    for (const step of steps) assert.equal(typeof step["timeout-minutes"], "number", JSON.stringify(step));
    const sum = steps.reduce((total, step) => total + (step["timeout-minutes"] ?? 0), 0);
    assert.ok(sum < gate["timeout-minutes"], `the steps can take ${sum} minutes, and the job stops after ${gate["timeout-minutes"]}`);
  });

  it("the command of the gate stops before the limit of its step, so the summary tells that there is no verdict", () => {
    const step = steps.find((each) => each.name === "Gate");
    const stop = /^(\d+)m$/.exec(step?.env?.["GATE_STOP"] ?? "");
    assert.ok(stop !== null);
    assert.ok(Number(stop[1]) < (step?.["timeout-minutes"] ?? 0));
  });
});
