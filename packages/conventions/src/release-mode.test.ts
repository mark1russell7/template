// The rule release-mode: the job version and the condition of the mode in an old release.yml, its second run, the forms it
// does not know, and the check and fix on a fixture repository.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { runChecks, runFix, type RuleResult } from "./index.ts";
import { addReleaseMode, callsReleaseBuild, hasReleaseMode, releaseModeRule } from "./rules/release-mode.ts";

const temp = mkdtempSync(join(tmpdir(), "conventions-release-mode-"));
afterAll(() => rmSync(temp, { recursive: true, force: true }));
let fixtures = 0;

const ID = "release-mode";
const RELEASE = ".github/workflows/release.yml";
const SHA = "d15870a3cf885acf80dd4c1d404d417d74e425ee";
/** The release.yml of the template, two folders up from this package. */
const TEMPLATE_RELEASE = join(dirname(fileURLToPath(import.meta.url)), "../../../.github/workflows/release.yml");

/** The release.yml of a repository that was copied before the mode (the form of guidebook on 11-30). */
const OLD = `name: Release
on:
  push:
    branches: [main]
jobs:
  tree:
    uses: mark1russell7/template/.github/workflows/reusable-release-tree.yml@${SHA} # main
  build:
    name: Build and pack
    needs: [tree]
    if: >-
      \${{ !cancelled() && needs.tree.result == 'success' }}
    uses: mark1russell7/template/.github/workflows/reusable-release-build.yml@${SHA} # main
    permissions:
      contents: read

  publish:
    name: Publish to npm
    needs: build
    # The condition names the result of build.
    if: \${{ !cancelled() && needs.build.result == 'success' }}
    runs-on: ubuntu-latest
    steps:
      - id: publish
        uses: mark1russell7/template/.github/actions/npm-publish@${SHA} # main

  tag:
    name: Git tag and GitHub release
    needs: [build, publish]
    if: \${{ !cancelled() && needs.build.result == 'success' }}
    uses: mark1russell7/template/.github/workflows/reusable-release-tag.yml@${SHA} # main
    with:
      published: \${{ needs.publish.outputs.published }}
`;

/** This function gives the changed text of a result, and fails the test when the result has a reason. */
function expectChanged(result: { text: string; reason?: string }): string {
  expect(result.reason).toBeUndefined();
  return result.text;
}

/** This function gives the reason for the text, and fails the test when it has none or the text changed. */
function expectReason(before: string): string {
  const result = addReleaseMode(before);
  expect(result.text).toBe(before);
  if (result.reason === undefined) throw new Error("the result has no reason");
  return result.reason;
}

/** This function gives the lines of the job `name` at two spaces. */
function job(text: string, name: string): string[] {
  const lines = text.split(/\r?\n/u);
  const start = lines.indexOf(`  ${name}:`);
  if (start < 0) throw new Error(`no job ${name}`);
  const end = lines.findIndex((line, i) => i > start && /^ {0,2}\S/u.test(line));
  return lines.slice(start, end < 0 ? undefined : end);
}

const ifOf = (text: string, name: string): string | undefined => job(text, name).find((line) => /^ {4}if:/u.test(line));

/** This function makes a git repository with the files, and gives its root. */
function repository(files: Record<string, string>): string {
  const root = join(temp, String(fixtures++));
  writeFileSync(join((mkdirSync(root, { recursive: true }), root), "package.json"), '{ "name": "one" }\n');
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  }
  for (const args of [["init", "-q", "-b", "main"], ["add", "-A"], ["commit", "-q", "-m", "first"]]) {
    const result = spawnSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: root, encoding: "utf8" });
    if (result.status !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
  }
  return root;
}

function check(root: string): RuleResult {
  // No call reads the real day: a call with no day gets failsFrom (the break case). The day before it is the warn case.
  const result = runChecks({ root, only: [ID], today: releaseModeRule.failsFrom ?? "" }).rules[0];
  if (result === undefined) throw new Error("no result");
  return result;
}

