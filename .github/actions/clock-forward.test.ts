// Tests the clock of the workflow reusable-clock-forward.yml: the time in a process, a child process and a worker thread,
// and the step of the workflow on a fixture with a date bomb (a test that fails from the day 10 days after today).
import assert from "node:assert/strict";
import { execFile, spawnSync, type SpawnSyncReturns } from "node:child_process";
import { globSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, describe, it } from "node:test";
import { realNow } from "../../scripts/workflows/real-now.ts";
import { runBlock } from "../../scripts/workflows/run-block.ts";

const root = resolve(import.meta.dirname, "..", "..");
const clock = resolve(import.meta.dirname, "clock-forward", "clock.ts");
const shared = readFileSync(join(root, ".github/workflows/reusable-clock-forward.yml"), "utf8");
const DAY = 86_400_000;

const temp = mkdtempSync(join(tmpdir(), "clock-forward-"));
after(() => rmSync(temp, { recursive: true, force: true }));

/** The environment of this process with no variable of a test runner, so a runner in a child process starts as from a shell. */
const clean = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(NODE_OPTIONS|NODE_TEST_CONTEXT|VITEST.*|CLOCK_FORWARD_MS)$/.test(name)));

/** The JSON output of a program under the clock, and the real times before its start and after its end. */
interface Seen {
  readonly values: Record<string, unknown>;
  readonly before: number;
  readonly after: number;
}

/** This function starts Node.js code with the clock, and gives its JSON output. */
function underClock(ms: string, code: string): Seen {
  const before = realNow();
  const run = spawnSync(process.execPath, ["-e", code], { encoding: "utf8", env: { ...clean, TZ: "UTC", NODE_OPTIONS: `--require=${clock}`, CLOCK_FORWARD_MS: ms } });
  assert.equal(run.status, 0, run.stderr);
  return { values: JSON.parse(run.stdout) as Record<string, unknown>, before, after: realNow() };
}

/**
 * The program reads its clock after its start and before its end. Thus the time that it gives is between these two real
 * times, plus the days. This needs no limit of time, so a slow computer or a stopped process cannot fail it. Some clocks give
 * whole seconds, so a value can be one second below the start.
 */
function moved({ values, before, after: end }: Seen, days: number, name: string): void {
  const real = Number(values[name]) - days * DAY;
  assert.ok(real > before - 1000 && real <= end, `${name} is ${String((real - before) / DAY)} days from the start plus ${String(days)} days`);
}

