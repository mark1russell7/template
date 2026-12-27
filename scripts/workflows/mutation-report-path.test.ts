// The path of the report that reusable-mutation.yml uploads. With the working directory "." and a package in the root, the
// path was ././reports/mutation/. The action upload-artifact refuses a "." after the first part of a path, so the run
// had no report. These tests start the step Stryker with a fake pnpm, and read its output "reports". The step needs bash, so these tests do not start on Windows.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { after, describe, it } from "node:test";
import { parseWorkflow } from "../../packages/conventions/src/workflow.ts";
import { runBlock } from "./run-block.ts";

const root = join(import.meta.dirname, "..", "..");
const text = readFileSync(join(root, ".github", "workflows", "reusable-mutation.yml"), "utf8");
const steps = parseWorkflow("reusable-mutation.yml", text).jobs.find((job) => job.id === "mutate")?.steps ?? [];

const folder = mkdtempSync(join(tmpdir(), "mutation-report-path-"));
after(() => {
  rmSync(folder, { recursive: true, force: true });
});

/** A fake pnpm: "pnpm exec rigor-mutation dir <selection> --lane <lane>" gives the folder of the package, and Stryker passes. */
writeFileSync(join(folder, "pnpm"), '#!/usr/bin/env bash\nif [ "$2 $3" = "rigor-mutation dir" ]; then echo "$FAKE_DIR"; fi\n');
chmodSync(join(folder, "pnpm"), 0o755);

let runs = 0;
/** This function starts the step for a package in `dir` of the working directory, and gives the path of the report. */
function reportsOf(workingDirectory: string, dir: string): string | undefined {
  runs += 1;
  const work = join(folder, `run-${String(runs)}`);
  mkdirSync(join(work, dir), { recursive: true });
  const output = join(work, "output.txt");
  writeFileSync(output, "");
  const result = spawnSync("bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", runBlock(text, "      - name: Stryker\n")], {
    cwd: work,
    encoding: "utf8",
    env: {
      PATH: [folder, dirname(process.execPath), process.env["PATH"] ?? ""].join(delimiter),
      FAKE_DIR: dir,
      WORKING_DIRECTORY: workingDirectory,
      SELECTION: "demo",
      LANE: "mutation.json",
      CONCURRENCY: "2",
      STOP_MINUTES: "5",
      TIMEOUT_MINUTES: "30",
      DRY_RUN: "false",
      CHANGED: "",
      GITHUB_OUTPUT: output,
      GITHUB_STEP_SUMMARY: join(work, "summary.md"),
      RUNNER_TEMP: work,
    },
  });
  assert.equal(result.status, 0, result.stderr);
  return /^reports=(.*)$/m.exec(readFileSync(output, "utf8"))?.[1];
}

describe("reusable-mutation.yml: the path of the report", { skip: process.platform === "win32" ? "the step needs bash" : false }, () => {
  it("has no . part for a package in the root, and names the folder of each other package", () => {
    assert.equal(reportsOf(".", "."), "reports/mutation/");
    assert.equal(reportsOf(".", "packages/demo"), "packages/demo/reports/mutation/");
    assert.equal(reportsOf("sub", "."), "sub/reports/mutation/");
    assert.equal(reportsOf("./sub/", "packages/demo"), "sub/packages/demo/reports/mutation/");
  });

  it("the upload reads only the output of the step Stryker", () => {
    const stryker = steps.find((step) => step.label === "Stryker");
    const upload = steps.find((step) => step.label === "Mutation report");
    assert.equal(stryker?.env["WORKING_DIRECTORY"], "${{ inputs.working-directory }}");
    assert.equal(upload?.with["path"], "${{ steps.stryker.outputs.reports }}");
    assert.match(upload?.if ?? "", /steps\.stryker\.outputs\.reports != ''/u);
  });
});
