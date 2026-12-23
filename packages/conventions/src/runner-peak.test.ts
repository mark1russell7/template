// The rule runner-peak, its query of the peak jobs, and the reader of expressions that it uses.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gitFixtures } from "@mark1russell7/rigor-testkit/git-fixture";
import { afterAll, describe, expect, it } from "vitest";
import { runChecks, type RuleResult } from "./index.ts";
import { calledJobs, giveWaySlots, layeredPeak, matrixPeak, needsPeak, repositoryPeak, runnerPeak, runsAtOnce, TEMPLATE_CALLED, workflowPeaks, type PeakOptions } from "./rules/runner-peak.ts";
import { evaluateExpression, groupParts, mayRun } from "./workflow-expression.ts";
import { parseWorkflow } from "./workflow.ts";

const repos = gitFixtures("conventions-peak-");
afterAll(() => repos.remove());

/** This function makes a git repository with the files, and gives its root. */
function repository(files: Record<string, string>): string {
  const root = repos.folder();
  repos.write(root, files);
  repos.stageAll(root);
  return root;
}

/** This function starts the rule on `root` with the options in the root `package.json`. */
const check = (root: string, options: Record<string, number | readonly string[]>): RuleResult => {
  writeFileSync(join(root, "package.json"), JSON.stringify({ name: "one", conventions: { rules: { "runner-peak": { ...options, ...(Object.keys(options).length > 0 ? { reason: "the share of the test" } : {}) } } } }));
  // No call reads the real day: a call with no day gets failsFrom (the break case). The day before it is the warn case.
  const result = runChecks({ root, only: ["runner-peak"], today: runnerPeak.failsFrom ?? "" }).rules[0];
  if (result === undefined) throw new Error("no result");
  return result;
};

const OWN_GROUP = "${{ github.event_name == 'pull_request' && github.ref || github.sha }}";
const OPTIONS: PeakOptions = { burst: 5, called: {} };
const parse = (text: string, file = "ci.yml") => parseWorkflow(file, text);

