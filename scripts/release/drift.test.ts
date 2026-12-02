// The tests of drift.ts: node --test scripts/release/

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { parseChangeset } from "../../.github/actions/changeset-check/check.ts";
import { classifyDifference, codeChanges, DRIFT_CHANGESET_FILE, driftChangeset, packageFolder, readList, writeDriftChangeset } from "./drift.ts";

const folders: string[] = [];
after(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

const workspace = ["", "packages/vex", "packages/vex-domains"];

test("a lock file update changes no code of a package", () => {
  assert.deepEqual(codeChanges("packages/vex", ["pnpm-lock.yaml"], workspace), []);
  assert.deepEqual(codeChanges("packages/vex", ["pnpm-lock.yaml", "packages/vex/package.json"], workspace), []);
});

test("a source change of the package is a code change", () => {
  assert.deepEqual(codeChanges("packages/vex", ["pnpm-lock.yaml", "packages/vex/src/kernel.ts"], workspace), ["packages/vex/src/kernel.ts"]);
  assert.deepEqual(codeChanges("packages/vex", ["packages/vex/tsdown.config.ts"], workspace), ["packages/vex/tsdown.config.ts"]);
});

test("a change of a different package is no code change of this package", () => {
  assert.deepEqual(codeChanges("packages/vex", ["packages/vex-domains/src/color.ts"], workspace), []);
  // The prefix is a folder: packages/vex is not a prefix of packages/vex-domains.
  assert.deepEqual(codeChanges("packages/vex", ["packages/vex-domains/package.json"], workspace), []);
});

test("for the root package, the dependency files, .github, .changeset and the nested packages are no code change", () => {
  const changed = [
    "package.json",
    "pnpm-lock.yaml",
    "renovate.json",
    ".github/workflows/ci.yml",
    ".changeset/odd-cats.md",
    "packages/vex/src/kernel.ts",
  ];
  assert.deepEqual(codeChanges("", changed, workspace), []);
  assert.deepEqual(codeChanges("", [...changed, "src/index.ts"], workspace), ["src/index.ts"]);
});

test("a dependency file in a subfolder of a package is a code change", () => {
  // Only the files at the top of the package folder are dependency files.
  assert.deepEqual(codeChanges("packages/vex", ["packages/vex/src/package.json"], workspace), ["packages/vex/src/package.json"]);
});

test("the decision for a difference", () => {
  assert.equal(classifyDifference({ pending: true, driftAllowed: false, codeChanges: ["src/a.ts"] }), "pending");
  assert.equal(classifyDifference({ pending: false, driftAllowed: false, codeChanges: [] }), "stop");
  assert.equal(classifyDifference({ pending: false, driftAllowed: false, codeChanges: undefined }), "stop");
  assert.equal(classifyDifference({ pending: false, driftAllowed: true, codeChanges: undefined }), "drift");
  assert.equal(classifyDifference({ pending: false, driftAllowed: true, codeChanges: [] }), "drift");
  assert.equal(classifyDifference({ pending: false, driftAllowed: true, codeChanges: ["packages/vex/src/a.ts"] }), "stop");
});

test("the drift changeset raises each package once, by patch, in order, and Changesets reads it", () => {
  const text = driftChangeset(["@x/b", "@x/a", "@x/b"]);
  assert.ok(text);
  assert.deepEqual(parseChangeset(text), { "@x/a": "patch", "@x/b": "patch" });
  assert.match(text, /^---\n"@x\/a": patch\n"@x\/b": patch\n---\n\n/u);
  assert.equal(driftChangeset(["@x/a", "@x/b"]), text);
  assert.equal(driftChangeset([]), undefined);
});

test("readList reads lines and spaces", () => {
  assert.deepEqual(readList("@x/a\n@x/b\n\n"), ["@x/a", "@x/b"]);
  assert.deepEqual(readList("@x/a @x/b"), ["@x/a", "@x/b"]);
  assert.deepEqual(readList(undefined), []);
  assert.deepEqual(readList(""), []);
});

test("packageFolder gives the folder with / and no end /", () => {
  const repo = join(tmpdir(), "repo");
  assert.equal(packageFolder(repo, repo), "");
  assert.equal(packageFolder(repo, join(repo, "packages", "vex")), "packages/vex");
});

test("writeDriftChangeset writes .changeset/release-drift.md, and nothing for no package", () => {
  const repo = mkdtempSync(join(tmpdir(), "drift-"));
  folders.push(repo);
  mkdirSync(join(repo, ".changeset"));
  assert.equal(writeDriftChangeset(repo, []), undefined);
  const file = writeDriftChangeset(repo, ["@x/a"]);
  assert.equal(file, join(repo, ".changeset", DRIFT_CHANGESET_FILE));
  assert.deepEqual(parseChangeset(readFileSync(join(repo, ".changeset", DRIFT_CHANGESET_FILE), "utf8")), { "@x/a": "patch" });
});
