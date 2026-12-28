/**
 * The rule `release-files`: a pull request changes a file of the release flow only with a reason
 * that everyone can see.
 */
import { escapeRegExp } from "@mark1russell7/text";
import { changedFiles, commitsOf, forkOf, rangeOf, type ChangeCommit, type Range } from "../change.ts";
import { pullRequestOfRun } from "../pull-request.ts";
import { matchesAny, type Break, type Rule, type RuleContext } from "../rule.ts";

/** This function tells if the last commit of the change is a merge commit. The log of the change gives the answer, and git starts only when it cannot. */
function endsInMerge(context: RuleContext, range: Range, commits: readonly ChangeCommit[]): boolean {
  const sha = range.ends[1] === "HEAD" ? commits[0]?.sha : commits[0]?.parents[1];
  const last = commits.find((commit) => commit.sha === sha);
  return last === undefined ? context.git(["rev-parse", "--verify", "--quiet", `${range.ends[1]}^2`]) !== undefined : last.parents.length > 1;
}

/**
 * This function gives the authors of the commits that change one of `files`, from the log that each rule shares. Git
 * leaves out a commit whose change a later merge dropped. Such a commit counts only when the change has a merge, and
 * when some of the authors are in `flow` and some are not. Git starts only then.
 */
function authorsOf(context: RuleContext, range: Range, commits: readonly ChangeCommit[], files: readonly string[], flow: ReadonlySet<string>): string[] {
  const names = commits.filter((commit) => commit.parents.length < 2 && commit.files.some((file) => files.includes(file))).map((commit) => commit.author);
  // The merge commit of a pull request is not a commit of the change
  const own = range.ends[1] === "HEAD" ? commits : commits.slice(1);
  const ofFlow = names.filter((name) => flow.has(name)).length;
  if (ofFlow === 0 || ofFlow === names.length || !own.some((commit) => commit.parents.length > 1)) return names;
  return (context.git(["log", "--no-merges", "--format=%an", ...range.log, "--", ...files]) ?? "").split(/\r?\n/).filter((name) => name !== "");
}

export const releaseFiles: Rule = {
  id: "release-files",
  title: "A pull request changes `.github/workflows/release.yml` or `scripts/release/` only with a `Release-Edit: <reason>` line.",
  reason:
    "The release flow publishes to npm with trusted publishing. A change of its files by a session that does not own the release can stop or break each release.",
  fix: "Revert the change of the release files. When the owner asked for the change, add the line `Release-Edit: <reason>` to the last commit message or to the body of the pull request. A re-run of a job reads the body of the event that started the run, so after a change of the body, push a commit.",
  sources: [
    { repo: "coeval", rule: "no-release-edit", doc: "CLAUDE.md:40" },
    { repo: "coeval", rule: "no-release-edits", doc: "CLAUDE.md:40" },
    { repo: "crawler", rule: "no-release-edit", doc: "CLAUDE.md:80" },
    { repo: "crawler", rule: "no-release-edits", doc: "CLAUDE.md:80" },
    { repo: "headroom", rule: "no-release-edits", doc: "CLAUDE.md:37" },
    { repo: "headroom", rule: "release-files-frozen", doc: "CLAUDE.md:37" },
  ],
  options: {
    paths: { type: "strings", default: [".github/workflows/release.yml", "scripts/release/**"], description: "The globs of the files that the release flow owns." },
    trailer: { type: "string", default: "Release-Edit", description: "The key of the line that gives the reason of a change." },
    authors: {
      type: "strings",
      default: ["mark1russell7-release-train[bot]"],
      description: "The authors of the release flow. A change of the release files in commits of only these authors (the sync of the template) needs no reason.",
    },
  },
  check(context, options) {
    const range = rangeOf(context);
    if ("skipped" in range) return range;
    const globs = Array.isArray(options["paths"]) ? options["paths"] : [];
    const changed = (changedFiles(context, range) ?? []).filter((file) => matchesAny(file, globs));
    if (changed.length === 0) return [];
    const trailer = typeof options["trailer"] === "string" ? options["trailer"] : "Release-Edit";
    const line = new RegExp(`^${escapeRegExp(trailer)}:[ \\t]*\\S`, "im");
    // The pull request of the run: the event file, or the file of CONVENTIONS_PULL_REQUEST on a dispatched run
    const pullRequest = pullRequestOfRun(context.env) ?? {};
    if (line.test(pullRequest.body ?? "")) return [];
    // A shallow checkout can end inside the change: a commit at its end looks like a first commit, so it seems to change
    // each file, and the commits under it are not there. Then the authors and the messages are not those of the change.
    // A pull request of one commit is complete at depth 2, because its commit is the whole change.
    const commits = commitsOf(context, range) ?? [];
    const single = pullRequest.commits === 1 && !endsInMerge(context, range, commits);
    if (!single && forkOf(context, range) === undefined) {
      throw new Error(
        `The checkout does not have the merge base of ${range.ends.join(" and ")}, so the rule cannot read each commit of the change. Use fetch-depth 0, or the CI of the template, which deepens the checkout of a pull request to its merge base.`,
      );
    }
    if (commits.some((commit) => commit.parents.length < 2 && line.test(commit.message))) return [];
    const authors = new Set(Array.isArray(options["authors"]) ? options["authors"] : []);
    const changers = authorsOf(context, range, commits, changed, authors);
    if (changers.length > 0 && changers.every((name) => authors.has(name))) return [];
    return changed.map((file): Break => ({ file, message: `The change edits ${file}, a file of the release flow, with no "${trailer}: <reason>" line.` }));
  },
};