describe("addReleaseMode", () => {
  it("gives an old release.yml the job version and the mode in publish and tag", () => {
    const text = expectChanged(addReleaseMode(OLD));
    const version = job(text, "version");
    expect(version).toContain(
      "    if: ${{ !cancelled() && needs.build.result == 'success' && (needs.build.outputs.mode == 'version' || needs.build.outputs.drift != '') }}",
    );
    expect(version).toContain(`    uses: mark1russell7/template/.github/workflows/reusable-release-version.yml@${SHA} # main`);
    expect(version).toContain("      app-id: ${{ vars.VERSION_PR_APP_ID }}");
    expect(version).toContain("      app-key: ${{ secrets.VERSION_PR_APP_KEY }}");
    for (const name of ["publish", "tag"]) {
      expect(ifOf(text, name)).toBe("    if: ${{ !cancelled() && needs.build.result == 'success' && needs.build.outputs.mode != 'version' }}");
    }
    // The job version comes before the job publish, and the comment of publish stays with publish
    expect(text.indexOf("  version:")).toBeLessThan(text.indexOf("  publish:"));
    expect(job(text, "publish").join("\n")).toMatch(/# The condition names the result of build\./u);
  });

  it("gives a job publish with no condition success() and the mode after its needs (the form of rigor on 11-30)", () => {
    const plain = OLD.replace("    # The condition names the result of build.\n    if: ${{ !cancelled() && needs.build.result == 'success' }}\n", "");
    const text = expectChanged(addReleaseMode(plain));
    const publish = job(text, "publish");
    expect(publish[publish.indexOf("    needs: build") + 1]).toBe("    if: ${{ success() && needs.build.outputs.mode != 'version' }}");
    expect(expectChanged(addReleaseMode(text))).toBe(text);
    expect(expectReason(plain.replace("    needs: build\n    runs-on", "    needs: other\n    runs-on"))).toMatch(/does not need the job build/u);
  });

  it("gives an old condition of the job version the output drift, once, and leaves a different form", () => {
    const once = expectChanged(addReleaseMode(OLD));
    const drift = "(needs.build.outputs.mode == 'version' || needs.build.outputs.drift != '') }}";
    expect(ifOf(once, "version")).toContain(drift);
    const old = once.replace(drift, "needs.build.outputs.mode == 'version' }}");
    expect(old).not.toContain("needs.build.outputs.drift");
    const fixed = expectChanged(addReleaseMode(old));
    expect(fixed).toBe(once);
    expect(expectChanged(addReleaseMode(fixed))).toBe(fixed);
    const own = old.replace("needs.build.outputs.mode == 'version' }}", "needs.build.outputs.mode == 'version' && vars.RELEASE != 'off' }}");
    expect(expectChanged(addReleaseMode(own))).toBe(own);
  });

  it("changes nothing on a second run", () => {
    const once = expectChanged(addReleaseMode(OLD));
    expect(hasReleaseMode(once)).toBe(true);
    expect(expectChanged(addReleaseMode(once))).toBe(once);
  });

  it("gives the same conditions as the release.yml of the template, and leaves that file as it is", () => {
    const template = readFileSync(TEMPLATE_RELEASE, "utf8");
    expect(expectChanged(addReleaseMode(template))).toBe(template);
    const changed = expectChanged(addReleaseMode(OLD));
    for (const name of ["version", "publish", "tag"]) expect(ifOf(changed, name), name).toBe(ifOf(template, name));
  });

  it("adds .changeset/*.md to a path filter of on.push that has package.json, in the flow and the block form", () => {
    const flow = OLD.replace("    branches: [main]\n", '    branches: [main]\n    paths: ["package.json", "packages/*/package.json"]\n');
    const text = expectChanged(addReleaseMode(flow));
    expect(text).toContain('    paths: ["package.json", "packages/*/package.json", ".changeset/*.md"]');
    expect(expectChanged(addReleaseMode(text))).toBe(text);
    const block = OLD.replace("    branches: [main]\n", '    branches: [main]\n    paths:\n      - "package.json"\n');
    const blockText = expectChanged(addReleaseMode(block));
    expect(blockText).toContain('    paths:\n      - "package.json"\n      - ".changeset/*.md"\n');
    expect(expectChanged(addReleaseMode(blockText))).toBe(blockText);
    // A file with the mode and no changeset path changes only its filter
    const modeOnly = expectChanged(addReleaseMode(OLD)).replace("    branches: [main]\n", '    branches: [main]\n    paths: ["package.json"]\n');
    expect(expectChanged(addReleaseMode(modeOnly)).replace("    # .changeset/*.md: the merge of a changeset opens or updates the version pull request\n", "")).toBe(
      modeOnly.replace('paths: ["package.json"]', 'paths: ["package.json", ".changeset/*.md"]'),
    );
    // A filter with no root package.json is not the release filter of the template (the own gate of client), so it does not change
    for (const filter of ['["src/**"]', "[packages/client/package.json]"]) {
      const other = OLD.replace("    branches: [main]\n", `    branches: [main]\n    paths: ${filter}\n`);
      expect(expectChanged(addReleaseMode(other))).not.toContain(".changeset/*.md");
    }
  });

  it("keeps CRLF line ends", () => {
    const text = expectChanged(addReleaseMode(OLD.replace(/\n/gu, "\r\n")));
    expect(text.replace(/\r\n/gu, "")).not.toMatch(/\n/u);
  });

  it("gives a reason, and no text, for a form that it does not know", () => {
    const unpinned = OLD.replace(/reusable-release-build\.yml@[0-9a-f]{40}/u, "reusable-release-build.yml@main");
    expect(callsReleaseBuild(unpinned)).toBe(false);
    expect(expectReason(unpinned)).toMatch(/full commit/u);
    const multiLine = OLD.replace(
      "    # The condition names the result of build.\n    if: ${{ !cancelled() && needs.build.result == 'success' }}",
      "    if: >-\n      ${{ !cancelled() && needs.build.result == 'success' }}",
    );
    expect(expectReason(multiLine)).toMatch(/not on one line/u);
    expect(expectReason(OLD.replace(/\n {2}tag:[\s\S]*$/u, "\n"))).toMatch(/no job "tag"/u);
  });
});

describe("the rule release-mode", () => {
  it("breaks on an old release.yml, and its fix makes the check pass", () => {
    const root = repository({ [RELEASE]: OLD });
    const before = check(root);
    expect(before.breaks).toHaveLength(1);
    expect(runFix({ root, only: [ID] }).changed).toEqual([RELEASE]);
    expect(readFileSync(join(root, RELEASE), "utf8")).toBe(expectChanged(addReleaseMode(OLD)));
    expect(check(root).breaks).toHaveLength(0);
  });

  it("skips a repository with no release.yml or one that does not call the build of the template", () => {
    expect(check(repository({ "README.md": "x\n" })).note).toMatch(/no release\.yml/u);
    expect(check(repository({ [RELEASE]: "jobs:\n  build:\n    runs-on: ubuntu-latest\n" })).note).toMatch(/calls no reusable-release-build/u);
  });

  it("gives a fix for a person, and no edit, for a form that it does not know", () => {
    const root = repository({ [RELEASE]: OLD.replace(/\n {2}tag:[\s\S]*$/u, "\n") });
    const result = check(root);
    expect(result.breaks).toHaveLength(1);
    expect(result.breaks[0]?.edits).toBeUndefined();
    expect(result.breaks[0]?.fix).toMatch(/A person must change it/u);
  });
});
