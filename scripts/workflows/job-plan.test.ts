// Tests of the plan of a gate workflow (job-plan.ts): the inputs of a job from its text, the groups of jobs, and the plan
// of actions-test.yml for real changes. They also hold the start of the gates: a draft starts no gate job, and its
// summary check has another name.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, matchesGlob, resolve } from "node:path";
import { describe, it } from "node:test";
import { parseWorkflow } from "../../packages/conventions/src/workflow.ts";
import { changedInputs, inputsOf, jobsChanged, jobsOf, loadsOf, OWN_INSTALL, PACKAGE_MANAGER, planOf, textsChanged, treeOf, type Tree } from "./job-plan.ts";

const root = resolve(import.meta.dirname, "..", "..");
const ACTIONS = ".github/workflows/actions-test.yml";
const AUDIT = ".github/workflows/site-audit.yml";
const read = (path: string): string => readFileSync(join(root, path), "utf8");

/** A tree from the text of each file. */
const treeFrom = (texts: Readonly<Record<string, string>>): Tree => ({ files: new Set(Object.keys(texts)), read: (path) => texts[path] ?? "" });

/** The ids of the jobs that a change starts. */
const starts = (file: string, changed: readonly string[] | undefined, tree: Tree, base?: Pick<Tree, "read">): string[] =>
  [...planOf(file, changed, tree, base)].filter(([, reason]) => reason !== undefined).map(([id]) => id);

describe("the inputs of a job", () => {
  const demo = [
    "jobs:",
    "  changes:",
    "    runs-on: ubuntu-latest",
    "  pack:",
    "    needs: changes",
    "    steps:",
    "      # A comment names .github/actions/other, and it is not a load",
    "      - uses: ./.github/actions/pack",
    "      - uses: acme/template/.github/actions/other@0123456789abcdef # main",
    "      - run: node next/scripts/lib/tool.ts",
    "  pack-check:",
    "    needs: pack",
    "    steps:",
    "      - uses: ./.github/actions/check",
    "  call:",
    "    needs: changes",
    "    uses: ./.github/workflows/shared.yml",
    "  demo-ok:",
    "    needs: [changes, pack, pack-check, call]",
    "    steps:",
    "      - uses: ./.github/actions/gate-summary",
    "",
  ].join("\n");
  const tree = treeFrom({
    "demo.yml": demo,
    "package.json": "{}",
    "pnpm-lock.yaml": "",
    "packages/a/package.json": "{}",
    ".github/actions/pack/action.yml": 'run: node "$GITHUB_ACTION_PATH/main.ts" "$GITHUB_ACTION_PATH/../../../scripts/pack.ts" && node "$GITHUB_ACTION_PATH/../bundles/tool.mjs"',
    ".github/actions/bundles/tool.mjs": "",
    ".github/actions/pack/main.ts": 'import { a } from "./part.ts";\n// ./not-loaded.ts\n',
    ".github/actions/pack/part.ts": "",
    ".github/actions/pack/README.md": "",
    ".github/actions/pack/main.test.ts": "",
    ".github/actions/check/action.yml": "",
    ".github/actions/other/action.yml": "",
    ".github/actions/gate-summary/action.yml": "",
    ".github/workflows/shared.yml": "steps:\n  - uses: ./.shared-actions/.github/actions/deep\n  - run: pnpm install\n",
    ".github/actions/deep/action.yml": "",
    "scripts/pack.ts": 'import { b } from "./lib/b.ts";',
    "scripts/lib/b.ts": "",
    "scripts/lib/tool.ts": "",
    "scripts/not-loaded.ts": "",
  });
  const inputs = inputsOf(demo, tree);
  const pack = [".github/actions/bundles/tool.mjs", ".github/actions/check/action.yml", ".github/actions/pack/action.yml", ".github/actions/pack/main.ts", ".github/actions/pack/part.ts", "scripts/lib/b.ts", "scripts/lib/tool.ts", "scripts/pack.ts"];

  it("are the files of its actions, their scripts and the imports of those, with no test, no document and no comment", () => {
    assert.deepEqual([...(inputs.get("pack") ?? [])].sort(), pack);
  });

  it("are the same for a job and for the jobs that need it", () => {
    assert.deepEqual([...(inputs.get("pack-check") ?? [])].sort(), pack);
  });

  it("have the files of a called workflow, and the package files when it installs the workspace", () => {
    assert.deepEqual([...(inputs.get("call") ?? [])].sort(), [".github/actions/deep/action.yml", ".github/workflows/shared.yml", "package.json", "packages/a/package.json", "pnpm-lock.yaml"]);
  });

  it("leave out the job of the changes and the summary", () => {
    assert.deepEqual([...inputs.keys()], ["pack", "pack-check", "call"]);
  });

  it("start the job of a changed input only, and each job for the workflow or with no base", () => {
    assert.deepEqual(starts("demo.yml", ["scripts/lib/b.ts"], tree), ["pack", "pack-check"]);
    assert.deepEqual(starts("demo.yml", [".github/actions/deep/action.yml", "docs/a.md"], tree), ["call"]);
    assert.deepEqual(starts("demo.yml", ["scripts/not-loaded.ts"], tree), []);
    assert.deepEqual(starts("demo.yml", ["demo.yml"], tree), ["pack", "pack-check", "call"]);
    assert.deepEqual(starts("demo.yml", undefined, tree), ["pack", "pack-check", "call"]);
  });
});

