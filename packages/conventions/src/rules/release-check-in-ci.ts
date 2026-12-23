/**
 * The rule `release-check-in-ci`: a public repository that publishes a package starts the release check on each pull
 * request. The check builds and packs the release of the merge, so a pull request that breaks the release does not merge.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { versionedPackages, type Break, type Rule } from "../rule.ts";
import { WORKFLOW, parseWorkflow, type ParsedWorkflow } from "../workflow.ts";
import { byCode } from "../workspace.ts";
import { repositoryIsPublic } from "./license-file.ts";

/** The shared CI of the template, as a call from another repository and as a call from the template itself. Its job `release-check` has the check. */
export const RELEASE_CHECK_WORKFLOWS: readonly string[] = ["mark1russell7/template/.github/workflows/reusable-ci.yml", "./.github/workflows/reusable-ci.yml"];

/** The action of the check, for a workflow with its own job. */
export const RELEASE_CHECK_ACTIONS: readonly string[] = ["mark1russell7/template/.github/actions/release-check", "./.github/actions/release-check"];

/** The input of the shared CI that turns the check off with `false`. */
const INPUT = "release-check";

/** This function gives the workflows that a pull request starts: each file with the event, and each local file that such a file calls. */
function onPullRequest(workflows: ReadonlyMap<string, ParsedWorkflow>): string[] {
  const reached = new Set([...workflows].filter(([, workflow]) => workflow.triggers.includes("pull_request")).map(([file]) => file));
  // A set gives also the entries that the loop adds, so the loop follows each call one time
  for (const file of reached) {
    for (const job of workflows.get(file)?.jobs ?? []) {
      const called = job.uses.startsWith("./") ? job.uses.slice(2) : "";
      if (workflows.has(called)) reached.add(called);
    }
  }
  return [...reached].sort(byCode);
}

export const releaseCheckInCi: Rule = {
  id: "release-check-in-ci",
  title: "A public repository that publishes a package starts the release check on each pull request, and turns it off in no call of the shared CI.",
  reason:
    "The release build runs on main, after the merge. Without the check, a pull request with a changed file at a version that npm has is green, and the release of main then fails. The release train merges the pull requests of these repositories with no person, and it holds each merge with no release check. On 2026-11-13 it merged ireko#101, a repository with no release check in its CI: a shipped source map changed with no new version, and the release on main stopped.",
  fix: "Call `reusable-ci.yml` of the template from a workflow with the event `pull_request`, and remove the input `release-check: false`. A workflow with its own jobs uses the action `mark1russell7/template/.github/actions/release-check` in one of them (CI.md, \"The release check of a pull request\").",
  sources: ["alerts", "scheduler", "visuals"].map((repo) => ({ repo, rule: "release-check", doc: "RELEASING.md: the job release-check of the shared CI starts pack.ts on each pull request of a public repository" })),
  options: {
    releaseFile: { type: "string", default: ".github/workflows/release.yml", description: "The workflow file that publishes the packages. A repository without it publishes nothing." },
    workflows: { type: "strings", default: RELEASE_CHECK_WORKFLOWS, description: "The workflows that have the check as a job, without the ref after `@`." },
    actions: { type: "strings", default: RELEASE_CHECK_ACTIONS, description: "The actions that do the check in a job, without the ref after `@`." },
  },
  failsFrom: "2027-01-12",
  check(context, options) {
    const files = context.gitFiles();
    if (files === undefined) return { skipped: "the root is not in a git repository" };
    if (repositoryIsPublic(context) === false) return { skipped: "the repository is private, and the shared CI does not start the release check there" };
    const release = options["releaseFile"] as string;
    if (!files.includes(release)) return { skipped: `the repository has no ${release}` };
    if (versionedPackages(context).length === 0) return { skipped: "the repository has no published package" };
    const shared = options["workflows"] as readonly string[];
    const actions = options["actions"] as readonly string[];
    const workflows = new Map(files.filter((path) => WORKFLOW.test(path)).map((file) => [file, parseWorkflow(file, readFileSync(join(context.root, file), "utf8"))]));
    const off: Break[] = [];
    for (const file of onPullRequest(workflows)) {
      for (const job of workflows.get(file)?.jobs ?? []) {
        if (job.steps.some((step) => actions.includes(step.uses))) return [];
        if (!shared.includes(job.uses)) continue;
        if (job.with[INPUT] !== "false") return [];
        off.push({ file, line: job.lines[`with.${INPUT}`] ?? job.line, message: `The job ${job.id} of ${file} turns the release check off, so a pull request that breaks the release can merge.` });
      }
    }
    if (off.length > 0) return off;
    return [{ file: ".github/workflows/ci.yml", message: `${release} publishes the packages of the repository, and no workflow of a pull request starts the release check.` }];
  },
};
