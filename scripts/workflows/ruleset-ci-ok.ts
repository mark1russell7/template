// The ruleset of main of each repository: a pull request must pass each summary check of the gate, the
// checks with a name "<Name> OK" such as "CI OK", "Security OK" and "Xplat OK" (CI.md, "The check of the
// ruleset"). The owner starts it, because a ruleset is a setting of the repository.
//
//   node scripts/workflows/ruleset-ci-ok.ts [<owner/repo> ...] [--only-summary] [--apply]
//   node scripts/workflows/ruleset-ci-ok.ts [<owner/repo> ...] --check
//   node scripts/workflows/ruleset-ci-ok.ts [<owner/repo> ...] --guard [--save <file>] [--apply]
//
// Without --apply, the script only prints what it would do. For each repository:
//   1. It reads the check runs of the head commits of the last 5 pull requests that merged into the default
//      branch. It uses the newest one where "CI OK" passed, and keeps each summary check that passed there.
//      A pull request with a summary check that has not ended yet is not used: a pull request can merge before
//      its checks end, and a check that has not ended is not proof.
//      (A pull request whose checks ran before "CI OK" came to main can merge later without it.) A ruleset applies to pull requests, so
//      this is the proof that each check starts on a pull request. A check that starts only on a push
//      to main never runs on a pull request, and a rule for it blocks each pull request. A repository
//      where "CI OK" did not pass there is skipped.
//   2. It reads the rules of the branch, from each ruleset of any name. A check that a ruleset names
//      already is not added again. The other checks that a ruleset names stay.
//      A summary check in OPTIONAL (a speed gate) is not added: the report names it with its reason.
//   3. With --apply, it adds one ruleset for the missing checks: the default branch, the integration
//      GitHub Actions, and no bypass. Its name is the first missing check. The other rulesets do not change.
//   4. With --only-summary, the summary checks become the only required checks of the gate. A required check
//      that ran in the same workflow run as the "CI OK" that passed in step 1 comes out of each ruleset: "CI OK"
//      needs each job of its workflow and fails on a skip or a failure of one (CI.md), so it covers the check.
//      A rule with no check left goes out of its ruleset. A ruleset with no rule left is disabled, not deleted: it
//      keeps its rules, so its owner can read it and turn it on again. A disabled ruleset does not change. A check of
//      another workflow stays. A repository can then join or split the jobs of its CI and keep its ruleset.
//
// --check changes nothing and exits 1 when a repository has a summary check that passed in step 1 and that no ruleset
// names: then that repository has no ruleset yet (a new repository), or it lost one. A repository with no "CI OK"
// that passed is a no read, never a pass: a new repository has no merged pull request yet. The workflow rulesets.yml
// runs the check each day, so each new repository gets its ruleset after its first merged pull request. --check does
// not read the checks that --only-summary removes. With GITHUB_STEP_SUMMARY, it also writes a table there.
//
// A repository with no active workflow ci.yml and no "CI OK" that passed has no gate, so it has no check to require: the
// profile repository, or a repository whose workflow ci.yml GitHub turned off. --check lists it on one line as "no CI", out
// of the table. It is not a no read: the check reads it, and it has no gate. A fork with no "CI OK" that passed is on its own
// line, out of the table: its pull requests go to its source, so its own branch gets no pull request to read, also when its
// workflows are on. It is not a no read either.
//
// --check also reads the settings of each repository that is not a fork, as anyone can read them (settingsFaults):
// a ruleset when the repository has the workflow ci.yml, the dependency graph (the SBOM request gives 404 when it is
// off), and a Pages source when the repository has the workflow pages.yml. A fault of a setting fails the check also
// for a new repository with no merged pull request, so the window between the first push and the first merge is held.
// scripts/stamp/settings.ts sets the settings. Another answer of the SBOM request is a no read, never a pass.
// It also gives a fault for each guard rule (see --guard) that the rules of the default branch lack, so a new repository
// with no deletion rule or no force-push rule fails the daily run until --guard --apply adds the ruleset "Main guard".
//
// --guard reads the rules of the default branch of each repository that is not a fork. The default branch must stop a
// deletion and a force push (the rules "deletion" and "non_fast_forward"). A rule of any ruleset counts. With --apply,
// the script adds the ruleset "Main guard" with each missing rule, the default branch and no bypass. The other rulesets do
// not change. The script reads each repository first and changes nothing until each read is done. One GraphQL query reads
// 20 repositories, so the read starts few processes. --save <file> writes each ruleset of each repository that gets the
// guard, before the change: its id, name, enforcement, target, conditions and rule types. After --apply, the file also
// gives the id of each new ruleset, so a person can delete it (DELETE repos/<owner/repo>/rulesets/<id>).
//
// With no repository, the script uses each public repository that is not archived, of each owner of the package
// conventions (packages/conventions/src/owners.ts).
import { execFileSync } from "node:child_process";
import { appendFileSync, realpathSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { OWNERS } from "../../packages/conventions/src/owners.ts";

export const CHECK = "CI OK";
// The name of a summary job: one word or more, the first with a capital letter, then " OK" ("Joint bench OK").
export const SUMMARY: RegExp = /^[A-Z][A-Za-z0-9]*( [A-Za-z0-9]+)* OK$/;
// The app id of GitHub Actions, so that only a check of Actions passes the rule.
export const ACTIONS_APP = 15368;
// The summary checks that a ruleset does not require, for each repository, with the reason. A speed gate can read red
// from the noise of a shared runner. Thus a required speed gate can block a pull request with no fault in its code.
// The check names each one in its report, so a person sees it. A pull request adds a line here, with its reason.
export const OPTIONAL: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  "mark1russell7/algebra": { "Bench integer OK": "a speed gate" },
  "mark1russell7/client": { "MongoDB speed OK": "a speed gate" },
  "mark1russell7/otel-ts": { "Measure CPU OK": "a speed gate", "Measure profiles OK": "a size reading, not a gate" },
  "mark1russell7/sqlite": { "Compare OK": "a timed comparison of stores" },
};
// The workflows of the template that need a setting of the repository: CI needs a ruleset, Pages needs a Pages source.
export const CI_WORKFLOW = ".github/workflows/ci.yml";
export const PAGES_WORKFLOW = ".github/workflows/pages.yml";

