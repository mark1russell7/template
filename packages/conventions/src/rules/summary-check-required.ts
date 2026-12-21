/**
 * The rule `summary-check-required`: a workflow with a pull request trigger and a summary job `<Name> OK` needs a rule.
 * The rule of the default branch must name the check. The rule reads the summary checks of the workflows of the change. It also reads
 * the rules of the default branch (a read of the GitHub API, with no change). It warns for each summary check that no rule
 * names. The owner sees the warning in the pull request, before the daily run of `rulesets.yml` fails on it. A check that
 * the rule cannot read is a "no read", and it is not a pass.
 */
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { rangeOf } from "../change.ts";
import { OPTIONAL, SUMMARY, missingChecks } from "../summary-checks.ts";
import { byCode } from "../workspace.ts";
import type { Break, Options, Rule, RuleContext } from "../rule.ts";
import { WORKFLOW, childKeys, indentOf, keyValue, workflowLines } from "../workflow.ts";
import { startsOnPullRequest } from "./summary-job.ts";

/** One summary check of a workflow: its name, as the ruleset writes it, and the line (from 1) of its job. */
export interface SummaryCheck {
  readonly name: string;
  readonly line: number;
}

/**
 * This function gives the summary checks of a workflow that starts on a pull request: each job with a `name` of the form
 * `<Name> OK`. A workflow with no pull request trigger gives none, because its check does not run on a pull request.
 * A rule for such a check blocks each pull request. A name with an expression (`${{ ... }}`) is not read.
 */
export function summaryChecksOf(text: string): SummaryCheck[] {
  if (!startsOnPullRequest(text)) return [];
  const lines = workflowLines(text);
  const jobs = lines.findIndex((line) => indentOf(line) === 0 && keyValue(line, "jobs") !== undefined);
  if (jobs < 0) return [];
  const found: SummaryCheck[] = [];
  for (const job of childKeys(lines, jobs)) {
    const name = childKeys(lines, job)
      .map((at) => keyValue(lines[at] ?? "", "name"))
      .find((value) => value !== undefined);
    if (name !== undefined && !name.includes("${{") && SUMMARY.test(name)) found.push({ name, line: job + 1 });
  }
  return found;
}

/** This function gives the checks that the rules of a branch name, from the answer of `GET /repos/{repo}/rules/branches/{branch}`. */
export function requiredChecksOf(rules: unknown): string[] | undefined {
  if (!Array.isArray(rules)) return undefined;
  const names: string[] = [];
  for (const rule of rules as readonly unknown[]) {
    if (typeof rule !== "object" || rule === null || (rule as { type?: unknown }).type !== "required_status_checks") continue;
    const list = ((rule as { parameters?: { required_status_checks?: unknown } }).parameters ?? {}).required_status_checks;
    if (!Array.isArray(list)) continue;
    for (const item of list as readonly unknown[]) {
      const context = typeof item === "object" && item !== null ? (item as { context?: unknown }).context : undefined;
      if (typeof context === "string") names.push(context);
    }
  }
  return names;
}

/** What the rule reads from GitHub: the branch and the checks that its rules name, or the reason why it cannot read them. */
export type RulesRead = { readonly branch: string; readonly required: readonly string[] } | { readonly error: string };

/** This function reads the rules of the default branch of a repository. `branch` names the branch, or the function asks for the default one. */
export type RulesReader = (repo: string, branch: string | undefined, env: Readonly<Record<string, string | undefined>>) => RulesRead;