describe("a change of the workflow", () => {
  const before = [
    "name: Demo", "run-name: Demo", "on:", "  push:", "permissions:", "  contents: read", "concurrency:", "  group: a", "jobs:",
    "  changes:", "    steps: []",
    "  # A comment before a job",
    "  one:", "    needs: changes", "    steps:", "      - run: echo one",
    "  two:", "    needs: changes", "    steps:", "      - run: echo two",
    "  two-check:", "    needs: two", "    steps:", "      - run: echo check",
    "  results:", "    needs: [changes, one, two]", "    steps:", "      - run: echo read",
    "  demo-ok:", "    needs: [changes, one, two, two-check, results]", "    steps:", "      - uses: ./.github/actions/gate-summary", "        with:", "          allow-skip: a", "",
  ].join("\n");
  /** The jobs that the plan starts for a change of one text of the workflow. */
  const after = (from: string, to: string): string[] => {
    const text = before.replace(from, to);
    assert.notEqual(text, before, from);
    return starts("demo.yml", ["demo.yml"], treeFrom({ "demo.yml": text }), { read: () => before });
  };
  const all = ["one", "two", "two-check"];

  it("starts no test for the title, the triggers, the concurrency, a comment or the summary", () => {
    assert.deepEqual(after("run-name: Demo", "run-name: Demo 2"), []);
    assert.deepEqual(after("  push:", "  push:\n  pull_request:"), []);
    assert.deepEqual(after("  group: a", "  group: b"), []);
    assert.deepEqual(after("  # A comment before a job", "  # Another comment"), []);
    assert.deepEqual(after("allow-skip: a", "allow-skip: b"), []);
  });

  it("starts the group of a job for the text of that job", () => {
    assert.deepEqual(after("echo one", "echo 1"), ["one"]);
    assert.deepEqual(after("echo two", "echo 2"), ["two", "two-check"]);
    assert.deepEqual(after("echo check", "echo 3"), ["two", "two-check"]);
  });

  it("starts the jobs that a changed reader reads", () => {
    assert.deepEqual(after("echo read", "echo 4"), all);
  });

  it("starts the jobs that a reader reads for a file that the reader loads, but not for a file of the summary", () => {
    const tree = treeFrom({ "demo.yml": before.replace("run: echo read", "run: node scripts/read.ts"), "scripts/read.ts": 'import "./part.ts";', "scripts/part.ts": "", ".github/actions/gate-summary/action.yml": "" });
    assert.deepEqual(starts("demo.yml", ["scripts/part.ts"], tree), all);
    assert.deepEqual(starts("demo.yml", [".github/actions/gate-summary/action.yml"], tree), []);
  });

  it("starts each test for a part that each job reads, and with no text of the base", () => {
    assert.deepEqual(after("contents: read", "contents: write"), all);
    assert.deepEqual(after("jobs:", "env:\n  A: b\njobs:"), all);
    assert.deepEqual(after("  changes:\n    steps: []", "  changes:\n    steps: [a]"), all);
    assert.equal(jobsChanged("", before), undefined);
  });

  it("gives the ids of the changed jobs, with the summary, for a workflow with no plan", () => {
    assert.deepEqual(textsChanged(before, before.replace("echo one", "echo 1").replace("allow-skip: a", "allow-skip: b")), ["one", "demo-ok"]);
    assert.equal(textsChanged(before, before.replace("contents: read", "contents: write")), undefined);
  });
});