function gh(args: readonly string[], input?: string): string {
  return execFileSync("gh", args, { encoding: "utf8", input, stdio: ["pipe", "pipe", "pipe"] });
}

/** This function gives the HTTP status in the text of an error of gh ("gh: Not Found (HTTP 404)"), or undefined. */
export function httpStatusOf(text: string): number | undefined {
  const found = /\(HTTP (\d{3})\)/.exec(text);
  return found?.[1] === undefined ? undefined : Number(found[1]);
}

/** This function gives the HTTP status of a request with no output: 200, or the status of the error of gh. */
function statusOf(args: readonly string[]): number {
  try {
    gh([...args, "--silent"]);
    return 200;
  } catch (error) {
    const status = httpStatusOf(error instanceof Error && "stderr" in error ? String(error.stderr) : String(error));
    if (status === undefined) throw error;
    return status;
  }
}

/** This function gives the body of a ruleset of the default branch that needs each check in `checks`, with no bypass. */
export function rulesetBody(checks: readonly string[]): Record<string, unknown> {
  return {
    name: checks[0],
    target: "branch",
    enforcement: "active",
    conditions: { ref_name: { include: ["~DEFAULT_BRANCH"], exclude: [] } },
    rules: [{ type: "required_status_checks", parameters: { strict_required_status_checks_policy: false, required_status_checks: checks.map((context) => ({ context, integration_id: ACTIONS_APP })) } }],
  };
}

/** The name of the ruleset that --guard adds. */
export const GUARD = "Main guard";

/** The rules that stop a deletion and a force push of the default branch. */
export const GUARD_RULES: readonly string[] = ["deletion", "non_fast_forward"];

/** This function gives the guard rules that no rule of the branch has, from the types of the rules of the branch. */
export function guardMissing(types: readonly string[]): string[] {
  return GUARD_RULES.filter((type) => !types.includes(type));
}