// The child process of Node reads the API with fetch, one start for both requests. A token of the environment goes along:
// the rules of a public repository are public, but a request with no token has a low limit on a shared runner.
const READ_SCRIPT = `
const [repo, named] = process.argv.slice(1);
const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
const headers = { accept: "application/vnd.github+json", "user-agent": "conventions-check", "x-github-api-version": "2022-11-28", ...(token ? { authorization: "Bearer " + token } : {}) };
const get = async (path) => {
  const response = await fetch((process.env.GITHUB_API_URL || "https://api.github.com") + "/" + path, { headers, signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error("HTTP " + response.status + " for " + path);
  return response.json();
};
(async () => {
  const branch = named || (await get("repos/" + repo)).default_branch;
  const rules = await get("repos/" + repo + "/rules/branches/" + encodeURIComponent(branch) + "?per_page=100");
  process.stdout.write(JSON.stringify({ branch, rules }));
})().catch((error) => { process.stderr.write(String(error && error.message ? error.message : error)); process.exit(1); });
`;

/** This function reads the rules of the default branch with a read-only request of the GitHub API, in one child process of Node. */
export const githubRules: RulesReader = (repo, branch, env) => {
  const result = spawnSync(process.execPath, ["-e", READ_SCRIPT, repo, branch ?? ""], { encoding: "utf8", timeout: 60_000, windowsHide: true, env: { ...process.env, ...env } });
  if (result.error !== undefined || result.status !== 0) return { error: result.error?.message ?? (result.stderr.trim() || `the read ended with exit code ${String(result.status)}`) };
  try {
    const answer = JSON.parse(result.stdout) as { branch?: unknown; rules?: unknown };
    const required = requiredChecksOf(answer.rules);
    if (typeof answer.branch !== "string" || required === undefined) return { error: "the answer of the API has no list of rules" };
    return { branch: answer.branch, required };
  } catch {
    return { error: "the answer of the API is not JSON" };
  }
};

/** This function gives the command that adds the ruleset for the checks of `repo`. A person with the right to change the settings of the repository starts it. */
export function applyCommand(repo: string): string {
  return `node scripts/workflows/ruleset-ci-ok.ts ${repo} --only-summary --apply`;
}

/** The summary checks of the workflows that the change touches, by file. With no known change, it holds each workflow. */
interface Wanted {
  readonly file: string;
  readonly checks: readonly SummaryCheck[];
  readonly text: string;
}

function workflowsOf(context: RuleContext): readonly Wanted[] | undefined {
  const files = context.gitFiles();
  if (files === undefined) return undefined;
  let names = files.filter((path) => WORKFLOW.test(path));
  // A pull request warns for the workflows that it changes. Without a known change, the rule reads each workflow.
  const range = rangeOf(context);
  if (!("skipped" in range)) {
    const out = context.git(["diff", "--name-only", "--no-renames", ...range.diff]);
    if (out !== undefined) {
      const changed = new Set(out.split(/\r?\n/).filter((file) => file !== ""));
      names = names.filter((file) => changed.has(file));
    }
  }
  const wanted: Wanted[] = [];
  for (const file of names.sort(byCode)) {
    let text: string;
    try {
      text = readFileSync(join(context.root, file), "utf8");
    } catch {
      continue;
    }
    const checks = summaryChecksOf(text);
    if (checks.length > 0) wanted.push({ file, checks, text });
  }
  return wanted;
}

/** The repository that the rule reads: the option, or the variable GITHUB_REPOSITORY of GitHub Actions. */
function repositoryOf(context: RuleContext, options: Options): string | undefined {
  const named = typeof options["repository"] === "string" ? options["repository"] : "";
  const repo = named !== "" ? named : (context.env["GITHUB_REPOSITORY"] ?? "");
  return /^[\w.-]+\/[\w.-]+$/.test(repo) ? repo : undefined;
}

