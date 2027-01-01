// The part of the conventions audit that lists the installed version of the rules of each repository. `main.ts` gives it
// the results of `upcoming.ts`, and `scripts/workflows/conventions-audit-upcoming.test.ts` tests it.
//
// A new rule protects a repository only from the bump that installs it. A release of the rules with no bump looks done,
// and nothing told which repositories stay behind. Thus the summary shows the versions, the oldest first.
import { compareVersions, parseVersion } from "../../.github/actions/changeset-check/versions.ts";
import { escapeMarkdown } from "@mark1russell7/text";
import { MOVED_DAYS, type MovedDay } from "./moved-days.ts";
import type { UpcomingResult } from "./upcoming.ts";

/** One installed version, and the repositories with it. */
export interface InstalledVersion {
  readonly version: string;
  /** The repositories, as owner/name, in the order of their names. */
  readonly repos: readonly string[];
  /** The rules that have an older day in this version than in the checkout. */
  readonly olderDays: readonly string[];
}

/** The installed versions, the oldest first, and the repositories whose lockfile gives none. */
export interface InstalledVersions {
  readonly versions: readonly InstalledVersion[];
  readonly none: readonly string[];
}

/** This function groups the repositories by the version of the rules in their lockfiles. The order is the precedence of SemVer, the oldest first. */
export function installedVersions(results: readonly Pick<UpcomingResult, "repo" | "version">[], moved: readonly MovedDay[] = MOVED_DAYS): InstalledVersions {
  const byName = [...results].sort((a, b) => a.repo.localeCompare(b.repo));
  const parsed = byName.flatMap((each) => {
    const version = each.version === undefined ? undefined : parseVersion(each.version);
    return each.version === undefined || version === undefined ? [] : [{ repo: each.repo, text: each.version, version }];
  });
  const versions = [...Map.groupBy(parsed, (each) => each.text)]
    .map(([text, group]) => ({ text, group, version: (group[0] as (typeof parsed)[number]).version }))
    .sort((a, b) => compareVersions(a.version, b.version))
    .map(({ text, group, version }) => {
      const older = moved.filter((move) => {
        const before = parseVersion(move.before);
        return before !== undefined && compareVersions(version, before) < 0;
      });
      return { version: text, repos: group.map((each) => each.repo), olderDays: [...new Set(older.map((move) => move.rule))] };
    });
  const read = new Set(parsed.map((each) => each.repo));
  return { versions, none: byName.filter((each) => !read.has(each.repo)).map((each) => each.repo) };
}

/** This function gives the Markdown section of the installed versions: one row for each version, the oldest first. */
export function renderVersions(results: readonly Pick<UpcomingResult, "repo" | "version">[], moved: readonly MovedDay[] = MOVED_DAYS): string[] {
  const { versions, none } = installedVersions(results, moved);
  const count = versions.reduce((sum, each) => sum + each.repos.length, 0);
  const out = [`## Installed versions of the rules: ${String(count)} of ${String(results.length)} repositories have one`, ""];
  if (versions.length > 0) {
    out.push("| Version | Repositories | Rules with an older day | Names |", "| --- | ---: | --- | --- |");
    for (const each of versions) out.push(`| \`${each.version}\` | ${String(each.repos.length)} | ${each.olderDays.map((rule) => `\`${rule}\``).join(", ")} | ${each.repos.map((repo) => escapeMarkdown(repo)).join(", ")} |`);
    out.push("");
  }
  if (none.length > 0) out.push(`- With no version in \`pnpm-lock.yaml\`: ${none.map((repo) => escapeMarkdown(repo)).join(", ")}`, "");
  return out;
}
