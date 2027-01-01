/**
 * The rule `release-mode`: a release.yml that calls `reusable-release-build.yml` of the template has the job `version`.
 * Its jobs publish and tag start only out of the mode `version`, as in the release.yml of the template.
 *
 * From 2026-11-29, the build gives the mode of the run (scripts/release/mode.ts of the template). With a changeset on
 * `main`, the mode is `version`, and the build packs nothing. A release.yml that was copied before the mode has no job
 * `version`, and its jobs publish and tag start after each build. Then the publish fails ("Artifact not found for name:
 * release"), and no pull request "Version the packages" opens: the repository releases nothing. On 2026-11-30, 48
 * callers had this form, and guidebook, Logger and docker-mongo had a changeset that waited.
 *
 * From 2026-12-02, the build also gives the output `drift` (scripts/release/drift.ts of the template). A drift is a
 * set of shipped files that differ from npm at the same version, with no code change. An example is a lock file update
 * of Renovate. The job `version` then also starts, and writes a patch changeset for them. Its condition reads the output drift. The
 * condition is safe at each pin of the template, because an older build job gives no output drift.
 *
 * From 2026-12-23, the rule also reads each other path filter of `on.push` in a repository that uses Changesets. The
 * filter of one repository had only the package.json of each package, so two merges with a changeset started no release
 * run. This check has its own day (CHANGESET_FILTER_FAILS_FROM).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Break, Rule } from "../rule.ts";
import { parseWorkflow } from "../workflow.ts";
import { pathsMatch } from "./lock-in-gate-paths.ts";

/** The release workflow of a repository. */
const RELEASE = ".github/workflows/release.yml";
/** The condition of the mode in the jobs publish and tag. */
const GUARD = "needs.build.outputs.mode != 'version'";
/** The end of the condition of the job version before the drift, and after it. */
const VERSION_ONLY = "&& needs.build.outputs.mode == 'version' }}";
const VERSION_OR_DRIFT = "&& (needs.build.outputs.mode == 'version' || needs.build.outputs.drift != '') }}";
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
    `    if: \${{ !cancelled() && needs.build.result == 'success' ${VERSION_OR_DRIFT}`,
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
 * This function gives the condition of the job version the output drift of the build: a condition that ends with
 * VERSION_ONLY gets VERSION_OR_DRIFT. A condition of a different form is the own model of its repository, and does not change.
 */
function addDrift(lines: string[]): void {
  const range = jobRange(lines, "version");
  if (range === undefined) return;
  for (let i = range.start + 1; i < range.end; i += 1) {
    const line = lines[i] ?? "";
    if (!/^ {4}if:/u.test(line)) continue;
    if (!line.includes("needs.build.outputs.drift") && line.trimEnd().endsWith(VERSION_ONLY)) {
      lines[i] = `${line.trimEnd().slice(0, -VERSION_ONLY.length)}${VERSION_OR_DRIFT}`;
    }
    return;
  }
}

/**
 * This function gives a release.yml with the drift condition in its job version (addDrift). Other text does not change.
 * bump-pins.ts of the template uses it, so that each pin move also gives the condition.
 */
export function withDrift(text: string): string {
  const lines = text.split("\n");
  addDrift(lines);
  return lines.join("\n");
}

/** The path filter of the changesets: the merge of a changeset starts the release, which opens the version pull request. */
const CHANGESET_PATH = ".changeset/*.md";
/** The configuration of Changesets. A repository with this file uses changesets. */
const CHANGESET_CONFIG = ".changeset/config.json";
/** The path of a changeset, as an example for the patterns of a filter. */
const CHANGESET_FILE = ".changeset/one-change.md";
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
 * This function adds `.changeset/*.md` to the path filter of `on.push`, when `applies` accepts its items. The default
 * accepts a filter that has `package.json` and no changeset path. Without the path, the merge of a changeset does not
 * start the release. Then no version pull request opens until the next change of a package.json. The function gives the
 * reason for a filter that it cannot read.
 */
function addChangesetPath(lines: string[], applies: (items: readonly string[]) => boolean = isTemplateFilter): string | undefined {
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
      if (!applies(items.split(","))) return undefined;
      lines.splice(i, 1, comment, `${flow[1]}${items.trimEnd()}, "${CHANGESET_PATH}"${flow[3]}`);
      return undefined;
    }
    if (!PATHS_BLOCK.test(line)) return "the path filter of on.push is not a list in [ ] or a block list";
    let last = i;
    while (last + 1 < pushEnd && /^ {6}- /u.test(lines[last + 1] ?? "")) last += 1;
    if (!applies(lines.slice(i + 1, last + 1))) return undefined;
    lines.splice(last + 1, 0, `      - "${CHANGESET_PATH}"`);
    lines.splice(i, 0, comment);
    return undefined;
  }
  return undefined;
}