describe("the reader of expressions", () => {
  it("reads the event name, the operators and the truthy value of each context", () => {
    expect(evaluateExpression("github.event_name == 'push'", "push")?.truthy).toBe(true);
    expect(evaluateExpression("github.event_name == 'PUSH'", "push")?.truthy).toBe(true);
    expect(evaluateExpression("github.event_name != 'push'", "push")?.truthy).toBe(false);
    expect(evaluateExpression("!(github.event_name == 'push') && true", "push")?.truthy).toBe(false);
    expect(evaluateExpression("contains(github.ref, 'main')", "push")?.truthy).toBeUndefined();
    // Two known texts have a known answer, and one side can decide a condition whose other side is not known
    expect(evaluateExpression("contains('checks e2e', 'E2E')", "push")?.truthy).toBe(true);
    expect(evaluateExpression("startsWith('checks', 'e2e') || endsWith('checks', 'x')", "push")?.truthy).toBe(false);
    expect(evaluateExpression("needs.a.outputs.b == 'true' && github.event_name == 'schedule'", "push")?.truthy).toBe(false);
    expect(evaluateExpression("needs.a.outputs.b == 'true' || github.event_name == 'push'", "push")?.truthy).toBe(true);
    expect(evaluateExpression("needs.a.outputs.b == 'true' && github.event_name == 'push'", "push")?.truthy).toBeUndefined();
    expect(evaluateExpression("github.event_name == 'push' &&", "push")).toBeUndefined();
    expect(evaluateExpression("'it''s' == 'it''s'", "push")?.truthy).toBe(true);
  });

  it("reads the steps after a call and a group, each number form of GitHub, and only the functions of GitHub", () => {
    expect([...(evaluateExpression("fromJSON(inputs.os)[0]", "push")?.parts ?? ["none"])]).toEqual(["input"]);
    expect(evaluateExpression("fromJSON(steps.read.outputs.json).items[0].name", "push")?.truthy).toBeUndefined();
    expect(evaluateExpression("fromJSON(needs.build.outputs.after-pack).packages", "push")).toBeDefined();
    expect([...(evaluateExpression("fromJSON('{\"low\":1}')[inputs.level]", "push")?.parts ?? [])]).toEqual(["input"]);
    expect(evaluateExpression("(github.event).commits.*.message", "push")).toBeDefined();
    expect(evaluateExpression("0xff", "push")?.text).toBe("255");
    expect(evaluateExpression("1e3 == 1000", "push")?.truthy).toBe(true);
    expect(evaluateExpression("-.5", "push")?.text).toBe("-0.5");
    expect(evaluateExpression("github.event.commits[*]", "push")).toBeUndefined();
    expect(evaluateExpression("nofunction(1)", "push")).toBeUndefined();
    expect(evaluateExpression("fromJSON(x).", "push")).toBeUndefined();
    expect(evaluateExpression("fromJSON(x)[0", "push")).toBeUndefined();
    // A group key with a step after a call depends on its input, not on the run.
    expect([...groupParts("os-${{ fromJSON(inputs.os)[0] }}", "workflow_dispatch")]).toEqual(["input"]);
  });

  it("gives the parts of a run that a group depends on, for each event", () => {
    expect([...groupParts(`ci-${OWN_GROUP}`, "push")]).toEqual(["commit"]);
    expect([...groupParts(`ci-${OWN_GROUP}`, "pull_request")]).toEqual(["ref"]);
    expect([...groupParts("${{ github.workflow }}-${{ github.head_ref || github.run_id }}", "push")]).toEqual(["run"]);
    expect([...groupParts("${{ github.workflow }}-${{ github.head_ref || github.run_id }}", "pull_request")]).toEqual(["ref"]);
    expect([...groupParts("${{ github.event_name == 'push' && 'lab-push' || format('lab-{0}', github.run_id) }}", "push")]).toEqual([]);
    expect([...groupParts("pages-deploy", "push")]).toEqual([]);
    expect([...groupParts("laws-${{ inputs.runs }}", "workflow_dispatch")]).toEqual(["input"]);
    // An expression that does not parse gives a group for each run.
    expect([...groupParts("x-${{ github.sha ]] }}", "push")]).toEqual(["run"]);
    // A long text with no end of an expression takes linear time (the scan uses no lazy regular expression).
    expect([...groupParts("${{".repeat(50_000), "push")]).toEqual([]);
    expect([...groupParts(`${"${{".repeat(50_000)} github.sha }}`, "push")]).toEqual(["run"]);
  });

  it("tells if a job can run on an event", () => {
    expect(mayRun("", "push")).toBe(true);
    expect(mayRun("github.event_name == 'pull_request'", "push")).toBe(false);
    expect(mayRun("${{ github.event_name == 'pull_request' }}", "pull_request")).toBe(true);
    expect(mayRun("always()", "push")).toBe(true);
    expect(mayRun("github.event_name == 'push' && failure()", "pull_request")).toBe(false);
  });

  it("decides an unknown side with the other side, and reads the values that the caller knows", () => {
    expect(mayRun("github.actor == 'a' && github.event_name == 'push'", "pull_request")).toBe(false);
    expect(evaluateExpression("github.actor == 'a' || github.event_name == 'push'", "push")?.truthy).toBe(true);
    expect(mayRun("!github.event.pull_request.draft", "pull_request")).toBe(true);
    const known = (path: string): boolean | undefined => (path === "github.event.pull_request.draft" ? true : undefined);
    expect(mayRun("!github.event.pull_request.draft", "pull_request", undefined, known)).toBe(false);
    expect(mayRun("github.event.pull_request['draft'] == false", "pull_request", undefined, known)).toBe(false);
    expect(mayRun("github.event.pull_request.draft", "pull_request", undefined, known)).toBe(true);
  });

  it("tells if a job can run in the repository, and keeps the job when it does not know the repository", () => {
    const only = "github.repository == 'o/template' && github.event_name == 'pull_request'";
    expect(mayRun(only, "pull_request", "o/template")).toBe(true);
    expect(mayRun(only, "pull_request", "O/Template")).toBe(true);
    expect(mayRun(only, "pull_request", "o/other")).toBe(false);
    expect(mayRun(only, "push", "o/template")).toBe(false);
    expect(mayRun(only, "pull_request")).toBe(true);
    expect(mayRun("github.repository != 'o/template'", "push", "o/template")).toBe(false);
    expect(mayRun("github.repository_owner == 'o'", "push", "o/other")).toBe(true);
    expect(mayRun("github.repository_owner == 'o'", "push", "p/other")).toBe(false);
    // The repository is the same for each run, so it splits no group. A condition on it selects one side of a group.
    expect([...groupParts("x-${{ github.repository }}", "push", "o/r")]).toEqual([]);
    const group = "${{ github.repository == 'o/template' && github.sha || 'one' }}";
    expect([...groupParts(group, "push", "o/template")]).toEqual(["commit"]);
    expect([...groupParts(group, "push", "o/r")]).toEqual([]);
    expect([...groupParts(group, "push")]).toEqual(["commit"]);
  });
});

