// The rule draft-skips-ci on fixture repositories: the visibility, the forms of the trigger, the conditions of the jobs,
// the fix, and a property of the fix: it stops each job of a draft, and it changes no other event.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { random } from "@mark1russell7/rigor-generators";
import { gitFixtures } from "@mark1russell7/rigor-testkit/git-fixture";
import { afterAll, describe, expect, it } from "vitest";
import { runChecks, runFix, type RuleResult } from "./index.ts";
import { draftFindings, skipDrafts } from "./rules/draft-skips-ci.ts";
import { parseWorkflow } from "./workflow.ts";

const repos = gitFixtures("conventions-draft-");
afterAll(() => repos.remove());

const ID = "draft-skips-ci";
const FILE = ".github/workflows/ci.yml";
const TODAY = "2027-01-15";
const TYPES = "    types: [opened, synchronize, reopened, ready_for_review]";
const GUARD = "    if: ${{ !github.event.pull_request.draft }}";

/** A workflow with the triggers, and jobs with these ids, each with its own lines. */
function workflow(on: readonly string[], jobs: Readonly<Record<string, readonly string[]>>): string {
  const lines = Object.entries(jobs).flatMap(([id, own]) => [`  ${id}:`, ...own, "    runs-on: ubuntu-latest", "    steps:", "      - run: echo a"]);
  return [...on, "", "jobs:", ...lines, ""].join("\n");
}

const OPEN = workflow(["on:", "  pull_request:", "  workflow_dispatch:"], { ci: [], "ci-ok": ["    if: ${{ !cancelled() }}", "    needs: [ci]"] });
const HELD = workflow(["on:", "  pull_request:", TYPES, "  workflow_dispatch:"], {
  ci: [GUARD],
  "ci-ok": ["    if: ${{ !cancelled() && !github.event.pull_request.draft }}", "    needs: [ci]"],
});

/** This function makes a git repository with the workflow and the options of the rule, and gives its root. */
function repository(text: string, options: Readonly<Record<string, unknown>> = { visibility: "private", reason: "the test has no event file" }): string {
  return repos.shared(JSON.stringify([text, options]), () => {
    const root = repos.folder();
    repos.write(root, { "package.json": { name: "one", conventions: { rules: { [ID]: options } } }, [FILE]: text });
    repos.stageAll(root);
    return root;
  });
}

function check(root: string, env: Record<string, string> = {}, today = TODAY): RuleResult {
  const result = runChecks({ root, only: [ID], today, env }).rules[0];
  if (result === undefined) throw new Error("no result");
  return result;
}

/** The jobs of the breaks of a workflow, and the value of `noReady`. */
function found(text: string): { jobs: string[]; noReady: boolean } | undefined {
  const result = draftFindings("ci.yml", text);
  return result === undefined ? undefined : { jobs: result.jobs.map((job) => job.id), noReady: result.noReady };
}

describe("the visibility of the repository", () => {
  /** This function gives the environment of a run whose event file has the repository. */
  function eventOf(root: string, repositoryField: unknown): Record<string, string> {
    repos.write(root, { "event.json": { repository: repositoryField } });
    return { GITHUB_EVENT_PATH: join(root, "event.json") };
  }

  it("reads the event file: a private repository breaks the rule, and a public one skips it", () => {
    const root = repository(OPEN, {});
    expect(check(root, eventOf(root, { private: true })).status).toBe("break");
    expect(check(root, eventOf(root, { private: false })).status).toBe("skipped");
  });

  it("gives no read with no event file or no field, and the option tells the visibility", () => {
    const root = repository(OPEN, {});
    expect(check(root)).toMatchObject({ status: "skipped", note: expect.stringContaining("no read") });
    expect(check(root, eventOf(root, {})).status).toBe("skipped");
    expect(check(repository(OPEN)).status).toBe("break");
    expect(check(repository(OPEN, { visibility: "public", reason: "a test" })).status).toBe("skipped");
    expect(check(repository(HELD, { visibility: "closed", reason: "a test" })).breaks[0]?.message).toContain("auto, private and public");
  });

  it("is a warning before its day", () => {
    const result = check(repository(OPEN), {}, "2027-01-14");
    expect(result.status).toBe("warn");
    expect(result.breaks).toHaveLength(1);
  });
});

