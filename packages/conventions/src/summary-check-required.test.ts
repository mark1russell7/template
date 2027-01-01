// The rule summary-check-required on fixture repositories: the summary checks it reads, the rules it compares them with,
// the warning, the command, a check it cannot read (no read) and the read of the GitHub API on a local server.
import { spawn, type ChildProcess } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { gitFixtures } from "@mark1russell7/rigor-testkit/git-fixture";
import { countProcessStarts } from "@mark1russell7/rigor-testkit/process-starts";
import { afterAll, describe, expect, it } from "vitest";
import { runChecks, type RuleResult } from "./index.ts";
import type { Rule } from "./rule.ts";
import { missingChecks, OPTIONAL } from "./summary-checks.ts";
import { applyCommand, githubRules, requiredChecksOf, summaryCheckRequired, summaryChecksOf, type RulesRead, type RulesReader } from "./rules/summary-check-required.ts";

const counts = countProcessStarts();
const repos = gitFixtures("conventions-summary-check-required-");
afterAll(() => repos.remove());

const REPO = "example/lib";
const CI = ".github/workflows/ci.yml";
const BENCH = ".github/workflows/bench.yml";

/** A workflow with the pull request trigger and the jobs `jobs` (each one a name). */
const workflow = (names: readonly string[], on = "on:\n  pull_request:\n  push:\n    branches: [main]"): string =>
  [
    "name: Gate",
    on,
    "jobs:",
    ...names.flatMap((name, index) => [`  job${String(index)}:`, `    name: ${name}`, "    runs-on: ubuntu-latest", "    steps:", "      - run: echo ok"]),
    "",
  ].join("\n");

/** This function makes a git repository with the files, and gives its root. */
function repository(files: Record<string, string>): string {
  const root = repos.folder();
  repos.write(root, { "package.json": '{ "name": "one" }\n', ...files });
  repos.stageAll(root);
  return root;
}

/** A reader that gives the rules of a branch with the required checks `required`, and counts its calls. */
function reader(answer: RulesRead): { read: RulesReader; calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    read: (repo, branch) => {
      calls.push(`${repo}@${branch ?? "default"}`);
      return answer;
    },
  };
}

function check(root: string, rule: Rule, extra: { base?: string; env?: Record<string, string> } = {}): RuleResult {
  const result = runChecks({ root, only: ["summary-check-required"], rules: [rule], env: { GITHUB_REPOSITORY: REPO, ...extra.env }, ...(extra.base === undefined ? {} : { base: extra.base }) }).rules[0];
  if (result === undefined) throw new Error("no result");
  return result;
}

describe("summaryChecksOf", () => {
  it("gives the jobs with a name <Name> OK, with the line of the job", () => {
    expect(summaryChecksOf(workflow(["build", "CI OK", '"Joint bench OK"']))).toEqual([
      { name: "CI OK", line: 12 },
      { name: "Joint bench OK", line: 17 },
    ]);
  });

  it("gives none for a workflow that does not start on a pull request: a rule for its check would block each pull request", () => {
    expect(summaryChecksOf(workflow(["Release OK"], "on:\n  push:\n    branches: [main]"))).toEqual([]);
    expect(summaryChecksOf(workflow(["Release OK"], "on: workflow_dispatch"))).toEqual([]);
  });

  it("reads the check that an expression gives for a full run", () => {
    expect(summaryChecksOf(workflow(["${{ inputs.only != '' && 'Cells part' || 'Cells OK' }}"])).map((check) => check.name)).toEqual(["Cells OK"]);
    // Two checks in one expression, or a text next to the expression, is not one check
    expect(summaryChecksOf(workflow(["${{ inputs.only != '' && 'Part OK' || 'Cells OK' }}", "${{ inputs.only || 'Cells OK' }} two"]))).toEqual([]);
  });

  it("does not read a name with another expression, a name of another form, or a job with no name", () => {
    expect(summaryChecksOf(workflow(["${{ matrix.os }} OK", "ok", "lower OK", "Two  OK"]))).toEqual([]);
    expect(summaryChecksOf("on: pull_request\njobs:\n  ci-ok:\n    runs-on: x\n")).toEqual([]);
  });
});

