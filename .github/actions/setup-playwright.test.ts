// Tests install.ts of the action setup-playwright: the inputs, the order of the steps, the two values of packages,
// the stop of a try at its limit, the start check and a runner with no passwordless sudo. The process work is fake,
// except in the tests of the command line.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import { parse } from "yaml";
import {
  aptSourceProblem,
  browserArguments,
  DPKG_FORMAT,
  dryRunPackages,
  FIRST_VERSION_OF_HOST,
  FONTS_OF_HOST,
  fontsOf,
  hostOf,
  hostProblem,
  install,
  missingPackages,
  parseProcesses,
  processTree,
  readInputs,
  releaseOrigin,
  stopTree,
  type Inputs,
  type ProcessRow,
  type ReadResult,
  type RunResult,
  type System,
  type Work,
} from "./setup-playwright/install.ts";

const env = (change: Record<string, string> = {}): Record<string, string> => ({
  COMMAND: "npx playwright",
  BROWSERS: "chromium",
  HIT: "false",
  MINUTES: "12",
  ATTEMPTS: "2",
  PACKAGES: "required",
  BEST_EFFORT_MINUTES: "5",
  ...change,
});

/** The calls of a fake run, and the result that the fake gives for each step. */
interface Fake {
  readonly work: Work;
  readonly runs: Array<{ command: string; limitMs: number }>;
  readonly reads: string[];
  readonly lines: string[];
  repairs: number;
  readonly starts: string[];
}

/** A fake of the process work. `results` gives the results of each step in order, and the last one repeats. */
function fake(
  results: Record<string, readonly RunResult[]>,
  options: { repair?: boolean; starts?: boolean; platform?: NodeJS.Platform; origins?: readonly string[]; reads?: readonly ReadResult[] } = {},
): Fake {
  const count = new Map<string, number>();
  const state: Fake = {
    runs: [],
    reads: [],
    lines: [],
    repairs: 0,
    starts: [],
    work: {
      run: async (command, limitMs) => {
        state.runs.push({ command: command.join(" "), limitMs });
        const step = command[2] ?? "";
        const list = results[step] ?? [{ code: 0, stopped: false }];
        const i = count.get(step) ?? 0;
        count.set(step, i + 1);
        return list[Math.min(i, list.length - 1)] ?? { code: 0, stopped: false };
      },
      read: (command) => {
        state.reads.push(command.join(" "));
        const result = options.reads?.[state.reads.length - 1];
        assert.ok(result !== undefined, `an unexpected read: ${command.join(" ")}`);
        return result;
      },
      repair: async () => {
        state.repairs += 1;
        return options.repair ?? true;
      },
      starts: async (name, args) => {
        state.starts.push(`${name}: ${args.join(" ")}`);
        return options.starts ?? true;
      },
      log: (line) => state.lines.push(line),
      platform: options.platform ?? "linux",
      ...(options.origins === undefined ? {} : { aptOrigins: () => options.origins ?? [] }),
    },
  };
  return state;
}

const passed: RunResult = { code: 0, stopped: false };
const failed: RunResult = { code: 100, stopped: false };
const limit: RunResult = { code: 124, stopped: true };

const inputs = (change: Record<string, string> = {}): Inputs => readInputs(env(change));

describe("setup-playwright: the inputs", () => {
  it("reads the inputs", () => {
    assert.deepEqual(inputs({ BROWSERS: " chromium  firefox ", HIT: "true", PACKAGES: "best-effort" }), {
      command: ["npx", "playwright"],
      browsers: ["chromium", "firefox"],
      hit: true,
      minutes: 12,
      attempts: 2,
      packages: "best-effort",
      bestEffortMinutes: 5,
      sudo: true,
    });
  });

  it("reads a runner with no sudo only from the value false", () => {
    assert.equal(inputs({ SUDO: "false" }).sudo, false);
    // Empty: the probe does not run on macOS and Windows.
    for (const value of ["true", ""]) assert.equal(inputs({ SUDO: value }).sudo, true);
  });

  it("refuses an unknown value of packages", () => {
    assert.throws(() => inputs({ PACKAGES: "skip" }), /The input packages is "skip"\. Give "required" or "best-effort"\./);
    assert.throws(() => inputs({ PACKAGES: "" }), /The input packages is ""/);
  });

  for (const [variable, input] of [
    ["MINUTES", "timeout-minutes"],
    ["ATTEMPTS", "attempts"],
    ["BEST_EFFORT_MINUTES", "best-effort-minutes"],
  ] as const) {
    for (const value of ["0", "-1", "1.5", "abc", "", "05"]) {
      it(`refuses ${input} "${value}"`, () => {
        assert.throws(() => inputs({ [variable]: value }), new RegExp(`The input ${input} is "${value.replace(".", "\\.")}"\\. Give a whole number of 1 or more\\.`));
      });
    }
  }

  it("refuses an empty command or an empty list of browsers", () => {
    assert.throws(() => inputs({ COMMAND: " " }), /The input command is empty/);
    assert.throws(() => inputs({ BROWSERS: "" }), /The input browsers is empty/);
  });
});