describe("the peak jobs of a workflow", () => {
  const ci = [
    "on:",
    "  push:",
    "    branches: [main]",
    "  pull_request:",
    "concurrency:",
    `  group: ci-${OWN_GROUP}`,
    "jobs:",
    "  test:",
    "    strategy:",
    "      max-parallel: 3",
    "      matrix:",
    "        os: [a, b, c, d]",
    "        node: [24, 26]",
    "  review:",
    "    if: github.event_name == 'pull_request'",
    "    runs-on: x",
    "  summary:",
    "    needs: [test]",
    "    runs-on: x",
    "",
  ].join("\n");

  it("gives the line of each job and each key", () => {
    const workflow = parse(ci);
    expect(workflow.lines["jobs"]).toBe(7);
    expect(workflow.lines["on.push"]).toBe(2);
    expect(workflow.jobs.map((job) => [job.id, job.line, job.lines["strategy.max-parallel"]])).toEqual([
      ["test", 8, 10],
      ["review", 14, undefined],
      ["summary", 17, undefined],
    ]);
  });

  it("counts the matrix to its max-parallel, the jobs of each event, and the runs of a burst", () => {
    const [peak] = workflowPeaks([parse(ci)], OPTIONS);
    // push: 5 merges, each with 3 matrix jobs. The summary needs the test, so it does not run at the same time as it.
    // The review runs only on a pull request, at the same time as the test.
    expect(peak?.classes.push?.peak).toBe(5 * 3);
    expect(peak?.classes.pull?.peak).toBe(5 * (3 + 1));
    expect(peak?.peak).toBe(15 + 20);
    expect(matrixPeak(parse(ci).jobs[0]!)).toBe(3);
  });

  it("gives one run for a group that all runs share, and one run of each other event", () => {
    expect(runsAtOnce({ group: "pages", cancelInProgress: false }, "push", 5)).toBe(1);
    expect(runsAtOnce({ group: "x-${{ github.ref }}", cancelInProgress: false }, "push", 5)).toBe(1);
    expect(runsAtOnce({ group: "x-${{ github.ref }}", cancelInProgress: true }, "pull_request", 5)).toBe(5);
    expect(runsAtOnce(null, "push", 5)).toBe(5);
    expect(runsAtOnce(null, "schedule", 5)).toBe(1);
    expect(runsAtOnce(null, "workflow_call", 5)).toBe(1);
  });

  it("counts the jobs of a called workflow: a local file, the list called, or 1", () => {
    const caller = ["on: [push]", "concurrency: c", "jobs:", "  local:", "    uses: ./.github/workflows/shared.yml", "  remote:", "    uses: o/r/.github/workflows/reusable-ci.yml@abc", "  other:", "    uses: o/r/.github/workflows/unknown.yml@abc", ""].join("\n");
    const shared = ["on: workflow_call", "jobs:", "  a:", "    strategy:", "      matrix:", "        n: [1, 2]", "  b:", "    if: github.event_name == 'pull_request'", "    runs-on: x", ""].join("\n");
    const peaks = workflowPeaks([parse(caller), parse(shared, "shared.yml")], { burst: 5, called: calledJobs(["reusable-ci.yml=7", "bad"]) });
    // A shared workflow has no peak of its own: its callers count its jobs.
    expect(peaks.map((item) => item.file)).toEqual(["ci.yml"]);
    expect(peaks[0]?.classes.push?.jobs.map((job) => [job.id, job.jobs, job.known])).toEqual([
      ["local", 2, true],
      ["remote", 7, true],
      ["other", 1, false],
    ]);
  });

  it("counts no runner for a job of the ci.yml of the template that runs only in the template", () => {
    const template = parse(readFileSync(join(import.meta.dirname, "../../../.github/workflows/ci.yml"), "utf8"));
    const only = template.jobs.filter((job) => job.if.includes("github.repository == 'mark1russell7/template'")).map((job) => job.id);
    expect(only.length).toBeGreaterThan(0);
    const jobs = (repository?: string) => workflowPeaks([template], { ...OPTIONS, ...(repository === undefined ? {} : { repository }) })[0]?.classes.pull?.jobs.map((job) => job.id) ?? [];
    expect(jobs("mark1russell7/template")).toEqual(jobs());
    expect(jobs()).toEqual(expect.arrayContaining(only));
    expect(jobs("o/other")).toEqual(jobs().filter((id) => !only.includes(id)));
  });

  it("gives the jobs of each run of the shared workflows of the template, as the list TEMPLATE_CALLED", () => {
    const dir = join(import.meta.dirname, "../../../.github/workflows");
    const all = readdirSync(dir)
      .filter((file) => /\.ya?ml$/.test(file))
      .sort()
      .map((file) => parseWorkflow(file, readFileSync(join(dir, file), "utf8")));
    const counts = all
      .filter((workflow) => workflow.file.startsWith("reusable-"))
      .map((workflow) => {
        const caller = { ...workflow, triggers: ["push", "pull_request"] };
        const [peak] = workflowPeaks([caller, ...all.filter((other) => other !== workflow)], { burst: 1, called: {} });
        return `${workflow.file}=${String(Math.max(peak?.classes.push?.peak ?? 0, peak?.classes.pull?.peak ?? 0))}`;
      });
    expect(counts).toEqual([...TEMPLATE_CALLED]);
  });
});

