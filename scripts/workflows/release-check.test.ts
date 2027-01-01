// The tests of the job release-check of reusable-ci.yml and of its action (.github/actions/release-check). Start them
// with "pnpm test:workflows". The check is the release build on the commit of a pull request, so its build is the same
// as the build of reusable-release-build.yml. These tests hold that.

import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { runBlock } from "./run-block.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (path: string): string => readFileSync(resolve(root, path), "utf-8");

/** The text of a job, from its key to the key of the next job. */
function jobText(workflow: string, name: string): string {
  const start = workflow.indexOf(`\n  ${name}:\n`);
  assert.ok(start >= 0, `The workflow has the job ${name}.`);
  const next = /\n  [a-z-]+:\n/gu;
  next.lastIndex = start + 1;
  const end = next.exec(workflow)?.index ?? workflow.length;
  return workflow.slice(start, end);
}

/** The text of a step of a job, from its name to the next step. */
function stepText(job: string, name: string): string {
  const start = job.indexOf(`name: ${name}\n`);
  assert.ok(start >= 0, `The job has the step ${name}.`);
  const end = job.indexOf("\n      - ", start);
  return job.slice(start, end < 0 ? job.length : end);
}

/** The first value of a key at an indent, on one line or in a folded block, with each run of spaces as one space. */
function folded(text: string, key: string, indent: number): string {
  const pad = " ".repeat(indent);
  const value = new RegExp(`\\n${pad}${key}: (>-\\n(?:${pad}  .*\\n)+|.+\\n)`, "u").exec(text)?.[1] ?? "";
  return value.replace(/^>-\n/u, "").replace(/\s+/gu, " ").trim();
}

const condition = (text: string, indent: number): string => folded(text, "if", indent);