describe("setup-playwright: the command line", () => {
  const script = fileURLToPath(new URL("./setup-playwright/install.ts", import.meta.url));
  const start = (mode: string, change: Record<string, string>, ...rest: string[]) =>
    spawnSync(process.execPath, [script, mode, ...rest], { encoding: "utf8", env: { ...process.env, ...env(change) } });

  it("checks the inputs and exits 0 with correct inputs", () => {
    const result = start("check", {});
    assert.equal(result.status, 0, result.stdout + result.stderr);
  });

  it("exits 1 with an error for an incorrect input, so the step cannot pass with no work", () => {
    const result = start("check", { PACKAGES: "maybe" });
    assert.equal(result.status, 1);
    assert.match(result.stdout, /^::error::The input packages is "maybe"/m);
  });

  it("passes the host check with a version that knows each runner image", () => {
    const result = start("host", {}, "1.65.1");
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.equal(result.stdout, "");
  });

  it("checks the inputs in the host mode too", () => {
    const result = start("host", { BROWSERS: "" }, "1.65.1");
    assert.equal(result.status, 1);
    assert.match(result.stdout, /^::error::The input browsers is empty/m);
  });

  it("refuses an unknown mode", () => {
    const result = start("probe", {});
    assert.equal(result.status, 1);
    assert.match(result.stdout, /^::error::Give the mode/m);
  });
});

