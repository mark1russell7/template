// The tests of the mode of the release in the workflow files: node --test scripts/release/
//
// The mode (mode.ts) is "publish" in a repository with no .changeset/config.json. These tests hold that the mode
// "publish" starts the same steps and jobs as the release before the mode, and that the mode "version" publishes
// nothing. They read the workflows with a YAML parser.

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { describe, it } from "node:test";
import { parse } from "yaml";

const root = resolve(import.meta.dirname, "..", "..");

/** The parts of a step or a job that the tests read. */
interface Item {
  readonly name?: string;
  readonly id?: string;
  readonly uses?: string;
  readonly run?: string;
  readonly if?: string;
  readonly needs?: string | readonly string[];
  readonly permissions?: Readonly<Record<string, string>>;
  readonly steps?: readonly Item[];
  readonly with?: Readonly<Record<string, unknown>>;
  readonly env?: Readonly<Record<string, string>>;
}

/** The parts of a workflow that the tests read. */
interface Workflow {
  readonly on: {
    readonly push?: { readonly paths?: readonly string[] };
    readonly workflow_call?: {
      readonly inputs?: Readonly<Record<string, { readonly required?: boolean; readonly default?: unknown }>>;
      readonly secrets?: Readonly<Record<string, { readonly required?: boolean }>>;
    };
  };
  readonly jobs: Readonly<Record<string, Item>>;
  readonly outputs?: unknown;
}

/** This function reads a workflow of the template with the YAML parser. */
function workflow(file: string): Workflow {
  return parse(readFileSync(join(root, ".github", "workflows", file), "utf8")) as Workflow;
}

/** The text of a condition without "${{ }}" and with one space between the words. */
function bare(condition: string | undefined): string | undefined {
  if (condition === undefined) return undefined;
  const inner = /^\$\{\{([\s\S]*)\}\}$/u.exec(condition.trim())?.[1] ?? condition;
  return inner.replace(/\s+/gu, " ").trim();
}

/** A condition on the mode, as a part of a condition with "&&". */
const MODE_PART = /^(?:steps\.mode\.outputs\.mode|needs\.build\.outputs\.mode) (==|!=) '(publish|version)'$/u;

/** The condition of the job version: the mode version, or a drift of the build (scripts/release/drift.ts). */
const DRIFT_PART = "(needs.build.outputs.mode == 'version' || needs.build.outputs.drift != '')";

/**
 * This function splits a condition at its "&&" into the parts on the mode and the other parts. It gives the value of
 * the parts on the mode for a mode, and the other parts as one condition: the condition before the mode. `drift` is the
 * output drift of the build: true when it names a package.
 */
function splitMode(
  condition: string | undefined,
  mode: "publish" | "version",
  drift = false,
): { runs: boolean; rest: string | undefined } {
  const text = bare(condition);
  if (text === undefined) return { runs: true, rest: undefined };
  const parts = text.split(" && ");
  let runs = true;
  const rest: string[] = [];
  for (const part of parts) {
    const match = MODE_PART.exec(part);
    if (part === DRIFT_PART) runs &&= mode === "version" || drift;
    else if (match) runs &&= match[1] === "==" ? match[2] === mode : match[2] !== mode;
    else {
      assert.ok(!part.includes(".mode"), `The part "${part}" names the mode in a form that the test does not read.`);
      rest.push(part);
    }
  }
  return { runs, rest: rest.length > 0 ? rest.join(" && ") : undefined };
}

/** The key of a step in the log of a test: its name, else its action, else its first line. */
const keyOf = (step: Item): string => step.name ?? step.uses?.replace(/@.*/u, "") ?? step.run?.split("\n")[0] ?? "?";

