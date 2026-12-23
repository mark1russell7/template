// Tests of the loop of the job presets of ci.yml: it tests each preset, also after a failure of one, and it tries again
// after a registry lag. The loop starts with a fake pnpm, git, node and sleep first on the PATH.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { after, describe, it } from "node:test";
import { runBlock } from "./run-block.ts";

const ci = readFileSync(resolve(import.meta.dirname, "..", "..", ".github/workflows/ci.yml"), "utf8");
const step = runBlock(ci, "      - name: Each preset makes a package that passes its typecheck and its tests\n");
const presets = (/\n {6}PRESETS: (.+)\n/u.exec(ci)?.[1] ?? "").split(" ");
const temp = mkdtempSync(join(tmpdir(), "presets-job-"));
after(() => rmSync(temp, { recursive: true, force: true }));

// pnpm fails for the call in FAIL. For the call in LAG, it fails one time with the error of a registry lag.
const PNPM = `#!/usr/bin/env bash
echo "pnpm $*" >> "$CALLS"
if [ "$*" = "$LAG" ] && [ "$(grep -cx "pnpm $*" "$CALLS")" = 1 ]; then echo ERR_PNPM_FETCH_404; exit 1; fi
if [ "$*" = "$FAIL" ]; then exit 1; fi
`;

function start(env: Readonly<Record<string, string>>): { status: number | null; output: string; calls: string[] } {
  const folder = mkdtempSync(join(temp, "case-"));
  const bin = join(folder, "bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "pnpm"), PNPM);
  for (const name of ["git", "node", "sleep"]) writeFileSync(join(bin, name), "#!/usr/bin/env bash\n");
  for (const name of ["pnpm", "git", "node", "sleep"]) chmodSync(join(bin, name), 0o755);
  const calls = join(folder, "calls");
  writeFileSync(calls, "");
  const run = spawnSync("bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", step], {
    cwd: folder,
    encoding: "utf8",
    env: { ...process.env, PATH: `${bin}${delimiter}${process.env["PATH"] ?? ""}`, PRESETS: presets.join(" "), RUNNER_TEMP: folder, CALLS: calls, FAIL: "", LAG: "", ...env },
  });
  return { status: run.status, output: run.stdout + run.stderr, calls: readFileSync(calls, "utf8").trim().split("\n") };
}

/** The three calls of a preset that passes. */
const passed = (preset: string): string[] => [
  `pnpm package add demo-${preset} --preset=${preset}`,
  `pnpm --filter @template/demo-${preset} typecheck`,
  `pnpm --filter @template/demo-${preset} test`,
];

describe("the loop of the job presets", { skip: process.platform === "win32" && process.env["CI"] === undefined ? "needs a POSIX bash" : false }, () => {
  it("adds each preset and starts its typecheck and its tests", () => {
    const { status, output, calls } = start({});
    assert.equal(status, 0, output);
    assert.equal(presets.length, 8);
    assert.deepEqual(calls, presets.flatMap(passed));
  });

  it("fails and names the preset when one check fails, after the other presets", () => {
    const { status, output, calls } = start({ FAIL: "--filter @template/demo-ts typecheck" });
    assert.equal(status, 1);
    assert.match(output, /^::error title=presets::These presets failed: ts$/mu);
    assert.deepEqual(calls, presets.flatMap((preset) => (preset === "ts" ? passed(preset).slice(0, 2) : passed(preset))));
  });

  it("tries the add again after a registry lag, and not after another failure", () => {
    const lag = start({ LAG: "package add demo-vite --preset=vite" });
    assert.equal(lag.status, 0, lag.output);
    assert.equal(lag.calls.filter((call) => call === passed("vite")[0]).length, 2);
    const fail = start({ FAIL: "package add demo-vite --preset=vite" });
    assert.equal(fail.status, 1);
    assert.equal(fail.calls.filter((call) => call === passed("vite")[0]).length, 1);
  });
});
