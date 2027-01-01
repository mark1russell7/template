// The part of the conventions audit that looks at the day `failsFrom` of each rule. `main.ts` gives it the files of each
// repository, and `scripts/workflows/conventions-audit-upcoming.test.ts` tests it.
//
// A rule with a day `failsFrom` warns before the day and fails from the day. The compare of the conventions rules
// (scripts/workflows/rule-compare.ts) runs at the merge of a rule, when its breaks are still warnings, so it passes.
// Thus this part runs each rule whose day is in the next WINDOW_DAYS days over each repository, as the check of the
// repository does on that day. A break that it finds turns the CI of the repository red on the day.
// From FAIL_DAYS days before the day, such a break fails the strict audit.
// A rule with the function `decide` has no one day: it holds the day of each new kind of break itself. `decidedBreaks` finds
// the first day on which the breaks of such a rule fail. The dated steps of the shared CI are in `shared-steps.ts`.
// The day of a rule is the day of the version in the lockfile of the repository (`moved-days.ts`).
import { runChecks, RULES, type Break, type Rule } from "../../packages/conventions/src/index.ts";
import { runGit } from "../../packages/conventions/src/rule.ts";
import { escapeMarkdown, escapeWorkflowData, escapeWorkflowProperty } from "@mark1russell7/text";
import { MOVED_DAYS, rulesOfVersion, type MovedDay } from "./moved-days.ts";

/** The audit looks for the breaks that fail on a day of the next 30 days. */
export const WINDOW_DAYS = 30;

/** From 7 days before the day `failsFrom` of a rule, a break of the rule fails the strict audit. */
export const FAIL_DAYS = 7;

/** The most breaks of one rule in one repository that the summary lists. The report conventions-audit.json has each break. */
export const MAX_LISTED = 100;

/** The most places that an annotation names. */
const MAX_PLACES = 5;

const DAY_MS = 86_400_000;

/** A break of a rule whose day `failsFrom` comes soon, in one repository. */
export interface UpcomingBreak {
  readonly rule: string;
  /** The day from which the break fails the check of the repository, YYYY-MM-DD. */
  readonly failsFrom: string;
  /** The days from the day of the audit to `failsFrom`. It is 0 or less when an installed version already fails. */
  readonly daysLeft: number;
  readonly file: string;
  readonly line: number | null;
  readonly message: string;
}

/** The result of the rules of the window in one repository. */
export interface UpcomingResult {
  /** The repository, as owner/name. */
  readonly repo: string;
  /** The version of `@mark1russell7/conventions` in the lockfile of the repository. Absent when the lockfile gives none. */
  readonly version?: string;
  readonly breaks: readonly UpcomingBreak[];
  /** The rules that did not start or that did not read a part, each with its reason. An example is a rule that reads only the change of a pull request. */
  readonly skipped: readonly { readonly rule: string; readonly reason: string }[];
  /** The rules with no result, each with its reason: the rule threw, or the configuration of the repository does not parse. */
  readonly noRead: readonly string[];
}

/** This function gives the days from `today` to `day`, two days of the form YYYY-MM-DD. A day in the past gives a negative count. */
export const daysUntil = (day: string, today: string): number => Math.round((Date.parse(day) - Date.parse(today)) / DAY_MS);

/** This function gives the day that is `count` days after `day`, in the form YYYY-MM-DD. */
export const dayAfter = (day: string, count: number): string => new Date(Date.parse(day) + count * DAY_MS).toISOString().slice(0, 10);

/** This function tells if a day is after `today`, and at most `WINDOW_DAYS` days after it. */
export const inWindow = (day: string, today: string): boolean => daysUntil(day, today) > 0 && daysUntil(day, today) <= WINDOW_DAYS;