describe("reusable-release-build.yml in the two modes", () => {
  const job = workflow("reusable-release-build.yml").jobs["pack"];
  const steps = job?.steps ?? [];
  const modeIndex = steps.findIndex((step) => step.id === "mode");

  it("decides the mode before the install, with mode.ts of the template commit", () => {
    assert.ok(modeIndex > 0, "The job has the step with the id mode.");
    assert.match(steps[modeIndex]?.run ?? "", /scripts\/release\/mode\.ts/u);
    const before = steps.slice(0, modeIndex);
    assert.deepEqual(
      before.filter((step) => /pnpm|install/u.test(`${step.uses ?? ""} ${step.run ?? ""}`)).map(keyOf),
      [],
      "No install before the mode.",
    );
    // The steps before the mode start in each mode, with the conditions that they had before the mode.
    assert.deepEqual(before.map((step) => bare(step.if)), [undefined, undefined, "inputs.require-main", undefined, undefined]);
  });

  it("starts each step of the release before the mode in the mode publish, with its condition before the mode", () => {
    const publish = steps.slice(modeIndex + 1).map((step) => ({ key: keyOf(step), ...splitMode(step.if, "publish") }));
    assert.deepEqual(
      publish.filter((step) => !step.runs).map((step) => step.key),
      [],
    );
    // The conditions other than the mode: only the input after-pack, as before the mode.
    assert.deepEqual(
      publish.filter((step) => step.rest !== undefined).map((step) => `${step.key}: ${String(step.rest)}`),
      ["The drift list: steps.pack.outputs.drift != ''", "After the pack: inputs.after-pack != ''"],
    );
    // The steps of the release: the install, the build, the pack, the plan of the tags, and the two uploads.
    const text = steps.slice(modeIndex + 1).map((step) => `${step.uses ?? ""} ${step.run ?? ""}`).join("\n");
    for (const part of [".github/actions/pnpm-install@", "scripts/release/pack.ts", "scripts/release/tags.ts", "actions/upload-artifact"]) {
      assert.ok(text.includes(part), `The mode publish starts ${part}.`);
    }
    // The install takes the lockfile as it is: the step gives no arguments, and the default of the action holds the flag.
    const install = steps.find((step) => step.uses?.includes(".github/actions/pnpm-install@"));
    assert.equal(install?.with?.["args"], undefined);
    const action = parse(readFileSync(join(root, ".github/actions/pnpm-install/action.yml"), "utf8")) as { inputs: { args: { default: string } } };
    assert.equal(action.inputs.args.default, "--frozen-lockfile");
  });

  it("starts no step after the mode in the mode version: no install, no pack, no upload", () => {
    const version = steps.slice(modeIndex + 1).filter((step) => splitMode(step.if, "version").runs);
    assert.deepEqual(version.map(keyOf), []);
  });

  it("takes the input mode, auto by default, and gives it to mode.ts", () => {
    // The default auto keeps the release of each caller that gives no input mode (mode.test.ts holds the decision).
    const input = workflow("reusable-release-build.yml").on.workflow_call?.inputs?.["mode"];
    assert.equal(input?.default, "auto");
    assert.notEqual(input?.required, true);
    assert.equal(steps[modeIndex]?.env?.["RELEASE_MODE"], "${{ inputs.mode }}");
    // No other step reads the input: the conditions read only the output of the step mode.
    const others = steps.filter((_, index) => index !== modeIndex).map((step) => JSON.stringify(step));
    assert.deepEqual(others.filter((text) => text.includes("inputs.mode")), []);
  });

  it("gives the mode as an output of the workflow", () => {
    const outputs = parse(readFileSync(join(root, ".github", "workflows", "reusable-release-build.yml"), "utf8")) as {
      on: { workflow_call: { outputs: Record<string, { value: string }> } };
    };
    const values = outputs.on.workflow_call.outputs;
    assert.equal(values["mode"]?.value, "${{ jobs.pack.outputs.mode }}");
    assert.deepEqual(job?.permissions, { contents: "read" });
  });
});