describe("the jobs that a draft starts", () => {
  it("names the first job and a summary job, and not a job after a skipped job", () => {
    expect(found(OPEN)).toEqual({ jobs: ["ci", "ci-ok"], noReady: true });
    expect(found(HELD)).toEqual({ jobs: [], noReady: false });
    const chain = workflow(["on:", "  pull_request:", TYPES], { late: ["    needs: first", "    if: needs.first.outputs.match == 'true'"], first: [] });
    expect(found(chain)).toEqual({ jobs: ["first"], noReady: false });
  });

  it("does not read a condition that starts a draft as one that skips it", () => {
    const only = (condition: string): string => workflow(["on:", "  pull_request:", TYPES], { a: [`    if: ${condition}`] });
    expect(found(only("github.event.pull_request.draft"))?.jobs).toEqual(["a"]);
    expect(found(only("github.event.pull_request.draft == true"))?.jobs).toEqual(["a"]);
    expect(found(only("github.event.pull_request.draft == false"))?.jobs).toEqual([]);
    expect(found(only("github.event_name != 'pull_request' || !github.event.pull_request.draft"))?.jobs).toEqual([]);
    expect(found(only("github.event_name == 'push'"))?.jobs).toEqual([]);
    expect(found(only("github.event_name == 'push' || github.actor == 'a'"))?.jobs).toEqual(["a"]);
    expect(found(only("github.event_name == 'pull_request'"))?.jobs).toEqual(["a"]);
    expect(found(only("github.actor == 'a' && (github.event_name == 'push' || inputs.gate == 'a')"))?.jobs).toEqual(["a"]);
    expect(found(only("github.event_name == 'push' && (github.actor == 'a' || github.actor == 'b')"))?.jobs).toEqual([]);
  });

  it("reads the result and the outputs of a skipped need", () => {
    const after = (condition: string): string => workflow(["on:", "  pull_request:", TYPES], { first: [GUARD], last: ["    needs: [first]", `    if: ${condition}`] });
    expect(found(after("${{ always() && (needs.first.result != 'skipped' || needs['first'].result == 'failure') }}"))?.jobs).toEqual([]);
    expect(found(after("${{ !cancelled() && needs.first.outputs.match == 'true' }}"))?.jobs).toEqual([]);
    expect(found(after("${{ always() && needs.first.result == 'skipped' }}"))?.jobs).toEqual(["last"]);
  });

  it("leaves a workflow that no push to a pull request starts", () => {
    expect(found(workflow(["on: push"], { a: [] }))).toBeUndefined();
    expect(found(workflow(["on:", "  pull_request:", "    types: [labeled]"], { a: [] }))).toBeUndefined();
    expect(found(workflow(["on: [push, pull_request]"], { a: [] }))).toEqual({ jobs: ["a"], noReady: true });
  });
});