/** This function gives the rules whose day `failsFrom` is in the next `WINDOW_DAYS` days after `today`, in the order of their days. */
export function upcomingRules(today: string, rules: readonly Rule[] = RULES): Rule[] {
  return rules
    .filter((rule) => rule.failsFrom !== undefined && rule.decide === undefined && inWindow(rule.failsFrom, today))
    .sort((a, b) => (a.failsFrom ?? "").localeCompare(b.failsFrom ?? ""));
}

/**
 * This function gives the rules of the window for a repository with the version `version` of the rules. They have the
 * days of that version. A rule whose older day is in the past stays in the list until its new day is in the past.
 */
export function upcomingRulesOf(today: string, version: string | undefined, rules: readonly Rule[] = RULES, moved: readonly MovedDay[] = MOVED_DAYS): Rule[] {
  const own = rulesOfVersion(rules, version, moved);
  const late = own.filter((rule, i) => {
    const day = rules[i]?.failsFrom;
    return rule.failsFrom !== undefined && rule.decide === undefined && rule.failsFrom !== day && daysUntil(rule.failsFrom, today) <= 0 && (day === undefined || daysUntil(day, today) > 0);
  });
  return [...late, ...upcomingRules(today, own)];
}

/**
 * This function makes a git repository of a folder that has the files of a tarball, because many rules read the list of
 * the tracked files. A file that `.gitignore` names is in the tarball only when git tracks it, so the function adds it.
 */
export function trackFiles(root: string): void {
  for (const args of [["init", "--quiet"], ["add", "--all", "--force"]]) {
    if (runGit(root, args) === undefined) throw new Error(`git ${args[0] ?? ""} failed in the files of the repository`);
  }
}

type RuleResult = ReturnType<typeof runChecks>["rules"][number];

/** This function gives the text of a rule that threw. */
const threw = (result: RuleResult): string => `${result.id}: the rule threw: ${result.note ?? ""}`;

/**
 * This function gives the parts that a rule did not examine. The check of the repository passes over a part with no
 * read, so such a part is not a fault of the audit.
 */
const skippedParts = (result: RuleResult): { rule: string; reason: string }[] => [
  ...(result.status === "skipped" ? [{ rule: result.id, reason: result.note ?? "" }] : []),
  ...(result.noRead === undefined ? [] : [{ rule: result.id, reason: `no read of a part: ${result.noRead}` }]),
];

type RunOn = (ids: readonly string[], day: string) => ReturnType<typeof runChecks>["rules"];

/**
 * This function gives the breaks of the rules with the function `decide` that warn today and fail on a day of the window.
 * Such a rule stays red from its first red day, so a search by halves finds that day. A rule that throws on a day is a
 * no-read, as for each other rule.
 */
function decidedBreaks(rules: readonly Rule[], today: string, run: RunOn): Pick<UpcomingResult, "breaks" | "skipped" | "noRead"> {
  const noRead = new Set<string>();
  const failing = (ids: readonly string[], day: string): ReturnType<RunOn> => {
    const results = ids.length === 0 ? [] : run(ids, day);
    for (const result of results) if (result.status === "error") noRead.add(threw(result));
    return results;
  };
  const now = failing(rules.filter((rule) => rule.decide !== undefined).map((rule) => rule.id), today);
  const warned = now.filter((result) => result.status === "warn");
  const red = failing(warned.map((result) => result.id), dayAfter(today, WINDOW_DAYS)).filter((result) => result.status === "break");
  const breaks = red.flatMap((last) => {
    let result = last;
    let warns = 0;
    let fails = WINDOW_DAYS;
    while (fails - warns > 1) {
      const middle = Math.floor((warns + fails) / 2);
      const [next] = failing([last.id], dayAfter(today, middle));
      if (next?.status === "break") {
        result = next;
        fails = middle;
      } else warns = middle;
    }
    return result.breaks.map((item: Break) => ({ rule: last.id, failsFrom: dayAfter(today, fails), daysLeft: fails, file: item.file, line: item.line ?? null, message: item.message }));
  });
  return { breaks, skipped: now.flatMap(skippedParts), noRead: [...noRead] };
}

