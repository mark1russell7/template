// Tests that the site config and the Pages workflows agree: each key of the site config is an input of
// reusable-pages.yml with the same default, so a caller with no .github/site.json keeps its site. A key with
// fileOnly has no such input. The deploy
// (reusable-pages.yml) and the check of a pull request (reusable-pages-check.yml) build the site with the same two
// actions, so a pull request checks the site that main deploys. Start the tests with "pnpm test:workflows".
// The test reads each workflow and action with the one reader of conventions.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { describe, it } from "node:test";
import { parseAction, parseWorkflow, type ParsedJob, type ParsedStep, type ParsedWorkflow } from "../../packages/conventions/src/workflow.ts";
import { resolveSiteConfig, SITE_CONFIG_KEYS, SITE_CONFIG_PATH } from "../../packages/site-pages/src/config/site-config.ts";
import { runBlock } from "./run-block.ts";

const root = join(import.meta.dirname, "..", "..");
const read = (path: string): string => readFileSync(join(root, path), "utf8").replace(/\r\n/g, "\n");

/** This function reads a workflow of the template. A file that does not parse fails the test. */
function workflowAt(path: string): ParsedWorkflow & { readonly text: string } {
  const text = read(path);
  const workflow = parseWorkflow(path, text);
  assert.deepEqual(workflow.faults, [], `${path} parses as YAML.`);
  return { ...workflow, text };
}

const pages = workflowAt(".github/workflows/reusable-pages.yml");
const check = workflowAt(".github/workflows/reusable-pages-check.yml");
const buildText = read(".github/actions/pages-build/action.yml");
const build = parseAction("pages-build", buildText);

/** This function gives a job of a workflow, and fails the test when the workflow has no such job. */
function jobOf(workflow: ParsedWorkflow, id: string): ParsedJob {
  const job = workflow.jobs.find((one) => one.id === id);
  assert.ok(job !== undefined, `${workflow.file} has the job ${id}.`);
  return job;
}

/** This function gives the text of the line of a key of a job, two keys deep (for example `outputs.page-url`), with no indent. */
function keyLine(workflow: ParsedWorkflow & { readonly text: string }, job: string, key: string): string {
  const line = jobOf(workflow, job).lines[key];
  assert.ok(line !== undefined, `The job ${job} of ${workflow.file} has the key ${key}.`);
  return (workflow.text.split("\n")[line - 1] ?? "").trim();
}

/** The name of the first step of the shared checkout, in the deploy and in the check of a pull request. */
const SHARED = "Shared actions (the site config, site-pages and the site check)";

/** The steps of a job from the checkout of the shared actions to its end, with no lines, so two files can compare. */
function sharedSteps(job: ParsedJob): Omit<ParsedStep, "line">[] {
  const start = job.steps.findIndex((step) => step.label === SHARED);
  assert.ok(start >= 0, "The job checks out the shared actions.");
  return job.steps.slice(start).map(({ line: _line, ...step }) => step);
}

describe("the site config and reusable-pages.yml", () => {
  it("gives each key of the site config the default of the input of the same name", () => {
    for (const [key, spec] of Object.entries(SITE_CONFIG_KEYS)) {
      const value = pages.inputs[key]?.default ?? undefined;
      if (spec.fileOnly) {
        assert.equal(value, undefined, `only the file gives ${key}, so reusable-pages.yml has no such input`);
        continue;
      }
      assert.notEqual(value, undefined, `reusable-pages.yml has the input ${key} with a default`);
      assert.deepEqual(key === "env" ? (JSON.parse(value as string) as unknown) : value, spec.default, `the default of ${key}`);
    }
  });

  it("reads no site input in a job, because the action site-config gives each value", () => {
    const at = pages.lines["jobs"];
    assert.ok(at !== undefined, "reusable-pages.yml has jobs.");
    const jobs = pages.text.split("\n").slice(at - 1).join("\n");
    for (const key of Object.keys(SITE_CONFIG_KEYS)) assert.doesNotMatch(jobs, new RegExp(`inputs\\.${key}\\b(?!-)`), `a job reads inputs.${key}`);
    const inputs = jobOf(pages, "build").steps.map((step) => step.with["inputs"]);
    assert.ok(inputs.includes("${{ toJSON(inputs) }}"), "site-config gets the inputs of the workflow");
  });

  it("gives each key site-check-<name> of the site config to the action site-check", () => {
    const keys = Object.keys(SITE_CONFIG_KEYS).filter((key) => key.startsWith("site-check-"));
    assert.ok(keys.includes("site-check-bare-errors"), "the key site-check-bare-errors exists");
    assert.deepEqual(build.faults, []);
    for (const key of keys) {
      const given = build.steps.some((step) => step.with[key] === `\${{ fromJSON(inputs.config)['${key}'] }}`);
      assert.ok(given, `pages-build gives ${key} to the site check`);
    }
  });
});