/** This function gives the body of the ruleset "Main guard" of the default branch with the rules in `rules`, with no bypass. */
export function guardBody(rules: readonly string[]): Record<string, unknown> {
  return {
    name: GUARD,
    target: "branch",
    enforcement: "active",
    bypass_actors: [],
    conditions: { ref_name: { include: ["~DEFAULT_BRANCH"], exclude: [] } },
    rules: rules.map((type) => ({ type })),
  };
}

/** The count of repositories that one GraphQL query of --guard reads. */
export const GUARD_CHUNK = 20;

/** One ruleset of a repository, as --guard reads it and saves it before a change. */
export interface GuardRuleset {
  readonly id: number;
  readonly name: string;
  readonly enforcement: string;
  readonly target: string;
  readonly include: readonly string[];
  readonly exclude: readonly string[];
  readonly rules: readonly string[];
}

/** The read of one repository for --guard: a fork, its default branch, the rule types of that branch and its rulesets. */
export interface GuardRead {
  readonly repo: string;
  readonly fork: boolean;
  /** An empty repository has no default branch. */
  readonly branch: string | undefined;
  readonly types: readonly string[];
  readonly rulesets: readonly GuardRuleset[];
}

/** This function gives one GraphQL query that reads each repository in `repos`, with the alias r<index>. */
export function guardQuery(repos: readonly string[]): string {
  const parts = repos.map((repo, index) => {
    const [owner, name] = repo.split("/");
    if (owner === undefined || name === undefined || owner === "" || name === "") throw new Error(`${repo} is not owner/name`);
    return (
      `r${String(index)}: repository(owner: ${JSON.stringify(owner)}, name: ${JSON.stringify(name)}) { isFork ` +
      "defaultBranchRef { name rules(first: 50) { totalCount nodes { type } } } " +
      "rulesets(first: 30, includeParents: false) { totalCount nodes { databaseId name enforcement target " +
      "conditions { refName { include exclude } } rules(first: 20) { totalCount nodes { type } } } } }"
    );
  });
  return `query { ${parts.join(" ")} }`;
}

interface Connection<T> {
  readonly totalCount: number;
  readonly nodes: readonly T[];
}

/** This function gives the nodes of a connection, and throws when the connection has more nodes than the read. */
function allNodes<T>(connection: Connection<T>, what: string): readonly T[] {
  if (connection.nodes.length < connection.totalCount) throw new Error(`${what} has ${String(connection.totalCount)} items, more than one read gives`);
  return connection.nodes;
}

interface RepositoryData {
  readonly isFork: boolean;
  readonly defaultBranchRef: { readonly name: string; readonly rules: Connection<{ readonly type: string }> } | null;
  readonly rulesets: Connection<{
    readonly databaseId: number;
    readonly name: string;
    readonly enforcement: string;
    readonly target: string;
    readonly conditions: { readonly refName: { readonly include: readonly string[]; readonly exclude: readonly string[] } | null } | null;
    readonly rules: Connection<{ readonly type: string }>;
  }>;
}

/** This function gives the read of each repository from the data of guardQuery. A repository with no data is an error. */
export function guardReads(repos: readonly string[], data: Readonly<Record<string, unknown>>): GuardRead[] {
  return repos.map((repo, index) => {
    const found = data[`r${String(index)}`] as RepositoryData | null | undefined;
    if (found === null || found === undefined) throw new Error(`GraphQL gave no data for ${repo}`);
    const branch = found.defaultBranchRef ?? undefined;
    const types = branch === undefined ? [] : allNodes(branch.rules, `the default branch of ${repo}`).map((rule) => rule.type.toLowerCase());
    const rulesets = allNodes(found.rulesets, `the rulesets of ${repo}`).map((set) => ({
      id: set.databaseId,
      name: set.name,
      enforcement: set.enforcement.toLowerCase(),
      target: set.target.toLowerCase(),
      include: set.conditions?.refName?.include ?? [],
      exclude: set.conditions?.refName?.exclude ?? [],
      rules: allNodes(set.rules, `the ruleset ${set.name} of ${repo}`).map((rule) => rule.type.toLowerCase()),
    }));
    return { repo, fork: found.isFork, branch: branch?.name, types, rulesets };
  });
}

