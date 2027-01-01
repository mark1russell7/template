// The part of the conventions audit for the checks of a built site (`site-pages check` and `site-pages nav`) with a day.
// `main.ts` uses it, and `scripts/workflows/conventions-audit-steps.test.ts` tests it.
//
// The audit builds no site, so it cannot tell which sites such a check turns red. It names the checks of the window and
// the repositories whose CI starts them. Thus a day does not come with no word. The output of the site check in the CI of
// a repository already has each problem as a warning.
import { escapeMarkdown } from "@mark1russell7/text";
import { CHECKS } from "../../packages/site-pages/src/check/check-days.ts";
import { LABELS_FAILS_FROM } from "../../packages/site-pages/src/check/labels.ts";
import { NOT_FOUND_FAILS_FROM } from "../../packages/site-pages/src/check/not-found.ts";
import { NO_SCRIPT_FAILS_FROM } from "../../packages/site-pages/src/check/noscript-mode.ts";
import { WIDE_FONT_FAILS_FROM } from "../../packages/site-pages/src/check/wide-font.ts";
import { parseWorkflow } from "../../packages/conventions/src/workflow.ts";
import type { WorkflowFile } from "./conventions-audit.ts";
import type { OpenPart } from "./items.ts";
import { inWindow } from "./upcoming.ts";

/** Each check of a built site with a day, by its id. */
export const SITE_DAYS: Readonly<Record<string, string>> = {
  ...Object.fromEntries(Object.entries(CHECKS).flatMap(([id, check]) => (check.failsFrom === undefined ? [] : [[id, check.failsFrom]]))),
  "no-script": NO_SCRIPT_FAILS_FROM,
  labels: LABELS_FAILS_FROM,
  "not-found": NOT_FOUND_FAILS_FROM,
  "wide-font": WIDE_FONT_FAILS_FROM,
};

/** The workflow and the actions of the template that start the check of a built site. */
const SITE_CHECKS = ["mark1russell7/template/.github/workflows/reusable-pages.yml", "mark1russell7/template/.github/actions/pages-build", "mark1russell7/template/.github/actions/site-check"];

/** This function tells if a workflow of the repository `repo` starts the check of a built site. A local call (`./`) is a call of the repository itself. */
export function startsSiteCheck(workflows: readonly WorkflowFile[], repo: string): boolean {
  const called = (uses: string): string => (uses.startsWith("./") ? `${repo}/${uses.slice(2)}` : uses).toLowerCase();
  return workflows.some(({ file, text }) => parseWorkflow(file, text).jobs.some((job) => job.if.trim() !== "false" && [job.uses, ...job.steps.map((step) => step.uses)].some((uses) => SITE_CHECKS.includes(called(uses)))));
}

/** This function gives one open part for each day of the window, with the repositories that have a site. */
export function siteDays(repos: readonly string[], today: string, days: Readonly<Record<string, string>> = SITE_DAYS): OpenPart[] {
  if (repos.length === 0) return [];
  const ofDay = Map.groupBy(Object.entries(days).filter(([, day]) => inWindow(day, today)), ([, day]) => day);
  return [...ofDay].sort(([a], [b]) => a.localeCompare(b)).map(([day, checks]) => ({
    what: `The site check, from ${day} (${checks.map(([id]) => id).sort().join(", ")}): the audit builds no site`,
    repos: [...repos].sort(),
  }));
}

/** This function gives the Markdown section of the site checks that come, or nothing when none comes. */
export function renderSiteDays(parts: readonly OpenPart[]): string[] {
  if (parts.length === 0) return [];
  return [
    "## Checks of a built site with a day: not examined",
    "",
    "The audit builds no site. Look for the warnings of the site check in the CI of these repositories.",
    "",
    ...parts.map((part) => `- ${escapeMarkdown(part.what)}. Repositories: ${part.repos.map((repo) => escapeMarkdown(repo)).join(", ")}`),
    "",
  ];
}