/**
 * This function runs the rules of the window over the files of one repository at `root`. Each rule runs with its own day
 * `failsFrom` as the day of the check. Thus a break is one that fails on that day: an exception that ends before the day
 * does not hide it, and a rule that only warns on that day gives none. `version` is the version of the rules in the
 * lockfile of the repository. The rules run with the days of that version.
 */
export function upcomingBreaks(repo: string, root: string, today: string, env: Readonly<Record<string, string | undefined>> = {}, rules: readonly Rule[] = RULES, version?: string, moved: readonly MovedDay[] = MOVED_DAYS): UpcomingResult {
  const breaks: UpcomingBreak[] = [];
  const skipped: { rule: string; reason: string }[] = [];
  const noRead: string[] = [];
  const own = rulesOfVersion(rules, version, moved);
  const run: RunOn = (ids, day) => runChecks({ root, rules: own, only: ids, env, today: day }).rules;
  const byDay = Map.groupBy(upcomingRulesOf(today, version, rules, moved), (rule) => rule.failsFrom ?? "");
  for (const [failsFrom, group] of byDay) {
    const ids = group.map((rule) => rule.id);
    let results: ReturnType<typeof runChecks>["rules"];
    try {
      results = run(ids, failsFrom);
    } catch (error) {
      noRead.push(`${ids.join(", ")}: ${error instanceof Error ? error.message : String(error)}`);
      continue;
    }
    for (const result of results) {
      skipped.push(...skippedParts(result));
      if (result.status === "error") noRead.push(threw(result));
      if (result.status !== "break") continue;
      breaks.push(...result.breaks.map((item: Break) => ({ rule: result.id, failsFrom, daysLeft: daysUntil(failsFrom, today), file: item.file, line: item.line ?? null, message: item.message })));
    }
  }
  try {
    const decided = decidedBreaks(own, today, run);
    breaks.push(...decided.breaks);
    skipped.push(...decided.skipped);
    noRead.push(...decided.noRead);
  } catch (error) {
    noRead.push(`the rules that decide their day: ${error instanceof Error ? error.message : String(error)}`);
  }
  breaks.sort((a, b) => a.failsFrom.localeCompare(b.failsFrom));
  return { repo, ...(version === undefined ? {} : { version }), breaks, skipped, noRead };
}

/** This function tells if a break fails the strict audit: its day is `FAIL_DAYS` days away or less. */
export const isDue = (item: UpcomingBreak): boolean => item.daysLeft <= FAIL_DAYS;

/** This function gives the exit code of this part: 1 when the audit is strict and a repository has a break that is due. */
export const upcomingExitCode = (results: readonly UpcomingResult[], strict: boolean): number => (strict && results.some((each) => each.breaks.some(isDue)) ? 1 : 0);

/** This function gives the place of a break, as `file` or `file:line`. */
export const placeOf = (item: UpcomingBreak): string => (item.line === null ? item.file : `${item.file}:${String(item.line)}`);

const days = (count: number): string => `${String(count)} ${count === 1 ? "day" : "days"}`;

/** This function gives the version of a repository, when the day of a break is not the day of the checkout. */
const olderDay = (result: UpcomingResult, item: UpcomingBreak, rules: readonly Rule[]): string => {
  const day = rules.find((rule) => rule.id === item.rule)?.failsFrom;
  return result.version === undefined || day === undefined || day === item.failsFrom ? "" : `, the day of the installed ${result.version} (${day} in a newer version)`;
};

/** This function gives the breaks of a repository by rule, in the order of the days. */
const byRule = (result: UpcomingResult): [string, UpcomingBreak[]][] => [...Map.groupBy(result.breaks, (item) => item.rule)];

/**
 * This function gives the Markdown summary. It has the rules of the window, then a table with the count of the breaks of
 * each rule in each repository. Then each repository has a folded list with the rule, the file and the line of each break.
 */