/** The settings of a repository that a person sets on GitHub, not in its files, as anyone can read them. */
export interface SettingsRead {
  /** A fork keeps the settings of its source, so the check reads none of them. */
  readonly fork: boolean;
  /** The required checks of the default branch, from each ruleset of any name. */
  readonly required: readonly string[];
  /** The paths of the active workflows. */
  readonly workflows: readonly string[];
  readonly hasPages: boolean;
  /** The HTTP status of the request for the SBOM of the dependency graph. */
  readonly sbom: number;
  /** The types of the rules of the default branch, from each ruleset of any name (`deletion`, `non_fast_forward`). */
  readonly ruleTypes: readonly string[];
}

/** The fault of --check for each guard rule that the default branch lacks. `--guard --apply` clears it. */
export const GUARD_FAULTS: Readonly<Record<string, string>> = {
  deletion: "no rule that stops a deletion of the default branch",
  non_fast_forward: "no rule that stops a force push to the default branch",
};

/** This function tells if a fault of --check is a missing guard rule. */
export function isGuardFault(fault: string): boolean {
  return Object.values(GUARD_FAULTS).includes(fault);
}

/**
 * This function gives the faults of the settings of a repository. A new repository has them until a person sets the
 * settings (`scripts/stamp/settings.ts`). A ruleset needs proof that its checks start on a pull request, so this function
 * asks for a ruleset only when the repository has the workflow `ci.yml` of the template. A repository whose default branch
 * lacks the rule `deletion` or the rule `non_fast_forward` has a fault for each, with no condition on its workflows.
 */
export function settingsFaults(read: SettingsRead): { faults: string[]; unread: string[] } {
  const faults: string[] = [];
  const unread: string[] = [];
  if (read.fork) return { faults, unread };
  if (read.required.length === 0 && read.workflows.includes(CI_WORKFLOW)) faults.push("no ruleset on the default branch");
  // The default branch must stop a deletion and a force push: a new repository has no such rule until --guard adds it.
  for (const type of guardMissing(read.ruleTypes)) faults.push(GUARD_FAULTS[type] ?? `no ${type} rule on the default branch`);
  if (read.sbom === 404) faults.push("the dependency graph is off");
  else if (read.sbom !== 200) unread.push(`the dependency graph gave HTTP ${String(read.sbom)}`);
  if (!read.hasPages && read.workflows.includes(PAGES_WORKFLOW)) faults.push("no Pages source");
  return { faults, unread };
}

function json<T>(args: readonly string[]): T {
  return JSON.parse(gh(args)) as T;
}

interface Repo {
  readonly nameWithOwner: string;
  readonly defaultBranchRef: { readonly name: string } | null;
}

interface CheckRun {
  readonly name: string;
  readonly conclusion: string | null;
  readonly check_suite?: { readonly id: number };
}

interface BranchRule {
  readonly type: string;
  readonly parameters?: { readonly required_status_checks?: readonly { readonly context: string }[]; readonly [key: string]: unknown };
}

/** The summary checks that passed, and the other checks of the workflow run of the "CI OK" that passed. */
interface Proof {
  readonly passed: Set<string>;
  readonly covered: Set<string>;
}

interface Ruleset {
  readonly id: number;
  readonly name: string;
  readonly target: string;
  readonly enforcement: string;
  readonly conditions?: unknown;
  readonly bypass_actors?: unknown;
  readonly rules?: readonly BranchRule[];
}

function repositories(named: readonly string[]): string[] {
  if (named.length > 0) return [...named];
  return OWNERS.flatMap((owner) =>
    json<Repo[]>(["repo", "list", owner.login, "--visibility", "public", "--no-archived", "--limit", "500", "--json", "nameWithOwner,defaultBranchRef"])
      .filter((r) => r.defaultBranchRef !== null)
      .map((r) => r.nameWithOwner),
  );
}