describe("the action site-check", () => {
  const text = read(".github/actions/site-check/action.yml");

  /** This function starts the step of the check with a false `node`, and gives the arguments that the step gives to it. */
  function argumentsOf(env: Record<string, string>): string[] {
    const folder = mkdtempSync(join(tmpdir(), "site-check-step-"));
    try {
      writeFileSync(join(folder, "node"), '#!/usr/bin/env bash\nprintf "%s\\n" "$@"\n', { mode: 0o755 });
      const inputs = { OUT: "dist", BASE: "", PAGES: "", WIDTHS: "", PROBE: "", BARE: "", WIDE: "", MAIN: "" };
      const out = execFileSync("bash", ["-e", "-c", runBlock(text, "    - name: Site check\n")], {
        encoding: "utf8",
        env: { ...inputs, ...env, PATH: `${folder}${delimiter}${process.env["PATH"] ?? ""}`, GITHUB_REPOSITORY: "o/r", RUNNER_TEMP: folder, GITHUB_ACTION_PATH: "/a" },
      });
      return out.trim().split("\n");
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  }

  it("gives each mode of the site config to the option of its name, and no option for an empty mode", { skip: process.platform === "win32" }, () => {
    for (const [name, option] of [["BARE", "--bare-errors"], ["WIDE", "--wide-font"], ["MAIN", "--main-text"]] as const) {
      const given = argumentsOf({ [name]: "fail" });
      assert.equal(given[given.indexOf(option) + 1], "fail", `${name} gives ${option} fail`);
      assert.ok(!argumentsOf({}).includes(option), `an empty ${name} gives no ${option}`);
    }
    // The input that the variable reads
    assert.match(text, /MAIN: \$\{\{ inputs\.site-check-main \}\}/);
  });
});

describe("the action pages-build", () => {
  it("reads each key of the site config, so a key cannot be in the file and do nothing", () => {
    // The job indexnow of the deploy reads its key from an output of the job build
    assert.equal(keyLine(pages, "build", "outputs.indexnow-key"), "indexnow-key: ${{ fromJSON(steps.config.outputs.config)['indexnow-key'] }}");
    assert.ok(jobOf(pages, "indexnow").steps.some((step) => step.env["KEY"] === "${{ needs.build.outputs.indexnow-key }}"));
    for (const key of Object.keys(SITE_CONFIG_KEYS).filter((each) => each !== "indexnow-key")) {
      const read = buildText.includes(`fromJSON(inputs.config).${key} `) || buildText.includes(`fromJSON(inputs.config).${key})`) || buildText.includes(`fromJSON(inputs.config)['${key}']`);
      assert.ok(read, `pages-build reads the key ${key}`);
    }
  });

  it("downloads the artifacts of earlier jobs before the build, and only when the site config names them", () => {
    const start = build.steps.findIndex((step) => step.label === "Artifacts of earlier jobs" && step.if === "fromJSON(inputs.config).artifacts != ''");
    assert.ok(start >= 0, "pages-build has the step with its condition");
    assert.ok(start < build.steps.findIndex((step) => step.label === "Build"), "the step is before the build");
    // No name: an exact name with no such artifact fails, and the check of a pull request has no artifact
    const inputs = Object.keys(build.steps[start]?.with ?? {});
    assert.ok(inputs.includes("pattern"));
    assert.ok(!inputs.includes("name"));
  });
});

describe("reusable-pages-check.yml", () => {
  it("builds the site with the same shared checkout and the same two actions as the deploy", () => {
    // The deploy also gives the old inputs to site-config. The check reads only the file.
    // The step for the job indexnow is only in the deploy, because the check has no such job.
    const steps = sharedSteps(jobOf(pages, "build")).filter((step) => step.label !== "The job indexnow does not run");
    const deploy = steps.map((step) => {
      const { inputs: _inputs, ...rest } = step.with;
      return { ...step, with: rest };
    });
    // The check also gives the base of the data stamps to pages-build, so that a pull request fails only on the faults that
    // it causes. The deploy checks each rule of the data stamps, with no base.
    const given: string[] = [];
    const checked = sharedSteps(jobOf(check, "site")).map((step) => {
      const { "data-stamps-base": base, ...rest } = step.with;
      if (base !== undefined) given.push(base);
      return { ...step, with: rest };
    });
    assert.deepEqual(given, ["${{ inputs.data-stamps-base }}"], "the check gives the base of the data stamps to pages-build");
    assert.deepEqual(checked, deploy);
  });

  it("gets only contents: read, because a called workflow cannot get more than the CI job of a pull request", () => {
    assert.equal(check.permissions, null, "The workflow has no top-level permissions.");
    assert.deepEqual(jobOf(check, "site").permissions, { contents: "read" }, "The job has only contents: read.");
    assert.doesNotMatch(check.text, /: write\b/);
    assert.doesNotMatch(check.text, /deploy-pages|environment:/);
  });
});

describe("the site of the template", () => {
  const ci = workflowAt(".github/workflows/ci.yml");

  it("has a site config that resolves", () => {
    const result = resolveSiteConfig({ file: read(SITE_CONFIG_PATH), path: SITE_CONFIG_PATH, inputs: undefined, repository: "mark1russell7/template" });
    assert.ok(!("error" in result), "error" in result ? result.error : "");
    assert.equal(result.config.env["SITE_BASE"], "/template");
    assert.equal(result.config["site-check"], true);
    assert.equal(result.config["site-check-wide-font"], "fail", "The site of the template fits in a wide font.");
  });

  it("gives the audit of other sites a mode that fails no view for the wide font", () => {
    const audit = jobOf(workflowAt(".github/workflows/site-audit.yml"), "audit").steps.map((step) => step.run ?? "").join("\n");
    assert.match(audit, /check\/main\.ts --url/);
    assert.ok(!audit.includes("--wide-font"), "The audit takes the mode from the field sitePages.wideFont.");
    assert.equal(JSON.parse(read("package.json")).sitePages.wideFont, "report", "From WIDE_FONT_FAILS_FROM, a missing field is fail, also for a site that chose report or off.");
  });

  it("deploys from pages.yml with no site input, and checks each pull request in the job site of ci.yml", () => {
    assert.deepEqual(workflowAt(".github/workflows/pages.yml").jobs.filter((job) => Object.keys(job.with).length > 0).map((job) => job.id), []);
    assert.equal(jobOf(ci, "site").uses, "./.github/workflows/reusable-pages-check.yml");
    assert.ok(jobOf(ci, "ci-ok").needs.includes("site"));
    // Only a draft skips the site check. With this one expression removed, no part of the value names the job
    const ONLY_DRAFT = "${{ github.event.pull_request.draft && ' site' || '' }}";
    const skips = jobOf(ci, "ci-ok").steps.map((step) => step.env["ALLOW_SKIP"] ?? "").join("\n");
    assert.ok(skips.includes(ONLY_DRAFT), skips);
    assert.doesNotMatch(skips.replace(ONLY_DRAFT, ""), /\bsite\b/u, "ALLOW_SKIP of ci-ok names site only for a draft");
  });
});
