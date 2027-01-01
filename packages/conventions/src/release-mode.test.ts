// The rule release-mode: the job version and the condition of the mode in an old release.yml, its second run, the forms it
// does not know, and the check and fix on a fixture repository.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gitFixtures } from "@mark1russell7/rigor-testkit/git-fixture";
import { afterAll, describe, expect, it } from "vitest";
import { runChecks, runFix, type RuleResult } from "./index.ts";
import { CHANGESET_FILTER_FAILS_FROM, addChangesetFilter, addReleaseMode, callsReleaseBuild, hasReleaseMode, missesChangesets, releaseModeRule } from "./rules/release-mode.ts";

const repos = gitFixtures("conventions-release-mode-");
afterAll(() => repos.remove());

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

/** This function gives a release.yml with the mode and with these lines of `on`. */
function current(on: readonly string[]): string {
  return expectChanged(addReleaseMode(OLD)).replace("on:\n  push:\n    branches: [main]\n", ["on:", ...on, ""].join("\n"));
}
/** The filter of one repository on 2026-12-23: only the package.json of each package. */
const NARROW = current(["  push:", "    branches: [main]", '    paths: ["packages/*/package.json"]']);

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
  const root = repos.folder();
  writeFileSync(join((mkdirSync(root, { recursive: true }), root), "package.json"), '{ "name": "one" }\n');
  repos.write(root, files);
  repos.stageAll(root);
  return root;
}

/** This function gives the one repository of the tests with Changesets, with this release.yml. The rule reads the file from the disk. */
function withChangesets(release: string): string {
  const root = repos.shared("changesets", () => repository({ [RELEASE]: release, ".changeset/config.json": "{}\n" }));
  repos.write(root, { [RELEASE]: release });
  return root;
}

function check(root: string, today: string = releaseModeRule.failsFrom ?? ""): RuleResult {
  // No call reads the real day: a call with no day gets failsFrom (the break case). The day before it is the warn case.
  const result = runChecks({ root, only: [ID], today }).rules[0];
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

describe("missesChangesets", () => {
  const push = (...filter: string[]): string => current(["  push:", ...filter.map((line) => `    ${line}`)]);

  it("finds a push filter that starts no run for a changeset", () => {
    for (const filter of [
      ['paths: ["packages/*/package.json"]'],
      ["paths: [packages/client/package.json]"],
      ["paths:", '  - "packages/*/package.json"'],
      ['paths: [".changeset/config.json"]'],
      ['paths: ["**", "!.changeset/**"]'],
      ['paths-ignore: [".changeset/**"]'],
      ['paths-ignore: ["**/*.md"]'],
    ]) {
      expect(missesChangesets(push(...filter)), filter.join(" ")).toBe(true);
    }
  });

  it("passes a push with no path filter, and each filter that a changeset matches", () => {
    for (const filter of [
      ["branches: [main]"],
      ['paths: ["packages/*/package.json", ".changeset/*.md"]'],
      ['paths: [".changeset/**"]'],
      ['paths: ["**"]'],
      ['paths: ["!.changeset/**", ".changeset/*.md"]'],
      ['paths-ignore: ["docs/**"]'],
    ]) {
      expect(missesChangesets(push(...filter)), filter.join(" ")).toBe(false);
    }
    expect(missesChangesets(current(["  workflow_dispatch:"]))).toBe(false);
  });

  it("passes the release.yml of the template, the source of each copy", () => {
    expect(missesChangesets(readFileSync(TEMPLATE_RELEASE, "utf8"))).toBe(false);
  });
});

describe("addChangesetFilter", () => {
  it("adds the changeset path as the last path, once, and keeps the line ends", () => {
    const text = expectChanged(addChangesetFilter(NARROW));
    expect(text).toContain('    paths: ["packages/*/package.json", ".changeset/*.md"]\n');
    expect(missesChangesets(text)).toBe(false);
    expect(expectChanged(addChangesetFilter(text))).toBe(text);
    expect(expectChanged(addChangesetFilter(NARROW.replace(/\n/gu, "\r\n")))).toBe(text.replace(/\n/gu, "\r\n"));
    const block = NARROW.replace('    paths: ["packages/*/package.json"]\n', '    paths:\n      - "packages/*/package.json"\n');
    expect(expectChanged(addChangesetFilter(block))).toContain('      - "packages/*/package.json"\n      - ".changeset/*.md"\n');
  });

  it("gives a reason, and the text as it is, for a filter that it cannot edit", () => {
    for (const filter of ["paths: []", 'paths: ["a.json",]', "paths: a.json", 'paths:\n    - "a.json"', 'paths-ignore: [".changeset/**"]']) {
      const text = NARROW.replace('paths: ["packages/*/package.json"]', filter);
      const result = addChangesetFilter(text);
      expect(result.reason, filter).toMatch(/push filter|path filter/u);
      expect(result.text, filter).toBe(text);
    }
  });
});

describe("the rule release-mode", () => {
  it("finds a push filter with no changeset path in a repository with Changesets, and its fix makes the check pass", () => {
    const root = withChangesets(NARROW);
    const late = check(root, CHANGESET_FILTER_FAILS_FROM);
    expect(late.status).toBe("break");
    expect(late.breaks).toHaveLength(1);
    expect(late.breaks[0]?.message).toMatch(/leaves \.changeset\/\*\.md out/u);
    // The line of on.push
    expect(NARROW.split("\n")[(late.breaks[0]?.line ?? 0) - 1]).toBe("  push:");
    const fixed = runFix({ root, only: [ID] });
    expect(fixed.changed).toEqual([RELEASE]);
    expect(readFileSync(join(root, RELEASE), "utf8")).toBe(expectChanged(addChangesetFilter(NARROW)));
    // The last check of the fix, on the changed file
    expect(fixed.result.rules[0]?.status).toBe("pass");
  });

  it("passes the same filter in a repository with no Changesets, where no changeset can wait", () => {
    expect(check(repository({ [RELEASE]: NARROW }), CHANGESET_FILTER_FAILS_FROM).breaks).toHaveLength(0);
  });

  it("warns before the day of the filter, and gives a person the filter that it cannot edit", () => {
    const root = withChangesets(NARROW.replace('paths: ["packages/*/package.json"]', 'paths-ignore: [".changeset/**"]'));
    // The day is after the day of the older checks
    const early = check(root, "2027-01-17");
    expect(early.status).toBe("warn");
    expect(early.note).toMatch(/fails from 2027-01-18/u);
    const [found] = early.breaks;
    expect(found?.edits).toBeUndefined();
    expect(found?.fix).toMatch(/A person must change it/u);
  });

  it("keeps the day of the older checks", () => {
    expect(releaseModeRule.failsFrom).toBe("2026-12-07");
    expect(check(withChangesets(OLD), "2026-12-06").status).toBe("warn");
  });

  it("breaks on an old release.yml, and its fix makes the check pass", () => {
    const root = repository({ [RELEASE]: OLD });
    const before = check(root);
    expect(before.breaks).toHaveLength(1);
    expect(before.status).toBe("break");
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