// The summary checks that passed on the head of the newest of the last 5 merged pull requests where "CI OK" passed,
// and the other checks of the workflow run (the check suite) of that "CI OK".
function passedSummaries(repo: string, branch: string): Proof {
  const passed = new Set<string>();
  const pulls = json<{ merged_at: string | null; head: { sha: string } }[]>(["api", `repos/${repo}/pulls?state=closed&base=${encodeURIComponent(branch)}&sort=updated&direction=desc&per_page=30`]);
  const merged = pulls.filter((p) => p.merged_at !== null).sort((a, b) => (b.merged_at as string).localeCompare(a.merged_at as string)).slice(0, 5);
  for (const pull of merged) {
    const runs = json<{ check_runs: CheckRun[] }>(["api", `repos/${repo}/commits/${pull.head.sha}/check-runs?per_page=100`]);
    if (runs.check_runs.some((r) => SUMMARY.test(r.name) && r.conclusion === null)) continue;
    for (const r of runs.check_runs) if (SUMMARY.test(r.name) && r.conclusion === "success") passed.add(r.name);
    const ok = runs.check_runs.find((r) => r.name === CHECK && r.conclusion === "success");
    if (ok) {
      const suite = ok.check_suite?.id;
      const covered = new Set(runs.check_runs.filter((r) => suite !== undefined && r.check_suite?.id === suite && !SUMMARY.test(r.name)).map((r) => r.name));
      return { passed, covered };
    }
    passed.clear();
  }
  return { passed, covered: new Set() };
}

// Step 4: each ruleset loses the required checks that "CI OK" covers. It gives the count of the changed rulesets.
function dropCovered(repo: string, covered: ReadonlySet<string>, apply: boolean): number {
  let changed = 0;
  for (const listed of json<{ id: number }[]>(["api", `repos/${repo}/rulesets?includes_parents=false`])) {
    const set = json<Ruleset>(["api", `repos/${repo}/rulesets/${listed.id}`]);
    // A disabled ruleset requires no check, so it has nothing to drop.
    if (set.enforcement === "disabled") continue;
    const dropped: string[] = [];
    const rules: BranchRule[] = [];
    for (const rule of set.rules ?? []) {
      const list = rule.parameters?.required_status_checks;
      if (rule.type !== "required_status_checks" || list === undefined) {
        rules.push(rule);
        continue;
      }
      const keep = list.filter((c) => !covered.has(c.context));
      dropped.push(...list.filter((c) => covered.has(c.context)).map((c) => c.context));
      if (keep.length > 0) rules.push({ ...rule, parameters: { ...rule.parameters, required_status_checks: keep } });
    }
    if (dropped.length === 0) continue;
    const what = `${dropped.map((c) => `"${c}"`).join(", ")} from the ruleset "${set.name}"`;
    const end = rules.length === 0 ? ", and disable the ruleset (it keeps its rules), because no rule is left" : "";
    if (!apply) {
      console.log(`would  ${repo}: remove ${what}${end}. "${CHECK}" covers them.`);
    } else if (rules.length === 0) {
      gh(["api", "-X", "PUT", `repos/${repo}/rulesets/${set.id}`, "--input", "-"], JSON.stringify({ enforcement: "disabled" }));
      console.log(`removed ${repo}: ${what}${end}.`);
    } else {
      const body = { name: set.name, target: set.target, enforcement: set.enforcement, conditions: set.conditions, bypass_actors: set.bypass_actors ?? [], rules };
      gh(["api", "-X", "PUT", `repos/${repo}/rulesets/${set.id}`, "--input", "-"], JSON.stringify(body));
      console.log(`removed ${repo}: ${what}.`);
    }
    changed++;
  }
  return changed;
}

/**
 * This function gives the summary checks that the ruleset must name ("CI OK" first), and the ones that no rule of the
 * branch names. A check in `optional` is not wanted: it goes to `optional` with its reason, also when a rule names it.
 */
export function missingChecks(
  passed: ReadonlySet<string>,
  required: readonly string[],
  optional: Readonly<Record<string, string>> = {},
): { wanted: string[]; missing: string[]; optional: string[] } {
  const sorted = [...passed].sort((a, b) => (a === CHECK ? -1 : b === CHECK ? 1 : a.localeCompare(b)));
  const isOptional = (c: string): boolean => c !== CHECK && Object.hasOwn(optional, c);
  const wanted = sorted.filter((c) => !isOptional(c));
  return {
    wanted,
    missing: wanted.filter((c) => !required.includes(c)),
    optional: sorted.filter(isOptional).map((c) => `${c} (${optional[c]})`),
  };
}

