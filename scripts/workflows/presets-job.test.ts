// Tests of the loop of the job presets of ci.yml: it tests each preset, also after a failure of one, and it tries again
// after a registry lag. It also checks that the wraps gate of each package fails on an export with no procedure. The loop starts with a fake pnpm, git, node and sleep first on the PATH.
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

// pnpm fails for the call in FAIL. For the call in LAG, it fails LAGS times with the error of a registry lag. The add makes
// the entry of the package. The gate fails with 1 on `shout` before `wraps` writes it to the manifest, and on `each`. The
// variable GATE gives the gate another exit code: 0 is a gate that sees nothing, and 2 is a gate that cannot start.
const PNPM = `#!/usr/bin/env bash
echo "pnpm $*" >> "$CALLS"
if [ "$1 $2" = "package add" ]; then
  mkdir -p "packages/$3/src"; echo "export const a = 1;" > "packages/$3/src/index.ts"
  case "$3" in demo-node | demo-node-cjs | demo-ts) touch "packages/$3/vitest.mutation.config.ts"; echo "$3" > lane ;; esac
fi
if [ "$*" = "$LANE_FAIL" ]; then exit 1; fi
if [ "$1 $2 $3" = "exec rigor-mutation list" ]; then if [ -n "$LANE_RUNS" ]; then echo "$LANE_RUNS"; else cat lane; fi; exit 0; fi
if [ "$1" = "--dir" ]; then
  if [ "$*" = "$BROKEN" ]; then exit "$GATE"; fi
  if [ "$3" = wraps ]; then sed -n 's/^export function \\([a-z]*\\)(text.*/"\\1"/p' "$2/src/index.ts" > "$2/src/manifest.ts"; if grep -q "function each" "$2/src/index.ts"; then exit 1; fi; exit 0; fi
  if grep -q '"shout"' "$2/src/manifest.ts" 2>/dev/null; then exit 0; fi
  exit 1
fi
if [ "$*" = "$LAG" ] && [ "$(grep -cx "pnpm $*" "$CALLS")" -le "$LAGS" ]; then echo ERR_PNPM_FETCH_404; exit 1; fi
if [ "$*" = "$FAIL" ]; then exit 1; fi
`;

function start(env: Readonly<Record<string, string>>): { status: number | null; output: string; calls: string[] } {
  const folder = mkdtempSync(join(temp, "case-"));
  const bin = join(folder, "bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "pnpm"), PNPM);
  for (const name of ["git", "sleep"]) writeFileSync(join(bin, name), "#!/usr/bin/env bash\n");
  // The script npm-read.ts gives the code in EXPLAIN: 0 is a no read, and 1 is a failure
  writeFileSync(join(bin, "node"), `#!/usr/bin/env bash\nif [ "$1 $2" = "scripts/workflows/npm-read.ts explain" ]; then grep -q ERR_PNPM_FETCH_404 "$3" && exit "$EXPLAIN"; exit 1; fi\n`);
  for (const name of ["pnpm", "git", "node", "sleep"]) chmodSync(join(bin, name), 0o755);
  const calls = join(folder, "calls");
  writeFileSync(calls, "");
  const run = spawnSync("bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", step], {
    cwd: folder,
    encoding: "utf8",
    env: { ...process.env, PATH: `${bin}${delimiter}${process.env["PATH"] ?? ""}`, PRESETS: presets.join(" "), RUNNER_TEMP: folder, CALLS: calls, FAIL: "", LAG: "", LAGS: "1", EXPLAIN: "1", BROKEN: "", GATE: "", LANE_FAIL: "", LANE_RUNS: "", ...env },
  });
  return { status: run.status, output: run.stdout + run.stderr, calls: readFileSync(calls, "utf8").trim().split("\n") };
}

/** The presets of a library. Only these have a mutation lane. */
const LIBRARIES = ["node", "node-cjs", "ts"];
const LIST = "exec rigor-mutation list --runs --lane mutation.json";
const LOAD = "exec rigor-mutation load-check --lane mutation.json";