/**
 * This function gives the release.yml with four changes. The job `version` (pinned to the commit of its build job)
 * comes before the job publish. The jobs publish and tag get the condition of the mode. The path filter of `on.push`
 * gets `.changeset/*.md`. The condition of the job version reads the output drift of the build (addDrift).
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
  addDrift(lines);
  const reason = addChangesetPath(lines);
  if (reason !== undefined) return { text, reason };
  return { text: lines.join(eol) };
}

/**
 * This function tells if the push filter of a release.yml leaves the changesets out, so the merge of a changeset starts
 * no run. The filter is `paths` with no pattern for a changeset, or `paths-ignore` with one. The last pattern that
 * matches decides. A push with no path filter starts for each file.
 */
export function missesChangesets(text: string): boolean {
  const push = parseWorkflow("release.yml", text).filters["push"];
  if (push?.paths !== undefined) return !pathsMatch(push.paths, CHANGESET_FILE);
  return push?.["paths-ignore"] !== undefined && pathsMatch(push["paths-ignore"], CHANGESET_FILE);
}

/**
 * This function gives a release.yml whose push filter has `.changeset/*.md` as its last path (missesChangesets). A text
 * that already starts for a changeset does not change. For a filter that it cannot edit, it gives a reason and the text
 * as it is.
 */
export function addChangesetFilter(text: string): { text: string; reason?: string } {
  if (!missesChangesets(text)) return { text };
  const lines = text.split(/\r?\n/u);
  const reason = addChangesetPath(lines, () => true);
  if (reason !== undefined) return { text, reason };
  const after = lines.join(text.includes("\r\n") ? "\r\n" : "\n");
  // The new text must be correct YAML, and it must start for a changeset
  const known = parseWorkflow("release.yml", after).faults.length === 0 && !missesChangesets(after);
  return known ? { text: after } : { text, reason: "the fix does not know the form of the push filter" };
}

/** The first day on which a different push filter with no changeset path fails the check. The older checks fail from 2026-12-07. */
export const CHANGESET_FILTER_FAILS_FROM = "2027-01-18";
/** The day of the older checks of the rule. */
const MODE_FAILS_FROM = "2026-12-07";
/** The message of a break of the push filter. The function `decide` knows the break by it. */
const FILTER_MESSAGE = `${RELEASE}: the path filter of on.push leaves .changeset/*.md out, and the repository uses Changesets. A merged changeset starts no release run, so no pull request "Version the packages" opens.`;

export const releaseModeRule: Rule = {
  id: "release-mode",
  failsFrom: MODE_FAILS_FROM,
  title: "A release.yml that calls the build of the template has the job version, which also starts for a drift, its jobs publish and tag skip the mode version, and it starts on a change of .changeset/*.md.",
  reason:
    'From 2026-11-29, the build of the template packs nothing while a changeset waits (the mode "version"). A release.yml with no job version then fails its publish ("Artifact not found for name: release") and opens no pull request "Version the packages", so the repository releases nothing. On 2026-11-30, 48 callers had this form, and three had a changeset that waited. On 2026-12-23, the filter of one repository had only the package.json of each package, so two merges with a changeset started no release run.',
  fix: 'Add the job "version" of the release.yml of the template (reusable-release-version.yml), add "needs.build.outputs.mode != \'version\'" to the conditions of the jobs publish and tag, add ".changeset/*.md" to the paths of on.push, and let the condition of the job version also start on needs.build.outputs.drift.',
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
    if (added.reason === undefined && added.text === text) {
      if (!files.includes(CHANGESET_CONFIG) || !missesChangesets(text)) return [];
      const filtered = addChangesetFilter(text);
      const line = parseWorkflow(RELEASE, text).lines["on.push"];
      return [
        {
          file: RELEASE,
          ...(line === undefined ? {} : { line }),
          message: FILTER_MESSAGE,
          ...(filtered.reason === undefined
            ? { edits: [{ file: RELEASE, before: text, after: filtered.text }] }
            : { fix: `A person must change it, because ${filtered.reason}. Let the filter of on.push start for ".changeset/*.md".` }),
        },
      ];
    }
    const noDrift = hasReleaseMode(text) && !text.includes("needs.build.outputs.drift") && added.text.includes("needs.build.outputs.drift");
    const message = !hasReleaseMode(text)
      ? `${RELEASE} has no job "version", and its jobs publish and tag do not skip the mode "version": a changeset on main stops each release.`
      : noDrift
        ? `${RELEASE}: the job "version" does not start for a drift (needs.build.outputs.drift), so a lock file update of Renovate waits for a person to add a changeset.`
        : `${RELEASE} does not start on a change of .changeset/*.md: a merged changeset opens no pull request "Version the packages" until a package.json changes.`;
    const breaks: Break[] = [
      {
        file: RELEASE,
        message,
        ...(added.reason === undefined ? { edits: [{ file: RELEASE, before: text, after: added.text }] } : { fix: `A person must change it, because ${added.reason}. ${releaseModeRule.fix}` }),
      },
    ];
    return breaks;
  },
  decide(_options, { breaks, today }) {
    const onlyFilter = breaks.every((item) => item.message === FILTER_MESSAGE);
    const day = onlyFilter ? CHANGESET_FILTER_FAILS_FROM : MODE_FAILS_FROM;
    if (today >= day) return undefined;
    return onlyFilter ? `A push filter with no changeset path fails from ${day}.` : `The rule fails from ${day}.`;
  },
};
