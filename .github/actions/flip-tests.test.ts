// The step of the action flip-tests, with a fake npx that keeps its arguments: the version, the arguments and the exit code.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { after, describe, it } from "node:test";
import { parse } from "yaml";

interface Action {
  readonly inputs: Readonly<Record<string, { readonly default?: string; readonly required?: boolean }>>;
  readonly runs: { readonly steps: readonly { readonly run: string; readonly env: Readonly<Record<string, string>> }[] };
}

const action = parse(readFileSync(join(import.meta.dirname, "flip-tests", "action.yml"), "utf8")) as Action;
const step = action.runs.steps[0]!;
const temp = mkdtempSync(join(tmpdir(), "flip-action-"));
after(() => rmSync(temp, { recursive: true, force: true }));
const log = join(temp, "arguments.txt");
writeFileSync(join(temp, "npx"), `#!/usr/bin/env bash\nprintf '%s\\n' "$@" > "$LOG"\nexit "$CODE"\n`, { mode: 0o755 });

/** This function runs the step with the defaults of the action and the given inputs, and gives its code and the arguments of npx. */
function run(inputs: Readonly<Record<string, string>>, code = 0): { readonly status: number | null; readonly args?: readonly string[]; readonly output: string } {
  rmSync(log, { force: true });
  const env = Object.fromEntries(
    Object.entries(step.env).map(([name, value]) => {
      const input = /^\$\{\{ inputs\.([\w-]+) \}\}$/u.exec(value)?.[1];
      assert.ok(input !== undefined && input in action.inputs, `${name} does not take an input of the action: ${value}`);
      return [name, inputs[input] ?? action.inputs[input]?.default ?? ""];
    }),
  );
  const child = spawnSync("bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", step.run], {
    encoding: "utf8",
    env: { ...process.env, ...env, LOG: log, CODE: String(code), PATH: `${temp}${delimiter}${process.env["PATH"] ?? ""}` },
  });
  return { status: child.status, output: child.stdout, ...(existsSync(log) ? { args: readFileSync(log, "utf8").trimEnd().split("\n") } : {}) };
}

describe("the action flip-tests", { skip: process.platform === "win32" ? "the fake npx is a shell script" : false }, () => {
  it("starts the bin of the exact version with the defaults", () => {
    const { status, args } = run({ "testkit-version": "0.2.18" });
    assert.equal(status, 0);
    assert.deepEqual(args, ["--yes", "--package", "@mark1russell7/rigor-testkit@0.2.18", "--", "rigor-flip", "--file", "flips.json", "--timeout-minutes", "20"]);
  });

  it("gives the name of one gate as one argument, also with spaces and a quote", () => {
    const { args } = run({ "testkit-version": "1.0.0", file: "ci/flips.json", only: `the "size" of $HOME`, "timeout-minutes": "5" });
    assert.deepEqual(args?.slice(5), ["--file", "ci/flips.json", "--timeout-minutes", "5", "--only", `the "size" of $HOME`]);
  });

  it("fails with the bin when a flip does not hold", () => {
    assert.equal(run({ "testkit-version": "0.2.18" }, 1).status, 1);
  });

  it("refuses a version that is not exact, and starts nothing", () => {
    assert.equal(action.inputs["testkit-version"]?.required, true);
    for (const version of ["", "latest", "^0.2.18", "0.2.18 --help"]) {
      const { status, args, output } = run({ "testkit-version": version });
      assert.equal(status, 1);
      assert.equal(args, undefined);
      assert.match(output, /^::error title=flip::Give testkit-version as an exact version/u);
    }
  });
});