/** The calls of a preset that passes: the add, the two checks, the two of the lane of a library and the three calls of the wraps gate. */
const passed = (preset: string): string[] => [
  `pnpm package add demo-${preset} --preset=${preset}`,
  `pnpm --filter @template/demo-${preset} typecheck`,
  `pnpm --filter @template/demo-${preset} test`,
  ...(LIBRARIES.includes(preset) ? [`pnpm ${LIST}`, `pnpm ${LOAD}`] : []),
  `pnpm --dir packages/demo-${preset} exec procedures-wraps check`,
  `pnpm --dir packages/demo-${preset} wraps`,
  `pnpm --dir packages/demo-${preset} wraps`,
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

  it("fails the preset when its wraps gate passes an export with no procedure, or cannot start", () => {
    const check = "--dir packages/demo-ts exec procedures-wraps check";
    for (const code of ["0", "2"]) {
      const { status, output, calls } = start({ BROKEN: check, GATE: code });
      assert.equal(status, 1, output);
      assert.match(output, new RegExp(`^::error title=presets::The wraps gate ended with ${code}, not 1: pnpm ${check}$`, "mu"));
      assert.match(output, /^::error title=presets::These presets failed: ts$/mu);
      assert.deepEqual(calls, presets.flatMap((preset) => (preset === "ts" ? passed(preset).slice(0, 6) : passed(preset))));
    }
    // `pnpm wraps` with no fault for the export `each`: the gate does not ask for the list entry
    const { status, output } = start({ BROKEN: "--dir packages/demo-vite wraps", GATE: "0" });
    assert.equal(status, 1, output);
  });

  it("fails a library whose lane is not in the list of the mutation runs, or whose lane has a fault", () => {
    const other = start({ LANE_RUNS: "demo-ts-other" });
    assert.equal(other.status, 1, other.output);
    assert.match(other.output, /^::error title=presets::The list of the mutation runs does not have demo-ts\.$/mu);
    assert.match(other.output, /^::error title=presets::These presets failed: node node-cjs ts$/mu);
    for (const call of [LIST, LOAD]) {
      const { status, output } = start({ LANE_FAIL: call });
      assert.equal(status, 1, call);
      assert.match(output, /^::error title=presets::These presets failed: node node-cjs ts$/mu);
    }
  });

  it("tries the add again after a registry lag, and not after another failure", () => {
    const lag = start({ LAG: "package add demo-vite --preset=vite" });
    assert.equal(lag.status, 0, lag.output);
    assert.equal(lag.calls.filter((call) => call === passed("vite")[0]).length, 2);
    const always = { LAG: "package add demo-vite --preset=vite", LAGS: "9" };
    const unread = start({ ...always, EXPLAIN: "0" });
    assert.equal(unread.status, 0, unread.output);
    assert.match(unread.output, /^::warning title=presets::No read of these presets, because npm has only a part of a release: vite$/mu);
    assert.deepEqual(unread.calls, presets.flatMap((preset) => (preset === "vite" ? Array.from({ length: 5 }, () => passed("vite")[0]) : passed(preset))));
    const lacks = start({ ...always, EXPLAIN: "1" });
    assert.equal(lacks.status, 1);
    assert.match(lacks.output, /^::error title=presets::These presets failed: vite$/mu);
    const fail = start({ FAIL: "package add demo-vite --preset=vite" });
    assert.equal(fail.status, 1);
    assert.equal(fail.calls.filter((call) => call === passed("vite")[0]).length, 1);
  });

  it("the validator of Renovate starts through the script that tells a late release from a fault", () => {
    assert.match(ci, /run: node scripts\/workflows\/npm-read\.ts run -- npx --yes --package "renovate@\$\{RENOVATE_VERSION\}" -- renovate-config-validator --strict/u);
  });
});
