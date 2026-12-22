import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LAUNCH_WAIT_MS, launch, launchWaitMs, NoPortError } from "./browser.ts";

/**
 * A fake browser: a Node.js script that records each start in a state file. On start number `opensOn` and later, it opens a
 * DevTools port with a page target and a WebSocket handshake. Before that, it stays alive and writes no port.
 */
const FAKE = `#!/usr/bin/env node
const { appendFileSync, readFileSync, writeFileSync } = require("node:fs");
const { createServer } = require("node:http");
const { createHash } = require("node:crypto");
const { join } = require("node:path");
const state = process.env.FAKE_BROWSER_STATE;
const profile = process.argv.find((a) => a.startsWith("--user-data-dir=")).slice("--user-data-dir=".length);
appendFileSync(state, profile + "\\n");
const start = readFileSync(state, "utf8").split("\\n").filter(Boolean).length;
if (process.env.FAKE_BROWSER_WRITES) process.stderr.write(process.env.FAKE_BROWSER_WRITES + "\\n");
if (start < Number(process.env.FAKE_BROWSER_OPENS_ON)) {
  setInterval(() => {}, 1000);
} else {
  const server = createServer((req, res) => {
    const port = server.address().port;
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify([{ type: "page", webSocketDebuggerUrl: "ws://127.0.0.1:" + port + "/devtools/page/1" }]));
  });
  server.on("upgrade", (req, socket) => {
    const accept = createHash("sha1").update(req.headers["sec-websocket-key"] + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64");
    socket.write("HTTP/1.1 101 Switching Protocols\\r\\nUpgrade: websocket\\r\\nConnection: Upgrade\\r\\nSec-WebSocket-Accept: " + accept + "\\r\\n\\r\\n");
  });
  server.listen(0, "127.0.0.1", () => writeFileSync(join(profile, "DevToolsActivePort"), server.address().port + "\\n/devtools/browser/fake\\n"));
}
`;

describe.skipIf(process.platform === "win32")("launch: a browser that gives no DevTools port in the wait", () => {
  let folder: string;
  let state: string;
  let executable: string;
  let warnings: string[];

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), "fake-browser-"));
    state = join(folder, "starts.txt");
    writeFileSync(state, "");
    executable = join(folder, "browser");
    writeFileSync(executable, FAKE);
    chmodSync(executable, 0o755);
    process.env["FAKE_BROWSER_STATE"] = state;
    warnings = [];
    vi.spyOn(process.stderr, "write").mockImplementation((text) => (warnings.push(String(text)), true));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    delete process.env["FAKE_BROWSER_STATE"];
    delete process.env["FAKE_BROWSER_OPENS_ON"];
    delete process.env["FAKE_BROWSER_WRITES"];
    rmSync(folder, { recursive: true, force: true });
  });

  const starts = () => readFileSync(state, "utf8").split("\n").filter(Boolean);

  it("passes when the second start opens the port, and the second start has a new profile folder", async () => {
    process.env["FAKE_BROWSER_OPENS_ON"] = "2";
    const browser = await launch(executable, 1500);
    try {
      const profiles = starts();
      expect(profiles).toHaveLength(2);
      expect(new Set(profiles).size).toBe(2);
      expect(existsSync(profiles[0]!)).toBe(false);
      expect(warnings.join("")).toContain("no DevTools port after 1500 ms, so the check starts the browser one more time");
    } finally {
      await browser.close();
    }
    expect(existsSync(starts()[1]!)).toBe(false);
  }, 20_000);

  it("fails after the retry when the browser never opens the port, and tries only two times", async () => {
    process.env["FAKE_BROWSER_OPENS_ON"] = "99";
    await expect(launch(executable, 600)).rejects.toThrow(/no DevTools port after 600 ms/);
    await expect(launch(executable, 600)).rejects.toBeInstanceOf(NoPortError);
    expect(starts()).toHaveLength(4);
    for (const profile of starts()) expect(existsSync(profile)).toBe(false);
  }, 20_000);

  it("does not retry a first start that opens the port", async () => {
    process.env["FAKE_BROWSER_OPENS_ON"] = "1";
    const browser = await launch(executable, 5000);
    await browser.close();
    expect(starts()).toHaveLength(1);
    expect(warnings.join("")).toBe("");
  }, 20_000);

  it("gives the last output of the browser in the error of the wait", async () => {
    process.env["FAKE_BROWSER_OPENS_ON"] = "99";
    process.env["FAKE_BROWSER_WRITES"] = "ERROR:zygote_host_impl_linux.cc: a cause of the slow start";
    await expect(launch(executable, 600)).rejects.toThrow(/no DevTools port after 600 ms\. The browser wrote:\nERROR:zygote_host_impl_linux\.cc: a cause of the slow start/);
  }, 20_000);

  it("ends the wait at once when the browser writes that it cannot open its port", async () => {
    process.env["FAKE_BROWSER_OPENS_ON"] = "99";
    process.env["FAKE_BROWSER_WRITES"] = "ERROR:devtools_http_handler.cc: Cannot start http server for devtools.";
    // The wait is longer than the limit of the test, so only the output can end it.
    await expect(launch(executable, 600_000)).rejects.toThrow(/cannot open its DevTools port\. The browser wrote:\nERROR:devtools_http_handler/);
    expect(starts()).toHaveLength(2);
  }, 20_000);

  it("gives the output of a browser that stops at once", async () => {
    // Node is the browser here: it writes the flag that it does not know, and it stops.
    await expect(launch(process.execPath, 10_000)).rejects.toThrow(/the browser stopped[^]*The browser wrote:\n[^]*bad option/);
  }, 20_000);

  it("does not retry a browser that stops at once", async () => {
    // Node is the browser here: it refuses the flags of Chromium and stops.
    await expect(launch(process.execPath, 10_000)).rejects.toThrow(/the browser (stopped|did not start)/);
    expect(warnings.join("")).not.toContain("one more time");
  }, 20_000);
});

describe("launchWaitMs: the one setting of the launch wait", () => {
  it("gives the default with no variable", () => {
    expect(launchWaitMs({})).toBe(LAUNCH_WAIT_MS);
  });

  it("reads a positive whole number of milliseconds", () => {
    expect(launchWaitMs({ SITE_CHECK_LAUNCH_MS: "90000" })).toBe(90_000);
    expect(launchWaitMs({ SITE_CHECK_LAUNCH_MS: " 45000 " })).toBe(45_000);
  });

  it.each(["", "0", "-5", "1.5", "abc", "1e4", "NaN", "99999999999999999999"])("gives the default for %j", (value) => {
    expect(launchWaitMs({ SITE_CHECK_LAUNCH_MS: value })).toBe(LAUNCH_WAIT_MS);
  });
});
