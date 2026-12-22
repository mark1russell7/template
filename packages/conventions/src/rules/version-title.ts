/**
 * The rule `version-title`: a merge whose title names a version sets that version in a `package.json`.
 */
import { changedPaths, commitsOf, firstParentLine, forkOf, rangeOf, type ChangeCommit, type Range } from "../change.ts";
import { namesPullRequestFile, pullRequestOfRun } from "../pull-request.ts";
import { showFiles, type Break, type Rule, type RuleContext } from "../rule.ts";

/** A version of SemVer, with an optional pre-release. */
const SEMVER = String.raw`\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?`;
/**
 * The places of a version in a title. The first place is in parentheses at the end, before the number of a squash, for
 * example `feat: a rule (0.3.3) (#212)`. The second place is after "Release" at the start, for example `Release 0.23.0`.
 */
const NAMED: readonly RegExp[] = [
  new RegExp(String.raw`\((${SEMVER})\)(?:\s*\(#\d+\))?\s*$`),
  new RegExp(String.raw`^(?:[a-z]+(?:\([^)]*\))?!?:\s*)?release v?(${SEMVER})\b`, "i"),
];

/** This function gives the versions that a title names, in their order, each one time. */
export function namedVersions(title: string): string[] {
  const found: string[] = [];
  for (const pattern of NAMED) {
    const version = pattern.exec(title)?.[1];
    if (version !== undefined && !found.includes(version)) found.push(version);
  }
  return found;
}

/** This function gives the version in the text of a `package.json`, or undefined. */
function versionIn(text: string | undefined): string | undefined {
  if (text === undefined) return undefined;
  try {
    const value = (JSON.parse(text) as { version?: unknown }).version;
    return typeof value === "string" ? value : undefined;
  } catch {
    return undefined;
  }
}

/** This function gives the versions that the change from `from` to `to` sets: each `package.json` whose version changes. */
export function setVersions(context: RuleContext, from: string, to: string): string[] | undefined {
  const change = manifestChange(context, { diff: [from, to] }, from, to);
  return change === undefined ? undefined : setVersionsOf(context, [change])[0];
}

/** A change from the commit `from` to the commit `to`, with the `package.json` files that it changes. */
interface ManifestChange {
  readonly from: string;
  readonly to: string;
  readonly files: readonly string[];
}

/** This function gives the `package.json` files that a range changes, or undefined when git cannot give them. */
function manifestChange(context: RuleContext, range: Pick<Range, "diff">, from: string, to: string): ManifestChange | undefined {
  const files = changedPaths(context, range)?.filter(isManifest);
  return files === undefined ? undefined : { from, to, files };
}

/** This function gives the names of the manifests of a change: each file at its end, and at its start. */
const manifestsOf = (change: ManifestChange): string[] => change.files.flatMap((file) => [`${change.to}:${file}`, `${change.from}:${file}`]);

/** This function gives the versions that each change sets, with one read of git for all the files of all the changes. */
function setVersionsOf(context: RuleContext, changes: readonly ManifestChange[]): string[][] {
  const texts = showFiles(context, changes.flatMap(manifestsOf));
  let index = 0;
  return changes.map((change) => {
    const versions: string[] = [];
    for (let file = 0; file < change.files.length; file++) {
      const after = versionIn(texts[index]);
      const before = versionIn(texts[index + 1]);
      index += 2;
      if (after !== undefined && after !== before && !versions.includes(after)) versions.push(after);
    }
    return versions;
  });
}

/** This function tells if a path is a `package.json` file. */
const isManifest = (file: string): boolean => file === "package.json" || file.endsWith("/package.json");

/**
 * This function gives the versions that a merge of HEAD into `base` sets, with `fork` as the merge base. They are the
 * versions of each `package.json` that the change (from `fork` to HEAD) changes, less each version that `base` has
 * already. Thus, when the base branch has the version of the change, the merge sets no version.
 */
function mergeSetVersions(context: RuleContext, range: Range, fork: string): string[] | undefined {
  const base = range.ends[0];
  const files = manifestChange(context, range, fork, "HEAD")?.files;
  if (files === undefined) return undefined;
  const texts = showFiles(
    context,
    files.flatMap((file) => [`HEAD:${file}`, `${fork}:${file}`, `${base}:${file}`]),
  );
  const versions: string[] = [];
  for (let index = 0; index < files.length; index++) {
    const after = versionIn(texts[3 * index]);
    if (after === undefined || versions.includes(after)) continue;
    if (after !== versionIn(texts[3 * index + 1]) && after !== versionIn(texts[3 * index + 2])) versions.push(after);
  }
  return versions;
}

/**
 * This function gives the break of a title that names a version when the change sets no version, or undefined. A change
 * that sets an other version than its title gets a release, so it does not break.
 */
function breakOf(title: string, set: readonly string[], file: string, where: string): Break | undefined {
  const named = namedVersions(title);
  if (named.length === 0 || set.length > 0) return undefined;
  return {
    file,
    message: `${where} has the title "${title}", which names ${named.join(", ")}, but it sets no version. The release workflow starts only on a change of a version, so the change gets no release.`,
  };
}

/** The kind of the change that the rule examines: a pull request, the head of its branch, or the commits of a range. */
function kindOf(context: RuleContext): "merge" | "head" | "commits" {
  const event = context.env["GITHUB_EVENT_NAME"];
  if (context.base === undefined) return event === "pull_request" || event === "pull_request_target" ? "merge" : "commits";
  return namesPullRequestFile(context.env) ? "head" : "commits";
}