describe("requiredChecksOf", () => {
  it("collects the contexts of each rule of the type required_status_checks, and no other rule", () => {
    const rules = [
      { type: "deletion" },
      { type: "required_status_checks", parameters: { required_status_checks: [{ context: "CI OK", integration_id: 15368 }, { context: "build" }] } },
      { type: "required_status_checks", parameters: { required_status_checks: [{ context: "Security OK" }, { nope: 1 }] } },
      { type: "required_status_checks" },
      null,
    ];
    expect(requiredChecksOf(rules)).toEqual(["CI OK", "build", "Security OK"]);
    expect(requiredChecksOf([])).toEqual([]);
  });

  it("gives undefined for an answer that is not a list: the rule has no read then, not a branch with no rule", () => {
    expect(requiredChecksOf({ message: "Not Found" })).toBeUndefined();
    expect(requiredChecksOf(undefined)).toBeUndefined();
  });
});

describe("the rule summary-check-required", () => {
  it("warns for a new summary check that no rule requires (the flip), and names the command", () => {
    const root = repository({ [CI]: workflow(["build", "CI OK", "Bench OK"]) });
    const { read } = reader({ branch: "main", required: ["CI OK"] });
    const result = check(root, summaryCheckRequired(read));
    expect(result.status).toBe("warn");
    expect(result.breaks).toHaveLength(1);
    expect(result.breaks[0]).toMatchObject({ file: CI, line: 17 });
    expect(result.breaks[0]?.message).toBe('The summary check "Bench OK" is in a workflow of the pull request, and no rule of main names it.');
    expect(result.breaks[0]?.fix).toContain(applyCommand(REPO));
    expect(applyCommand(REPO)).toBe("node scripts/workflows/ruleset-ci-ok.ts example/lib --only-summary --apply");
    expect(result.noRead).toBeUndefined();
  });

  it("passes when a rule requires each summary check, also with more required checks", () => {
    const root = repository({ [CI]: workflow(["build", "CI OK", "Bench OK"]) });
    const result = check(root, summaryCheckRequired(reader({ branch: "main", required: ["CI OK", "Bench OK", "build"] }).read));
    expect(result.status).toBe("pass");
    expect(result.breaks).toEqual([]);
  });

  it("warns for each summary check of a repository with no ruleset at all", () => {
    const root = repository({ [CI]: workflow(["CI OK"]) });
    const result = check(root, summaryCheckRequired(reader({ branch: "main", required: [] }).read));
    expect(result.status).toBe("warn");
    expect(result.breaks.map((item) => item.message)).toEqual(['The summary check "CI OK" is in a workflow of the pull request, and no rule of main names it.']);
  });

  it("does not warn for an optional check (a speed gate), and names it as not required when another check warns", () => {
    const optional = Object.keys(OPTIONAL["mark1russell7/algebra"] ?? {})[0];
    expect(optional).toBe("Bench integer OK");
    const only = repository({ [CI]: workflow(["CI OK", "Bench integer OK"]) });
    const env = { GITHUB_REPOSITORY: "mark1russell7/algebra" };
    expect(check(only, summaryCheckRequired(reader({ branch: "main", required: ["CI OK"] }).read), { env }).status).toBe("pass");
    const both = repository({ [CI]: workflow(["CI OK", "Bench integer OK", "Extra OK"]) });
    const result = check(both, summaryCheckRequired(reader({ branch: "main", required: ["CI OK"] }).read), { env });
    expect(result.status).toBe("warn");
    expect(result.breaks).toHaveLength(1);
    expect(result.breaks[0]?.message).toContain('The summary check "Extra OK"');
    expect(result.breaks[0]?.message).toContain("Not required, by OPTIONAL: Bench integer OK (a speed gate).");
  });

  it("warns for the check Compare OK of sqlite, because it fails only when the compare cannot end", () => {
    const root = repository({ [CI]: workflow(["CI OK", "Compare OK"]) });
    const result = check(root, summaryCheckRequired(reader({ branch: "main", required: ["CI OK"] }).read), { env: { GITHUB_REPOSITORY: "mark1russell7/sqlite" } });
    expect(result.status).toBe("warn");
    expect(result.breaks.map((item) => item.message).join(" ")).toContain('The summary check "Compare OK"');
  });

  it("gives a no read, not a pass, when the rules cannot be read", () => {
    const root = repository({ [CI]: workflow(["CI OK", "Bench OK"]) });
    const { read, calls } = reader({ error: "HTTP 403 for repos/example/lib" });
    const result = check(root, summaryCheckRequired(read));
    expect(result.breaks).toEqual([]);
    expect(result.noRead).toBe("the rule could not read the rules of the default branch of example/lib (HTTP 403 for repos/example/lib), so it did not look for a summary check with no ruleset.");
    // The check and noRead share one read
    expect(calls).toEqual(["example/lib@default"]);
  });

  it("makes no read, and gives no no-read, when no workflow has a summary check on pull requests", () => {
    const root = repository({ [CI]: workflow(["build"]), [BENCH]: workflow(["Release OK"], "on:\n  push:") });
    const { read, calls } = reader({ error: "never" });
    const result = check(root, summaryCheckRequired(read));
    expect(result.status).toBe("skipped");
    expect(result.noRead).toBeUndefined();
    expect(calls).toEqual([]);
  });

  it("does not know the repository outside GitHub Actions, so it reads nothing", () => {
    const root = repository({ [CI]: workflow(["CI OK"]) });
    const { read, calls } = reader({ branch: "main", required: [] });
    const result = runChecks({ root, only: ["summary-check-required"], rules: [summaryCheckRequired(read)], env: {} }).rules[0];
    expect(result?.breaks).toEqual([]);
    expect(calls).toEqual([]);
  });

  it("reads the repository and the branch of its options", () => {
    const root = repository({ [CI]: workflow(["CI OK"]) });
    writeFileSync(join(root, "package.json"), JSON.stringify({ name: "one", conventions: { rules: { "summary-check-required": { repository: "other/name", branch: "release", reason: "a test of the options" } } } }));
    const { read, calls } = reader({ branch: "release", required: ["CI OK"] });
    expect(runChecks({ root, only: ["summary-check-required"], rules: [summaryCheckRequired(read)], env: {} }).rules[0]?.status).toBe("pass");
    expect(calls).toEqual(["other/name@release"]);
  });

  it("warns only for the workflows that the pull request changes", () => {
    const root = repository({ [CI]: workflow(["CI OK"]), [BENCH]: workflow(["Old OK"]) });
    repos.commitAll(root);
    const base = repos.commitOf(root);
    writeFileSync(join(root, CI), workflow(["CI OK", "New OK"]));
    repos.git(root, "commit", "-q", "-am", "add a summary check");
    const result = check(root, summaryCheckRequired(reader({ branch: "main", required: ["CI OK"] }).read), { base });
    expect(result.breaks.map((item) => `${item.file}: ${/"([^"]+)"/.exec(item.message)?.[1] ?? ""}`)).toEqual([`${CI}: New OK`]);
    // Without a base, the rule reads each workflow
    const all = check(root, summaryCheckRequired(reader({ branch: "main", required: ["CI OK"] }).read));
    expect(all.breaks.map((item) => item.file)).toEqual([BENCH, CI]);
  });

  it("is a warning for each break, never a failure", () => {
    const root = repository({ [CI]: workflow(["Bench OK"]) });
    const result = runChecks({ root, only: ["summary-check-required"], rules: [summaryCheckRequired(reader({ branch: "main", required: [] }).read)], env: { GITHUB_REPOSITORY: REPO }, today: "2099-01-01" });
    expect(result.failed).toBe(false);
    expect(result.rules[0]?.status).toBe("warn");
  });

  it("warns for exactly the checks that missingChecks gives, for each subset of names and of required checks", () => {
    const pool = ["CI OK", "Security OK", "Bench OK", "Compare OK"];
    const subsets = (items: readonly string[]): string[][] => items.reduce<string[][]>((all, item) => all.flatMap((set) => [set, [...set, item]]), [[]]);
    // One workflow for each subset of names, because the rule compares each workflow on its own
    const workflows = subsets(pool).filter((set) => set.length > 0).map((names, index) => ({ names, file: `.github/workflows/gate-${String(index)}.yml` }));
    const root = repository(Object.fromEntries(workflows.map(({ names, file }) => [file, workflow(names)])));
    for (const required of subsets(pool)) {
      const { breaks } = check(root, summaryCheckRequired(reader({ branch: "main", required }).read));
      for (const { names, file } of workflows) {
        const expected = missingChecks(new Set(names), required, OPTIONAL[REPO] ?? {}).missing;
        const found = breaks.filter((item) => item.file === file).map((item) => /"([^"]+)"/.exec(item.message)?.[1]);
        expect(found.sort(), `${names.join(",")} / ${required.join(",")}`).toEqual([...expected].sort());
      }
    }
  });
});

