/**
 * The rule `release-mode`: a release.yml that calls `reusable-release-build.yml` of the template has the job `version`.
 * Its jobs publish and tag start only out of the mode `version`, as in the release.yml of the template.
 *
 * From 2026-11-29, the build gives the mode of the run (scripts/release/mode.ts of the template). With a changeset on
 * `main`, the mode is `version`, and the build packs nothing. A release.yml that was copied before the mode has no job
 * `version`, and its jobs publish and tag start after each build. Then the publish fails ("Artifact not found for name:
 * release"), and no pull request "Version the packages" opens: the repository releases nothing. On 2026-11-30, 48
 * callers had this form, and guidebook, Logger and docker-mongo had a changeset that waited.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Break, Rule } from "../rule.ts";

/** The release workflow of a repository. */
const RELEASE = ".github/workflows/release.yml";
/** The condition of the mode in the jobs publish and tag. */
const GUARD = "needs.build.outputs.mode != 'version'";
const BUILD_USES = /^\s+uses:\s*["']?mark1russell7\/template\/\.github\/workflows\/reusable-release-build\.yml@([0-9a-f]{40})\b/mu;
const JOB = /^ {2}([A-Za-z0-9_-]+):\s*$/u;
const IF_ONE_LINE = /^( {4}if:\s*\$\{\{)(.*)\}\}\s*$/u;
const NEEDS_ONE_LINE = /^ {4}needs:\s*(\[[^\]]*\]|[A-Za-z0-9_-]+)\s*(#.*)?$/u;

/** This function tells if a release.yml calls the build of the template at a commit. A file of the template itself calls `./`. */
export function callsReleaseBuild(text: string): boolean {
  return BUILD_USES.test(text);
}

/** This function tells if a release.yml reads the mode of the build. */
export function hasReleaseMode(text: string): boolean {
  return text.includes("needs.build.outputs.mode");
}

/** This function gives the job of a key at two spaces under `jobs:`: its first line, and the line after its last line. */
function jobRange(lines: readonly string[], name: string): { start: number; end: number } | undefined {
  const jobs = lines.findIndex((line) => /^jobs:\s*$/u.test(line));
  if (jobs < 0) return undefined;
  const start = lines.findIndex((line, i) => i > jobs && JOB.exec(line)?.[1] === name);
  if (start < 0) return undefined;
  let end = start + 1;
  while (end < lines.length && !/^ {0,2}\S/u.test(lines[end] ?? "")) end += 1;
  return { start, end };
}

/** This function gives the job "version" of the release.yml of the template, pinned to `sha`. */
function versionJob(sha: string): string[] {
  return [
    '  # Changesets wait: open or update the pull request "Version the packages", and publish nothing. The',
    "  # merge of that pull request removes the changesets, so the run of the merge publishes.",
    "  version:",
    "    name: Version pull request",
    "    needs: build",
    "    if: ${{ !cancelled() && needs.build.result == 'success' && needs.build.outputs.mode == 'version' }}",
    `    uses: mark1russell7/template/.github/workflows/reusable-release-version.yml@${sha} # main`,
    "    permissions:",
    "      # The branch changeset-release/main and the pull request",
    "      contents: write",
    "      pull-requests: write",
    "    # The version App: its push of the version pull request starts the checks with no approval. With no",
    "    # variable, app-id is empty, and the job uses the workflow token.",
    "    with:",
    "      app-id: ${{ vars.VERSION_PR_APP_ID }}",
    "    secrets:",
    "      app-key: ${{ secrets.VERSION_PR_APP_KEY }}",
    "",
  ];
}

/**
 * This function adds the condition of the mode to the one-line condition of a job, or gives the reason that it cannot.
 * A job with no condition has the default condition success(), so it gets `success() && <the mode>` after its `needs:`.
 */
function guard(lines: string[], name: string): string | undefined {
  const range = jobRange(lines, name);
  if (range === undefined) return `release.yml has no job "${name}"`;
  for (let i = range.start + 1; i < range.end; i += 1) {
    const line = lines[i] ?? "";
    if (!/^ {4}if:/u.test(line)) continue;
    const match = IF_ONE_LINE.exec(line);
    if (match === null) return `the condition of the job "${name}" is not on one line in \${{ }}`;
    lines[i] = `${match[1]}${(match[2] ?? "").trimEnd()} && ${GUARD} }}`;
    return undefined;
  }
  for (let i = range.start + 1; i < range.end; i += 1) {
    const line = lines[i] ?? "";
    if (!/^ {4}needs:/u.test(line)) continue;
    if (!NEEDS_ONE_LINE.test(line)) return `the needs of the job "${name}" are not on one line`;
    if (!/\bbuild\b/u.test(line)) return `the job "${name}" does not need the job build`;
    lines.splice(i + 1, 0, `    if: \${{ success() && ${GUARD} }}`);
    return undefined;
  }
  return `the job "${name}" has no condition and no needs`;
}

/** The path filter of the changesets: the merge of a changeset starts the release, which opens the version pull request. */
const CHANGESET_PATH = ".changeset/*.md";
const PATHS_FLOW = /^( {4}paths:[ \t]*\[)([^\]]*)(\][ \t]*(#.*)?)$/u;
const PATHS_BLOCK = /^ {4}paths:\s*(#.*)?$/u;

/**
 * This function tells if path items are the filter of the template: the root package.json, and no changeset path. A
 * different filter (for example only packages/client/package.json, with its own gate of the version) is the own model of
 * its repository, and does not change.
 */
function isTemplateFilter(items: readonly string[]): boolean {
  const paths = items.map((item) => item.trim().replace(/^-\s*/u, "").replace(/^["']|["']$/gu, ""));
  return paths.includes("package.json") && !paths.some((path) => path.startsWith(".changeset/"));
}

/**
 * This function adds `.changeset/*.md` to the path filter of `on.push`, when the filter has `package.json` and no
 * changeset path. Without it, the merge of a changeset does not start the release, and no version pull request opens
 * until the next change of a package.json. It gives the reason for a filter that it cannot read.
 */
function addChangesetPath(lines: string[]): string | undefined {
  const on = lines.findIndex((line) => /^on:\s*$/u.test(line));
  if (on < 0) return undefined;
  let end = on + 1;
  while (end < lines.length && !/^\S/u.test(lines[end] ?? "")) end += 1;
  const push = lines.findIndex((line, i) => i > on && i < end && /^ {2}push:\s*$/u.test(line));
  if (push < 0) return undefined;
  let pushEnd = push + 1;
  while (pushEnd < end && !/^ {0,2}\S/u.test(lines[pushEnd] ?? "")) pushEnd += 1;
  for (let i = push + 1; i < pushEnd; i += 1) {
    const line = lines[i] ?? "";
    if (!/^ {4}paths:/u.test(line)) continue;
    const comment = "    # .changeset/*.md: the merge of a changeset opens or updates the version pull request";
    const flow = PATHS_FLOW.exec(line);
    if (flow !== null) {
      const items = flow[2] ?? "";
      if (!isTemplateFilter(items.split(","))) return undefined;
      lines.splice(i, 1, comment, `${flow[1]}${items.trimEnd()}, "${CHANGESET_PATH}"${flow[3]}`);
      return undefined;
    }
    if (!PATHS_BLOCK.test(line)) return "the path filter of on.push is not a list in [ ] or a block list";
    let last = i;
    while (last + 1 < pushEnd && /^ {6}- /u.test(lines[last + 1] ?? "")) last += 1;
    if (!isTemplateFilter(lines.slice(i + 1, last + 1))) return undefined;
    lines.splice(last + 1, 0, `      - "${CHANGESET_PATH}"`);
    lines.splice(i, 0, comment);
    return undefined;
  }
  return undefined;
}

/**
 * This function gives the release.yml with three changes. The job `version` (pinned to the commit of its build job)
 * comes before the job publish. The jobs publish and tag get the condition of the mode. The path filter of `on.push`
 * gets `.changeset/*.md`.
 * For a form that it does not know, it gives a reason and the text as it is. A file that has all three already does not change.
 */
export function addReleaseMode(text: string): { text: string; reason?: string } {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.split(/\r?\n/u);
  if (!hasReleaseMode(text)) {
    const sha = BUILD_USES.exec(text)?.[1];
    if (sha === undefined) return { text, reason: "release.yml calls no reusable-release-build.yml of the template at a full commit" };
    for (const name of ["publish", "tag"]) {
      const reason = guard(lines, name);
      if (reason !== undefined) return { text, reason };
    }
    const publish = jobRange(lines, "publish");
    if (publish === undefined) return { text, reason: 'release.yml has no job "publish"' };
    // The comments directly above the job publish stay with it
    let at = publish.start;
    while (at > 0 && /^ {2}#/u.test(lines[at - 1] ?? "")) at -= 1;
    lines.splice(at, 0, ...versionJob(sha));
  }
  const reason = addChangesetPath(lines);
  if (reason !== undefined) return { text, reason };
  return { text: lines.join(eol) };
}

export const releaseModeRule: Rule = {
  id: "release-mode",
  failsFrom: "2026-12-07",
  title: "A release.yml that calls the build of the template has the job version, its jobs publish and tag skip the mode version, and it starts on a change of .changeset/*.md.",
  reason:
    'From 2026-11-29, the build of the template packs nothing while a changeset waits (the mode "version"). A release.yml with no job version then fails its publish ("Artifact not found for name: release") and opens no pull request "Version the packages", so the repository releases nothing. On 2026-11-30, 48 callers had this form, and three had a changeset that waited.',
  fix: 'Add the job "version" of the release.yml of the template (reusable-release-version.yml), add "needs.build.outputs.mode != \'version\'" to the conditions of the jobs publish and tag, and add ".changeset/*.md" to the paths of on.push.',
  sources: [{ repo: "private", rule: "release-mode", doc: "a decision of 2026-11-30 (the guidebook release failure of 01:05Z)" }],
  options: {},
  check(context) {
    const files = context.gitFiles();
    if (files === undefined) return { skipped: "the root is not in a git repository" };
    if (!files.includes(RELEASE)) return { skipped: "the repository has no release.yml" };
    let text: string;
    try {
      text = readFileSync(join(context.root, RELEASE), "utf8");
    } catch {
      return { skipped: "release.yml cannot be read" };
    }
    if (!callsReleaseBuild(text)) return { skipped: "release.yml calls no reusable-release-build.yml of the template" };
    const added = addReleaseMode(text);
    if (added.reason === undefined && added.text === text) return [];
    const message = hasReleaseMode(text)
      ? `${RELEASE} does not start on a change of .changeset/*.md: a merged changeset opens no pull request "Version the packages" until a package.json changes.`
      : `${RELEASE} has no job "version", and its jobs publish and tag do not skip the mode "version": a changeset on main stops each release.`;
    const breaks: Break[] = [
      {
        file: RELEASE,
        message,
        ...(added.reason === undefined ? { edits: [{ file: RELEASE, before: text, after: added.text }] } : { fix: `A person must change it, because ${added.reason}. ${releaseModeRule.fix}` }),
      },
    ];
    return breaks;
  },
};