describe("conventions fix", () => {
  it("writes the types and the conditions, and a second fix changes nothing", () => {
    const root = repository(OPEN);
    expect(runFix({ root, only: [ID] }).changed).toEqual([FILE]);
    expect(readFileSync(join(root, FILE), "utf8")).toBe(HELD);
    expect(check(root).status).toBe("pass");
    expect(runFix({ root, only: [ID] }).changed).toEqual([]);
  });

  it("keeps the filters, the other types and the comments", () => {
    const before = workflow(["on:", "  pull_request:", "    # the base", "    branches: [main]", "    types:", "      - opened", "      - labeled"], {
      a: ["    # the note of the job", "    if: github.actor == 'a' || github.actor == 'b' # two people"],
    });
    const after = workflow(["on:", "  pull_request:", "    # the base", "    branches: [main]", "    types: [opened, labeled, ready_for_review]"], {
      a: ["    # the note of the job", "    if: ${{ (github.actor == 'a' || github.actor == 'b') && !github.event.pull_request.draft }} # two people"],
    });
    const result = draftFindings("ci.yml", before);
    if (result === undefined) throw new Error("no result");
    expect(skipDrafts(before, result)).toBe(after);
  });

  it("leaves a flow form of the triggers and a condition on more lines to a person", () => {
    const forms = [workflow(["on: [push, pull_request]"], { a: [] }), workflow(["on:", "  pull_request:", TYPES], { a: ["    if: >-", "      github.actor == 'a'", "      && github.ref != 'b'"] })];
    for (const text of forms) {
      const root = repository(text);
      expect(check(root).breaks.map((each) => each.edits)).toEqual([undefined]);
      expect(check(root).breaks[0]?.fix).toContain("A person must write it");
      expect(runFix({ root, only: [ID] }).changed).toEqual([]);
    }
  });
});

/** An event of a run: its name, and the draft state of its pull request. */
interface Event {
  readonly name: string;
  readonly draft?: boolean;
}

/** This function gives the jobs that GitHub starts for an event, when each started job passes. */
function started(text: string, event: Event): string[] {
  const jobs = parseWorkflow("ci.yml", text).jobs;
  const passed = new Set<string>();
  // The generator gives a job only needs that come before it
  for (const job of jobs) {
    const inner = /^\$\{\{(.*)\}\}$/.exec(job.if)?.[1] ?? job.if;
    const status = /\b(?:always|cancelled|failure)\s*\(/.test(inner);
    const github = { event_name: event.name, actor: "a", event: { pull_request: { draft: event.draft } } };
    const value: unknown = inner === "" ? true : new Function("github", "always", "cancelled", `return (${inner});`)(github, () => true, () => false);
    if (Boolean(value) && (status || job.needs.every((need) => passed.has(need)))) passed.add(job.id);
  }
  return [...passed];
}

const CONDITIONS = [
  "",
  "always()",
  "${{ !cancelled() }}",
  "github.actor == 'a'",
  "github.event_name == 'pull_request' || github.actor == 'b'",
  "github.event_name == 'push'",
  "github.event_name != 'pull_request'",
  "${{ !github.event.pull_request.draft }}",
  "${{ always() && github.actor == 'a' }}",
  "${{ github.actor == 'a' && github.event_name != 'pull_request' }}",
];

it("the fix stops each job of a draft, and changes no job of another event", () => {
  for (let seed = 0; seed < 300; seed++) {
    const r = random(`draft-${String(seed)}`);
    const jobs: Record<string, readonly string[]> = {};
    for (let index = 0, count = 1 + r.below(6); index < count; index++) {
      const needs = Array.from({ length: index }, (_, at) => `j${String(at)}`).filter(() => r.chance(0.3));
      const condition = r.pick(CONDITIONS);
      jobs[`j${String(index)}`] = [...(needs.length === 0 ? [] : [`    needs: [${needs.join(", ")}]`]), ...(condition === "" ? [] : [`    if: ${condition}`])];
    }
    const text = workflow(["on:", "  push:", "  pull_request:", ...(r.chance(0.5) ? [TYPES] : [])], jobs);
    const result = draftFindings("ci.yml", text);
    if (result === undefined) throw new Error("no result");
    const fixed = skipDrafts(text, result);
    if (fixed === undefined) throw new Error(`no fix:\n${text}`);
    expect(started(fixed, { name: "pull_request", draft: true }), fixed).toEqual([]);
    for (const event of [{ name: "push" }, { name: "pull_request", draft: false }]) expect(started(fixed, event), fixed).toEqual(started(text, event));
    expect(found(fixed)).toEqual({ jobs: [], noReady: false });
  }
});