describe("release.yml in the two modes", () => {
  const release = workflow("release.yml");
  const before = "!cancelled() && needs.build.result == 'success'";

  it("starts publish and tag in the mode publish, with their conditions before the mode", () => {
    for (const name of ["publish", "tag"]) {
      const result = splitMode(release.jobs[name]?.if, "publish");
      assert.deepEqual(result, { runs: true, rest: before }, `The job ${name}.`);
    }
  });

  it("starts no publish and no tag in the mode version", () => {
    for (const name of ["publish", "tag"]) assert.equal(splitMode(release.jobs[name]?.if, "version").runs, false, `The job ${name}.`);
  });

  it("starts the job version in the mode version, or in the mode publish after a drift, after the build", () => {
    const version = release.jobs["version"];
    assert.equal(version?.needs, "build");
    assert.deepEqual(splitMode(version?.if, "version"), { runs: true, rest: before });
    assert.equal(splitMode(version?.if, "publish").runs, false);
    assert.equal(splitMode(version?.if, "publish", true).runs, true);
  });

  it("gives pull-requests: write only to the job version, and id-token only to the job publish", () => {
    const holders = (scope: string, level: string): string[] =>
      Object.entries(release.jobs)
        .filter(([, item]) => item.permissions?.[scope] === level)
        .map(([name]) => name);
    assert.deepEqual(holders("pull-requests", "write"), ["version"]);
    assert.deepEqual(holders("actions", "write"), []);
    assert.deepEqual(holders("id-token", "write"), ["publish"]);
    assert.deepEqual(release.jobs["version"]?.permissions, { contents: "write", "pull-requests": "write" });
  });

  it("calls reusable-release-version.yml for the job version, as the jobs build and tag", () => {
    assert.equal(release.jobs["version"]?.uses, "./.github/workflows/reusable-release-version.yml");
    assert.equal(release.jobs["version"]?.steps, undefined, "No steps in release.yml: the shared workflow has them.");
  });

  it("gives the version App to the job version, so the checks of the version pull request start with no approval", () => {
    const job = release.jobs["version"] as { with?: Record<string, string>; secrets?: Record<string, string> } | undefined;
    assert.equal(job?.with?.["app-id"], "${{ vars.VERSION_PR_APP_ID }}");
    assert.equal(job?.secrets?.["app-key"], "${{ secrets.VERSION_PR_APP_KEY }}");
  });

  it("starts on the files of a version, on the changesets and on their config", () => {
    assert.deepEqual(release.on.push?.paths, ["package.json", "packages/*/package.json", ".changeset/*.md", ".changeset/config.json", "pnpm-lock.yaml"]);
  });
});

