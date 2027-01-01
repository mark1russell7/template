// The dist-tag of one publish of the action npm-publish (action.yml). The step reads the packument of the package
// just before the publish, and this file gives the tag from the version and the "latest" of that packument.
//
//   - A pre-release (1.2.0-rc.1) gets "next", as before. It never gets "latest" or "latest-<major>.<minor>".
//   - A version gets "latest" when npm has no "latest" (a first publish), or when it is higher than that "latest".
//   - A version that is not higher gets "latest-<major>.<minor>", and "latest" stays. Two runs can publish in either
//     order, so a lower version that comes after a higher version does not move "latest" back.
//
// The order is the precedence of SemVer 2.0.0 (semver.org, item 11), not the order of the text: 0.1.10 is higher
// than 0.1.9. The pure function distTag has no I/O, so the tests call it directly (.github/actions/npm-publish.test.ts).
// main() reads a packument file and writes one line for the step.
import { readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { compareVersions, parseVersion } from "../changeset-check/versions.ts";

/** The tag of one publish. `supersededBy` is the "latest" of npm when the tag is not "latest" for a release. */
export type TagResult = { readonly tag: string; readonly supersededBy?: string } | { readonly error: string };

/**
 * This function gives the dist-tag of a publish of `version`. `latest` is the "latest" dist-tag of npm,
 * read immediately before the publish, or undefined when npm has none.
 */
export function distTag(version: string, latest: string | undefined): TagResult {
  const own = parseVersion(version);
  if (own === undefined) return { error: `${version} is not a SemVer version.` };
  if (own.prerelease.length > 0) return { tag: "next" };
  if (latest === undefined) return { tag: "latest" };
  const current = parseVersion(latest);
  if (current === undefined) return { error: `The "latest" of npm is ${latest}, which is not a SemVer version, so the step cannot compare ${version} with it.` };
  if (compareVersions(own, current) > 0) return { tag: "latest" };
  return { tag: `latest-${String(own.major)}.${String(own.minor)}`, supersededBy: latest };
}

/** This function gives the "latest" dist-tag of a packument, or undefined. */
export function latestOf(packument: unknown): string | undefined {
  if (packument === null || typeof packument !== "object") return undefined;
  const tags = (packument as { "dist-tags"?: unknown })["dist-tags"];
  if (tags === null || typeof tags !== "object") return undefined;
  const latest = (tags as { latest?: unknown }).latest;
  return typeof latest === "string" ? latest : undefined;
}

/**
 * The step: `node dist-tag.ts <version> <packument file>`. It writes "<tag>" or "<tag> <latest of npm>" to stdout. It
 * gives 1 with the reason on stderr when it cannot decide, so the step publishes nothing with a wrong tag.
 */
export function main(argv: readonly string[] = process.argv.slice(2)): number {
  const [version, file] = argv;
  if (version === undefined || file === undefined) {
    process.stderr.write("Usage: node dist-tag.ts <version> <packument file>\n");
    return 1;
  }
  let packument: unknown;
  try {
    packument = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    process.stderr.write(`The packument ${file} cannot be read: ${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  }
  const result = distTag(version, latestOf(packument));
  if ("error" in result) {
    process.stderr.write(`${result.error}\n`);
    return 1;
  }
  process.stdout.write(`${result.supersededBy === undefined ? result.tag : `${result.tag} ${result.supersededBy}`}\n`);
  return 0;
}

if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) process.exitCode = main();