describe("clock-forward: the clock", () => {
  it("moves each read of the time of Date and of Temporal, and keeps a date with arguments", () => {
    const seen = underClock(String(30 * DAY), `
      class Own extends Date {}
      const T = globalThis.Temporal;
      const zoned = T?.Now.zonedDateTimeISO("UTC");
      console.log(JSON.stringify({
        now: Date.now(), made: new Date().getTime(), text: Date.parse(Date()), own: new Own().getTime(),
        copied: new (new Date(0).constructor)().getTime(),
        instant: T?.Now.instant().epochMilliseconds, zoned: zoned?.epochMilliseconds,
        day: T?.Now.plainDateISO("UTC").toString(),
        time: T ? Date.parse(T.Now.plainDateTimeISO("UTC").toString() + "Z") : undefined,
        fixed: [new Date(5).getTime(), new Date("2020-01-02").toISOString(), new Date(2020, 0, 2).getTime(), Date.UTC(2020, 0, 2)],
        kinds: [new Date() instanceof Date, new Own() instanceof Own, new Own() instanceof Date, typeof Date()],
      }));`);
    for (const name of ["now", "made", "text", "own", "copied"]) moved(seen, 30, name);
    if (seen.values["instant"] !== undefined) {
      for (const name of ["instant", "zoned", "time"]) moved(seen, 30, name);
      const days = [seen.before, seen.after].map((time) => new Date(time + 30 * DAY).toISOString().slice(0, 10));
      assert.ok(days.includes(String(seen.values["day"])), `${String(seen.values["day"])} is not ${days.join(" or ")}`);
    }
    assert.deepEqual(seen.values["fixed"], [5, "2020-01-02T00:00:00.000Z", Date.UTC(2020, 0, 2), Date.UTC(2020, 0, 2)]);
    assert.deepEqual(seen.values["kinds"], [true, true, true, "string"]);
  });

  it("moves the clock of a child process and of a worker thread by the same number, and the time continues", () => {
    const seen = underClock(String(365 * DAY), `
      const { execFileSync } = require("node:child_process");
      const { Worker } = require("node:worker_threads");
      const child = Number(execFileSync(process.execPath, ["-p", "Date.now()"], { encoding: "utf8" }));
      const start = Date.now();
      new Worker('require("node:worker_threads").parentPort.postMessage(new Date().getTime())', { eval: true })
        .on("message", (worker) => setTimeout(() => console.log(JSON.stringify({ child, worker, moves: Date.now() > start })), 5));`);
    for (const name of ["child", "worker"]) moved(seen, 365, name);
    assert.equal(seen.values["moves"], true);
  });

  // The table "The clocks that keep the real time" of CI.md has these programs. When one of them moves, change the table.
  it("does not move a program with its own environment, a shell, git, a vm context, a file time, SQLite or a time of Intl with no date", () => {
    const folder = mkdtempSync(join(temp, "real-"));
    const seen = underClock(String(30 * DAY), `
      const { execFileSync } = require("node:child_process");
      const { Worker } = require("node:worker_threads");
      const { statSync, writeFileSync } = require("node:fs");
      const folder = ${JSON.stringify(folder)};
      const output = (file, ...args) => execFileSync(file, args, { encoding: "utf8", env: { PATH: process.env.PATH } });
      writeFileSync(folder + "/file", "");
      output("git", "init", "-q", folder);
      output("git", "-C", folder, "-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "--allow-empty", "-m", "t");
      const values = {
        environment: Number(output(process.execPath, "-p", "Date.now()")),
        shell: Number(output("bash", "-c", "date +%s")) * 1000,
        git: Number(output("git", "-C", folder, "log", "-1", "--format=%ct")) * 1000,
        context: require("node:vm").runInNewContext("Date.now()"),
        file: statSync(folder + "/file").mtimeMs,
        sqlite: new (require("node:sqlite").DatabaseSync)(":memory:").prepare("SELECT unixepoch() AS time").get().time * 1000,
      };
      const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "UTC", dateStyle: "short", timeStyle: "medium", hourCycle: "h23" }).formatToParts().map((part) => [part.type, Number(part.value)]));
      values.intl = Date.UTC(2000 + parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
      new Worker('require("node:worker_threads").parentPort.postMessage(Date.now())', { eval: true, env: {} })
        .on("message", (worker) => console.log(JSON.stringify({ ...values, worker })));`);
    for (const name of ["environment", "shell", "git", "context", "file", "sqlite", "intl", "worker"]) moved(seen, 0, name);
  });

  it("moves a check of the end of a certificate in JavaScript, and not the check of TLS", () => {
    const folder = mkdtempSync(join(temp, "tls-"));
    const made = spawnSync("openssl", ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-256", "-nodes", "-days", "10", "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost", "-keyout", join(folder, "key"), "-out", join(folder, "cert")], { encoding: "utf8" });
    assert.equal(made.status, 0, made.stderr);
    const { values } = underClock(String(30 * DAY), `
      const { readFileSync } = require("node:fs");
      const tls = require("node:tls");
      const [key, cert] = ["key", "cert"].map((name) => readFileSync(${JSON.stringify(folder)} + "/" + name));
      const ended = new Date(new (require("node:crypto").X509Certificate)(cert).validTo) < new Date();
      const server = tls.createServer({ key, cert }, (socket) => socket.end()).listen(0, () => {
        const client = tls.connect({ port: server.address().port, host: "localhost", ca: cert }, () => {
          console.log(JSON.stringify({ ended, accepted: client.authorized }));
          client.destroy();
          server.close();
        });
      });`);
    assert.deepEqual(values, { ended: true, accepted: true });
  });

  it("changes nothing with no value and with 0, and refuses a value that is not a whole number", () => {
    for (const ms of ["", "0"]) {
      const seen = underClock(ms, "console.log(JSON.stringify({ now: Date.now(), native: Function.prototype.toString.call(Date.now).includes('[native code]') }))");
      moved(seen, 0, "now");
      assert.equal(seen.values["native"], true);
    }
    const wrong = spawnSync(process.execPath, ["-e", ""], { encoding: "utf8", env: { ...clean, NODE_OPTIONS: `--require=${clock}`, CLOCK_FORWARD_MS: "30 days" } });
    assert.notEqual(wrong.status, 0);
    assert.match(wrong.stderr, /CLOCK_FORWARD_MS is not a whole number of milliseconds: "30 days"/);
  });
});

describe("clock-forward: the step of the workflow", () => {
  const block = runBlock(shared, "      - name: Tests with the clock moved forward\n");
  const folder = join(temp, "repo");
  mkdirSync(join(folder, "node_modules"), { recursive: true });
  symlinkSync(resolve(root, "packages", "conventions", "node_modules", "vitest"), join(folder, "node_modules", "vitest"));
  writeFileSync(join(folder, "package.json"), '{ "name": "bomb", "type": "module" }\n');
  // The day comes from the real clock of this test, as a person writes the day of a rule in the source
  const failsFrom = new Date(realNow() + 10 * DAY).toISOString().slice(0, 10);
  const body = `const today = new Date().toISOString().slice(0, 10);\n  if (today >= "${failsFrom}") throw new Error("the rule fails from ${failsFrom}, and today is " + today);`;
  writeFileSync(join(folder, "bomb.test.js"), `import { it } from "node:test";\nit("the rule gives a warning", () => {\n  ${body}\n});\n`);
  writeFileSync(join(folder, "bomb.spec.js"), `import { it } from "vitest";\nit("the rule gives a warning", () => {\n  ${body}\n});\n`);
  const summary = join(temp, "summary.md");

  const step = (env: Record<string, string>): SpawnSyncReturns<string> => {
    writeFileSync(summary, "");
    return spawnSync("bash", ["-e", "-o", "pipefail", "-c", block], { cwd: folder, encoding: "utf8", env: { ...clean, AT: "", DAYS: "0", TZ: "UTC", CLOCK: clock, GITHUB_STEP_SUMMARY: summary, ...env } });
  };

  for (const [runner, command] of [
    ["node --test", "node --test bomb.test.js"],
    ["Vitest with processes", "node node_modules/vitest/vitest.mjs run bomb.spec.js --pool=forks --maxWorkers=1"],
    ["Vitest with threads", "node node_modules/vitest/vitest.mjs run bomb.spec.js --pool=threads --maxWorkers=1"],
  ] as const) {
    it(`${runner}: the date bomb passes at 0 days and at 1 day, and fails at 30 days`, () => {
      for (const DAYS of ["0", "1"]) {
        const run = step({ COMMAND: command, DAYS });
        assert.equal(run.status, 0, `${DAYS} days: ${run.stdout}${run.stderr}`);
        assert.match(readFileSync(summary, "utf8"), /: passed\.\n$/);
      }
      const late = step({ COMMAND: command, DAYS: "30" });
      assert.notEqual(late.status, 0);
      assert.match(late.stdout, /::error title=Clock forward::The tests fail with the clock at \d{4}-/);
      assert.match(`${late.stdout}${late.stderr}`, new RegExp(`the rule fails from ${failsFrom}, and today is `));
      assert.match(readFileSync(summary, "utf8"), /: failed\.\n$/);
    });
  }

  it("the input at gives the time, and a failure with the real clock has its own message", () => {
    const at = step({ COMMAND: "node -p 'new Date().toISOString().slice(0, 10)'", AT: "2031-02-03T12:00:00Z", DAYS: "0" });
    assert.equal(at.status, 0, at.stderr);
    assert.match(at.stdout, /^2031-02-03$/m);
    const today = step({ COMMAND: "exit 3" });
    assert.equal(today.status, 3);
    assert.match(today.stdout, /::error title=Daily run of the tests::/);
    const wrong = step({ COMMAND: "true", AT: "tomorrow" });
    assert.notEqual(wrong.status, 0);
    assert.match(wrong.stderr, /The time "tomorrow" is not a time or a number of days\./);
  });

  // The daily run starts each test file with a moved clock. A step of an action is a shell program, and it keeps the real
  // time. Thus a test that gives a step a date of the moved clock fails only in the daily run, after the merge. This gate
  // starts each such file of this folder before the merge. The variable stops the run in the run.
  describe("the tests of the actions pass when the daily run moves their clock", { concurrency: true, skip: process.env["CLOCK_FORWARD_INNER"] !== undefined }, () => {
    /** The files that read the clock only for the length of a step. A moved clock does not change a length. */
    const lengthsOnly = ["deadline.test.ts"];
    const files = globSync("*.test.ts", { cwd: import.meta.dirname })
      .filter((file) => !lengthsOnly.includes(file) && /\b(?:Date\.now|realNow)\(\)|\bnew Date\(\)/.test(readFileSync(join(import.meta.dirname, file), "utf8")))
      .sort();

    it("the gate finds the files that read the clock", () => {
      assert.deepEqual(files, ["clock-forward.test.ts", "data-stamps.test.ts", "github-read.test.ts"]);
    });

    for (const file of files) for (const days of [1, 365]) {
      it(`${file} at ${String(days)} days`, async () => {
        const env = { ...clean, CLOCK_FORWARD_INNER: "1", NODE_OPTIONS: `--require=${clock}`, CLOCK_FORWARD_MS: String(days * DAY) };
        const failed = await new Promise<string | undefined>((done) => {
          execFile(process.execPath, ["--test", join(import.meta.dirname, file)], { encoding: "utf8", env, maxBuffer: 16 * 1024 * 1024 }, (error, stdout) => done(error === null ? undefined : stdout));
        });
        assert.equal(failed, undefined);
      });
    }
  });

  it("the legs are 0, 1, 30 and 365 days, and the template and each new repository call the workflow each day", () => {
    assert.match(shared, /default: "\[0, 1, 30, 365\]"/);
    const caller = readFileSync(join(root, ".github/workflows/clock-forward.yml"), "utf8");
    assert.match(caller, /uses: \.\/\.github\/workflows\/reusable-clock-forward\.yml\n/);
    assert.match(caller, /- cron: "\d+ \d+ \* \* \*"/);
  });
});
