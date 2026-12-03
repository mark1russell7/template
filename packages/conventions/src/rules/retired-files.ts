/**
 * The rule `retired-files`: a repository keeps no file that the template gave to each repository and gives no more.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { RETIRED_FILES } from "../retired.ts";
import type { Break, Rule } from "../rule.ts";

export const retiredFiles: Rule = {
  id: "retired-files",
  title: "A repository keeps no file that the template gave to each repository and gives no more (`RETIRED_FILES`).",
  reason:
    "The template gave each repository the callers of the AI review and their docs. A pull request from a fork gets no API key, so these callers do not review an outside pull request. Each review that runs uses an API key that costs money. A retired file that stays gives a review or a note on each pull request, and Renovate moves its pins each week.",
  fix: "Delete the file. The template sync of the release train deletes each retired file in its pull request.",
  sources: [
    { repo: "canon", rule: "ai-review-off", doc: "a pull request of 2026-12-03 deleted the two callers and the two docs" },
    { repo: "private", rule: "ai-review-off", doc: "the decision of the owner on 2026-12-03: the AI review does not scale for public repositories" },
  ],
  options: {},
  failsFrom: "2026-12-31",
  check(context) {
    const breaks: Break[] = [];
    for (const file of RETIRED_FILES) {
      if (!existsSync(join(context.root, file.path))) continue;
      breaks.push({ file: file.path, message: `${file.path} is a retired file of the template (since ${file.since}). ${file.reason} Delete the file.` });
    }
    return breaks;
  },
};
