/**
 * The rule `site-check-on`: a repository that deploys a site with the Pages workflow turns on the check of its pages.
 *
 * The rule `site-check-in-ci` holds the job of the check. That job builds the site, but it starts the page check
 * (`site-pages check`) only when `.github/site.json` has `"site-check": true`, and the default is `false`. With
 * `"site-bar": true`, the job opens the pages for the navigation crawl, which does not examine the widths, the schemes or
 * the names of the buttons. Thus a repository can pass that rule with no page check.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { SITE_CONFIG_PATH } from "@mark1russell7/site-pages/config";
import { byCode } from "../workspace.ts";
import type { Rule } from "../rule.ts";
import { WORKFLOW } from "../workflow.ts";
import { PAGES_WORKFLOWS, pagesCalls } from "./pages-site.ts";

/** This function gives the value of `site-check` in the text of a site config, or null for a text that is not a JSON object. */
function siteCheckOf(text: string): { readonly value: unknown } | null {
  try {
    const config: unknown = JSON.parse(text);
    return typeof config === "object" && config !== null && !Array.isArray(config) ? { value: (config as Record<string, unknown>)["site-check"] } : null;
  } catch {
    return null;
  }
}

/** This rule needs `"site-check": true` in the site config of a repository that deploys a site, so each pull request gets the page check. */
export const siteCheckOn: Rule = {
  id: "site-check-on",
  title: 'A repository that deploys a site with the Pages workflow has `"site-check": true` in `.github/site.json`.',
  reason:
    'The job of `reusable-pages-check.yml` starts the page check only with `"site-check": true`. With no such key, the job is green also when a page is wider than a phone or the name of a button leaves out its text. On 2026-12-31, 1 of the 65 public repositories with a site had no page check.',
  fix: 'Add `"site-check": true` to `.github/site.json`, and give the pages to check in `site-check-pages` (CI.md, "The site config"). Start the check on the built site before the merge, and repair the faults that it finds.',
  sources: ["client", "coeval", "vex"].map((repo) => ({ repo, rule: "site-check", doc: ".github/site.json: the key site-check is true, so the page check runs on each pull request" })),
  options: {
    workflows: { type: "strings", default: PAGES_WORKFLOWS, description: "The workflows that deploy a site, without the ref after `@`." },
  },
  failsFrom: "2027-01-25",
  check(context, options) {
    const files = context.gitFiles();
    if (files === undefined) return { skipped: "the root is not in a git repository" };
    const deploys = files
      .filter((path) => WORKFLOW.test(path))
      .sort(byCode)
      .some((file) => pagesCalls(readFileSync(join(context.root, file), "utf8"), options["workflows"] as readonly string[]).some((call) => call.deploys));
    if (!deploys) return { skipped: "no workflow deploys a site with the Pages workflow" };
    if (!files.includes(SITE_CONFIG_PATH)) return { skipped: `the repository has no ${SITE_CONFIG_PATH} (the rule site-check-in-ci reports that)` };
    const text = readFileSync(join(context.root, SITE_CONFIG_PATH), "utf8");
    const config = siteCheckOf(text);
    if (config === null) return { skipped: `${SITE_CONFIG_PATH} is not a JSON object (the rule roadmap-parses reports that)` };
    if (config.value === true) return [];
    const line = text.split("\n").findIndex((each) => each.includes('"site-check"'));
    const state = config.value === undefined ? 'has no "site-check"' : `has "site-check": ${JSON.stringify(config.value)}`;
    return [{ file: SITE_CONFIG_PATH, ...(line < 0 ? {} : { line: line + 1 }), message: `${SITE_CONFIG_PATH} ${state}, so no check of a pull request examines its pages at each width. Set "site-check" to true.` }];
  },
};