describe("the peak of the graph of the needs", () => {
  const job = (id: string, jobs: number, needs: readonly string[] = [], runs = 1) => ({ id, jobs, needs, runs });
  /** This function gives a workflow on push with no group, and the jobs as YAML lines. */
  const workflow = (jobs: readonly string[]) => parse(["on: [push]", "jobs:", ...jobs, ""].join("\n"));
  const matrix = (id: string, count: number, extra: readonly string[] = []) => [
    `  ${id}:`,
    ...extra.map((line) => `    ${line}`),
    "    strategy:",
    "      matrix:",
    `        n: [${Array.from({ length: count }, (_, i) => String(i)).join(", ")}]`,
  ];

  it("gives the heaviest job of a chain", () => {
    expect(needsPeak([job("a", 2), job("b", 5, ["a"]), job("c", 1, ["b"])])).toBe(5);
    const [peak] = workflowPeaks([workflow([...matrix("a", 2), ...matrix("b", 5, ["needs: a"]), ...matrix("c", 1, ["needs: [b]"])])], { burst: 1, called: {} });
    expect(peak?.classes.push?.peak).toBe(5);
  });

  it("gives the three jobs of a fan-out after one job", () => {
    expect(needsPeak([job("build", 1), job("x", 1, ["build"]), job("y", 1, ["build"]), job("z", 1, ["build"])])).toBe(3);
  });

  it("gives the heavier of the two sides and the ends of a diamond", () => {
    const diamond = (top: number, left: number, right: number, bottom: number) =>
      needsPeak([job("top", top), job("left", left, ["top"]), job("right", right, ["top"]), job("bottom", bottom, ["left", "right"])]);
    expect(diamond(1, 2, 3, 1)).toBe(5);
    expect(diamond(6, 2, 3, 1)).toBe(6);
    expect(diamond(1, 2, 3, 7)).toBe(7);
  });

  it("ignores a name in needs that is not a job that can run on the event", () => {
    // The job gate runs only on a pull request. On push, the job b needs no job that runs, so a and b run at one time.
    const text = workflow(["  gate:", "    if: github.event_name == 'pull_request'", "    runs-on: x", "  a:", "    runs-on: x", "  b:", "    needs: [gate, a]", "    runs-on: x"]);
    expect(workflowPeaks([text], { burst: 1, called: {} })[0]?.classes.push?.peak).toBe(1);
    const both = workflow(["  gate:", "    if: github.event_name == 'pull_request'", "    runs-on: x", "  a:", "    runs-on: x", "  b:", "    needs: [gate]", "    runs-on: x"]);
    expect(workflowPeaks([both], { burst: 1, called: {} })[0]?.classes.push?.peak).toBe(2);
  });

  it("adds the antichain of each layer of runs, as the runs of different stages overlap", () => {
    // A has 2 jobs and 3 runs at one time. B needs A, with 3 jobs and 1 run at one time. Layer 1 has A and B: the heavier
    // is B, 3. Layers 2 and 3 have only A: 2 each. The peak is 3 + 2 + 2 = 7: one run at B and two runs at A. The old sum
    // gave 2 * 3 + 3 * 1 = 9.
    expect(layeredPeak([job("a", 2, [], 3), job("b", 3, ["a"], 1)])).toBe(7);
    // With equal runs, the peak is the runs times the antichain.
    expect(layeredPeak([job("a", 2, [], 4), job("b", 3, ["a"], 4)])).toBe(4 * 3);
    expect(layeredPeak([])).toBe(0);
    const text = workflow([
      ...matrix("a", 2, ["concurrency: a-${{ github.sha }}"]),
      ...matrix("b", 3, ["needs: a", "concurrency: b"]),
    ]);
    const [peak] = workflowPeaks([text], { burst: 3, called: {} });
    expect(peak?.classes.push?.jobs.map((item) => [item.id, item.jobs, item.runs])).toEqual([
      ["a", 2, 3],
      ["b", 3, 1],
    ]);
    expect(peak?.classes.push?.peak).toBe(7);
  });

  it("gives the sum for a cycle of needs, which GitHub refuses", () => {
    expect(needsPeak([job("a", 2, ["b"]), job("b", 3, ["a"])])).toBe(5);
  });

  it("counts the antichain of a called local workflow as the jobs of its caller job", () => {
    const caller = parse(["on: [push]", "concurrency: c", "jobs:", "  call:", "    uses: ./.github/workflows/shared.yml", ""].join("\n"));
    const shared = parse(["on: workflow_call", "jobs:", ...matrix("a", 2), ...matrix("b", 4, ["needs: a"]), ""].join("\n"), "shared.yml");
    expect(workflowPeaks([caller, shared], { burst: 5, called: {} })[0]?.classes.push?.jobs.map((item) => item.jobs)).toEqual([4]);
  });
});