describe("githubRules", () => {
  // The reader stops this thread until its answer comes, so the server must run in another process: a server of this process would not answer.
  const SERVER = `
const http = require("node:http");
const routes = JSON.parse(process.argv[1]);
const paths = [];
http.createServer((request, response) => {
  const path = (request.url || "").split("?")[0];
  paths.push(path);
  const route = path === "/paths" ? { status: 200, body: paths } : routes[path] || { status: 404, body: { message: "Not Found" } };
  response.writeHead(route.status, { "content-type": "application/json" });
  response.end(JSON.stringify(route.body));
}).listen(0, "127.0.0.1", function () { process.stdout.write(String(this.address().port) + "\\n"); });
`;
  const servers: ChildProcess[] = [];
  afterAll(() => {
    for (const server of servers) server.kill();
  });

  /** This function starts a local server for the API: `routes` maps a path to a status and a body. */
  async function serve(routes: Record<string, { status: number; body: unknown }>): Promise<string> {
    const server = spawn(process.execPath, ["-e", SERVER, JSON.stringify(routes)], { stdio: ["ignore", "pipe", "inherit"] });
    servers.push(server);
    const port = await new Promise<string>((resolve, reject) => {
      server.on("error", reject);
      server.stdout?.once("data", (chunk: Buffer) => resolve(String(chunk).trim()));
    });
    return `http://127.0.0.1:${port}`;
  }

  it("asks for the default branch, then for its rules, and gives the required checks", async () => {
    const url = await serve({
      "/repos/example/lib": { status: 200, body: { default_branch: "trunk" } },
      "/repos/example/lib/rules/branches/trunk": { status: 200, body: [{ type: "required_status_checks", parameters: { required_status_checks: [{ context: "CI OK" }] } }] },
    });
    const before = Object.fromEntries(counts);
    expect(githubRules("example/lib", undefined, { GITHUB_API_URL: url })).toEqual({ branch: "trunk", required: ["CI OK"] });
    expect(Object.fromEntries(counts), "the read starts no process").toEqual(before);
    const paths = (await (await fetch(`${url}/paths`)).json()) as string[];
    expect(paths.slice(0, 2)).toEqual(["/repos/example/lib", "/repos/example/lib/rules/branches/trunk"]);
  });

  it("gives an error, not an empty list, when the API refuses or gives another answer", async () => {
    const url = await serve({
      "/repos/example/lib/rules/branches/main": { status: 403, body: { message: "rate limit" } },
      "/repos/example/other/rules/branches/main": { status: 200, body: { message: "odd" } },
    });
    expect(githubRules("example/lib", "main", { GITHUB_API_URL: url })).toEqual({ error: expect.stringContaining("HTTP 403") });
    expect(githubRules("example/other", "main", { GITHUB_API_URL: url })).toEqual({ error: "the answer of the API has no list of rules" });
    expect(githubRules("example/none", "main", { GITHUB_API_URL: url })).toEqual({ error: expect.stringContaining("HTTP 404") });
  });

  // The read itself has a limit of 20 s, and it starts a worker. A loaded runner needed more than the 5 s of a test
  it("gives an error when the server is not there", () => {
    expect(githubRules("example/lib", "main", { GITHUB_API_URL: "http://127.0.0.1:1" })).toEqual({ error: expect.any(String), noRead: true });
  }, 30_000);
});