describe("setup-playwright: the browsers and required", () => {
  it("installs the browsers first and the system packages second, each with timeout-minutes", async () => {
    const f = fake({});
    const outcome = await install(inputs(), f.work);
    assert.deepEqual(outcome, { code: 0, packages: "installed", cause: "" });
    assert.deepEqual(f.runs, [
      { command: "npx playwright install chromium", limitMs: 720_000 },
      { command: "npx playwright install-deps chromium", limitMs: 720_000 },
    ]);
  });

  it("does not install the browsers after a cache hit", async () => {
    const f = fake({});
    await install(inputs({ HIT: "true" }), f.work);
    assert.deepEqual(f.runs.map((r) => r.command), ["npx playwright install-deps chromium"]);
    assert.ok(f.lines.includes("The browsers came from the cache."));
  });

  it("fails required after each try of the system packages fails, with no start check", async () => {
    const f = fake({ "install-deps": [failed] });
    const outcome = await install(inputs({ ATTEMPTS: "3" }), f.work);
    assert.deepEqual(outcome, { code: 1 });
    assert.equal(f.runs.filter((r) => r.command.includes("install-deps")).length, 3);
    assert.ok(f.lines.includes('::warning::Try 1 of 3 of "playwright install-deps chromium" ended with code 100.'));
    assert.ok(f.lines.includes('::error::"playwright install-deps chromium" failed 3 times.'));
    assert.equal(f.repairs, 0);
    assert.deepEqual(f.starts, []);
  });

  it("writes the singular for one try", async () => {
    const f = fake({ "install-deps": [failed] });
    const outcome = await install(inputs({ ATTEMPTS: "1" }), f.work);
    assert.deepEqual(outcome, { code: 1 });
    assert.ok(f.lines.includes('::error::"playwright install-deps chromium" failed 1 time.'));
  });

  it("passes required when a later try passes, and repairs after a try at the limit", async () => {
    const f = fake({ "install-deps": [limit, passed] });
    const outcome = await install(inputs(), f.work);
    assert.deepEqual(outcome, { code: 0, packages: "installed", cause: "" });
    assert.ok(f.lines.includes('::warning::Try 1 of 2 of "playwright install-deps chromium" took more than 12 minutes.'));
    assert.equal(f.repairs, 1);
  });

  it("fails required when the repair after a try at the limit fails", async () => {
    const f = fake({ "install-deps": [limit, passed] }, { repair: false });
    const outcome = await install(inputs(), f.work);
    assert.deepEqual(outcome, { code: 1 });
    assert.equal(f.runs.filter((r) => r.command.includes("install-deps")).length, 1);
    assert.match(f.lines.at(-1) ?? "", /^::error::The repair of the package database/);
  });

  it("stops required after the first failed try when apt has no Ubuntu archive, as alerts run 46374177523 (11-30)", async () => {
    const f = fake({ "install-deps": [failed] }, { origins: ["microsoft-ubuntu-noble-prod noble"] });
    const outcome = await install(inputs({ ATTEMPTS: "3" }), f.work);
    assert.deepEqual(outcome, { code: 1 });
    assert.equal(f.runs.filter((r) => r.command.includes("install-deps")).length, 1);
    assert.match(f.lines.at(-1) ?? "", /^::error::The package lists of apt name no Ubuntu or Debian archive, only the origins microsoft-ubuntu-noble-prod noble\./);
  });

  it("tries again as before when apt has an Ubuntu archive, or when the origins are not known", async () => {
    for (const origins of [["Ubuntu", "microsoft-ubuntu-noble-prod noble"], []]) {
      const f = fake({ "install-deps": [failed] }, { origins });
      assert.deepEqual(await install(inputs({ ATTEMPTS: "2" }), f.work), { code: 1 });
      assert.equal(f.runs.filter((r) => r.command.includes("install-deps")).length, 2, origins.join(", "));
      assert.ok(f.lines.includes('::error::"playwright install-deps chromium" failed 2 times.'));
    }
  });

  it("reads the field Origin of a Release file, and knows Debian", () => {
    assert.equal(releaseOrigin("-----BEGIN PGP SIGNED MESSAGE-----\nHash: SHA512\n\nOrigin: Ubuntu\nLabel: Ubuntu\nSuite: noble\n"), "Ubuntu");
    assert.equal(releaseOrigin("Label: x\n"), undefined);
    assert.equal(aptSourceProblem(["Debian", "Debian"]), undefined);
    assert.equal(aptSourceProblem([]), undefined);
  });

  for (const packages of ["required", "best-effort"]) {
    it(`fails when the browsers do not install, with ${packages}`, async () => {
      const f = fake({ install: [failed] });
      const outcome = await install(inputs({ PACKAGES: packages }), f.work);
      assert.deepEqual(outcome, { code: 1 });
      assert.deepEqual(f.runs.map((r) => r.command), ["npx playwright install chromium", "npx playwright install chromium"]);
      assert.ok(f.lines.includes('::error::"playwright install chromium" failed 2 times.'));
    });
  }
});

describe("setup-playwright: best-effort", () => {
  it("gives installed when the one try passes, with best-effort-minutes", async () => {
    const f = fake({});
    const outcome = await install(inputs({ PACKAGES: "best-effort", BEST_EFFORT_MINUTES: "3" }), f.work);
    assert.deepEqual(outcome, { code: 0, packages: "installed", cause: "" });
    assert.deepEqual(f.runs.at(-1), { command: "npx playwright install-deps chromium", limitMs: 180_000 });
    assert.deepEqual(f.starts, []);
  });

  it("gives missing with the cause failed after one failed try, when each browser starts", async () => {
    const f = fake({ "install-deps": [failed, passed] });
    const outcome = await install(inputs({ PACKAGES: "best-effort", BROWSERS: "chromium firefox" }), f.work);
    assert.deepEqual(outcome, { code: 0, packages: "missing", cause: "failed" });
    assert.equal(f.runs.filter((r) => r.command.includes("install-deps")).length, 1);
    assert.equal(f.repairs, 0);
    assert.deepEqual(f.starts, ["chromium: --browser chromium", "firefox: --browser firefox"]);
    assert.equal(
      f.lines.at(-1),
      '::warning::The system packages of the browsers are not installed: "playwright install-deps chromium firefox" ended with code 100. Each browser starts, but fonts and other system packages can be missing.',
    );
  });

  it("gives missing with the cause time-limit after a try at the limit, after the repair and the start check", async () => {
    const f = fake({ "install-deps": [limit] });
    const outcome = await install(inputs({ PACKAGES: "best-effort", BEST_EFFORT_MINUTES: "1" }), f.work);
    assert.deepEqual(outcome, { code: 0, packages: "missing", cause: "time-limit" });
    assert.equal(f.repairs, 1);
    assert.deepEqual(f.starts, ["chromium: --browser chromium"]);
    assert.match(f.lines.at(-1) ?? "", /^::warning::The system packages of the browsers are not installed: "playwright install-deps chromium" took more than 1 minute\. /);
  });

  it("does not repair on macOS or Windows, with the same rule", async () => {
    for (const platform of ["darwin", "win32"] as const) {
      const f = fake({ "install-deps": [limit] }, { platform });
      const outcome = await install(inputs({ PACKAGES: "best-effort" }), f.work);
      assert.deepEqual(outcome, { code: 0, packages: "missing", cause: "time-limit" });
      assert.equal(f.repairs, 0);
    }
  });

  it("fails when a browser does not start", async () => {
    const f = fake({ "install-deps": [failed] }, { starts: false });
    const outcome = await install(inputs({ PACKAGES: "best-effort" }), f.work);
    assert.deepEqual(outcome, { code: 1 });
    assert.ok(f.lines.some((l) => l.startsWith("::error::chromium does not start")));
    assert.match(f.lines.at(-1) ?? "", /^::error::The system packages are not installed \(.* ended with code 100\), and a browser does not start\.$/);
  });

  it("fails when the repair after a try at the limit fails, with no start check", async () => {
    const f = fake({ "install-deps": [limit] }, { repair: false });
    const outcome = await install(inputs({ PACKAGES: "best-effort" }), f.work);
    assert.deepEqual(outcome, { code: 1 });
    assert.deepEqual(f.starts, []);
  });

  it("starts no ffmpeg", async () => {
    const f = fake({ "install-deps": [failed] });
    await install(inputs({ PACKAGES: "best-effort", BROWSERS: "chromium ffmpeg" }), f.work);
    assert.deepEqual(f.starts, ["chromium: --browser chromium"]);
  });
});