describe("the burst of push, the step give-way and the class other", () => {
  const GIVE_WAY = "o/template/.github/actions/give-way@abc";
  /** This function gives a workflow on pull requests, schedules and pushes: a plan job with the steps, and two jobs after it. */
  const held = (steps: readonly string[]) =>
    parse(
      [
        "on: [push, pull_request, schedule, workflow_dispatch]",
        "concurrency:",
        "  group: lab-${{ github.run_id }}",
        "jobs:",
        "  plan:",
        "    runs-on: x",
        "    steps:",
        ...steps.map((line) => `      ${line}`),
        "  lab:",
        "    needs: plan",
        "    strategy:",
        "      matrix:",
        "        n: [1, 2, 3]",
        "  ok:",
        "    needs: lab",
        "    runs-on: x",
        "",
      ].join("\n"),
      "lab.yml",
    );
  const way = [
    "- id: way",
    "  if: github.event_name != 'push'",
    `  uses: ${GIVE_WAY}`,
    "  with:",
    "    events: ${{ github.event_name == 'schedule' && 'pull_request' || 'pull_request,workflow_dispatch' }}",
    "    slots: ${{ github.event_name == 'schedule' && '1' || '2' }}",
  ];

  it("gives the burst of push from pushBurst, and the burst of pull requests from burst", () => {
    expect(runsAtOnce(null, "push", 5, 2)).toBe(2);
    expect(runsAtOnce(null, "pull_request", 5, 2)).toBe(5);
    expect(runsAtOnce({ group: "x-${{ github.ref }}", cancelInProgress: false }, "push", 5, 2)).toBe(1);
    expect(runsAtOnce({ group: "x-${{ github.sha }}", cancelInProgress: false }, "push", 5, 2)).toBe(2);
    expect(runsAtOnce(null, "push", 5)).toBe(5);
  });

  it("gives the measured runs in place of the burst, and caps them by the group", () => {
    const group = (text: string) => ({ group: text, cancelInProgress: false });
    expect(runsAtOnce(null, "pull_request", 5, 2, 7)).toBe(7);
    expect(runsAtOnce(group("x-${{ github.sha }}"), "push", 5, 2, 3)).toBe(3);
    // A group of the branch gives one run on push: the default branch.
    expect(runsAtOnce(group("x-${{ github.ref }}"), "push", 5, 2, 3)).toBe(1);
    expect(runsAtOnce(group("x-${{ github.ref }}"), "pull_request", 5, 2, 3)).toBe(3);
    // On an other event, the measured runs hold when the group depends on the run, the branch or an input.
    expect(runsAtOnce(null, "workflow_dispatch", 5, 2, 4)).toBe(4);
    expect(runsAtOnce(group("x-${{ inputs.plan }}"), "workflow_dispatch", 5, 2, 4)).toBe(4);
    expect(runsAtOnce(group("x-${{ github.ref }}"), "schedule", 5, 2, 4)).toBe(4);
    expect(runsAtOnce(group("pages"), "workflow_dispatch", 5, 2, 4)).toBe(1);
    expect(runsAtOnce(null, "workflow_dispatch", 5, 2)).toBe(1);
  });

  it("reads the slots of a step give-way on each event, with its expressions and its defaults", () => {
    const job = (steps: readonly string[]) => held(steps).jobs[0]!;
    expect(giveWaySlots(job(way), "pull_request")).toBe(2);
    expect(giveWaySlots(job(way), "workflow_dispatch")).toBe(2);
    // On a schedule, the step counts the runs of pull requests, not the schedule runs. Thus it does not cap the schedule runs.
    expect(giveWaySlots(job(way), "schedule")).toBeUndefined();
    // The step does not run on push.
    expect(giveWaySlots(job(way), "push")).toBeUndefined();
    expect(giveWaySlots(job([`- uses: ${GIVE_WAY}`]), "pull_request")).toBe(1);
    expect(giveWaySlots(job([`- uses: ${GIVE_WAY}`, "  with:", "    slots: three"]), "pull_request")).toBeUndefined();
    expect(giveWaySlots(job([`- uses: ${GIVE_WAY}`, "  with:", "    slots: ${{ inputs.slots }}"]), "pull_request")).toBeUndefined();
    expect(giveWaySlots(job([`- uses: ${GIVE_WAY}`, "  with:", "    slots: 4"]), "pull_request")).toBe(4);
    expect(giveWaySlots(job([`- uses: ${GIVE_WAY}`, `- uses: ${GIVE_WAY}`, "  with:", "    slots: 3"]), "pull_request")).toBe(1);
    expect(giveWaySlots(job(["- uses: o/r/.github/actions/other@abc"]), "pull_request")).toBeUndefined();
  });

  it("holds each job after a step give-way to its slots, and the job of the step keeps the burst", () => {
    const [peak] = workflowPeaks([held(way)], { burst: 9, pushBurst: 2, called: {} });
    const runs = (kind: "push" | "pull" | "other") => peak?.classes[kind]?.jobs.map((job) => [job.id, job.runs, job.slots]);
    // 9 runs start. 2 runs go past the step, and their plan jobs end. The 7 plan jobs that wait each hold a runner.
    expect(runs("pull")).toEqual([
      ["plan", 9, undefined],
      ["lab", 2, 2],
      ["ok", 2, 2],
    ]);
    expect(peak?.classes.pull?.peak).toBe(7 + 2 * 3);
    // The step does not run on push: each job keeps the burst of push.
    expect(runs("push")).toEqual([
      ["plan", 2, undefined],
      ["lab", 2, undefined],
      ["ok", 2, undefined],
    ]);
    expect(runs("other")).toEqual([
      ["plan", 1, undefined],
      ["lab", 1, undefined],
      ["ok", 1, undefined],
    ]);
  });

  it("counts the class other one time for the repository: its largest peak", () => {
    const pages = parse("on: [push, schedule]\nconcurrency: pages\njobs:\n  a:\n    runs-on: x\n", "pages.yml");
    const peaks = workflowPeaks([held(way), pages], { burst: 9, pushBurst: 2, called: {} });
    // lab: push 2 × 3, pull 7 + 2 × 3, other 3. pages: push 1, other 1.
    expect(peaks.map((item) => [item.file, item.classes.push?.peak, item.classes.pull?.peak, item.classes.other?.peak])).toEqual([
      ["lab.yml", 6, 13, 3],
      ["pages.yml", 1, undefined, 1],
    ]);
    expect(repositoryPeak(peaks)).toBe(6 + 13 + 1 + 3);
    expect(repositoryPeak([])).toBe(0);
  });

  it("uses the measured runs of the option runs, and adds a measured class other", () => {
    const pages = parse("on: [push, schedule]\nconcurrency: pages\njobs:\n  a:\n    runs-on: x\n", "pages.yml");
    const peaks = workflowPeaks([held(way), pages], { burst: 9, pushBurst: 2, called: {}, runs: { "lab.yml@pull": 4, "lab.yml@other": 3 } });
    const lab = peaks.find((item) => item.file === "lab.yml");
    // pull: 4 runs start, 2 go past the step. other: a schedule has no cap of the step, so 3 runs of 3 jobs.
    expect(lab?.classes.pull?.jobs.map((job) => [job.id, job.runs])).toEqual([
      ["plan", 4],
      ["lab", 2],
      ["ok", 2],
    ]);
    expect([lab?.classes.pull?.peak, lab?.classes.pull?.measured, lab?.classes.other?.peak, lab?.classes.other?.measured]).toEqual([2 + 2 * 3, 4, 3 * 3, 3]);
    // The push of lab keeps its burst of 2, with no measured runs.
    expect([lab?.classes.push?.peak, lab?.classes.push?.measured]).toEqual([6, undefined]);
    // lab: push 6, pull 8, other 9 (measured). pages: push 1, other 1 (one time).
    expect(repositoryPeak(peaks)).toBe(6 + 8 + 9 + 1 + 1);
  });
});

