// Tests install.ts of the action pnpm-install: the inputs, the tries, the stop of a try at its limit and the output
// tries. The tries of `install` use fake work. The last tests start the script with a fake pnpm on the PATH.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { after, describe, it } from "node:test";
import { install, readInputs, type Inputs, type RunResult, type Work } from "./pnpm-install/install.ts";

const env = (change: Record<string, string> = {}): Record<string, string> => ({ ARGS: "--frozen-lockfile", MINUTES: "3", ATTEMPTS: "3", ...change });

/** A fake of the process work. It gives the results in order, and the last one repeats. */
function fake(results: readonly RunResult[]): { work: Work; runs: Array<{ command: string; limitMs: number }>; lines: string[] } {
  const runs: Array<{ command: string; limitMs: number }> = [];
  const lines: string[] = [];
  const work: Work = {
    run: async (command, limitMs) => {
      runs.push({ command: command.join(" "), limitMs });
      return results[Math.min(runs.length - 1, results.length - 1)]!;
    },
    log: (line) => {
      lines.push(line);
    },
  };
  return { work, runs, lines };
}

const PASS: RunResult = { code: 0, stopped: false };
const STALL: RunResult = { code: 124, stopped: true };
const FAIL: RunResult = { code: 1, stopped: false };

describe("the inputs of pnpm-install", () => {
  it("reads the arguments as words and the whole numbers", () => {
    assert.deepEqual(readInputs(env({ ARGS: "  --frozen-lockfile   --prefer-offline " })), {
      args: ["--frozen-lockfile", "--prefer-offline"],
      minutes: 3,
      attempts: 3,
    });
    assert.deepEqual(readInputs(env({ ARGS: "" })).args, []);
  });

  it("gives a word in quotes with no quotes, as a step run does", () => {
    assert.deepEqual(readInputs(env({ ARGS: `--filter "@x/app..." --filter '@x/dev' -F "a'b"` })).args, ["--filter", "@x/app...", "--filter", "@x/dev", "-F", "a'b"]);
    assert.deepEqual(readInputs(env({ ARGS: `--filter "@x/app` })).args, ["--filter", '"@x/app']);
  });

  it("refuses a limit or a number of tries that is not a whole number of 1 or more, and names the input", () => {
    assert.throws(() => readInputs(env({ MINUTES: "0" })), /timeout-minutes is "0"/);
    assert.throws(() => readInputs(env({ MINUTES: "2.5" })), /timeout-minutes/);
    assert.throws(() => readInputs(env({ ATTEMPTS: "" })), /attempts is ""/);
    assert.throws(() => readInputs(env({ ATTEMPTS: "three" })), /attempts/);
  });
});

describe("the tries of pnpm-install", () => {
  const inputs: Inputs = { args: ["--frozen-lockfile"], minutes: 3, attempts: 3 };

  it("starts one try with the limit of the input when the first try passes, and logs no annotation", async () => {
    const { work, runs, lines } = fake([PASS]);
    assert.deepEqual(await install(inputs, work), { code: 0, tries: 1 });
    assert.deepEqual(runs, [{ command: "pnpm install --frozen-lockfile", limitMs: 180_000 }]);
    assert.deepEqual(lines, []);
  });

  it("starts the next try after a stall, names the stall, and passes at the second try", async () => {
    const { work, runs, lines } = fake([STALL, PASS]);
    assert.deepEqual(await install(inputs, work), { code: 0, tries: 2 });
    assert.equal(runs.length, 2);
    assert.match(lines[0]!, /^::warning title=pnpm install::Try 1 of 3 .* reached its limit of 3 minutes and stopped\. A stalled fetch/);
    assert.match(lines[0]!, /One more try starts\.$/);
    assert.match(lines[1]!, /^::notice title=pnpm install::.* passed at try 2 of 3\.$/);
  });

  it("gives the exit code of a failed try, and fails after the last try with an error", async () => {
    const { work, runs, lines } = fake([FAIL, STALL, FAIL]);
    assert.deepEqual(await install(inputs, work), { code: 1, tries: 3 });
    assert.equal(runs.length, 3);
    assert.match(lines[0]!, /Try 1 of 3 .* ended with the exit code 1\. One more try starts\.$/);
    assert.match(lines[1]!, /Try 2 of 3 .* reached its limit/);
    assert.match(lines[2]!, /Try 3 of 3 .* ended with the exit code 1\.$/);
    assert.match(lines[3]!, /^::error title=pnpm install::"pnpm install --frozen-lockfile" failed 3 times\./);
  });

  it("counts a try that reached its limit as a failure, also with the exit code 0", async () => {
    const { work } = fake([{ code: 0, stopped: true }]);
    assert.deepEqual(await install({ ...inputs, attempts: 1 }, work), { code: 1, tries: 1 });
  });

  it("gives no argument after install when the input args is empty", async () => {
    const { work, runs } = fake([PASS]);
    await install({ args: [], minutes: 1, attempts: 1 }, work);
    assert.deepEqual(runs, [{ command: "pnpm install", limitMs: 60_000 }]);
  });
});

describe("the script of pnpm-install", () => {
  const script = fileURLToPath(new URL("./pnpm-install/install.ts", import.meta.url));
  const folder = mkdtempSync(join(tmpdir(), "pnpm-install-"));
  after(() => rmSync(folder, { recursive: true, force: true }));

  /** This function starts the script with a fake pnpm that exits with `code` and writes its arguments to a file. */
  const start = (code: number, change: Record<string, string>) => {
    const bin = mkdtempSync(join(folder, "bin-"));
    const calls = join(bin, "calls.txt");
    writeFileSync(join(bin, "pnpm"), `#!/bin/sh\necho "$*" >> "${calls}"\nexit ${code}\n`);
    chmodSync(join(bin, "pnpm"), 0o755);
    const output = join(bin, "output.txt");
    writeFileSync(output, "");
    const result = spawnSync(process.execPath, [script], {
      encoding: "utf8",
      env: { ...process.env, ...env(change), PATH: `${bin}${delimiter}${process.env["PATH"] ?? ""}`, GITHUB_OUTPUT: output },
    });
    const read = (file: string): string => {
      try {
        return readFileSync(file, "utf8");
      } catch {
        return "";
      }
    };
    return { result, calls: read(calls), output: read(output) };
  };

  it("exits 1 with an error for an incorrect input, and starts no install", () => {
    const { result, calls } = start(0, { ATTEMPTS: "0" });
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.match(result.stdout, /::error::The input attempts is "0"/);
    assert.equal(calls, "");
  });

  // The fake pnpm is a POSIX shell script, and the action starts each try with bash.
  const posix = process.platform !== "win32";

  it("starts pnpm install with the arguments, and writes tries=1", { skip: !posix }, () => {
    const { result, calls, output } = start(0, { ARGS: "--frozen-lockfile --prefer-offline" });
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.equal(calls, "install --frozen-lockfile --prefer-offline\n");
    assert.equal(output, "tries=1\n");
  });

  it("starts each try when pnpm fails, exits 1, and writes the number of tries", { skip: !posix }, () => {
    const { result, calls, output } = start(7, { ATTEMPTS: "2" });
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.equal(calls, "install --frozen-lockfile\ninstall --frozen-lockfile\n");
    assert.equal(output, "tries=2\n");
    assert.match(result.stdout, /Try 1 of 2 .* ended with the exit code 7\. One more try starts\./);
  });
});
