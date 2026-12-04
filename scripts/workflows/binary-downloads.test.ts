// Tests of the probe of binary downloads (binary-downloads.ts): the lines of each known binary, the step of each
// download, the time and the color codes of a log line, and the names of the repositories.
import assert from "node:assert/strict";
import { test } from "node:test";
import { BINARIES, binaryDownloads, reposOf } from "./binary-downloads.ts";

// The lines of the failed job of 2026-12-04 (template run 47233189548, job presets (electron)), shortened.
const ELECTRON_LOG = [
  "2026-12-04T00:06:38.2038000Z ##[group]Run pnpm --filter \"@template/$PACKAGE\" smoke",
  "2026-12-04T00:06:38.6543552Z $ tsdown && electron build/main/main.js --smoke",
  "2026-12-04T00:06:38.9010595Z Downloading Electron binary...",
  "2026-12-04T00:06:39.3500954Z TypeError: fetch failed",
].join("\n");

test("a download of Electron names its binary, its step and its line", () => {
  assert.deepEqual(binaryDownloads(ELECTRON_LOG), [
    { binary: "Electron", step: "Run pnpm --filter \"@template/$PACKAGE\" smoke", line: "Downloading Electron binary..." },
  ]);
});

test("each browser of Playwright is one download, in the step of its group", () => {
  const log = [
    "2026-12-04T01:00:00.0000000Z ##[group]Run npx playwright install chromium firefox",
    "2026-12-04T01:00:01.0000000Z Downloading Chromium 140.0.7339.16 (playwright build v1187) from https://cdn.playwright.dev/dbazure/download/playwright/builds/chromium/1187/chromium-linux.zip",
    "2026-12-04T01:00:05.0000000Z \u001b[32mDownloading Firefox 141.0 (playwright build v1490) from https://cdn.playwright.dev/firefox.zip\u001b[0m",
    "2026-12-04T01:00:09.0000000Z ##[endgroup]",
  ].join("\n");
  const found = binaryDownloads(log);
  assert.deepEqual(found.map((d) => d.binary), ["Playwright browser", "Playwright browser"]);
  assert.ok(found.every((d) => d.step === "Run npx playwright install chromium firefox"));
  // The color codes go, so the line starts with its text
  assert.ok(found[1]?.line.startsWith("Downloading Firefox 141.0"));
});

test("a log with no download, or a line that only names a binary, gives no download", () => {
  const log = [
    "2026-12-04T00:06:30.5353655Z Cache restored from key: setup-electron-Linux-X64-45.6.0",
    "2026-12-04T00:06:31.0000000Z Electron 45.6.0: /home/runner/node_modules/electron/dist/electron (try 1)",
    "2026-12-04T00:06:32.0000000Z The test says: Downloading Electron binary is a log line of the package.",
    "2026-12-04T00:06:33.0000000Z Downloading Chromium from a mirror",
  ].join("\n");
  assert.deepEqual(binaryDownloads(log), []);
  assert.deepEqual(binaryDownloads(""), []);
});

test("a download before the first group has an empty step, and a CRLF log gives the same line", () => {
  assert.deepEqual(binaryDownloads("Downloading Electron binary...\r\n"), [{ binary: "Electron", step: "", line: "Downloading Electron binary..." }]);
});

test("the probe can take its own list of binaries", () => {
  const own = [{ name: "cue", pattern: /^Get cue / }];
  assert.deepEqual(binaryDownloads("##[group]Run setup\nGet cue 0.15.1", own), [{ binary: "cue", step: "Run setup", line: "Get cue 0.15.1" }]);
  assert.deepEqual(binaryDownloads(ELECTRON_LOG, own), []);
  assert.equal(BINARIES.length, 2);
});

test("the names of the repositories are a comma list of owner/name", () => {
  assert.deepEqual(reposOf("mark1russell7/template, o/r.js ,"), ["mark1russell7/template", "o/r.js"]);
  assert.deepEqual(reposOf(""), []);
  assert.throws(() => reposOf("template"), /not a repository name of the form owner\/name/);
  assert.throws(() => reposOf("a/b/c"), /not a repository name/);
});
