// Tests the sha256 of the action setup-cue: the table sums.txt, its script, and the step "Get and check the archive"
// with bash and a fake curl. The fake writes each URL to a log and gives the bytes of the test.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, describe, it } from "node:test";
import { addVersion, assetsOf, formatSums, parseSums, SUMS_FILE } from "../../scripts/actions/cue-sums.ts";
import { runBlock } from "../../scripts/workflows/run-block.ts";

const root = resolve(import.meta.dirname, "..", "..");
const read = (path: string): string => readFileSync(join(root, path), "utf8");
const action = read(".github/actions/setup-cue/action.yml");
const temp = mkdtempSync(join(tmpdir(), "setup-cue-"));
after(() => rmSync(temp, { recursive: true, force: true }));

const ASSET = "cue_v0.15.1_linux_amd64.tar.gz";
const BYTES = "the archive";
const SUM = createHash("sha256").update(BYTES).digest("hex");

/** This function starts the step with a table, and gives its exit code, its output and the URLs of curl. */
function get(table: string, over: { sha256?: string; digest?: string } = {}): { code: number | null; out: string; urls: string[] } {
  const dir = mkdtempSync(join(temp, "run-"));
  mkdirSync(join(dir, "bin"));
  writeFileSync(join(dir, "sums.txt"), table);
  const release = JSON.stringify({ assets: [{ name: ASSET, digest: over.digest ?? `sha256:${SUM}` }] });
  writeFileSync(
    join(dir, "bin", "curl"),
    ["#!/bin/bash", 'out=""; url=""', 'while [ $# -gt 0 ]; do case "$1" in -o) out="$2"; shift ;; https://*) url="$1" ;; esac; shift; done', `echo "$url" >> "${dir}/urls"`, `if [ -n "$out" ]; then printf %s '${BYTES}' > "$out"; else echo '${release}'; fi`, ""].join("\n"),
  );
  chmodSync(join(dir, "bin", "curl"), 0o755);
  const env = { ...process.env, PATH: `${join(dir, "bin")}:${process.env["PATH"] ?? ""}`, VERSION: "0.15.1", ASSET, ARCHIVE: join(dir, "archives", ASSET), HIT: "false", SHA256: over.sha256 ?? "", TOKEN: "t", GITHUB_STEP_SUMMARY: join(dir, "summary"), GITHUB_ACTION_PATH: dir };
  const result = spawnSync("bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", runBlock(action, "    - id: get\n")], { env, encoding: "utf8" });
  const urls = existsSync(join(dir, "urls")) ? readFileSync(join(dir, "urls"), "utf8").trim().split("\n") : [];
  return { code: result.status, out: result.stdout + result.stderr, urls };
}

const DOWNLOAD = `https://github.com/cue-lang/cue/releases/download/v0.15.1/${ASSET}`;
const API = "https://api.github.com/repos/cue-lang/cue/releases/tags/v0.15.1";

describe("the step get of setup-cue", { skip: process.platform === "win32" }, () => {
  it("reads the sha256 from the table, with no call to the API", () => {
    // A checkout on Windows can write CRLF
    for (const end of ["\n", "\r\n"]) {
      const { code, out, urls } = get(`# a comment${end}${SUM}  ${ASSET}${end}`);
      assert.equal(code, 0, out);
      assert.deepEqual(urls, [DOWNLOAD]);
      assert.doesNotMatch(out, /::warning::/u);
    }
  });

  it("fails when the release asset is not the asset of the table, also when the API gives the new digest", () => {
    const { code, out, urls } = get(`${"0".repeat(64)}  ${ASSET}\n`);
    assert.equal(code, 1, out);
    assert.match(out, /::error::/u);
    assert.deepEqual(urls, [DOWNLOAD]);
  });

  it("reads the digest of the API for a version that is not in the table, with a warning", () => {
    const { code, out, urls } = get(`${SUM}  other-${ASSET}\n`);
    assert.equal(code, 0, out);
    assert.match(out, /::warning::.*cue-sums\.ts 0\.15\.1/u);
    assert.deepEqual(urls, [API, DOWNLOAD]);
  });

  it("uses the input sha256 before the table", () => {
    const { code, out, urls } = get(`${"0".repeat(64)}  ${ASSET}\n`, { sha256: SUM.toUpperCase() });
    assert.equal(code, 0, out);
    assert.deepEqual(urls, [DOWNLOAD]);
  });
});

describe("the table of setup-cue", () => {
  const table = readFileSync(SUMS_FILE, "utf8").replaceAll("\r\n", "\n");

  it("has each archive of each version, in the form of the script", () => {
    const sums = parseSums(table);
    const versions = new Set([...sums.keys()].map((asset) => /^cue_v(.+?)_/u.exec(asset)?.[1] ?? ""));
    assert.deepEqual([...sums.keys()].sort(), [...versions].flatMap(assetsOf).sort());
    assert.equal(formatSums(sums), table);
  });

  it("has the version that the workflows of the template use", () => {
    const used = [...read(".github/workflows/actions-test.yml").matchAll(/cue-version: "([^"]+)"/gu)].map((match) => match[1] ?? "");
    assert.ok(used.length > 0);
    for (const version of used) for (const asset of assetsOf(version)) assert.ok(parseSums(table).has(asset), asset);
  });

  it("refuses a changed digest, a missing digest and a broken line", () => {
    const digests = Object.fromEntries(assetsOf("1.2.3").map((asset) => [asset, `sha256:${SUM}`]));
    const sums = addVersion(new Map(), "1.2.3", digests);
    assert.equal(sums.size, 6);
    assert.deepEqual(addVersion(sums, "1.2.3", digests), sums);
    const [first = ""] = assetsOf("1.2.3");
    assert.throws(() => addVersion(sums, "1.2.3", { ...digests, [first]: `sha256:${"0".repeat(64)}` }), /changed/u);
    assert.throws(() => addVersion(new Map(), "1.2.3", { ...digests, [first]: null }), /no sha256 digest/u);
    assert.throws(() => parseSums("abc  x\n"), /Not a line/u);
  });
});