export function renderUpcoming(results: readonly UpcomingResult[], rules: readonly Rule[], today: string, all: readonly Rule[] = RULES): string[] {
  const broken = results.filter((each) => each.breaks.length > 0);
  const out = [`## Rules that fail in the next ${String(WINDOW_DAYS)} days: ${String(broken.length)} of ${String(results.length)} repositories still break one`, ""];
  if (rules.length === 0 && broken.length === 0) return [...out, `No rule has a day \`failsFrom\` in the ${String(WINDOW_DAYS)} days after ${today}.`, ""];
  const named = rules.length === 0 ? "none with the days of this checkout" : rules.map((rule) => `\`${rule.id}\` (${rule.failsFrom ?? ""})`).join(", ");
  out.push(`The rules: ${named}. From ${String(FAIL_DAYS)} days before its day, a break fails the scheduled run.`, "");
  if (broken.length > 0) {
    out.push("| Repository | Rule | Breaks | Fails from |", "| --- | --- | ---: | --- |");
    for (const result of broken) {
      for (const [rule, items] of byRule(result)) {
        const first = items[0] as UpcomingBreak;
        out.push(`| ${escapeMarkdown(result.repo)} | \`${rule}\` | ${String(items.length)} | ${first.failsFrom} (${days(first.daysLeft)}${isDue(first) ? ", **due**" : ""})${escapeMarkdown(olderDay(result, first, all))} |`);
      }
    }
    out.push("");
    for (const result of broken) {
      out.push(`<details><summary>${result.repo}: ${String(result.breaks.length)} breaks</summary>`, "");
      for (const [rule, items] of byRule(result)) {
        for (const item of items.slice(0, MAX_LISTED)) out.push(`- \`${rule}\` ${escapeMarkdown(placeOf(item))}: ${escapeMarkdown(item.message)}`);
        if (items.length > MAX_LISTED) out.push(`- \`${rule}\`: ${String(items.length - MAX_LISTED)} more breaks, in the artifact`);
      }
      out.push("", "</details>", "");
    }
  }
  const skips = Map.groupBy(results.flatMap((each) => each.skipped), (each) => `\`${each.rule}\`: ${escapeMarkdown(each.reason)}`);
  for (const [text, each] of skips) out.push(`- Not examined in ${String(each.length)} of ${String(results.length)} repositories: ${text}`);
  return [...out, ...(skips.size > 0 ? [""] : [])];
}

/**
 * This function gives one GitHub annotation for each repository with a break: an error when a break is due, else a
 * warning. It names each rule with its day and its first places. GitHub shows only 10 errors of a step, so a repository
 * gets one line, and the errors come first. A break with the older day of an installed version names that version.
 */
export function upcomingAnnotations(results: readonly UpcomingResult[], all: readonly Rule[] = RULES): string[] {
  return results
    .filter((each) => each.breaks.length > 0)
    .sort((a, b) => Number(b.breaks.some(isDue)) - Number(a.breaks.some(isDue)))
    .map((each) => {
      const parts = byRule(each).map(([rule, items]) => {
        const places = items.slice(0, MAX_PLACES).map(placeOf).join(", ");
        const more = items.length > MAX_PLACES ? ` and ${String(items.length - MAX_PLACES)} more` : "";
        const first = items[0] as UpcomingBreak;
        const when = first.daysLeft > 0 ? `fails from ${first.failsFrom}, in ${days(first.daysLeft)}` : `fails since ${first.failsFrom}`;
        return `${rule} (${when}${olderDay(each, first, all)}) at ${places}${more}`;
      });
      const level = each.breaks.some(isDue) ? "error" : "warning";
      return `::${level} title=${escapeWorkflowProperty(`Rule with a day: ${each.repo}`)}::${escapeWorkflowData(`${each.repo} still breaks ${parts.join("; ")}. Fix each break before the day, or its check fails from the day.`)}`;
    });
}
