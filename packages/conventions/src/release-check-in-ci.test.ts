// The rule release-check-in-ci on small repositories. The test gives the list of the files to the rule, so no case starts git.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { gitFixtures } from "@mark1russell7/rigor-testkit/git-fixture";
import { afterAll, describe, expect, it } from "vitest";
import { createContext, defaultOptions, releaseCheckInCi, type RuleOutcome } from "./index.ts";

const repos = gitFixtures("conventions-release-check-");
afterAll(() => repos.remove());

const PIN = "1111111111111111111111111111111111111111";
const CI = ".github/workflows/ci.yml";
const RELEASE = ".github/workflows/release.yml";
const MEMBER = "packages/a/package.json";
const ACTION = `mark1russell7/template/.github/actions/release-check@${PIN}`;

/** This function gives a workflow with one call of the shared CI. */
const caller = (on: string, extra = ""): string => `on: ${on}\njobs:\n  ci:\n    uses: mark1russell7/template/.github/workflows/reusable-ci.yml@${PIN} # main\n${extra}`;

/** The files of a repository that publishes one package. */
const PUBLISHES: Readonly<Record<string, string>> = {
  "package.json": '{ "name": "root", "private": true }',
  "pnpm-workspace.yaml": 'packages:\n  - "packages/*"\n',
  [MEMBER]: '{ "name": "@x/a", "version": "1.0.0" }',
  [RELEASE]: "on:\n  push:\n    branches: [main]\njobs: {}\n",
};

/** This function gives the outcome of the rule on the files. The value `false` for `isPrivate` is a public repository. */
function outcomeOf(files: Readonly<Record<string, string>>, isPrivate?: boolean): RuleOutcome {
  const root = repos.folder();
  repos.write(root, files);
  const env: Record<string, string> = {};
  if (isPrivate !== undefined) {
    env["GITHUB_EVENT_PATH"] = join(root, "event.json");
    writeFileSync(env["GITHUB_EVENT_PATH"], JSON.stringify({ repository: { private: isPrivate } }));
  }
  return releaseCheckInCi.check({ ...createContext(root, { rules: {} }, { env }), gitFiles: () => Object.keys(files) }, defaultOptions(releaseCheckInCi));
}

/** This function gives the breaks of a repository that publishes, with more files. */
const breaksOf = (files: Readonly<Record<string, string>>): RuleOutcome => outcomeOf({ ...PUBLISHES, ...files });

const without = (file: string): Record<string, string> => Object.fromEntries(Object.entries(PUBLISHES).filter(([name]) => name !== file));

const NONE = [{ file: CI, message: `${RELEASE} publishes the packages of the repository, and no workflow of a pull request starts the release check.` }];

describe("release-check-in-ci", () => {
  it("passes a call of the shared CI on a pull request, also through a local workflow, and the action in a job", () => {
    expect(breaksOf({ [CI]: caller("[push, pull_request]") })).toEqual([]);
    expect(breaksOf({ [CI]: caller("pull_request", "    with:\n      release-check: true\n") })).toEqual([]);
    expect(breaksOf({ ".github/workflows/pr.yml": "on: pull_request\njobs:\n  ci:\n    uses: ./.github/workflows/ci.yml\n", [CI]: caller("workflow_call") })).toEqual([]);
    expect(breaksOf({ [CI]: `on: pull_request\njobs:\n  pack:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: ${ACTION} # main\n` })).toEqual([]);
  });

  it("breaks on no check, on a check that no pull request starts, and on a check in a comment", () => {
    expect(breaksOf({})).toEqual(NONE);
    expect(breaksOf({ [CI]: caller("push") })).toEqual(NONE);
    expect(breaksOf({ [CI]: `on: pull_request\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      # - uses: ${ACTION}\n      - run: pnpm test\n` })).toEqual(NONE);
  });

  it("breaks on the line of the input that turns the check off, and passes when another job has the check", () => {
    const off = caller("pull_request", "    with:\n      node: '[26]'\n      release-check: false\n");
    expect(breaksOf({ [CI]: off })).toEqual([{ file: CI, line: 7, message: `The job ci of ${CI} turns the release check off, so a pull request that breaks the release can merge.` }]);
    expect(breaksOf({ [CI]: off, ".github/workflows/z.yml": caller("pull_request") })).toEqual([]);
  });

  it("skips a private repository, a repository with no release workflow, and one with no published package", () => {
    expect(outcomeOf(PUBLISHES, false)).toEqual(NONE);
    expect(outcomeOf(PUBLISHES, true)).toHaveProperty("skipped");
    expect(outcomeOf(without(RELEASE))).toHaveProperty("skipped");
    expect(outcomeOf(without(MEMBER))).toHaveProperty("skipped");
  });
});