/** The result of the check of one repository. */
export type CheckState =
  | { readonly repo: string; readonly state: "have"; readonly checks: readonly string[]; readonly optional?: readonly string[] }
  | { readonly repo: string; readonly state: "missing"; readonly missing: readonly string[]; readonly faults?: readonly string[]; readonly optional?: readonly string[] }
  | { readonly repo: string; readonly state: "no read"; readonly reason: string }
  | { readonly repo: string; readonly state: "no CI" }
  | { readonly repo: string; readonly state: "fork" };

/** The text of the column Checks for a state. */
function detailOf(s: CheckState): string {
  const optional = s.state === "have" || s.state === "missing" ? (s.optional ?? []) : [];
  const not = optional.length > 0 ? [`not required: ${optional.join(", ")}`] : [];
  if (s.state === "have") return [s.checks.join(", "), ...not].join("; ");
  if (s.state === "no read") return s.reason;
  if (s.state === "no CI") return "no active workflow ci.yml";
  if (s.state === "fork") return "a fork, with no pull request into its own default branch";
  return [...(s.missing.length > 0 ? [`no ruleset names ${s.missing.join(", ")}`] : []), ...(s.faults ?? []), ...not].join("; ");
}

/** The report of --check: a Markdown table, and the exit code (1 when a repository misses a check). */
export function checkReport(states: readonly CheckState[]): { text: string; code: number } {
  const order = { missing: 0, "no read": 1, have: 2, "no CI": 3, fork: 4 } as const;
  const sorted = [...states].sort((a, b) => order[a.state] - order[b.state] || a.repo.localeCompare(b.repo));
  const count = (state: CheckState["state"]): number => states.filter((s) => s.state === state).length;
  const lines = [
    "## The ruleset and the settings of each public repository",
    "",
    `${count("missing")} miss a check or a setting, ${count("no read")} no read, ${count("have")} have each check.${count("no CI") > 0 ? ` ${count("no CI")} have no CI.` : ""}${count("fork") === 1 ? " 1 is a fork." : count("fork") > 1 ? ` ${count("fork")} are forks.` : ""}`,
    "",
    "| Repository | State | Checks |",
    "| --- | --- | --- |",
  ];
  for (const s of sorted) if (s.state !== "no CI" && s.state !== "fork") lines.push(`| ${s.repo} | ${s.state} | ${detailOf(s)} |`);
  const noCi = sorted.filter((s) => s.state === "no CI").map((s) => s.repo);
  if (noCi.length > 0) lines.push("", `No CI (no active workflow ci.yml, so no check to require): ${noCi.join(", ")}.`);
  const forks = sorted.filter((s) => s.state === "fork").map((s) => s.repo);
  if (forks.length > 0) lines.push("", `Forks (their pull requests go to the source, so the check has no pull request to read and no ruleset to require): ${forks.join(", ")}.`);
  const missing = sorted.filter((s) => s.state === "missing");
  const checks = missing.filter((s) => s.missing.length > 0);
  const settings = missing.filter((s) => (s.faults ?? []).some((fault) => !isGuardFault(fault)));
  const guards = missing.filter((s) => (s.faults ?? []).some(isGuardFault));
  if (checks.length > 0) {
    lines.push("", "Add the rulesets: `node scripts/workflows/ruleset-ci-ok.ts " + checks.map((s) => s.repo).join(" ") + " --only-summary --apply`");
  }
  for (const s of settings) {
    lines.push("", `Set the settings of ${s.repo}, with its clone next to the clone of the template: \`node scripts/stamp/settings.ts ${s.repo} --apply\``);
  }
  if (guards.length > 0) {
    lines.push("", "Add the guard: `node scripts/workflows/ruleset-ci-ok.ts " + guards.map((s) => s.repo).join(" ") + " --guard --apply`");
  }
  return { text: `${lines.join("\n")}\n`, code: missing.length > 0 ? 1 : 0 };
}

