/**
 * The rule `release-break-mark`: a release that the version rule makes a break has a break mark in its changelog
 * section. The two marks are the heading `### Breaking` and the words "has breaking changes". The test is
 * `changelogFaults` of `@mark1russell7/site-pages`, the same code that a release page uses to count breaks, so the
 * rule and the page agree.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { changelogFaults, changelogVersions } from "@mark1russell7/site-pages";
import { versionedPackages, type Break, type Rule } from "../rule.ts";
import { globToRegExp } from "../workspace.ts";
import { CHANGESET_CONFIG } from "./changesets-config.ts";

/** This function gives the line (from 1) of the heading of a version section, or 1 when the file has no such heading. */
export function sectionLine(text: string, version: string): number {
  const lines = text.split(/\r?\n/);
  const index = lines.findIndex((line) => {
    if (!line.startsWith("##") || line.startsWith("###")) return false;
    const heading = line.slice(2).trim().replace(/^\[/, "").replace(/^v/, "");
    return heading === version || heading.startsWith(`${version}]`) || heading.startsWith(`${version} `);
  });
  return index < 0 ? 1 : index + 1;
}

/**
 * This function gives a test for the npm names of the packages that Changesets raises together. The names and the globs come
 * from the fields `fixed` and `linked` of `.changeset/config.json`. A text that does not read as a configuration has no group.
 */
export function raisedTogether(config: string): (name: string) => boolean {
  let value: unknown;
  try {
    value = JSON.parse(config);
  } catch {
    return () => false;
  }
  if (typeof value !== "object" || value === null) return () => false;
  const { fixed, linked } = value as { readonly fixed?: unknown; readonly linked?: unknown };
  const names = [fixed, linked].flatMap((groups) => (Array.isArray(groups) ? (groups as readonly unknown[]).flat() : [])).filter((name): name is string => typeof name === "string");
  const tests = names.map((name) => globToRegExp(name));
  return (name) => tests.some((test) => test.test(name));
}

export const releaseBreakMark: Rule = {
  id: "release-break-mark",
  title:
    "A release section of a changelog that the version rule makes a break has a break mark: the heading `### Breaking` or the words \"has breaking changes\". By default the rule reads the newest section of each changelog. With the option `from`, it reads each section of that version and newer.",
  reason:
    "On 2026-11-05 the page of packing counted too few breaking releases, because its reader looked for words that those releases did not use. A read of 16 public changelogs found 441 of 4,753 sections with a raise of MINOR and no break mark. A person or a program that reads a changelog needs one fixed mark to tell a breaking release from the others.",
  fix: "Add the heading `### Breaking` to the section, with the break under it, or write the words \"has breaking changes\" in its first statement. With Changesets, name the change in the changeset text. A package that `.changeset/config.json` names in `fixed` or `linked` needs no mark for a section with no change or with only PATCH changes. A group that Changesets does not hold sets the option `fixedGroup`.",
  sources: [
    { repo: "packing", rule: "changelog", doc: "the page of releases undercounted its breaking releases (packing #350)" },
    { repo: "template", rule: "site-pages", doc: "changelogFaults and sectionMarksBreak (template #183)" },
    { repo: "release-train", rule: "changeset", doc: "the train writes 'This release has breaking changes.' in each changeset with a break" },
  ],
  options: {
    file: { type: "string", default: "CHANGELOG.md", description: "The name of the changelog in the folder of each package." },
    from: { type: "string", default: "", description: "The oldest version to read. With no value, the rule reads only the newest section of each changelog, so no old section needs a rewrite." },
    fixedGroup: { type: "boolean", default: false, description: "When true, a section with no change or with only PATCH changes has no fault in each package, because its raise comes from another package of a fixed group. The rule finds the groups `fixed` and `linked` of Changesets without this option." },
  },
  failsFrom: "2027-01-18",
  check(context, options) {
    const name = String(options["file"]);
    const from = String(options["from"]);
    const fixedGroup = options["fixedGroup"] === true;
    const config = join(context.root, CHANGESET_CONFIG);
    const grouped = raisedTogether(existsSync(config) ? readFileSync(config, "utf8") : "");
    const breaks: Break[] = [];
    let found = 0;
    for (const pkg of versionedPackages(context)) {
      const file = pkg.folder === "" ? name : `${pkg.folder}/${name}`;
      if (!existsSync(join(context.root, file))) continue;
      found += 1;
      const text = readFileSync(join(context.root, file), "utf8");
      const newest = changelogVersions(text)[0];
      let faults;
      try {
        faults = changelogFaults(text, { ...(from === "" ? {} : { from }), fixedGroup: fixedGroup || grouped(String(pkg.manifest["name"])) });
      } catch (error) {
        if (error instanceof RangeError) return { skipped: `the option from is not a version: ${from}` };
        throw error;
      }
      for (const fault of faults) {
        if (fault.kind !== "break-unmarked" || (from === "" && fault.version !== newest)) continue;
        breaks.push({
          file,
          line: sectionLine(text, fault.version),
          message: `${file} section ${fault.version} is a break by the version rule, and it has no break mark. Add the heading "### Breaking" or the words "has breaking changes".`,
        });
      }
    }
    if (found === 0) return { skipped: `no package with a release version has a file ${name}` };
    return breaks;
  },
};