describe("a change of a package.json", () => {
  const manifest = { name: "a", version: "1.0.0", packageManager: "pnpm@1.0.0", exports: { ".": "./a.js" }, scripts: { build: "tsc" } };
  /** The inputs that a change of the fields of the root package.json gives. */
  const inputs = (fields: object): string[] =>
    changedInputs(["package.json"], { read: () => JSON.stringify(manifest) }, treeFrom({ "package.json": JSON.stringify({ ...manifest, ...fields }) }));

  it("is no input when it changes only the version or the exports", () => {
    assert.deepEqual(inputs({ version: "1.0.1", exports: {}, publishConfig: {} }), []);
    assert.deepEqual(inputs({ scripts: {} }), ["package.json"]);
  });

  it("gives the pnpm version as an input of its own", () => {
    assert.deepEqual(inputs({ packageManager: "pnpm@1.0.1" }), ["package.json", PACKAGE_MANAGER]);
  });

  it("is an input when a side does not parse, or when the file is new or deleted", () => {
    const tree = treeFrom({ "package.json": JSON.stringify(manifest), "packages/a/package.json": "{}" });
    assert.deepEqual(changedInputs(["package.json"], { read: () => "{" }, tree), ["package.json", PACKAGE_MANAGER]);
    assert.deepEqual(changedInputs(["packages/a/package.json"], { read: () => "" }, tree), ["packages/a/package.json"]);
    assert.deepEqual(changedInputs(["packages/b/package.json"], { read: () => "{}" }, tree), ["packages/b/package.json"]);
  });
});

describe("a deleted file", () => {
  it("starts the job of the action or the script that still names it", () => {
    const tree = treeFrom({
      "demo.yml": "jobs:\n  changes:\n    steps: []\n  pack:\n    needs: changes\n    steps:\n      - uses: ./.github/actions/pack\n  other:\n    needs: changes\n    steps:\n      - uses: ./.github/actions/other\n",
      ".github/actions/pack/action.yml": 'run: node "$GITHUB_ACTION_PATH/../../../scripts/pack.ts"',
      ".github/actions/other/action.yml": "",
    });
    assert.deepEqual(starts("demo.yml", ["scripts/pack.ts"], tree), ["pack"]);
    assert.deepEqual(starts("demo.yml", [".github/actions/other/part.sh"], tree), ["other"]);
    assert.deepEqual(starts("demo.yml", ["scripts/gone.ts"], tree), []);
  });
});