function check(repos: readonly string[]): number {
  const states: CheckState[] = [];
  for (const repo of repos) {
    try {
      const info = json<{ default_branch: string; fork: boolean; has_pages: boolean }>(["api", `repos/${repo}`]);
      const branch = info.default_branch;
      const rules = json<BranchRule[]>(["api", `repos/${repo}/rules/branches/${encodeURIComponent(branch)}`]);
      const ruleTypes = rules.map((r) => r.type.toLowerCase());
      const required = rules.filter((r) => r.type === "required_status_checks").flatMap((r) => r.parameters?.required_status_checks ?? []).map((c) => c.context);
      // The active workflows: a repository with no active ci.yml has no gate. A fork reads no setting.
      const workflows = json<{ workflows: { path: string; state: string }[] }>(["api", `repos/${repo}/actions/workflows?per_page=100`])
        .workflows.filter((w) => w.state === "active")
        .map((w) => w.path);
      const sbom = info.fork ? 200 : statusOf(["api", `repos/${repo}/dependency-graph/sbom`]);
      const { faults, unread } = settingsFaults({ fork: info.fork, required, workflows, hasPages: info.has_pages, sbom, ruleTypes });
      const { passed } = passedSummaries(repo, branch);
      if (!passed.has(CHECK)) {
        // A fork gets its pull requests in its source, so the last pull requests into its own branch are not a read to wait for
        if (info.fork) states.push({ repo, state: "fork" });
        else if (faults.length > 0) states.push({ repo, state: "missing", missing: [], faults });
        else if (!workflows.includes(CI_WORKFLOW) && unread.length === 0) states.push({ repo, state: "no CI" });
        else states.push({ repo, state: "no read", reason: [`no "${CHECK}" that passed on the last 5 pull requests into ${branch}`, ...unread].join("; ") });
        continue;
      }
      const { wanted, missing, optional } = missingChecks(passed, required, OPTIONAL[repo]);
      if (missing.length > 0 || faults.length > 0) states.push({ repo, state: "missing", missing, faults, optional });
      else if (unread.length > 0) states.push({ repo, state: "no read", reason: unread.join("; ") });
      else states.push({ repo, state: "have", checks: wanted, optional });
    } catch (error) {
      // The details go to the log only: the table has fixed text.
      process.stderr.write(`${repo}: ${error instanceof Error ? error.message : String(error)}\n`);
      states.push({ repo, state: "no read", reason: "the GitHub API gave an error (see the log)" });
    }
  }
  const { text, code } = checkReport(states);
  process.stdout.write(text);
  const summary = process.env["GITHUB_STEP_SUMMARY"];
  if (summary !== undefined && summary !== "") appendFileSync(summary, text);
  return code;
}

/** One repository that --guard changes: its default branch, the missing guard rules, and its rulesets before the change. */
interface GuardPlan {
  readonly repo: string;
  readonly branch: string;
  readonly missing: readonly string[];
  readonly before: readonly GuardRuleset[];
}

// --guard: first a read of each repository, then the save file, then the changes. A failed read stops the run before a change.
function guard(repos: readonly string[], apply: boolean, save: string | undefined): number {
  const reads: GuardRead[] = [];
  for (let start = 0; start < repos.length; start += GUARD_CHUNK) {
    const chunk = repos.slice(start, start + GUARD_CHUNK);
    const answer = JSON.parse(gh(["api", "graphql", "-f", `query=${guardQuery(chunk)}`])) as { data?: Record<string, unknown> };
    reads.push(...guardReads(chunk, answer.data ?? {}));
  }
  const plans: GuardPlan[] = [];
  for (const { repo, fork, branch, types, rulesets } of reads) {
    if (fork) {
      console.log(`skip   ${repo}: a fork keeps the settings of its source.`);
      continue;
    }
    if (branch === undefined) {
      console.log(`skip   ${repo}: an empty repository has no default branch.`);
      continue;
    }
    const missing = guardMissing(types);
    if (missing.length === 0) {
      console.log(`have   ${repo}: ${branch} stops a deletion and a force push.`);
      continue;
    }
    plans.push({ repo, branch, missing, before: rulesets });
    console.log(`${apply ? "plan  " : "would "} ${repo}: add the ruleset "${GUARD}" with ${missing.join(" and ")} on ${branch}.`);
  }
  const record = (added: Record<string, number>): void => {
    if (save === undefined) return;
    writeFileSync(save, `${JSON.stringify({ at: new Date().toISOString(), apply, plans, added }, null, 2)}\n`);
  };
  record({});
  if (!apply) {
    console.log(`${plans.length} repositories need the guard. Nothing changed. Start again with --apply to add it.`);
    return 0;
  }
  const added: Record<string, number> = {};
  for (const plan of plans) {
    const made = JSON.parse(gh(["api", "-X", "POST", `repos/${plan.repo}/rulesets`, "--input", "-"], JSON.stringify(guardBody(plan.missing)))) as { id: number };
    added[plan.repo] = made.id;
    record(added);
    console.log(`added  ${plan.repo}: the ruleset "${GUARD}" (id ${String(made.id)}).`);
  }
  console.log(`${Object.keys(added).length} guard rulesets added.`);
  return 0;
}

