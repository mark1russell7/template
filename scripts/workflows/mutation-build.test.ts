// The tests of the input build of reusable-mutation.yml. A package can import the build of a different package of the
// same repository. A checkout has no build, so the dry run of Stryker fails before the first mutant. The step Build of
// the job mutate starts the command of the input before Stryker. These tests read the workflow, and start the step with
// bash and a fake pnpm. The step needs bash, so the tests of the step do not start on Windows.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { after, before, describe, it } from "node:test";
import { parse } from "yaml";
import { runBlock } from "./run-block.ts";

const root = join(import.meta.dirname, "..", "..");
const text = readFileSync(join(root, ".github", "workflows", "reusable-mutation.yml"), "utf8");

interface Step {
  readonly name?: string;
  readonly uses?: string;
  readonly if?: string;
  readonly env?: Record<string, string>;
}
interface Workflow {
  readonly on: { readonly workflow_call: { readonly inputs: Record<string, { type: string; default: unknown }> } };
  readonly jobs: Record<string, { readonly steps: readonly Step[] }>;
}

const reusable = parse(text) as Workflow;
const steps = reusable.jobs["mutate"]?.steps ?? [];
const indexOf = (find: (step: Step) => boolean, what: string): number => {
  const index = steps.findIndex(find);
  assert.ok(index >= 0, `The job mutate has the step ${what}.`);
  return index;
};

describe("reusable-mutation.yml: the input build", () => {
  it("is a string with the default empty", () => {
    assert.deepEqual(reusable.on.workflow_call.inputs["build"], { ...reusable.on.workflow_call.inputs["build"], type: "string", default: "" });
  });

  it("the step Build starts after the install and before Stryker", () => {
    const install = indexOf((step) => step.uses?.includes("/actions/pnpm-install@") === true, "pnpm-install");
    const build = indexOf((step) => step.name === "Build", "Build");
    const stryker = indexOf((step) => step.name === "Stryker", "Stryker");
    assert.ok(install < build && build < stryker, `The order is install ${String(install)}, Build ${String(build)}, Stryker ${String(stryker)}.`);
  });

  it("the step Build starts only with a command, and it gets the command from the environment", () => {
    const build = steps[indexOf((step) => step.name === "Build", "Build")];
    assert.equal(build?.if, "${{ inputs.build != '' }}");
    assert.equal(build?.env?.["BUILD"], "${{ inputs.build }}");
    // An expression of an input in the script text is a script injection. The script reads the variable BUILD only.
    assert.doesNotMatch(runBlock(text, "      - name: Build\n"), /\$\{\{/u);
  });
});

/** A fake pnpm: "pnpm exec rigor-mutation dir <selection> --lane <lane>" gives the folder of the selection. */
const FAKE_PNPM = [
  "#!/usr/bin/env bash",
  'printf "%s\\n" "$*" >> "$FAKE/pnpm.log"',
  'if [ "$1 $2 $3" = "exec rigor-mutation dir" ]; then echo "packages/demo"; exit 0; fi',
  "exit 1",
  "",
].join("\n");

describe("the step Build of the job mutate", { skip: process.platform === "win32" ? "the step needs bash" : false }, () => {
  const STEP = runBlock(text, "      - name: Build\n");
  let folder = "";
  let runs = 0;

  before(() => {
    folder = mkdtempSync(join(tmpdir(), "mutation-build-"));
    mkdirSync(join(folder, "bin"));
    writeFileSync(join(folder, "bin", "pnpm"), FAKE_PNPM);
    chmodSync(join(folder, "bin", "pnpm"), 0o755);
  });
  after(() => rmSync(folder, { recursive: true, force: true }));

  /** This function starts the step in a new folder with the command `build`. It gives the exit code and the folder. */
  const run = (build: string): { readonly status: number | null; readonly work: string; readonly log: string } => {
    runs += 1;
    const work = join(folder, `run-${String(runs)}`);
    mkdirSync(work);
    writeFileSync(join(folder, "pnpm.log"), "");
    const result = spawnSync("bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", STEP], {
      cwd: work,
      encoding: "utf8",
      env: {
        PATH: [join(folder, "bin"), dirname(process.execPath), process.env["PATH"] ?? ""].join(delimiter),
        FAKE: folder,
        BUILD: build,
        SELECTION: "demo.core",
        LANE: "mutation.json",
      },
    });
    return { status: result.status, work, log: `${result.stdout}${result.stderr}` };
  };

  it("gives the command the folder of the package of the selection in DIR", () => {
    const result = run('printf "%s\\n" "$DIR" > built.txt');
    assert.equal(result.status, 0, result.log);
    assert.equal(readFileSync(join(result.work, "built.txt"), "utf8"), "packages/demo\n");
    assert.equal(readFileSync(join(folder, "pnpm.log"), "utf8"), "exec rigor-mutation dir demo.core --lane mutation.json\n");
  });

  it("fails at the first command of the build that fails, so Stryker does not start", () => {
    const result = run("false; touch after.txt");
    assert.notEqual(result.status, 0, result.log);
    assert.equal(existsSync(join(result.work, "after.txt")), false, "the command after the failed command did not start");
  });

  it("fails when a command of a pipe fails", () => {
    const result = run("false | cat; touch after.txt");
    assert.notEqual(result.status, 0, result.log);
    assert.equal(existsSync(join(result.work, "after.txt")), false);
  });
});
