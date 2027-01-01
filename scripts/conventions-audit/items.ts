// The items of the conventions audit: one piece of work for each repository that a dated rule turns red in the next days.
// `main.ts` writes them, `issue.ts` keeps them in one issue, and `scripts/workflows/conventions-audit-items.test.ts` tests them.
//
// The summary of a run is a text that a person must open. An item is data: it has the repository, the first day and the
// places, so a tracker or an issue can take it before the day comes.
import { type UpcomingBreak, type UpcomingResult, WINDOW_DAYS, daysUntil, placeOf } from "./upcoming.ts";

/** The format of the file `dated-items.json`. */
export const ITEMS_FORMAT = "dated-items/1";

/** The most places of one rule that an item names. The report conventions-audit.json has each place. */
export const ITEM_PLACES = 3;

/** The most characters of the text of the issue. GitHub refuses a text of more than 65,536 characters. */
export const ISSUE_LIMIT = 60_000;

/** The breaks of one rule, or of one step of the shared CI, in an item. */
export interface ItemRule {
  readonly rule: string;
  /** The day from which the breaks fail the CI of the repository, YYYY-MM-DD. */
  readonly failsFrom: string;
  readonly breaks: number;
  /** The first places, as `file` or `file:line`. */
  readonly places: readonly string[];
}

/** One piece of work: a repository that must change before a day. */
export interface DatedItem {
  /** The id stays the same from day to day, so a reader can find the item of yesterday: `owner/name`. */
  readonly id: string;
  /** The first day on which the CI of the repository turns red, YYYY-MM-DD. */
  readonly due: string;
  readonly title: string;
  readonly rules: readonly ItemRule[];
}

/** A dated check that the audit does not examine in some repositories. They can turn red with no item. */
export interface OpenPart {
  /** The check, its day and the reason. */
  readonly what: string;
  readonly repos: readonly string[];
}

/** The content of the file `dated-items.json`. */
export interface DatedItems {
  readonly format: typeof ITEMS_FORMAT;
  readonly today: string;
  readonly windowDays: number;
  readonly items: readonly DatedItem[];
  /** The repositories with a part that the audit could not read. They can have work that no item tells. */
  readonly notRead: readonly string[];
  /** The dated checks that the audit cannot examine. An open part keeps the issue open, and it does not fail the audit. */
  readonly open: readonly OpenPart[];
}

/** This function gives one item for each repository with a break, in the order of the first days. */
export function datedItems(results: readonly Pick<UpcomingResult, "repo" | "breaks">[], today: string, notRead: readonly string[] = [], open: readonly OpenPart[] = []): DatedItems {
  const items = results
    .filter((each) => each.breaks.length > 0)
    .map((each): DatedItem => {
      // One rule can have two days in one repository: each day is a row of its own
      const rules = [...Map.groupBy(each.breaks, (item) => `${item.failsFrom} ${item.rule}`).values()]
        .map((group): ItemRule => {
          const first = group[0] as UpcomingBreak;
          return { rule: first.rule, failsFrom: first.failsFrom, breaks: group.length, places: [...new Set(group.map(placeOf))].slice(0, ITEM_PLACES) };
        })
        .sort((a, b) => a.failsFrom.localeCompare(b.failsFrom) || a.rule.localeCompare(b.rule));
      const due = rules[0]?.failsFrom ?? today;
      return { id: each.repo, due, title: `${each.repo} ${due > today ? "turns red on" : "is red since"} ${due}: ${rules.map((rule) => rule.rule).join(", ")}`, rules };
    })
    .sort((a, b) => a.due.localeCompare(b.due) || a.id.localeCompare(b.id));
  return { format: ITEMS_FORMAT, today, windowDays: WINDOW_DAYS, items, notRead, open };
}

/** This function gives a text as a code span, so GitHub reads no mention and no link in it. */
const code = (text: string): string => `\`${text.replace(/`/g, "'").replace(/\s+/g, " ")}\``;

/** This function gives the title and the text of the issue. The text stays under `ISSUE_LIMIT`, and it tells how many items it leaves out. */
export function issueText(list: DatedItems, run = ""): { readonly title: string; readonly body: string } {
  const head = [
    `The CI of each repository of this list turns red on the day of its first row. When that day is in the past, the CI is red now. The audit looked ${String(list.windowDays)} days ahead on ${list.today}.`,
    "",
    "The daily conventions audit writes this text again. It closes the issue when no repository is left.",
    ...(run === "" ? [] : ["", `The run: ${run}`]),
    ...(list.notRead.length === 0 ? [] : ["", `Not read, so this list can miss work: ${list.notRead.map(code).join(", ")}`]),
    ...(list.open.length === 0 ? [] : ["", "Not examined, so these repositories can also turn red:", "", ...list.open.map((part) => `- ${code(part.what)}: ${part.repos.map(code).join(", ")}`)]),
    "",
  ];
  const parts = list.items.map((item) =>
    [
      `### ${item.id}: ${item.due} (${item.due > list.today ? `${String(daysUntil(item.due, list.today))} days` : "red now"})`,
      "",
      ...item.rules.map((rule) => `- [ ] ${code(rule.rule)} from ${rule.failsFrom}, ${String(rule.breaks)} ${rule.breaks === 1 ? "break" : "breaks"}: ${rule.places.map(code).join(", ")}${rule.breaks > rule.places.length ? " and more" : ""}`),
      "",
    ].join("\n"),
  );
  let body = head.join("\n").slice(0, ISSUE_LIMIT / 2);
  let shown = 0;
  for (const part of parts) {
    if (body.length + part.length + 1 > ISSUE_LIMIT - 200) break;
    body += `\n${part}`;
    shown += 1;
  }
  if (shown < parts.length) body += `\n${String(parts.length - shown)} more repositories are in the file dated-items.json of the artifact conventions-audit.\n`;
  const count = list.items.length;
  const red = list.items.filter((item) => item.due <= list.today).length;
  if (red > 0) return { title: `Dated rules: ${String(red)} ${red === 1 ? "repository is" : "repositories are"} red now, and ${String(count - red)} more in the next ${String(list.windowDays)} days`, body };
  return { title: `Dated rules: ${String(count)} ${count === 1 ? "repository turns" : "repositories turn"} red in the next ${String(list.windowDays)} days`, body };
}
