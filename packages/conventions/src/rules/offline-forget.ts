/**
 * The rule `offline-forget`: a site that builds with `siteOffline` of `@mark1russell7/site-pages/offline` calls
 * `watchOfflineForget` of `@mark1russell7/site-pages/chrome`.
 *
 * The worker of `siteOffline` can remove the offline copy of a visitor, and it tells the open pages. A page that does not
 * read the message writes no log record and no count. Then the owner of the site does not see the removals.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { codePackages, DEPENDENCY_FIELDS, specifiersOf, type Break, type PackageInfo, type Rule } from "../rule.ts";
import { byCode } from "../workspace.ts";
import { applyKnown, KNOWN_OPTION, packageKey } from "./known-packages.ts";
import { isTestFile } from "./tsconfig-test.ts";

/** The source files that can hold a call: scripts, and the pages with a script in them. */
const SOURCE = /\.(?:[cm]?[jt]s|[jt]sx|html|mdx|vue|svelte)$/u;

/** The comments of a line: the whole line, or its end after a space. An address keeps its `//`. */
const COMMENT = /^\s*(?:\/\/|\/\*|\*).*$|\s\/\/.*$/gmu;

/** This function gives the pattern of a static or a dynamic import of names from an entry of site-pages. */
const importOf = (entry: string): RegExp => new RegExp(`\\bimport\\s*\\{([^}]*)\\}\\s*from\\s*["']@mark1russell7/site-pages/${entry}["']|\\{([^}]*)\\}\\s*=\\s*await\\s+import\\(\\s*["']@mark1russell7/site-pages/${entry}["']`, "gu");
const OFFLINE = importOf("offline");
const CHROME = importOf("chrome");

/** This function gives the line (from 1) of the first call of `name` in a text that imports it with `imports`, or undefined. */
export function lineOfCall(source: string, imports: RegExp, name: string): number | undefined {
  // The pattern keeps the line breaks, so each line keeps its number
  const code = source.replace(COMMENT, "");
  for (const match of code.matchAll(imports)) {
    for (const item of (match[1] ?? match[2] ?? "").split(",")) {
      const [imported = "", local = imported] = item.trim().split(/\s+as\s+|\s*:\s*/u);
      if (imported !== name) continue;
      const call = new RegExp(`(?<![\\w$.])${local.replaceAll("$", "\\$")}\\s*\\(`, "u").exec(code);
      if (call !== null) return code.slice(0, call.index).split("\n").length;
    }
  }
  return undefined;
}

export const offlineForget: Rule = {
  id: "offline-forget",
  title: "A site that builds with `siteOffline` calls `watchOfflineForget`, so each removal of its offline copy gives a log record and a count.",
  reason:
    "The offline worker removes the copy of a visitor and its own registration when the home page is gone. On 2026-12-23, a site used siteOffline and no page of it read the message of the worker. A wrong status of a deploy then removes the offline copy of each visitor, and no signal records it.",
  fix: "Call watchOfflineForget(offlineForgetTelemetry({ logger, meter })) of @mark1russell7/site-pages/chrome in the script of the page, with the logger and the meter of @mark1russell7/otel-ts. site-pages has the two functions from 0.10.0. Until then, add the package to the option known with the id of the tracker item.",
  sources: [{ repo: "private", rule: "offline-forget", doc: "a decision of 2026-12-12: no path of the offline worker removes data of a visitor with no log record and no metric" }],
  options: { known: KNOWN_OPTION },
  failsFrom: "2027-01-15",
  check(context, options) {
    const files = context.gitFiles();
    if (files === undefined) return { skipped: "the root is not in a git repository" };
    const all = codePackages(context);
    // The longest folder that holds a file is its package
    const folders = all.map((info) => info.folder).sort((a, b) => b.length - a.length);
    const offline = new Map<string, { readonly file: string; readonly line: number }>();
    const watched = new Set<string>();
    for (const file of files.filter((path) => SOURCE.test(path) && !isTestFile(path)).sort(byCode)) {
      const folder = folders.find((each) => each === "" || file.startsWith(`${each}/`));
      if (folder === undefined) continue;
      let text: string;
      try {
        text = readFileSync(join(context.root, file), "utf8");
      } catch {
        continue;
      }
      if (!text.includes("@mark1russell7/site-pages/")) continue;
      const line = lineOfCall(text, OFFLINE, "siteOffline");
      if (line !== undefined && !offline.has(folder)) offline.set(folder, { file, line });
      if (lineOfCall(text, CHROME, "watchOfflineForget") !== undefined) watched.add(folder);
    }
    const byName = new Map(all.map((info) => [String(info.manifest["name"]), info]));
    /** The site calls the function, or a package of the workspace that the site depends on calls it. */
    const watches = (info: PackageInfo): boolean =>
      watched.has(info.folder) || DEPENDENCY_FIELDS.some((field) => specifiersOf(info.manifest, field).some(([name]) => watched.has(byName.get(name)?.folder ?? "?")));
    const byPackage = new Map<string, readonly Break[]>();
    for (const info of all) {
      const use = offline.get(info.folder);
      byPackage.set(
        packageKey(info),
        use === undefined || watches(info) ? [] : [{ ...use, message: `${packageKey(info)} builds with siteOffline, and no file of it calls watchOfflineForget of @mark1russell7/site-pages/chrome. A removal of the offline copy gives no signal.` }],
      );
    }
    return applyKnown("offline-forget", options, context.rootPackage.text, byPackage);
  },
};