/**
 * The gate of the model against a real repository. The fixture holds the workflow files of `metrograph-labs/capacity` at
 * commit 885bc07, with `lab.yml` from its pull request 194 (head ee8dbe4). Its Actions records from 2026-11-25 to
 * 2026-12-01 give the true runs at one time of each workflow and class: the most runs whose spans overlap.
 *
 * The measured runs come from a model of the same records: Little's law with the law of the run minutes, `L = ⌈Σⱼ S(N⁻¹(j))⌉`.
 * `N⁻¹(j)` is the shortest window that holds `j` starts. `S(t)` is the part of the last 30 runs that are longer than `t` minutes.
 * With these runs, the rule holds each class between the true runs and two times them. The records of 2026-11-24 are not
 * in the gate. The pool of runners was full that day. Thus a run waited for runners, and its span held no runner.
 *
 * On push, `lab.yml`, `pages.yml` and `queue.yml` have a group that all runs share. GitHub runs one run of the group
 * at a time, and the next run waits as pending with no runner. Their spans overlap 3, 2 and 2 times, but 1 run holds runners.
 */
describe("the model against the records of a repository", () => {
  const folder = join(import.meta.dirname, "..", "test", "fixtures", "runner-peak", "capacity");
  const workflows = readdirSync(folder)
    .filter((file) => file.endsWith(".yml"))
    .map((file) => parse(readFileSync(join(folder, file), "utf8"), file));
  /** Each workflow and class: the runs of the model, and the true runs of the records. */
  const RECORDS: readonly (readonly [string, "push" | "pull" | "other", number, number])[] = [
    ["ai-review.yml", "pull", 2, 1],
    ["ci.yml", "pull", 6, 5],
    ["ci.yml", "push", 3, 2],
    ["codex-review.yml", "pull", 2, 1],
    ["lab.yml", "other", 5, 4],
    ["lab.yml", "pull", 13, 10],
    ["lab.yml", "push", 5, 1],
    ["laws.yml", "other", 2, 1],
    ["pages.yml", "other", 2, 1],
    ["pages.yml", "push", 3, 1],
    ["queue.yml", "pull", 1, 1],
    ["queue.yml", "push", 3, 1],
    ["release.yml", "other", 1, 1],
    ["release.yml", "push", 1, 1],
    ["security.yml", "other", 1, 1],
    ["security.yml", "pull", 5, 4],
    ["security.yml", "push", 3, 2],
    ["start-gate.yml", "other", 2, 1],
  ];
  const runs = calledJobs(RECORDS.map(([file, kind, model]) => `${file}@${kind}=${String(model)}`));
  const peaks = workflowPeaks(workflows, { burst: 9, pushBurst: 2, called: calledJobs(TEMPLATE_CALLED), runs });

  it.each(RECORDS)("holds the runs at one time of %s on %s (model %i) between the true %i and two times it", (file, kind, _model, measured) => {
    const value = peaks.find((item) => item.file === file)?.classes[kind];
    const most = Math.max(0, ...(value?.jobs.map((job) => job.runs) ?? []));
    expect(most).toBeGreaterThanOrEqual(measured);
    expect(most).toBeLessThanOrEqual(2 * measured);
  });

  it("gives a job total at or above the censored total of the records", () => {
    // The job total of the records (30) was censored by the pool of runners, so it is a lower bound only.
    expect(repositoryPeak(peaks)).toBeGreaterThanOrEqual(30);
  });
});