function main(argv: readonly string[]): number {
  const named = argv.filter((a, i) => !a.startsWith("--") && argv[i - 1] !== "--save");
  if (argv.includes("--guard")) {
    if (argv.includes("--check") || argv.includes("--only-summary")) {
      process.stderr.write("--guard goes alone, or with --save and --apply.\n");
      return 2;
    }
    const at = argv.indexOf("--save");
    const save = at === -1 ? undefined : argv[at + 1];
    if (at !== -1 && (save === undefined || save.startsWith("--"))) {
      process.stderr.write("--save needs a file.\n");
      return 2;
    }
    return guard(repositories(named), argv.includes("--apply"), save);
  }
  if (argv.includes("--check")) {
    if (argv.includes("--apply")) {
      process.stderr.write("--check changes nothing, so it does not go with --apply.\n");
      return 2;
    }
    return check(repositories(named));
  }
  const apply = argv.includes("--apply");
  const onlySummary = argv.includes("--only-summary");
  let added = 0;
  let changed = 0;
  for (const repo of repositories(named)) {
    const branch = json<{ default_branch: string }>(["api", `repos/${repo}`]).default_branch;
    const { passed, covered } = passedSummaries(repo, branch);
    if (!passed.has(CHECK)) {
      console.log(`skip   ${repo}: no "${CHECK}" that passed on the last 5 pull requests into ${branch}. Add the job ci-ok of the template first.`);
      continue;
    }
    // The rules that apply to the branch, from each ruleset of any name.
    const rules = json<BranchRule[]>(["api", `repos/${repo}/rules/branches/${encodeURIComponent(branch)}`]);
    const checks = rules.filter((r) => r.type === "required_status_checks").flatMap((r) => r.parameters?.required_status_checks ?? []).map((c) => c.context);
    const { wanted, missing } = missingChecks(passed, checks, OPTIONAL[repo]);
    if (missing.length === 0) {
      console.log(`have   ${repo}: a ruleset names ${wanted.map((c) => `"${c}"`).join(" and ")} on ${branch}.`);
      if (onlySummary) changed += dropCovered(repo, covered, apply);
      continue;
    }
    if (!apply) {
      console.log(`would  ${repo}: add a ruleset for ${missing.map((c) => `"${c}"`).join(" and ")} on ${branch}.`);
      if (onlySummary) changed += dropCovered(repo, covered, apply);
      continue;
    }
    gh(["api", "-X", "POST", `repos/${repo}/rulesets`, "--input", "-"], JSON.stringify(rulesetBody(missing)));
    console.log(`added  ${repo}: a ruleset for ${missing.map((c) => `"${c}"`).join(" and ")} on ${branch}.`);
    added++;
    // The new ruleset names only summary checks, so step 4 does not change it.
    if (onlySummary) changed += dropCovered(repo, covered, apply);
  }
  const counts = onlySummary ? `${added} rulesets added, ${changed} rulesets with fewer checks.` : `${added} rulesets added.`;
  console.log(apply ? counts : "Nothing changed. Start again with --apply to change the rulesets.");
  return 0;
}

if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  process.exitCode = main(process.argv.slice(2));
}
