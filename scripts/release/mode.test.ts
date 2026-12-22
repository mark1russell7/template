// The tests of mode.ts: node --test scripts/release/

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { main, modeForInput, pendingChangesetFiles, releaseMode } from "./mode.ts";

const folders: string[] = [];
after(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

/** This function makes a repository in a temporary folder, with each file of the map. */
function repo(files: Record<string, unknown>): string {
  const folder = mkdtempSync(join(tmpdir(), "release-mode-"));
  folders.push(folder);
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), typeof content === "string" ? content : JSON.stringify(content));
  }
  return folder;
}

const ROOT = { "package.json": { name: "root", private: true }, "packages/a/package.json": { name: "@x/a", version: "0.4.1" } };
const CONFIG = { ".changeset/config.json": { fixed: [] }, ".changeset/README.md": "# Changesets\n" };
const FIX = '---\n"@x/a": patch\n---\n\nA fix.\n';

test("a repository with no .changeset/config.json: the mode publish, as before the mode", () => {
  const folder = repo({ ...ROOT, ".changeset/one.md": FIX });
  assert.equal(pendingChangesetFiles(folder), undefined);
  const decision = releaseMode(folder);
  assert.equal(decision.mode, "publish");
  assert.deepEqual(decision.changesets, []);
  assert.match(decision.reason, /does not use Changesets/u);
});

test("Changesets with no changeset: the mode publish. README.md is not a changeset", () => {
  const folder = repo({ ...ROOT, ...CONFIG });
  assert.deepEqual(pendingChangesetFiles(folder), []);
  assert.equal(releaseMode(folder).mode, "publish");
});

test("Changesets with changesets: the mode version, with the files in order", () => {
  const folder = repo({ ...ROOT, ...CONFIG, ".changeset/b-two.md": FIX, ".changeset/a-one.md": FIX, ".changeset/notes.txt": "x" });
  const decision = releaseMode(folder);
  assert.equal(decision.mode, "version");
  assert.deepEqual(decision.changesets, [".changeset/a-one.md", ".changeset/b-two.md"]);
  assert.match(decision.reason, /^2 changesets wait: \.changeset\/a-one\.md, \.changeset\/b-two\.md\./u);
});

test("only empty changesets: the mode publish, because no version rises; one that releases gives the mode version", () => {
  const empty = { ".changeset/adopt.md": "---\n---\n\nNo release.\n", ".changeset/map.md": "---\n{}\n\n---\n\n" };
  const decision = releaseMode(repo({ ...ROOT, ...CONFIG, ...empty }));
  assert.equal(decision.mode, "publish");
  assert.deepEqual(decision.changesets, [".changeset/adopt.md", ".changeset/map.md"]);
  assert.match(decision.reason, /^Only empty changesets wait/u);
  assert.equal(releaseMode(repo({ ...ROOT, ...CONFIG, ...empty, ".changeset/fix.md": FIX })).mode, "version");
  // A changeset that does not parse counts as one that releases, so the version step stops on it
  assert.equal(releaseMode(repo({ ...ROOT, ...CONFIG, ...empty, ".changeset/bad.md": "no front matter" })).mode, "version");
});

test("changesets of only unversioned packages: the mode publish, as alerts PR 725 on 11-30 (an empty version pull request)", () => {
  const files = {
    ...ROOT,
    "packages/run/package.json": { name: "@x/run", version: "0.1.0", private: true },
    "packages/site/package.json": { name: "@x/site-docs", version: "0.1.0" },
    ".changeset/README.md": "# Changesets\n",
    ".changeset/run.md": '---\n"@x/run": patch\n---\n\nA private fix.\n',
  };
  // privatePackages version false: changesets never versions @x/run, so the changeset raises no version
  const off = releaseMode(repo({ ...files, ".changeset/config.json": { privatePackages: { version: false, tag: false } } }));
  assert.equal(off.mode, "publish");
  assert.match(off.reason, /^No changeset raises a version: \.changeset\/run\.md\. .*Delete those files\./u);
  // The short form "privatePackages": false is the same
  assert.equal(releaseMode(repo({ ...files, ".changeset/config.json": { privatePackages: false } })).mode, "publish");
  // The default versions private packages: the mode version
  assert.equal(releaseMode(repo({ ...files, ".changeset/config.json": {} })).mode, "version");
  // The "ignore" of the config, with a glob, also makes a package unversioned
  const ignored = repo({ ...files, ".changeset/config.json": { ignore: ["@x/site-*"] }, ".changeset/run.md": '---\n"@x/site-docs": minor\n---\n\nDocs.\n' });
  assert.equal(releaseMode(ignored).mode, "publish");
  // One changeset that names a versioned package gives the mode version
  const both = repo({ ...files, ".changeset/config.json": { privatePackages: false }, ".changeset/fix.md": FIX });
  assert.equal(releaseMode(both).mode, "version");
  // A name that is not in the workspace counts as one that releases, so the version step stops on it
  const unknown = repo({ ...files, ".changeset/config.json": { privatePackages: false }, ".changeset/x.md": '---\n"@x/gone": patch\n---\n\nX.\n' });
  assert.equal(releaseMode(unknown).mode, "version");
});