describe("runner-peak", () => {
  const workflow = ["on: [push, pull_request]", "concurrency:", `  group: ci-${OWN_GROUP}`, "jobs:", "  test:", "    strategy:", "      max-parallel: 2", "      matrix:", "        n: [1, 2, 3]", ""].join("\n");

  it("is off with no share, and passes a repository under its share", () => {
    const root = repository({ ".github/workflows/ci.yml": workflow });
    expect(check(root, {}).status).toBe("skipped");
    expect(check(root, { share: 20 }).breaks).toEqual([]);
  });

  it("reports a repository over its share, with the peak of each workflow", () => {
    const root = repository({ ".github/workflows/ci.yml": workflow, ".github/workflows/pages.yml": "on: [push]\nconcurrency: pages\njobs:\n  a:\n    runs-on: x\n" });
    const result = check(root, { share: 19 });
    expect(result.breaks.map((item) => [item.file, item.message])).toEqual([
      [
        ".github/workflows/ci.yml",
        "The workflows can hold 21 jobs at one time in a busy minute, and the share of the repository is 19. ci.yml 20: push 10 on push (up to 5 runs at one time); pull 10 on pull_request (up to 5 runs at one time). pages.yml 1: push 1 on push (up to 1 runs at one time).",
      ],
    ]);
    // A smaller burst brings the repository under its share.
    expect(check(root, { share: 19, burst: 4 }).breaks).toEqual([]);
    // A burst of push of 1: push 2, pull 10, pages 1.
    expect(check(root, { share: 13, pushBurst: 1 }).breaks).toEqual([]);
    expect(check(root, { share: 12, pushBurst: 1 }).breaks).toHaveLength(1);
  });

  it("reads the repository from GITHUB_REPOSITORY, else from the remote origin, and leaves out the jobs of a different one", () => {
    const text = ["on: [push]", "concurrency: c", "jobs:", "  a:", "    runs-on: x", "  presets:", "    if: github.repository == 'o/template'", "    runs-on: x", ""].join("\n");
    const root = repository({ ".github/workflows/ci.yml": text });
    writeFileSync(join(root, "package.json"), JSON.stringify({ name: "one", conventions: { rules: { "runner-peak": { share: 1, reason: "the share of the test" } } } }));
    const breaks = (env: Record<string, string>) => runChecks({ root, only: ["runner-peak"], today: runnerPeak.failsFrom ?? "", env }).rules[0]?.breaks.length;
    // With no repository, the job counts: the rule reports the larger peak.
    expect(breaks({})).toBe(1);
    expect(breaks({ GITHUB_REPOSITORY: "o/other" })).toBe(0);
    expect(breaks({ GITHUB_REPOSITORY: "o/template" })).toBe(1);
    repos.git(root, "remote", "add", "origin", "git@github.com:o/other.git");
    expect(breaks({})).toBe(0);
    expect(breaks({ GITHUB_REPOSITORY: "o/template" })).toBe(1);
  });

  it("names the jobs that a step give-way holds", () => {
    const lab = ["on: [pull_request]", "jobs:", "  plan:", "    runs-on: x", "    steps:", "      - uses: o/template/.github/actions/give-way@abc", "  lab:", "    needs: plan", "    runs-on: x", ""].join("\n");
    const result = check(repository({ ".github/workflows/lab.yml": lab }), { share: 1 });
    expect(result.breaks.map((item) => item.message)).toEqual([
      "The workflows can hold 5 jobs at one time in a busy minute, and the share of the repository is 1. lab.yml 5: pull 5 on pull_request (up to 5 runs at one time, give-way holds lab).",
    ]);
  });
});