// The output of "playwright-core install-deps --dry-run chromium" of Playwright 1.65.2 on Debian 13 (2026-12-17). Its
// exit code was 1.
const DRY_RUN_MISSING = `Missing system dependencies (29):
  fonts-freefont-ttf
  fonts-ipafont-gothic
  fonts-tlwg-loma-otf
  fonts-unifont
  fonts-wqy-zenhei
  libfontenc1
  libgl1
  libgl1-mesa-dri
  libglvnd0
  libglx-mesa0
  libglx0
  libice6
  libsm6
  libunwind8
  libxaw7
  libxcb-glx0
  libxfont2
  libxkbfile1
  libxmu6
  libxpm4
  libxt6t64
  libxxf86vm1
  x11-common
  x11-xkb-utils
  xfonts-encodings
  xfonts-scalable
  xfonts-utils
  xserver-common
  xvfb
`;

// The form of an older Playwright, which writes its install command and exits 0. It is written by hand.
const DRY_RUN_COMMAND = 'sudo -- sh -c "apt-get update&& apt-get install -y --no-install-recommends libasound2t64 libnss3 xvfb"\n';

const DRY_RUN_INSTALLED = "All system dependencies are installed.\n";

/** This function gives the output of dpkg-query for the packages of `states`: a name and its status. */
const dpkg = (states: Record<string, string>): string =>
  Object.entries(states).map(([name, status]) => `${name}\tamd64\t${status}\n`).join("");
const OK = "install ok installed";

describe("setup-playwright: the names of the system packages", () => {
  it("reads each name of the real output of the pinned Playwright", () => {
    const names = dryRunPackages(DRY_RUN_MISSING);
    assert.equal(names?.length, 29);
    assert.equal(names[0], "fonts-freefont-ttf");
    assert.equal(names[7], "libgl1-mesa-dri");
    assert.equal(names[28], "xvfb");
  });

  it("gives no name when each package is installed", () => {
    assert.deepEqual(dryRunPackages(DRY_RUN_INSTALLED), []);
  });

  it("reads the names from the install command of an older Playwright, with and without sudo", () => {
    const names = ["libasound2t64", "libnss3", "xvfb"];
    assert.deepEqual(dryRunPackages(DRY_RUN_COMMAND), names);
    assert.deepEqual(dryRunPackages("sh -c apt-get update&& apt-get install -y --no-install-recommends libasound2t64 libnss3 xvfb"), names);
  });

  it("gives undefined, not an empty list, for an output that it does not know", () => {
    for (const output of [
      "",
      "Cannot install dependencies for ubuntu99.04-x64 with Playwright 1.65.2!",
      // fewer names than the heading tells
      "Missing system dependencies (2):\n  xvfb\n",
      "Missing system dependencies (1):\n  --force\n",
      "apt-get install -y --no-install-recommends",
      "apt-get install -y $(list)",
    ]) {
      assert.equal(dryRunPackages(output), undefined, output);
    }
  });

  it("gives the packages that dpkg does not have in an installed state", () => {
    const output = dpkg({ a: OK, held: "hold ok installed", removed: "deinstall ok config-files", half: "install ok half-configured" });
    assert.deepEqual(missingPackages(["a", "held", "removed", "half", "unknown"], output), ["removed", "half", "unknown"]);
    assert.deepEqual(missingPackages(["a:amd64", "a:i386"], output), ["a:i386"]);
    assert.deepEqual(missingPackages(["a"], ""), ["a"]);
  });
});

