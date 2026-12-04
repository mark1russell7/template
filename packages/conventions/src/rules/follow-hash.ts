/**
 * The rule `follow-hash`: a source that reads the hash of the address also follows each change of the hash. A second link
 * to the same page in the same tab changes only the hash, and the page does not load again. A page that reads the hash
 * only at its load thus keeps the old view. The function `followHash` of `@mark1russell7/site-pages/chrome` reads the
 * hash at its start and at each `hashchange` event.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { byCode } from "../workspace.ts";
import type { Break, Rule } from "../rule.ts";
import { isConsoleSource, NOT_SOURCE } from "./no-console.ts";

/** A read of the hash of the address: `location.hash` that is not the left side of an assignment. */
const READ = /\blocation\s*\.\s*hash\b(?!\s*=(?!=))/;

/** A line that only carries the hash into a new address of the same page: a call of `replaceState` or `pushState`. */
const CARRY = /\b(?:replaceState|pushState)\s*\(/;

/** A line that is a comment: it starts with `//`, `/*` or `*`. */
const COMMENT = /^\s*(?:\/\/|\/\*|\*)/;

/** A text that follows the changes of the hash: a listener of `hashchange` or `popstate` (also `onhashchange`), or a call of `followHash`. */
const FOLLOWS = /hashchange|popstate|\bfollowHash\s*\(/;

/**
 * This function gives the break of one source file. The break is the first line that reads `location.hash`, when the file
 * does not follow the changes of the hash. A file that follows the changes gives no break. A file that only writes the
 * hash, or only carries it into `history.replaceState`, gives no break too.
 */
export function hashReadBreaks(file: string, text: string): Break[] {
  if (!text.includes("hash") || FOLLOWS.test(text)) return [];
  const lines = text.split(/\r?\n/);
  for (const [index, line] of lines.entries()) {
    if (COMMENT.test(line) || CARRY.test(line) || !READ.test(line)) continue;
    return [
      {
        file,
        line: index + 1,
        message: `${file} reads location.hash only once. A second link to the page in the same tab changes the hash, and the view stays the same.`,
      },
    ];
  }
  return [];
}

export const followHashRule: Rule = {
  id: "follow-hash",
  title: "A source that reads `location.hash` also follows each change of the hash: with `followHash` of `@mark1russell7/site-pages/chrome`, or a listener of `hashchange`.",
  reason:
    "A second link to the same page in the same tab changes only the hash, and the browser does not load the page again. A page that reads the hash only at its load keeps the old view. On 2026-12-03, a docs site kept the panel of the first record after a link to a second record.",
  fix: "Read the hash with followHash(listener) of @mark1russell7/site-pages/chrome. It gives the hash at its start and at each change. A file that reads the hash for a different reason goes in `ignore` with its reason.",
  sources: [
    { repo: "private", rule: "bug-leaves-class-probe", doc: "a decision of direction: each fault leaves a probe of its class. The case is a docs site on 2026-12-03." },
    { repo: "mark1russell7/template", rule: "site-pages releases page", doc: "the inline module of the releases page read the hash only at its load, until the fix of 2026-12-04" },
  ],
  options: {
    skip: { type: "strings", default: NOT_SOURCE, description: "The globs of the files that are not sources: tests, fixtures, scripts, benches and examples." },
  },
  failsFrom: "2026-12-21",
  check(context, options) {
    const files = context.gitFiles();
    if (files === undefined) return { skipped: "the root is not in a git repository" };
    const skip = options["skip"] as readonly string[];
    const breaks: Break[] = [];
    for (const file of files.filter((path) => isConsoleSource(path, skip)).sort(byCode)) {
      let text: string;
      try {
        text = readFileSync(join(context.root, file), "utf8");
      } catch {
        continue;
      }
      breaks.push(...hashReadBreaks(file, text));
    }
    return breaks;
  },
};