describe("the plan of actions-test.yml", () => {
  const tree = treeOf(root);
  const text = read(ACTIONS);
  const inputs = inputsOf(text, tree);

  it("starts the tests of a changed file, and not the tests of the other files", () => {
    const cases: Readonly<Record<string, readonly string[]>> = {
      ".github/actions/setup-cue/sums.txt": ["setup-cue", "cue-ci"],
      ".github/actions/green-main/action.yml": ["green-main", "pages"],
      ".github/actions/gate-summary/last.jq": ["gate-summary-last"],
      ".github/actions/coverage/coverage.ts": ["cue-ci", "coverage-deadline"],
      ".github/workflows/reusable-rigs.yml": ["rigs"],
      // The actions start the bundle of site-pages, not its source. The check check:actions fails when a change of the source has no new bundle
      ".github/actions/bundles/site-pages.mjs": ["cue-ci", "data-stamps", "pages"],
      "packages/site-pages/src/render/html.ts": [],
      "packages/site-pages/src/config/site-config.ts": [],
      ".github/actions/clock-forward/clock.ts": ["clock-forward"],
      ".github/workflows/reusable-stamp.yml": ["stamp-runner"],
      "scripts/workflows/verified-tree.ts": ["release-tree"],
      "scripts/release/dispatch.ts": ["release-build", "release-publish", "release-tag"],
      ".github/actions/release-check/fixture.ts": ["cue-ci", "release-check"],
      "pnpm-lock.yaml": ["cue-ci", "coverage-deadline", "pages", "lockfile", "clock-forward", "stamp-runner", "release-build", "release-publish", "release-build-publish-mode", "release-tag"],
    };
    for (const [file, jobs] of Object.entries(cases)) {
      assert.ok(tree.files.has(file), file);
      assert.deepEqual(starts(ACTIONS, [file], tree), jobs, file);
    }
  });

  // A job that reads only the pnpm version starts for no other change of the root package.json. A job with an install that
  // this list has is a job whose install the plan does not see
  it("names each job that reads only the pnpm version of the root package.json", () => {
    assert.deepEqual([...inputs].filter(([, files]) => files.has(PACKAGE_MANAGER)).map(([id]) => id), ["setup-pnpm", "release-check"]);
    for (const [id, reason] of Object.entries(OWN_INSTALL)) {
      assert.ok(inputs.has(id), `${id} is not a job. Its reason was: ${reason}`);
      assert.ok(!/\/pnpm-install\b/u.test(jobsOf(text).find((job) => job.id === id)?.text ?? ""), `${id} installs the workspace`);
    }
  });

  it("starts the job results when one of the jobs of its steps passes, and each step reads such a job", () => {
    const { needs, text: job } = jobsOf(text).find(({ id }) => id === "results")!;
    const read = needs.filter((need) => need !== "changes");
    const passed = (part: string): string[] => [...part.matchAll(/needs\.([\w-]+)\.result == 'success'/gu)].map(([, id]) => id ?? "");
    assert.deepEqual(passed(/\n {4}if: (.*)/u.exec(job)?.[1] ?? ""), read);
    const steps = job.split("\n    steps:\n")[1]!.split(/^ {6}- /mu).slice(1).map((step) => /(?:^| {8})if: (.*)/mu.exec(step)?.[1] ?? "");
    for (const condition of steps) assert.match(condition, /^\$\{\{ !cancelled\(\) && needs\.[\w-]+\.result == 'success'/u);
    assert.deepEqual(new Set(steps.flatMap(passed)), new Set(read));
  });

  it("gives each test one or more files of the shared actions or workflows", () => {
    for (const [id, files] of inputs) assert.ok([...files].some((file) => /^\.github\/(?:actions|workflows)\//u.test(file)), `${id} has no input, so no change starts it`);
  });

  it("decides the start of each test that needs only the job changes", () => {
    for (const { id, needs, text: job } of jobsOf(text)) {
      if (needs.join() !== "changes") continue;
      assert.ok(job.includes(`\n    if: contains(fromJSON(needs.changes.outputs.jobs), '${id}')\n`), `the if of ${id} does not read the plan`);
    }
  });

  // The two lists of the workflow come before the plan, so an input that is not in them starts nothing
  it("has each input in the paths of the push and of the job changes", () => {
    const STAMP = "The job presets of ci.yml starts the stamp with this file on each pull request.";
    const NOT_IN_THE_TEST: Readonly<Record<string, string>> = {
      ".changeset/config.json": "The mode of a release. Its change starts no code.",
      ".github/site.json": "The default of an input. The test gives another file.",
      "packages/cli/src/commands/package/add.ts": STAMP,
      "packages/cli/src/commands/package/index.ts": STAMP,
      "packages/cli/src/commands/types.ts": STAMP,
      "packages/cli/src/paths.ts": STAMP,
      "packages/conventions/src/config.ts": STAMP,
      "packages/conventions/src/owners.ts": "The script cue-sums.ts loads it.",
      "packages/conventions/src/pin-workflow.ts": STAMP,
      "packages/conventions/src/rule.ts": STAMP,
      "packages/conventions/src/summary-checks.ts": STAMP,
      "packages/conventions/src/template-current.ts": STAMP,
      "packages/conventions/src/template-files.ts": STAMP,
      "packages/conventions/src/workflow.ts": STAMP,
      "packages/conventions/src/workspace.ts": STAMP,
      "packages/site-pages/src/indexnow/indexnow.ts": "It starts only after a deploy, and the test has no deploy.",
      "packages/site-pages/src/indexnow/main.ts": "It starts only after a deploy, and the test has no deploy.",
      "scripts/actions/cue-sums.ts": "A message of setup-cue names the script. No step starts it.",
      "scripts/lib/gh.ts": "The script cue-sums.ts loads it.",
      "scripts/stamp/main.ts": STAMP,
      "scripts/stamp/settings.ts": STAMP,
      "scripts/stamp/stamp.ts": STAMP,
      "scripts/workflows/ruleset-ci-ok.ts": STAMP,
    };
    const push = [.../\n {4}paths:\n((?: {6}.*\n)+)/u.exec(text)![1]!.matchAll(/^ {6}- "(.+)"$/gmu)].map((match) => match[1] ?? "");
    const changes = /\n {10}paths: \|\n((?: {12}.*\n)+)/u.exec(text)![1]!.trim().split(/\n */u);
    assert.deepEqual(changes, push);
    const missing = new Set([...inputs.values()].flatMap((files) => [...files]).map((file) => file.replace(/#.*$/u, "")).filter((file) => !push.some((glob) => matchesGlob(file, glob))));
    assert.deepEqual([...missing].sort(), Object.keys(NOT_IN_THE_TEST));
  });

  it("names each action that no job of the workflow tests", () => {
    const actions = new Set([...tree.files].flatMap((file) => /^\.github\/actions\/([\w-]+)\/action\.yml$/u.exec(file)?.[1] ?? []));
    for (const files of inputs.values()) for (const file of files) actions.delete(/^\.github\/actions\/([\w-]+)\//u.exec(file)?.[1] ?? "");
    // The tests of these actions are the files .github/actions/*.test.ts and the other workflows of the template
    assert.deepEqual([...actions].sort(), ["apt-install", "flip-tests", "gate-record", "give-way", "nightly-tick", "pass-stamp", "repeat-tests", "security-scan", "setup-electron", "stamp-gate", "upload-retry"]);
  });
});

describe("the paths of the compare of the site check", () => {
  it("have each file that the site check loads", () => {
    const list = [...read(AUDIT).matchAll(/\n {10}paths: \|\n((?: {12}.*\n)+)/gu)][1]?.[1]?.trim().split(/\n */u) ?? [];
    // main.ts starts the bundle, and check:actions holds that the bundle is current. Thus the sources of the two commands are the inputs
    const loads = [...loadsOf("packages/site-pages/src/check/check.ts packages/site-pages/src/check/nav.ts", treeOf(root))];
    assert.ok(loads.length > 10);
    assert.deepEqual(loads.filter((file) => !list.some((glob) => matchesGlob(file, glob))), []);
  });
});

describe("a change of site-audit.yml", () => {
  const text = read(AUDIT);
  const changes = jobsOf(text).find(({ id }) => id === "changes")!.text;

  it("starts only the jobs whose text changes", () => {
    assert.ok(changes.includes("run: node scripts/workflows/job-plan.ts --texts .github/workflows/site-audit.yml HEAD^1\n"));
    // The job of an output starts for its own text, and for the text of each job that it reads or that reads it
    const named = (output: string): string[] => [...(new RegExp(`\\n {6}${output}: (.*)`, "u").exec(changes)?.[1] ?? "").matchAll(/contains\(fromJSON\(steps\.texts\.outputs\.jobs \|\| '\[\]'\), '([\w-]+)'\)/gu)].map(([, id]) => id ?? "");
    assert.deepEqual([named("match"), named("check")], [["sites", "nav", "nav-report"], ["sites", "compare"]]);
    // Each job is in one of the two lists, or a schedule or a dispatch starts it, and the summary starts in each run
    const others = jobsOf(text).map(({ id }) => id).filter((id) => !["sites", "nav", "nav-report", "compare"].includes(id));
    assert.deepEqual(others, ["changes", "audit", "site-audit-ok"]);
  });

  it("starts each job on a dispatched run, which has no merge commit", () => {
    // On a pull request the line is empty, and an empty line is not a pattern of the action `changes`
    const own = [...changes.matchAll(/github\.event_name != 'pull_request' && '([^']+)' \|\| ''/gu)];
    assert.deepEqual(own.map(([, path]) => path), [AUDIT, AUDIT]);
  });
});

describe("a draft", () => {
  it("starts only the job ci of ci.yml, and a draft that becomes ready starts the other jobs", () => {
    const text = read(".github/workflows/ci.yml");
    assert.match(text, /\n {2}pull_request:\n {4}types: \[opened, synchronize, reopened, ready_for_review\]\n/u);
    // The condition of a draft is the full if of a job, or its last part after &&
    const { jobs } = parseWorkflow("ci.yml", text);
    assert.deepEqual(jobs.filter((job) => !/^(?:\$\{\{ |.* && )!github\.event\.pull_request\.draft(?: \}\})?$/u.test(job.if)).map(({ id }) => id), ["ci", "ci-ok"]);
  });

  for (const [file, name] of [[ACTIONS, "Actions OK"], [AUDIT, "Site audit OK"]] as const) {
    it(`starts no job of ${file}, and its summary check is not "${name}"`, () => {
      const text = read(file);
      assert.match(text, /\n {2}pull_request:\n {4}types: \[opened, synchronize, reopened, ready_for_review\]\n/u);
      const jobs = jobsOf(text);
      const summary = jobs.find(({ id }) => id === `${name.toLowerCase().replaceAll(" ", "-")}`)?.text ?? "";
      assert.ok(summary.includes(`\n    name: \${{ github.event.pull_request.draft && 'The gates wait for ready' || '${name}' }}\n`));
      assert.ok(summary.includes("\n    if: ${{ !cancelled() && !github.event.pull_request.draft }}\n"));
      // Each other job needs the job changes, so a skip of that job skips it, or its if reads an output of that job
      for (const { id, needs, text: job } of jobs) {
        if (job === summary) continue;
        if (needs.length === 0) assert.ok(job.includes("\n    if: ${{ !github.event.pull_request.draft }}\n"), id);
        const condition = /\n {4}if: (.*)/u.exec(job)?.[1] ?? "";
        // A job that needs a passed job is skipped with that job
        if (/\bcancelled\(\)|\balways\(\)/u.test(condition)) assert.match(condition, /&& needs\.changes\.outputs\.\w+ == 'true'|^\$\{\{ !cancelled\(\) && \((?:needs\.[\w-]+\.result == 'success'(?: \|\| )?)+\) \}\}$/u, id);
      }
    });
  }
});