describe("setup-playwright: a runner with no passwordless sudo", () => {
  const read = (stdout: string, code = 0, stderr = ""): ReadResult => ({ code, stdout, stderr });
  /** A command that did not start or reached its limit. */
  const noStart = (stderr: string): ReadResult => ({ code: undefined, stdout: "", stderr });
  const noSudo = (change: Record<string, string> = {}): Inputs => inputs({ SUDO: "false", ...change });
  const each = dpkg({ libasound2t64: OK, libnss3: OK, xvfb: OK });
  const noXvfb = dpkg({ libasound2t64: OK, libnss3: OK });

  for (const packages of ["required", "best-effort"]) {
    it(`gives installed with no install-deps when dpkg has each package, with ${packages}`, async () => {
      const f = fake({}, { reads: [read(DRY_RUN_COMMAND), read(each)] });
      assert.deepEqual(await install(noSudo({ PACKAGES: packages }), f.work), { code: 0, packages: "installed", cause: "" });
      assert.deepEqual(f.runs.map((r) => r.command), ["npx playwright install chromium"]);
      assert.deepEqual(f.reads, ["npx playwright install-deps --dry-run chromium", `dpkg-query -W -f=${DPKG_FORMAT} libasound2t64 libnss3 xvfb`]);
      assert.deepEqual(f.starts, []);
    });
  }

  it("gives installed when Playwright finds each package installed, with no read of dpkg", async () => {
    const f = fake({}, { reads: [read(DRY_RUN_INSTALLED)] });
    assert.deepEqual(await install(noSudo(), f.work), { code: 0, packages: "installed", cause: "" });
    assert.equal(f.reads.length, 1);
  });

  it("gives installed when the list of Playwright has only installed packages that apt can upgrade", async () => {
    const f = fake({}, { reads: [read("Missing system dependencies (1):\n  libnss3\n", 1), read(dpkg({ libnss3: OK }))] });
    assert.deepEqual(await install(noSudo(), f.work), { code: 0, packages: "installed", cause: "" });
  });

  it("fails required when a package is missing, and names it and the cause", async () => {
    const f = fake({}, { reads: [read(DRY_RUN_COMMAND), read(noXvfb, 1, "dpkg-query: no packages found matching xvfb")] });
    assert.deepEqual(await install(noSudo(), f.work), { code: 1 });
    assert.equal(
      f.lines.at(-1),
      "::error::The system packages of the browsers are not ready: the runner has no passwordless sudo, and these packages are missing: xvfb. Add the packages to the image of the runner, or give its user passwordless sudo.",
    );
    assert.deepEqual(f.starts, []);
    assert.ok(!f.runs.some((r) => r.command.includes("install-deps")));
  });

  it("gives missing with the cause no-sudo with best-effort, when each browser starts", async () => {
    const f = fake({}, { reads: [read(DRY_RUN_COMMAND), read(noXvfb, 1)] });
    assert.deepEqual(await install(noSudo({ PACKAGES: "best-effort" }), f.work), { code: 0, packages: "missing", cause: "no-sudo" });
    assert.deepEqual(f.starts, ["chromium: --browser chromium"]);
    assert.match(f.lines.at(-1) ?? "", /^::warning::.* these packages are missing: xvfb\. Each browser starts/);
    assert.equal(f.repairs, 0);
  });

  it("fails best-effort when a package is missing and a browser does not start", async () => {
    const f = fake({}, { reads: [read(DRY_RUN_COMMAND), read(noXvfb, 1)], starts: false });
    assert.deepEqual(await install(noSudo({ PACKAGES: "best-effort" }), f.work), { code: 1 });
  });

  it("does not give installed when a read fails", async () => {
    for (const reads of [
      [read("", 1, "Error: 'apt-get install -s' exited with code 100:\nE: Unable to locate package xvfb")],
      [noStart("spawnSync npx ETIMEDOUT")],
      [read(DRY_RUN_COMMAND), read("", 2, "dpkg-query: error: the database is broken")],
      [read(DRY_RUN_COMMAND), noStart("spawnSync dpkg-query ENOENT")],
    ]) {
      const f = fake({}, { reads });
      assert.deepEqual(await install(noSudo(), f.work), { code: 1 });
      assert.match(f.lines.at(-1) ?? "", /^::error::.*no passwordless sudo, and ".*" (gave no list \(exit code \d\)|did not start or took more than 120 seconds)\./);
      assert.ok(f.lines.some((line) => line.includes(reads.at(-1)!.stderr)), "the log has the output of the failed read");
      const soft = fake({}, { reads });
      assert.deepEqual(await install(noSudo({ PACKAGES: "best-effort" }), soft.work), { code: 0, packages: "missing", cause: "no-sudo" });
    }
  });

  it("changes nothing on macOS and Windows", async () => {
    for (const platform of ["darwin", "win32"] as const) {
      const f = fake({}, { platform });
      await install(noSudo(), f.work);
      assert.deepEqual(f.reads, []);
      assert.equal(f.runs.at(-1)?.command, "npx playwright install-deps chromium");
    }
  });

  it("writes the outputs from real processes", { skip: process.platform !== "linux" }, () => {
    const folder = mkdtempSync(join(tmpdir(), "setup-playwright-test-"));
    try {
      const output = join(folder, "output");
      const cli = join(folder, "cli.sh");
      writeFileSync(cli, `printf '%s' '${DRY_RUN_COMMAND}'\n`);
      const run = (installed: string) => {
        writeFileSync(join(folder, "dpkg-query"), `#!/bin/sh\nprintf '%s' '${installed}'\n`);
        chmodSync(join(folder, "dpkg-query"), 0o755);
        writeFileSync(output, "");
        const script = fileURLToPath(new URL("./setup-playwright/install.ts", import.meta.url));
        const PATH = `${folder}${delimiter}${process.env["PATH"] ?? ""}`;
        const result = spawnSync(process.execPath, [script, "install"], {
          encoding: "utf8",
          env: { ...process.env, ...env({ COMMAND: `sh ${cli}`, HIT: "true", SUDO: "false" }), PATH, GITHUB_OUTPUT: output },
        });
        return { status: result.status, stdout: result.stdout, output: readFileSync(output, "utf8") };
      };
      const passes = run(each);
      assert.equal(passes.status, 0, passes.stdout);
      assert.equal(passes.output, "packages=installed\npackages-cause=\n");
      const fails = run(noXvfb);
      assert.equal(fails.status, 1);
      assert.match(fails.stdout, /^::error::.*these packages are missing: xvfb\./m);
      assert.equal(fails.output, "");
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});

describe("setup-playwright: the steps of action.yml", () => {
  interface Step {
    readonly id?: string;
    readonly name?: string;
    readonly if?: string;
    readonly run?: string;
    readonly env?: Readonly<Record<string, string>>;
    readonly with?: Readonly<Record<string, string>>;
  }
  const action = parse(readFileSync(new URL("./setup-playwright/action.yml", import.meta.url), "utf8")) as { runs: { steps: Step[] } };
  const steps = action.runs.steps;
  const code = (step: Step): string => (step.run ?? "").replace(/^\s*#.*$/gm, "");

  it("starts sudo only after the probe, and only in steps that the probe can skip", () => {
    const probe = steps.findIndex((step) => step.id === "sudo");
    assert.match(code(steps[probe]!), /sudo -n true/);
    const users = steps.filter((step) => step.id !== "sudo" && /\bsudo\b/.test(code(step)));
    assert.equal(users.length, 4);
    for (const step of users) {
      assert.ok(steps.indexOf(step) > probe, step.name);
      assert.match(step.if ?? "", /runner\.os == 'Linux' && steps\.sudo\.outputs\.sudo != 'false'$/, step.name);
    }
  });

  it("gives the probe to install.ts, and a cache key of its own to a runner with no sudo", () => {
    assert.equal(steps.find((step) => step.id === "install")?.env?.["SUDO"], "${{ steps.sudo.outputs.sudo }}");
    assert.ok(steps.find((step) => step.id === "cache")?.with?.["key"]?.endsWith("${{ steps.sudo.outputs.sudo == 'false' && '-no-sudo' || '' }}"));
  });
});

describe("setup-playwright: the runner image", () => {
  const ubuntu26 = ['PRETTY_NAME="Ubuntu 26.04 LTS"', 'NAME="Ubuntu"', 'VERSION_ID="26.04"', "ID=ubuntu", "ID_LIKE=debian", ""].join("\n");

  it("reads the host of Playwright from /etc/os-release", () => {
    assert.equal(hostOf(ubuntu26), "ubuntu26.04");
    assert.equal(hostOf(['ID="ubuntu"', "VERSION_ID=24.04", ""].join("\r\n")), "ubuntu24.04");
    assert.equal(hostOf(["ID=debian", "VERSION_ID='12'"].join("\n")), "debian12");
    assert.equal(hostOf("ID=arch\n"), undefined);
    assert.equal(hostOf(""), undefined);
  });

  it("refuses a version before the first version of the host, with the fix", () => {
    const text = hostProblem("1.58.2", "ubuntu26.04");
    assert.ok(text !== undefined);
    assert.match(text, /^Playwright 1\.58\.2 does not know the runner image ubuntu26\.04, so it cannot install browsers on it\./);
    assert.match(text, /Raise playwright and @playwright\/test to 1\.61\.0 or later in the repository\.$/);
    assert.notEqual(hostProblem("1.60.9", "ubuntu26.04"), undefined);
    assert.notEqual(hostProblem("0.99.0", "ubuntu26.04"), undefined);
  });

  it("passes the first version of the host and each later version", () => {
    for (const version of ["1.61.0", "1.61.0-beta-1", "1.65.1", "2.0.0", "1.100.0"]) {
      assert.equal(hostProblem(version, "ubuntu26.04"), undefined, version);
    }
  });

  it("passes a host that the table does not name, and a version that it cannot read", () => {
    assert.equal(hostProblem("1.58.2", "ubuntu24.04"), undefined);
    assert.equal(hostProblem("1.58.2", undefined), undefined);
    assert.equal(hostProblem("", "ubuntu26.04"), undefined);
    assert.equal(hostProblem("next", "ubuntu26.04"), undefined);
  });

  it("gives a version of three numbers for each host of the table", () => {
    for (const [host, first] of Object.entries(FIRST_VERSION_OF_HOST)) assert.match(first, /^\d+\.\d+\.\d+$/, host);
  });
});

describe("setup-playwright: the font list of the runner image", () => {
  it("has a list for each host of the table of first versions, and for ubuntu24.04", () => {
    for (const host of [...Object.keys(FIRST_VERSION_OF_HOST), "ubuntu24.04"]) {
      const answer = fontsOf(host);
      assert.ok("fonts" in answer, host);
      assert.ok(answer.fonts.length > 0, host);
    }
  });

  it("gives only font packages, with no repeat", () => {
    for (const [host, fonts] of Object.entries(FONTS_OF_HOST)) {
      for (const name of fonts) assert.match(name, /^(x?fonts)-[a-z0-9.+-]+$/, `${host} ${name}`);
      assert.equal(new Set(fonts).size, fonts.length, host);
    }
  });

  it("names the host and the fix for an image with no list, and gives no list of another host", () => {
    for (const host of ["ubuntu28.04", "debian12", "ubuntu24.4", undefined]) {
      const answer = fontsOf(host);
      assert.ok("problem" in answer, String(host));
      assert.match(answer.problem, new RegExp(`^The table of fonts has no list for the runner image ${host ?? "\\(unknown\\)"}\\.`));
      assert.match(answer.problem, /add it to FONTS_OF_HOST in install\.ts\.$/);
    }
  });

  it("starts the mode fonts with no input of the action", () => {
    const script = fileURLToPath(new URL("./setup-playwright/install.ts", import.meta.url));
    const result = spawnSync(process.execPath, [script, "fonts"], { encoding: "utf8", env: { PATH: process.env["PATH"] ?? "" } });
    // The runner of the test can have any image. A known image prints its list, an unknown image stops with the error.
    if (result.status === 0) assert.match(result.stdout, /^fonts-|^xfonts-/m);
    else assert.match(result.stdout, /^::error::The table of fonts has no list for the runner image /);
    assert.doesNotMatch(result.stdout, /The input (packages|command)/);
  });
});

describe("setup-playwright: the names of the browsers", () => {
  it("gives the arguments of the CLI for each name", () => {
    assert.deepEqual(browserArguments("chromium"), ["--browser", "chromium"]);
    assert.deepEqual(browserArguments("chromium-headless-shell"), ["--browser", "chromium"]);
    assert.deepEqual(browserArguments("firefox"), ["--browser", "firefox"]);
    assert.deepEqual(browserArguments("firefox-beta"), ["--browser", "firefox"]);
    assert.deepEqual(browserArguments("webkit"), ["--browser", "webkit"]);
    assert.deepEqual(browserArguments("chrome"), ["--browser", "chromium", "--channel", "chrome"]);
    assert.deepEqual(browserArguments("msedge"), ["--browser", "chromium", "--channel", "msedge"]);
    assert.equal(browserArguments("ffmpeg"), undefined);
  });
});

const row = (pid: number, ppid: number, pgid: number, uid = 1001, start = "a"): ProcessRow => ({ pid, ppid, pgid, uid, key: `${pid}@${start}` });

describe("setup-playwright: the tree of a try", () => {
  it("reads the table of ps, and skips a zombie", () => {
    const rows = parseProcesses(
      [
        "  100     1   100  1001 Ss   Tue Nov 11 16:29:01 2026",
        "  101   100   100     0 S+   Tue Nov 11 16:29:02 2026",
        "  102   101   102     0 Z    Tue Nov 11 16:29:03 2026",
        "",
      ].join("\n"),
    );
    assert.deepEqual(rows, [
      { pid: 100, ppid: 1, pgid: 100, uid: 1001, key: "100@Tue Nov 11 16:29:01 2026" },
      { pid: 101, ppid: 100, pgid: 100, uid: 0, key: "101@Tue Nov 11 16:29:02 2026" },
    ]);
  });

  it("finds the descendants by parent also in a new group, and the members of the group", () => {
    // 10 is the try. 11 (sudo) is its child, 12 (root, a new session behind the terminal of sudo) is a child of 11,
    // 13 is a child of 12. 14 left the tree but stays in the group. 20 and 21 are not of the try.
    const rows = [row(10, 1, 10), row(11, 10, 10), row(12, 11, 12, 0), row(13, 12, 12, 0), row(14, 1, 10), row(20, 1, 20), row(21, 20, 20)];
    assert.deepEqual(processTree(rows, 10, undefined).map((r) => r.pid).sort((a, b) => a - b), [10, 11, 12, 13, 14]);
  });

  it("finds the processes of a stopped parent by their keys, and not a new process with a reused ID", () => {
    const known = new Set(["12@a", "13@a"]);
    // 12 moved to the parent 1. A new process 13 with a new start time is not the old one.
    const rows = [row(12, 1, 12, 0), row(15, 12, 12, 0), row(13, 1, 13, 1001, "b")];
    assert.deepEqual(processTree(rows, 10, known).map((r) => r.pid).sort((a, b) => a - b), [12, 15]);
  });

  it("stops the tree with TERM, and with KILL after the grace when a process is left", async () => {
    let now = 0;
    let table = [row(10, 1, 10), row(11, 10, 10), row(12, 11, 12, 0), row(30, 1, 30)];
    const signals: string[] = [];
    const system: System = {
      table: () => table,
      signal: (rows, signal) => {
        signals.push(`${signal} ${rows.map((r) => r.pid).join(",")}`);
        // 10 and 11 stop at TERM. 12 ignores TERM and stops at KILL.
        table = signal === "SIGTERM" ? table.filter((r) => r.pid !== 10 && r.pid !== 11).map((r) => (r.pid === 12 ? { ...r, ppid: 1 } : r)) : table.filter((r) => r.pid === 30);
      },
      sleep: async (ms) => {
        now += ms;
      },
      now: () => now,
    };
    const left = await stopTree(10, 1_000, system);
    assert.equal(left, 0);
    assert.deepEqual(signals, ["SIGTERM 10,11,12", "SIGKILL 12"]);
    assert.ok(now >= 1_000);
  });

  it("gives the number of processes that are left after KILL", async () => {
    let now = 0;
    const system: System = {
      table: () => [row(10, 1, 10)],
      signal: () => {},
      sleep: async (ms) => {
        now += ms;
      },
      now: () => now,
    };
    assert.equal(await stopTree(10, 500, system), 1);
  });

  it("sends no signal when the try already stopped", async () => {
    const signals: string[] = [];
    const system: System = { table: () => [row(30, 1, 30)], signal: (_r, s) => signals.push(s), sleep: async () => {}, now: () => 0 };
    assert.equal(await stopTree(10, 500, system), 0);
    assert.deepEqual(signals, []);
  });
});
