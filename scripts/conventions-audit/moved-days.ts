// The rules whose day `failsFrom` moved, and the day that each repository really has (CI.md, "The audit of the
// conventions check").
//
// A repository runs the rules of its lockfile, not the rules of this checkout. When a rule gets a later day, a
// repository with an older version keeps the older day. The rule `pnpm-install` moved from 2026-12-28 to 2027-01-11 in
// 0.72.0. On 2026-12-25 most repositories still had 0.70.1, so their checks fail on 2026-12-28. The audit read only the
// day of the checkout, and its run was green.
//
// Thus each move of a day has a row here. `rule-compare.ts` fails a pull request that moves a day with no row
// (`movesWithoutRow`).
import { compareVersions, parseVersion } from "../../.github/actions/changeset-check/versions.ts";
import type { Rule } from "../../packages/conventions/src/index.ts";

/** One move of the day of a rule. */
export interface MovedDay {
  readonly rule: string;
  /** The first version of `@mark1russell7/conventions` with the next day. Each version before it has `failsFrom`. */
  readonly before: string;
  /** The day of the versions before `before`, YYYY-MM-DD. */
  readonly failsFrom: string;
}

/** Each move of a day. Remove a row when no lockfile has a version before `before`. */
export const MOVED_DAYS: readonly MovedDay[] = [{ rule: "pnpm-install", before: "0.72.0", failsFrom: "2026-12-28" }];

/**
 * This function gives the rules with the days of an installed version. A rule with two moves gets the day of the first
 * move after the version. With no version, or a version that is not SemVer, each rule keeps the day of the checkout.
 */
export function rulesOfVersion(rules: readonly Rule[], version: string | undefined, moved: readonly MovedDay[] = MOVED_DAYS): readonly Rule[] {
  const installed = version === undefined ? undefined : parseVersion(version);
  if (installed === undefined) return rules;
  const days = new Map<string, MovedDay>();
  for (const move of moved) {
    const before = parseVersion(move.before);
    if (before === undefined) throw new Error(`The row of ${move.rule} in MOVED_DAYS has the version "${move.before}", which is not SemVer.`);
    if (compareVersions(installed, before) >= 0) continue;
    const other = parseVersion(days.get(move.rule)?.before ?? "");
    if (other === undefined || compareVersions(before, other) < 0) days.set(move.rule, move);
  }
  return rules.map((rule) => {
    const move = days.get(rule.id);
    return move === undefined ? rule : { ...rule, failsFrom: move.failsFrom };
  });
}

/**
 * This function gives a message for each day after `today` that a pull request moves with no row in `MOVED_DAYS`. A day
 * in the past needs no row, because the rule fails in each version. A new rule and a rule that goes away have no move.
 */
export function movesWithoutRow(base: readonly Pick<Rule, "id" | "failsFrom">[], next: readonly Pick<Rule, "id" | "failsFrom">[], today: string, moved: readonly MovedDay[] = MOVED_DAYS): string[] {
  const now = new Map(next.map((rule) => [rule.id, rule]));
  return base.flatMap((rule) => {
    const after = now.get(rule.id);
    const old = rule.failsFrom;
    if (after === undefined || old === undefined || old <= today || after.failsFrom === old) return [];
    if (moved.some((move) => move.rule === rule.id && move.failsFrom === old)) return [];
    return [
      `The rule ${rule.id} moves its day from ${old} to ${after.failsFrom ?? "no day"}. A repository with an older version keeps ${old}. Add a row to MOVED_DAYS in scripts/conventions-audit/moved-days.ts, with the next version of conventions as "before".`,
    ];
  });
}