describe("the release check", () => {
  const action = read(".github/actions/release-check/action.yml");
  const build = read(".github/workflows/reusable-release-build.yml");
  const ci = read(".github/workflows/reusable-ci.yml");

  it("builds with the same commands as the release build", () => {
    const release = runBlock(build, "      - name: Build\n");
    assert.match(release, /pnpm run build/u);
    assert.equal(runBlock(action, "    - name: Build\n"), release);
  });

  it("installs with the lockfile only, as the release build", () => {
    // The action pnpm-install starts pnpm install --frozen-lockfile when a step gives no args
    const install = readFileSync(join(root, ".github/actions/pnpm-install/action.yml"), "utf8");
    assert.match(install, /\n {2}args:\n(?: {4}.*\n)*? {4}default: "?--frozen-lockfile"?\n/u);
    for (const text of [build, action]) {
      assert.match(text, /uses: mark1russell7\/template\/\.github\/actions\/pnpm-install@[0-9a-f]{40} # main\n/u);
      assert.doesNotMatch(text, /^\s+args:|run: pnpm install/mu);
    }
  });

  it("copies each module that the scripts load, also through the imports of those modules", () => {
    const copy = runBlock(action, "    - name: Copy the release scripts\n");
    const folders = [...copy.matchAll(/cp -R "\$TEMPLATE\/([^"]+)"/gu)].map((match) => match[1] ?? "");
    const loaded = new Set<string>();
    const queue = ["scripts/release/check-plan.ts", "scripts/release/pack.ts", "scripts/release/tags.ts"];
    for (let path = queue.pop(); path !== undefined; path = queue.pop()) {
      if (loaded.has(path)) continue;
      loaded.add(path);
      const file = path;
      assert.ok(folders.some((folder) => file.startsWith(`${folder}/`)), `A script loads ${file}, and the step does not copy it.`);
      for (const match of read(file).matchAll(/^\s*(?:import|export)\s(?!type\s)[^;]*?\sfrom\s*"(\.{1,2}\/[^"]+)"/gmu)) {
        queue.push(posix.join(posix.dirname(file), match[1] ?? ""));
      }
    }
    // The bundle files.mjs is two imports away from check-plan.ts: a list of only the first imports does not see it
    assert.ok(loaded.has(".github/actions/changeset-check/files.mjs"), `The test follows the imports of check-plan.ts: ${[...loaded].join(", ")}`);
  });

  it("starts pack.ts and tags.ts of the release, with the pending packages of the plan only", () => {
    assert.match(action, /scripts\/release\/check-plan\.ts/u);
    assert.match(action, /scripts\/release\/pack\.ts/u);
    assert.match(action, /scripts\/release\/tags\.ts/u);
    assert.match(action, /RELEASE_PENDING: \$\{\{ steps\.plan\.outputs\.pending \}\}/u);
    assert.doesNotMatch(build, /RELEASE_PENDING/u);
  });

  it("examines the source maps after the build, and passes when the installed conventions package has no such rule", { skip: process.platform === "win32" }, () => {
    const line = "    - name: Source maps of the packed files\n";
    assert.ok(action.indexOf(line) > action.indexOf("    - name: Build\n"), "The check is after the build.");
    const dir = mkdtempSync(join(tmpdir(), "release-check-maps-"));
    try {
      // A pnpm that lists the rules of the variable RULES, and fails the check of the rule
      const pnpm = '#!/bin/sh\nif [ "$4" = --list ]; then printf "%b" "$RULES"; exit 0; fi\necho "started $*"\nexit 1\n';
      writeFileSync(join(dir, "pnpm"), pnpm, { mode: 0o755 });
      const start = (rules: string): { status: number | null; stdout: string } =>
        spawnSync("bash", ["-e", "-o", "pipefail", "-c", runBlock(action, line)], {
          encoding: "utf-8",
          env: { ...process.env, PATH: `${dir}:${process.env["PATH"] ?? ""}`, RULES: rules },
        });
      const found = start("pack-no-buildinfo (on)\\n  title\\n\\npack-source-maps (on)\\n  title\\n");
      assert.equal(found.status, 1);
      assert.equal(found.stdout, "started exec conventions check --rule pack-source-maps --no-base\n");
      const old = start("pack-no-buildinfo (on)\\n  fix: refer to pack-source-maps (a later rule)\\n");
      assert.equal(old.status, 0);
      assert.match(old.stdout, /has no rule pack-source-maps/u);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("waits for an open release run after the build and before pack.ts, and the fixture cases do not wait", () => {
    const wait = action.indexOf("    - name: Wait for an open release\n");
    assert.ok(wait > action.indexOf("    - name: Build\n"), "The wait is after the build.");
    assert.ok(wait < action.indexOf("    - name: Pack and compare with npm\n"), "The wait is before pack.ts.");
    assert.match(action, /run: node "\$ACTION_PATH\/release-runs\.ts"\n/u);
    assert.match(jobText(read(".github/workflows/actions-test.yml"), "release-check"), /\n {10}wait-minutes: "0"\n/u);
  });

  it("runs in reusable-ci.yml only on a pull request or on the pull request of a dispatched run, and in a private repository only with release-check-private", () => {
    const job = jobText(ci, "release-check");
    const guard = condition(stepText(job, "Release check"), 8);
    // A release run (release.yml) starts no pull_request event and the job pull does not start on the default branch, so
    // it does not start the job. A dispatched run starts it only for the pull request that the job pull found.
    assert.ok(guard.includes("github.event_name == 'pull_request' || needs.pull.outputs.found == 'true'"), `The guard "${guard}" has the pull request part.`);
    assert.match(guard, /&& inputs\.release-check(?: |$)/u, `The guard "${guard}" has the input release-check.`);
    // A private repository pays for each job start, so the job starts there only when the caller asks for it
    assert.ok(guard.includes("&& (!github.event.repository.private || inputs.release-check-private)"), `The guard "${guard}" has the private part.`);
    assert.equal(
      guard,
      "${{ !cancelled() && steps.ready.outcome == 'success' && steps.window.outcome != 'failure' && inputs.release-check && (github.event_name == 'pull_request' || needs.pull.outputs.found == 'true') && (!github.event.repository.private || inputs.release-check-private) }}",
    );
    // The release train takes a passed check of the name release-check as a passed release build. So the job has that name
    // only when the step runs.
    const runs = "inputs.release-check && (github.event_name == 'pull_request' || needs.pull.outputs.found == 'true') && (!github.event.repository.private || inputs.release-check-private)";
    assert.ok(guard.includes(runs));
    assert.equal(folded(job, "name", 4), `\${{ ${runs} && 'release-check' || 'changesets' }}`);
    assert.match(job, /\n    needs: \[pull, selection\]\n/u);
    assert.match(ci, /\n      release-check-private:\n(?: {8}.*\n)+? {8}type: boolean\n {8}default: false\n/u);
    assert.match(job, /uses: \.\/\.release-template\/\.github\/actions\/release-check\n/u);
    assert.match(job, /working-directory: \$\{\{ \(inputs\.working-directory == '\.' .*&& 'repo' \|\| format\('repo\/\{0\}', inputs\.working-directory\) \}\}/u);
    assert.match(job, /build: \$\{\{ inputs\.release-build \}\}/u);
  });

  // GitHub bills each job by the rounded-up minute, so three jobs of some seconds use three minutes and three runners
  it("is one job with the changesets and the release window, and the code of the repository runs last", () => {
    const job = jobText(ci, "release-check");
    for (const name of ["changesets", "release-window"]) assert.ok(!ci.includes(`\n  ${name}:\n`), `The workflow has no job ${name}.`);
    assert.equal(
      condition(job, 4),
      "${{ !cancelled() && (github.event_name == 'pull_request' && inputs.release-window || (github.event_name == 'pull_request' || needs.pull.outputs.found == 'true') && (inputs.changesets || inputs.release-check && (!github.event.repository.private || inputs.release-check-private))) && !contains(fromJSON(needs.selection.outputs.skip || '[]'), 'release-check') }}",
    );
    const names = [...job.matchAll(/\n {6}(?:- | {2})name: (.+)\n/gu)].map((match) => match[1]);
    assert.deepEqual(names, ["Changesets", "No open release", "Release check"]);
    // A failure of a check does not hide the checks after it, but a failed setup stops them
    const window = condition(stepText(job, "No open release"), 8);
    assert.equal(window, "${{ !cancelled() && steps.ready.outcome == 'success' && github.event_name == 'pull_request' && inputs.release-window }}");
    assert.match(job, /\n {6}- id: ready\n {8}uses: actions\/setup-node@/u);
    assert.match(job, /\n {6}- id: window\n {8}name: No open release\n/u);
    // The window reads the first parent of the merge commit, and the changesets read the merge base
    assert.match(job, /\n {10}fetch-depth: \$\{\{ inputs\.changesets && '0' \|\| '2' \}\}\n/u);
    // The job runs code of the repository, so it has only read permissions and no saved token
    assert.match(job, /\n {4}permissions:\n {6}contents: read\n {4}steps:\n/u);
    assert.equal([...job.matchAll(/uses: actions\/checkout@/gu)].length, [...job.matchAll(/\n {10}persist-credentials: false\n/gu)].length);
  });

  it("has a step in actions-test.yml for each case of the fixture, and the check Actions OK needs the job", () => {
    const tests = read(".github/workflows/actions-test.yml");
    const fixture = read(".github/actions/release-check/fixture.ts");
    const cases = /const CASES = \[([^\]]+)\]/u.exec(fixture)?.[1]?.match(/[a-z-]+/gu) ?? [];
    assert.deepEqual(cases, ["same", "changed", "greater", "none", "changesets-pending", "changesets-missing", "changesets-drift", "changesets-unread"]);
    const job = jobText(tests, "release-check");
    // The step that makes the test repositories and the step that examines the results have each case
    assert.deepEqual([...job.matchAll(/\n {10}CASES: (.+)\n/gu)].map((match) => match[1]), [cases.join(" "), cases.join(" ")]);
    const steps = job.split(/\n {6}- /u).filter((step) => step.includes("uses: ./template/.github/actions/release-check\n"));
    assert.deepEqual(steps.map((step) => /^id: (.+)\n/u.exec(step)?.[1]), cases);
    for (const [index, name] of cases.entries()) {
      const step = `${steps[index]}\n`;
      assert.ok(step.includes("\n        continue-on-error: true\n"), name);
      assert.ok(step.includes(`\n          working-directory: cases/${name}\n`), name);
      assert.ok(step.includes(`\n          changed-paths: \${{ steps.cases.outputs.changed-${name} }}\n`), name);
      // The case changesets-unread gives no changed paths and no pull request
      assert.ok(step.includes(`\n          pull-request: ${name === "changesets-unread" ? '""' : "${{ github.event.pull_request.number }}"}\n`), name);
    }
    assert.match(jobText(tests, "actions-ok"), /needs: \[[^\]]*\brelease-check\b[^\]]*\]/u);
  });
});

// A drift (scripts/release/drift.ts) passes a shipped change with no changeset when the pull request changes only the
// dependency files of the package. pack.ts with no changed paths reads each difference as a drift, as on a release run
// of main. So the check must read the changed paths, also on a dispatched run. Without them, a difference is never a
// drift.
describe("the drift of the release check", () => {
  const action = read(".github/actions/release-check/action.yml");
  const ci = read(".github/workflows/reusable-ci.yml");

  /** The text of a step of the action, from its name to the next step. */
  const stepText = (name: string): string => {
    const start = action.indexOf(`    - name: ${name}\n`);
    assert.ok(start >= 0, `The action has the step ${name}.`);
    const end = action.indexOf("\n    - ", start + 1);
    return action.slice(start, end < 0 ? action.length : end);
  };

  /**
   * This function starts the lines of the step "Pack and compare with npm" before pack.ts, and gives the variables of
   * pack.ts that they export.
   */
  function packEnv(changesets: boolean, changedFile: boolean): { drift: string; changed: string; out: string } {
    const block = runBlock(action, "    - name: Pack and compare with npm\n");
    const head = block.slice(0, block.indexOf("status=0\n"));
    assert.ok(head.length > 0, "The run block has the line status=0.");
    const dir = mkdtempSync(join(tmpdir(), "release-check-drift-"));
    try {
      if (changedFile) writeFileSync(join(dir, "changed.txt"), "pnpm-lock.yaml\n");
      const script = `${head}printf 'drift=%s\\nchanged=%s\\n' "\${RELEASE_DRIFT_FILE:-}" "\${RELEASE_CHANGED_FILE:-}"\n`;
      const result = spawnSync("bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", script], {
        env: { PATH: process.env["PATH"] ?? "", RELEASE_CHECK_DIR: dir, CHANGESETS: String(changesets) },
        encoding: "utf8",
      });
      assert.equal(result.status, 0, result.stderr);
      const drift = /^drift=(.*)$/mu.exec(result.stdout)?.[1] ?? "";
      const changed = /^changed=(.*)$/mu.exec(result.stdout)?.[1] ?? "";
      return { drift, changed, out: result.stdout };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  it("gives a drift when the check has the changed paths of the pull request", () => {
    const env = packEnv(true, true);
    assert.match(env.drift, /drift\.txt$/u);
    assert.match(env.changed, /changed\.txt$/u);
  });

  it("gives no drift when the check has no changed paths, and says so in a notice", () => {
    const env = packEnv(true, false);
    assert.equal(env.drift, "", "With no changed paths, pack.ts would read a code change as a drift.");
    assert.equal(env.changed, "");
    assert.match(env.out, /::notice title=Release check::The check has no changed paths of a pull request, so a difference is not a drift\./u);
  });

  it("gives no drift in a repository without Changesets", () => {
    assert.equal(packEnv(false, false).drift, "");
    assert.equal(packEnv(false, true).drift, "");
  });

  it("reads the changed paths of the pull request of the input pull-request, not only of a pull_request event", () => {
    assert.match(action, /\n  pull-request:\n(?: {4}.*\n)+? {4}default: \$\{\{ github\.event\.pull_request\.number \}\}\n/u);
    const read = stepText("Changed paths of the pull request");
    const guard = /\n {6}if: >-\n((?: {8}.*\n)+)/u.exec(read)?.[1]?.replace(/\s+/gu, " ").trim() ?? "";
    assert.equal(guard, "steps.plan.outputs.run == 'true' && steps.plan.outputs.changesets == 'true' && (inputs.changed-paths != '' || inputs.pull-request != '')");
    assert.match(read, /\n {8}PR: \$\{\{ inputs\.pull-request \}\}\n/u);
  });

  it("gets the pull request of a dispatched run from the job pull of reusable-ci.yml", () => {
    assert.match(jobText(ci, "pull"), /\n {6}number: \$\{\{ steps\.pull\.outputs\.number \}\}\n/u);
    assert.ok(
      jobText(ci, "release-check").includes(
        "\n          pull-request: ${{ needs.pull.outputs.found == 'true' && needs.pull.outputs.number || github.event.pull_request.number }}\n",
      ),
    );
  });
});