/** A commit whose title names a version, with the `package.json` files that it changes. */
interface TitledCommit {
  readonly commit: string;
  readonly title: string;
  readonly change: ManifestChange;
}

/**
 * This function gives each commit on the first-parent line whose title names a version, against its first parent. A
 * commit with no parent in the checkout (the first commit, or the edge of a shallow clone) has no change to examine.
 */
function titledCommits(commits: readonly ChangeCommit[]): TitledCommit[] {
  return firstParentLine(commits)
    .filter((commit) => namedVersions(commit.subject.trim()).length > 0 && commit.parents.length > 0)
    .map((commit) => ({ commit: commit.sha, title: commit.subject.trim(), change: { from: `${commit.sha}^1`, to: commit.sha, files: commit.files.filter(isManifest) } }));
}

export const versionTitle: Rule = {
  id: "version-title",
  title: "A merge whose title names a version, for example `(0.3.3)` or `Release 0.23.0`, sets a version in a `package.json`.",
  reason:
    "When two pull requests set the same version line, the second one merges with no conflict and changes no version. The release workflow starts only on a change of a version, so the change gets no release. Template #164 merged so on 2026-11-04, and #215 on 2026-11-06.",
  fix: "Set the next free version (SemVer) in a pull request, and correct the title. On a pull request, merge the base branch in first: the version that the title names is then the version that the merge sets.",
  sources: [
    { repo: "template", rule: "version-title", doc: "#212 (5933b34) and #215 (e077054), 2026-11-06: both set site-pages 0.3.3, and e077054 changed no package.json" },
    { repo: "template", rule: "version-title", doc: "#162 (9392d6e) and #164 (5b6d568), 2026-11-04: both set site-pages 0.2.5, and #166 released the change of #164 as 0.2.6" },
    { repo: "rigor", rule: "unreleased-change", doc: "pull requests #18 and #20 (2026-11-02): two pull requests set the same version" },
    ...["crawler", "coeval"].map((repo) => ({ repo, rule: "version-title", doc: ".github/workflows/release.yml (it starts on a push to main that changes a package.json)" })),
  ],
  options: {},
  shows(context) {
    const kind = kindOf(context);
    const range = rangeOf(context, { push: kind === "commits" });
    if ("skipped" in range) return [];
    if (kind === "commits") return titledCommits(commitsOf(context, range) ?? []).flatMap((entry) => manifestsOf(entry.change));
    if (namedVersions(pullRequestOfRun(context.env)?.title ?? "").length === 0) return [];
    const from = kind === "head" ? forkOf(context, range) : range.ends[0];
    const change = from === undefined ? undefined : manifestChange(context, range, from, "HEAD");
    if (change === undefined) return [];
    return [...manifestsOf(change), ...(kind === "head" ? change.files.map((file) => `${range.ends[0]}:${file}`) : [])];
  },
  check(context) {
    const kind = kindOf(context);
    if (kind === "merge") {
      // The checkout of a pull request is its merge with the base: HEAD^1 is the base, and the title is in the event file
      const title = pullRequestOfRun(context.env)?.title;
      if (title === undefined) return { skipped: "the event file has no title of the pull request" };
      const range = rangeOf(context);
      if ("skipped" in range) return range;
      const set = setVersions(context, range.ends[0], "HEAD");
      if (set === undefined) return { skipped: "git cannot give the changed files of the pull request" };
      const found = breakOf(title, set, "package.json", "The pull request");
      return found === undefined ? [] : [found];
    }
    if (kind === "head") {
      // A run that workflow_dispatch starts, for example a run by hand. The checkout is the head of the branch,
      // not a merge commit. The shared CI gives the pull request in the file of CONVENTIONS_PULL_REQUEST, and the tip of
      // its base branch as the base. The rule examines the versions that a merge of HEAD into the base sets.
      const title = pullRequestOfRun(context.env)?.title;
      if (title === undefined) return { skipped: "the file of CONVENTIONS_PULL_REQUEST has no title of the pull request" };
      const range = rangeOf(context);
      if ("skipped" in range) return range;
      const fork = forkOf(context, range);
      if (fork === undefined) return { skipped: `the checkout does not have the merge base of ${range.ends.join(" and ")}` };
      const set = mergeSetVersions(context, range, fork);
      if (set === undefined) return { skipped: "git cannot give the changed files of the pull request" };
      const found = breakOf(title, set, "package.json", "The pull request");
      return found === undefined ? [] : [found];
    }
    // A push, or a range of `--base`: each commit on the first-parent line, against its first parent
    const range = rangeOf(context, { push: true });
    if ("skipped" in range) return range;
    const commits = commitsOf(context, range);
    if (commits === undefined) return { skipped: "git cannot give the commits of the change" };
    const titled = titledCommits(commits);
    const sets = setVersionsOf(
      context,
      titled.map((entry) => entry.change),
    );
    const breaks: Break[] = [];
    titled.forEach(({ commit, title }, index) => {
      const found = breakOf(title, sets[index] ?? [], "package.json", `The commit ${commit.slice(0, 7)}`);
      if (found !== undefined) breaks.push(found);
    });
    return breaks;
  },
};