/** This function makes the rule with a reader of the rules. A test gives a fake reader: it makes no request. */
export function summaryCheckRequired(read: RulesReader): Rule {
  // The check and noRead read the same facts: one read for each context
  const reads = new WeakMap<RuleContext, RulesRead>();
  const rulesOf = (context: RuleContext, options: Options, repo: string): RulesRead => {
    const known = reads.get(context);
    if (known !== undefined) return known;
    const branch = typeof options["branch"] === "string" && options["branch"] !== "" ? options["branch"] : undefined;
    const answer = read(repo, branch, context.env);
    reads.set(context, answer);
    return answer;
  };
  /** The repository and the workflows with a summary check, or the reason why the rule has nothing to read. */
  const plan = (context: RuleContext, options: Options): { repo: string; wanted: readonly Wanted[] } | { skipped: string } => {
    const wanted = workflowsOf(context);
    if (wanted === undefined) return { skipped: "the root is not in a git repository" };
    if (wanted.length === 0) return { skipped: "no workflow of the change has a summary check on pull requests" };
    const repo = repositoryOf(context, options);
    if (repo === undefined) return { skipped: "the rule does not know the repository: the variable GITHUB_REPOSITORY, or the option repository, gives owner/name" };
    return { repo, wanted };
  };
  const rule: Rule = {
    id: "summary-check-required",
    title: "A summary check <Name> OK of a workflow with a pull request trigger is named by a rule of the default branch.",
    reason:
      'On 2026-11-18 the daily run of rulesets.yml failed: capacity and ireko had added a summary check, and no ruleset named it. Then gh pr merge --auto merges before the check ends. The warning in the pull request that adds the check shows it before the daily run. The rule gives a warning, not a failure: a person with the right to change the settings adds the ruleset after the check ran on a pull request.',
    fix: "Start node scripts/workflows/ruleset-ci-ok.ts <owner/repo> --only-summary --apply in a clone of the template. A check in OPTIONAL (a speed gate) stays not required, with its reason.",
    sources: [{ repo: "private", rule: "summary-check-ruleset-warn", doc: "a decision of 2026-11-18 (the daily run of rulesets.yml found two repositories with a summary check and no ruleset; the strategist asked for a warning in the pull request)" }],
    options: {
      repository: { type: "string", default: "", description: "The repository as owner/name. The default is the variable GITHUB_REPOSITORY of GitHub Actions." },
      branch: { type: "string", default: "", description: "The branch whose rules the rule reads. The default is the default branch of the repository." },
    },
    changeScoped: true,
    // Each new rule gives a day. warnOnly has no end, so the breaks stay warnings after this day.
    failsFrom: "2026-12-21",
    warnOnly: () => "A summary check that no rule names is a warning in the pull request: the owner adds the ruleset.",
    check(context, options) {
      const made = plan(context, options);
      if ("skipped" in made) return made;
      const answer = rulesOf(context, options, made.repo);
      // A read that failed gives no break: noRead tells it, so the result does not read as a pass
      if ("error" in answer) return [];
      const optional = OPTIONAL[made.repo] ?? {};
      const breaks: Break[] = [];
      for (const { file, checks } of made.wanted) {
        const names = new Set(checks.map((check) => check.name));
        const { missing, optional: notRequired } = missingChecks(names, answer.required, optional);
        for (const name of missing) {
          const line = checks.find((check) => check.name === name)?.line;
          const note = notRequired.length > 0 ? ` Not required, by OPTIONAL: ${notRequired.join(", ")}.` : "";
          breaks.push({
            file,
            ...(line === undefined ? {} : { line }),
            message: `The summary check "${name}" is in a workflow of the pull request, and no rule of ${answer.branch} names it.${note}`,
            fix: `Start ${applyCommand(made.repo)} in a clone of the template. A person with the right to change the settings of ${made.repo} starts it, after the check ran on a pull request.`,
          });
        }
      }
      return breaks;
    },
    noRead(context, options) {
      const made = plan(context, options);
      if ("skipped" in made) return undefined;
      const answer = rulesOf(context, options, made.repo);
      return "error" in answer ? `the rule could not read the rules of the default branch of ${made.repo} (${answer.error}), so it did not look for a summary check with no ruleset.` : undefined;
    },
  };
  return rule;
}

export const summaryCheckRequiredRule: Rule = summaryCheckRequired(githubRules);
