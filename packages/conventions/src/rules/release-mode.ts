/**
 * The rule `release-mode`: a release.yml that calls `reusable-release-build.yml` of the template has the job `version`
 * and starts its jobs publish and tag only out of the mode `version`, as the release.yml of the template.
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

/**
 * This function gives the release.yml with the job `version` (pinned to the commit of its build job) before the job
 * publish, and the condition of the mode in the jobs publish and tag. It gives a reason for a form that it does not know,
 * and the same text for a file that has the mode already.
 */
export function addReleaseMode(text: string): { text: string } | { reason: string } {
  if (hasReleaseMode(text)) return { text };
  const sha = BUILD_USES.exec(text)?.[1];
  if (sha === undefined) return { reason: "release.yml calls no reusable-release-build.yml of the template at a full commit" };
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.split(/\r?\n/u);
  for (const name of ["publish", "tag"]) {
    const reason = guard(lines, name);
    if (reason !== undefined) return { reason };
  }
  const publish = jobRange(lines, "publish");
  if (publish === undefined) return { reason: 'release.yml has no job "publish"' };
  // The comments directly above the job publish stay with it
  let at = publish.start;
  while (at > 0 && /^ {2}#/u.test(lines[at - 1] ?? "")) at -= 1;
  lines.splice(at, 0, ...versionJob(sha));
  return { text: lines.join(eol) };
}

export const releaseModeRule: Rule = {
  id: "release-mode",
  failsFrom: "2026-12-07",
  title: "A release.yml that calls the build of the template has the job version, and its jobs publish and tag skip the mode version.",
  reason:
    'From 2026-11-29, the build of the template packs nothing while a changeset waits (the mode "version"). A release.yml with no job version then fails its publish ("Artifact not found for name: release") and opens no pull request "Version the packages", so the repository releases nothing. On 2026-11-30, 48 callers had this form, and three had a changeset that waited.',
  fix: 'Add the job "version" of the release.yml of the template (reusable-release-version.yml), and add "needs.build.outputs.mode != \'version\'" to the conditions of the jobs publish and tag.',
  sources: [{ repo: "private", rule: "release-mode", doc: "a decision of 2026-11-30 (the guidebook release failure of 01:05Z)" }],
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
    if (hasReleaseMode(text)) return [];
    const added = addReleaseMode(text);
    const breaks: Break[] = [
      {
        file: RELEASE,
        message: `${RELEASE} has no job "version", and its jobs publish and tag do not skip the mode "version": a changeset on main stops each release.`,
        ...("text" in added ? { edits: [{ file: RELEASE, before: text, after: added.text }] } : { fix: `A person must change it, because ${added.reason}. ${releaseModeRule.fix}` }),
      },
    ];
    return breaks;
  },
};
