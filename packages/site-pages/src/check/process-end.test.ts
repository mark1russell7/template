import { spawn, type ChildProcess } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { findBrowser, launch } from "./browser.ts";

/** The most time from the end of a job to the end of each of its processes. */
const LIMIT_MS = 10_000;
const BROWSER_MODULE = new URL("./browser.ts", import.meta.url).href;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** This function gives the processes of a process group that still operate, from `/proc`. A zombie has no memory, so it does not count. */
function groupOf(group: number): number[] {
  return readdirSync("/proc")
    .filter((name) => /^\d+$/.test(name))
    .filter((pid) => {
      try {
        // The name of the program is in parentheses and can have spaces. The state, the parent and the group come after it.
        const [state, , pgrp] = readFileSync(`/proc/${pid}/stat`, "utf8").replace(/^.*\) /s, "").split(" ");
        return Number(pgrp) === group && state !== "Z" && state !== "X";
      } catch {
        return false;
      }
    })
    .map(Number);
}

/** This function waits until the condition holds, at most `ms`. */
async function until(condition: () => boolean, ms: number): Promise<boolean> {
  const end = Date.now() + ms;
  while (!condition()) {
    if (Date.now() > end) return false;
    await sleep(50);
  }
  return true;
}

let folder: string;
let started: ChildProcess[];
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "process-end-"));
  started = [];
});
afterEach(() => {
  for (const { pid } of started) {
    try {
      // Each job of a test has its own group, so this stops only the processes of the test.
      if (pid !== undefined) process.kill(-pid, "SIGKILL");
    } catch {
      // The group is gone, as it is after each good test.
    }
  }
  rmSync(folder, { recursive: true, force: true });
});

/** This function starts Node.js with a script in a new process group. */
function start(name: string, source: string): ChildProcess {
  const file = join(folder, name);
  writeFileSync(file, source);
  const child = spawn(process.execPath, [file], { detached: true, stdio: "ignore", env: { ...process.env, TMPDIR: folder } });
  started.push(child);
  return child;
}

/**
 * A program in the place of Chromium. It refuses `SIGTERM`, as a browser that hangs. It has a child process, which ends
 * when its parent is gone, as the child processes of Chromium do. It writes no DevTools port.
 */
function falseBrowser(): string {
  const file = join(folder, "browser.mjs");
  const helper = `process.stdin.resume().on("end", () => process.exit())`;
  writeFileSync(
    file,
    [
      `#!${process.execPath}`,
      `import { spawn } from "node:child_process";`,
      `import { writeFileSync } from "node:fs";`,
      `process.on("SIGTERM", () => {});`,
      `spawn(process.execPath, ["-e", ${JSON.stringify(helper)}], { stdio: ["pipe", "ignore", "ignore"] });`,
      `writeFileSync(${JSON.stringify(join(folder, "ready"))}, "");`,
      `setInterval(() => {}, 1000);`,
    ].join("\n"),
  );
  chmodSync(file, 0o755);
  return file;
}

/** This function starts a job that starts a browser. `then` is the code of the job after the start of the browser. */
const jobWith = (browser: string, then: string): ChildProcess =>
  start(
    "job.mjs",
    `import { existsSync } from "node:fs";
import { launch } from ${JSON.stringify(BROWSER_MODULE)};
const launched = launch(${JSON.stringify(browser)}, 60_000);
launched.catch(() => {});
const ready = async () => { while (!existsSync(${JSON.stringify(join(folder, "ready"))})) await new Promise((go) => setTimeout(go, 20)); };
${then}
`,
  );
const ended = (job: ChildProcess) => new Promise<{ code: number | null; signal: string | null }>((resolve) => job.once("exit", (code, signal) => resolve({ code, signal })));
const profiles = (): string[] => readdirSync(folder).filter((name) => name.startsWith("site-check-"));

// The tests read the process group from /proc. The code is the same on each system.
describe.skipIf(process.platform !== "linux")("the browser of a job that ends with no close", () => {
  it.each([
    ["an uncaught error", `await ready(); throw new Error("the job failed");`, undefined, { code: 1, signal: null }],
    ["process.exit", `await ready(); process.exit(3);`, undefined, { code: 3, signal: null }],
    ["SIGTERM", "await ready();", "SIGTERM", { code: null, signal: "SIGTERM" }],
    ["SIGINT", "await ready();", "SIGINT", { code: null, signal: "SIGINT" }],
    ["SIGHUP", "await ready();", "SIGHUP", { code: null, signal: "SIGHUP" }],
  ] as const)("stops after %s, with its child processes and its profile, and a different process stays", async (_name, then, signal, end) => {
    const other = start("other.mjs", "setInterval(() => {}, 1000);");
    const job = jobWith(falseBrowser(), then);
    const result = ended(job);
    if (signal !== undefined) {
      expect(await until(() => existsSync(join(folder, "ready")), 20_000)).toBe(true);
      expect(groupOf(job.pid!).length).toBeGreaterThanOrEqual(3);
      job.kill(signal);
    }
    expect(await result).toEqual(end);
    await until(() => groupOf(job.pid!).length === 0, LIMIT_MS);
    expect(groupOf(job.pid!)).toEqual([]);
    expect(profiles()).toEqual([]);
    expect(groupOf(other.pid!)).toEqual([other.pid]);
  }, 40_000);

  it("stops a browser that refuses SIGTERM after a failed start, and takes its signal listeners away", async () => {
    const before = process.listenerCount("SIGTERM");
    const browser = falseBrowser();
    const wait = launch(browser, 1500);
    expect(process.listenerCount("SIGTERM")).toBe(before + 1);
    await expect(wait).rejects.toThrow("no DevTools port");
    expect(process.listenerCount("SIGTERM")).toBe(before);
    const alive = readdirSync("/proc").filter((pid) => /^\d+$/.test(pid)).filter((pid) => {
      try {
        return readFileSync(`/proc/${pid}/cmdline`, "utf8").includes(browser);
      } catch {
        return false;
      }
    });
    expect(alive).toEqual([]);
  }, 30_000);

  const chromium = findBrowser();
  it.skipIf(chromium === undefined || process.env["CI"] === undefined)("stops each process of a real Chromium after an uncaught error", async () => {
    const job = jobWith(chromium!, `await launched; throw new Error("the job failed");`);
    const result = ended(job);
    expect(await until(() => groupOf(job.pid!).length >= 3, 60_000)).toBe(true);
    expect(await result).toEqual({ code: 1, signal: null });
    await until(() => groupOf(job.pid!).length === 0, LIMIT_MS);
    expect(groupOf(job.pid!)).toEqual([]);
  }, 90_000);
});