describe("reusable-release-version.yml", () => {
  const shared = workflow("reusable-release-version.yml");
  const steps = shared.jobs["version"]?.steps ?? [];

  it("has one job, with the permissions that the caller job of release.yml gives, and no OIDC token", () => {
    assert.deepEqual(Object.keys(shared.jobs), ["version"]);
    assert.deepEqual(shared.jobs["version"]?.permissions, { contents: "write", "pull-requests": "write" });
    assert.deepEqual(shared.jobs["version"]?.permissions, workflow("release.yml").jobs["version"]?.permissions);
  });

  it("takes an optional GitHub App, and gives the Changesets action its token for this repository only", () => {
    const call = shared.on.workflow_call;
    assert.equal(call?.inputs?.["app-id"]?.required, false);
    assert.equal(call?.inputs?.["app-id"]?.default, "", "Empty: a caller with no App keeps the workflow token.");
    assert.equal(call?.secrets?.["app-key"]?.required, false);
    const app = steps.findIndex((step) => step.id === "app");
    const action = steps.findIndex((step) => step.uses?.startsWith("changesets/action@") === true);
    assert.ok(app >= 0 && action > app, "The token step comes before the Changesets action.");
    assert.match(steps[app]?.uses ?? "", /^actions\/create-github-app-token@[0-9a-f]{40}$/u);
    assert.equal(bare(steps[app]?.if), "steps.head.outputs.head == 'true' && inputs.app-id != ''");
    assert.equal(steps[app]?.with?.["repositories"], "${{ github.event.repository.name }}");
    assert.equal(steps[action]?.with?.["github-token"], "${{ steps.app.outputs.token || github.token }}");
  });

  it("does not dispatch the held checks: a workflow_dispatch run does not count for the rules of main", () => {
    for (const step of steps) assert.doesNotMatch(step.run ?? "", /version-pr\.ts" checks/u);
  });

  it("opens the version pull request only on the head of main, and puts the steps for a person in its text", () => {
    const head = steps.findIndex((step) => step.id === "head");
    const action = steps.findIndex((step) => step.uses?.startsWith("changesets/action@") === true);
    assert.ok(head >= 0 && action > head, "The head check comes before the Changesets action.");
    assert.equal(bare(steps[action]?.if), "steps.head.outputs.head == 'true'");
    assert.equal(steps[action]?.with?.["publish-script"], undefined, "The action publishes nothing.");
    assert.equal(steps[action]?.with?.["pr-title"], "Version the packages");
    const note = steps.at(-1);
    assert.match(note?.run ?? "", /version-pr\.ts" note "\$PR"$/u);
    assert.equal(
      bare(note?.if),
      "steps.changesets.outputs.pr-number != '' && steps.app.outputs.token == ''",
      "With the App token the checks run, and no person must act.",
    );
  });

  it("gets the release scripts of its own template commit, and keeps no credentials in the checkouts", () => {
    const scripts = steps.find((step) => step.name === "Get the release scripts");
    assert.equal(scripts?.with?.["repository"], "${{ job.workflow_repository }}");
    assert.equal(scripts?.with?.["ref"], "${{ job.workflow_sha }}");
    const checkouts = steps.filter((item) => item.uses?.startsWith("actions/checkout@") === true);
    assert.equal(checkouts.length, 2);
    for (const step of checkouts) assert.equal(step.with?.["persist-credentials"], false);
  });
});

describe("the release scripts import only files of the checkout", () => {
  // The release jobs check out only some folders of the template. On 11-29, mode.ts imported check.ts from a folder
  // that the checkout did not have, and the build stopped with ERR_MODULE_NOT_FOUND. The test starts at each script that
  // a step of the workflow starts, and follows the imports. A tool that no release job starts (bump-pins.ts) can import
  // other files of the template.
  for (const file of ["reusable-release-build.yml", "reusable-release-tag.yml", "reusable-release-version.yml"]) {
    it(file, () => {
      const steps = Object.values(workflow(file).jobs).flatMap((job) => job.steps ?? []);
      const checkout = steps.find((item) => item.with?.["sparse-checkout"] !== undefined && String(item.with?.["path"]) === ".release-template");
      const folders = String(checkout?.with?.["sparse-checkout"] ?? "").split("\n").map((line) => line.trim()).filter((line) => line !== "");
      assert.ok(folders.includes("scripts/release"));
      const seen = new Set<string>();
      const started = new Set(
        steps.flatMap((step) => [...(step.run ?? "").matchAll(/scripts\/release\/([\w.-]+\.ts)\b/gu)].map((match) => match[1] ?? "")),
      );
      assert.ok(started.size > 0, `${file} starts no script of scripts/release.`);
      const known = new Set(readdirSync(join(root, "scripts", "release")));
      for (const name of started) assert.ok(known.has(name), `${file} starts scripts/release/${name}, which does not exist.`);
      const queue = [...started].map((name) => join(root, "scripts", "release", name));
      while (queue.length > 0) {
        const path = queue.pop() ?? "";
        if (seen.has(path)) continue;
        seen.add(path);
        const inside = relative(root, path).split("\\").join("/");
        assert.ok(folders.some((folder) => inside.startsWith(`${folder}/`)), `${inside} is not in the sparse checkout of ${file}: ${folders.join(", ")}`);
        for (const match of readFileSync(path, "utf8").matchAll(/^import [^;]*? from "(\.{1,2}\/[^"]+)";/gmu)) {
          queue.push(resolve(dirname(path), match[1] ?? ""));
        }
      }
    });
  }
});