test("the reason lists at most 10 changesets, then a count", () => {
  const files = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`.changeset/c${String(i).padStart(2, "0")}.md`, FIX]));
  assert.match(releaseMode(repo({ ...ROOT, ...CONFIG, ...files })).reason, /\.changeset\/c09\.md and 2 more\./u);
});

test("pre mode: a changeset that pre.json names is consumed, and a new one is pending", () => {
  const pre = { mode: "pre", tag: "next", initialVersions: {}, changesets: ["old-one"] };
  const consumed = repo({ ...ROOT, ...CONFIG, ".changeset/pre.json": pre, ".changeset/old-one.md": FIX });
  assert.equal(releaseMode(consumed).mode, "publish");
  const fresh = repo({ ...ROOT, ...CONFIG, ".changeset/pre.json": pre, ".changeset/old-one.md": FIX, ".changeset/new-one.md": FIX });
  assert.deepEqual(releaseMode(fresh).changesets, [".changeset/new-one.md"]);
});

test("pre mode exit: each changeset is pending again", () => {
  const pre = { mode: "exit", tag: "next", initialVersions: {}, changesets: ["old-one"] };
  const folder = repo({ ...ROOT, ...CONFIG, ".changeset/pre.json": pre, ".changeset/old-one.md": FIX });
  assert.deepEqual(releaseMode(folder).changesets, [".changeset/old-one.md"]);
});

test("a pre.json of an unknown form stops the decision", () => {
  assert.throws(() => releaseMode(repo({ ...ROOT, ...CONFIG, ".changeset/pre.json": "{" })), /pre\.json is not JSON/u);
  assert.throws(() => releaseMode(repo({ ...ROOT, ...CONFIG, ".changeset/pre.json": { mode: "pre" } })), /"changesets" as a list/u);
});

test("main writes the mode to GITHUB_OUTPUT and the reason to the summary", () => {
  const plain = repo(ROOT);
  const output = join(plain, "output.txt");
  const summary = join(plain, "summary.md");
  assert.equal(main(plain, { GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: summary }), 0);
  assert.equal(readFileSync(output, "utf8"), "mode=publish\n");
  assert.match(readFileSync(summary, "utf8"), /^Release mode: \*\*publish\*\*\. The repository does not use Changesets\./u);

  const pending = repo({ ...ROOT, ...CONFIG, ".changeset/one.md": FIX });
  const versionOutput = join(pending, "output.txt");
  assert.equal(main(pending, { GITHUB_OUTPUT: versionOutput }), 0);
  assert.equal(readFileSync(versionOutput, "utf8"), "mode=version\n");
});

test("main gives 1 and writes no mode when pre.json is broken", () => {
  const folder = repo({ ...ROOT, ...CONFIG, ".changeset/pre.json": "{" });
  const output = join(folder, "output.txt");
  assert.equal(main(folder, { GITHUB_OUTPUT: output }), 1);
  assert.throws(() => readFileSync(output, "utf8"));
});

test("the input mode publish gives the mode publish also when changesets wait: the version commit of a caller gate", () => {
  const pending = repo({ ...ROOT, ...CONFIG, ".changeset/one.md": FIX });
  assert.equal(releaseMode(pending).mode, "version");
  const decision = modeForInput(pending, "publish");
  assert.equal(decision.mode, "publish");
  assert.deepEqual(decision.changesets, [".changeset/one.md"]);
  assert.match(decision.reason, /input mode "publish", so the waiting changesets do not stop the publish: \.changeset\/one\.md\./u);
  // With no changeset and with no .changeset/config.json, the input publish gives the mode publish too
  assert.equal(modeForInput(repo({ ...ROOT, ...CONFIG }), "publish").mode, "publish");
  assert.deepEqual(modeForInput(repo(ROOT), "publish").changesets, []);
});

test("the input mode auto, an empty input and no input give the decision of releaseMode", () => {
  const pending = repo({ ...ROOT, ...CONFIG, ".changeset/one.md": FIX });
  for (const input of [undefined, "", " ", "auto", " auto "]) {
    assert.deepEqual(modeForInput(pending, input), releaseMode(pending), `input ${JSON.stringify(input)}`);
  }
});

test("an unknown input mode stops the decision, and main gives 1 and writes no mode", () => {
  const folder = repo({ ...ROOT, ...CONFIG });
  assert.throws(() => modeForInput(folder, "version"), /The input mode "version" is not known\. Use "auto" or "publish"\./u);
  const output = join(folder, "output.txt");
  assert.equal(main(folder, { GITHUB_OUTPUT: output, RELEASE_MODE: "Publish" }), 1);
  assert.throws(() => readFileSync(output, "utf8"));
});

test("main reads the input mode from RELEASE_MODE", () => {
  const pending = repo({ ...ROOT, ...CONFIG, ".changeset/one.md": FIX });
  const output = join(pending, "output.txt");
  const summary = join(pending, "summary.md");
  assert.equal(main(pending, { GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: summary, RELEASE_MODE: "publish" }), 0);
  assert.equal(readFileSync(output, "utf8"), "mode=publish\n");
  assert.match(readFileSync(summary, "utf8"), /^Release mode: \*\*publish\*\*\. The caller gave the input mode "publish"/u);
  const auto = join(pending, "auto.txt");
  assert.equal(main(pending, { GITHUB_OUTPUT: auto, RELEASE_MODE: "auto" }), 0);
  assert.equal(readFileSync(auto, "utf8"), "mode=version\n");
});
