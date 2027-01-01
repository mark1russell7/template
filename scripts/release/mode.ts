// The mode of a release run: publish the versions, or open the version pull request of Changesets.
//
//   node scripts/release/mode.ts
//
// The build job of reusable-release-build.yml starts this script before the install. It reads the repository
// (RELEASE_REPO) and writes "mode" to GITHUB_OUTPUT:
//
//   publish  The repository has no .changeset/config.json, or no changeset waits. The release packs and publishes
//            each version that npm does not have, as before this script.
//   version  The repository has .changeset/config.json, and one or more changesets wait. The job "version" of
//            release.yml opens or updates the pull request "Version the packages", and the run publishes nothing.
//            The merge of that pull request removes the changesets, so the run of the merge publishes.
//
// An empty changeset (a front matter with no package) raises no version, so only empty changesets give the mode publish:
// a version pull request would raise nothing, and the next one removes them. A changeset that does not parse counts as
// one that releases, so the version step stops on it.
//
// A changeset that names only packages that changesets does not version (the "ignore" of the config, or private packages
// with "privatePackages" version false) also raises no version, and `changeset version` keeps it for good: without this
// rule it held the mode version for good, and the version pull request was empty (alerts PR 725, 11-30).
//
// A pending changeset is a file .changeset/*.md other than README.md. In the pre mode of Changesets
// (.changeset/pre.json, "mode": "pre"), the version step keeps each changeset and writes its name into pre.json.
// Thus a changeset that pre.json names is not pending. After `changeset pre exit` ("mode": "exit"), the next version
// step reads each changeset again, so each file is pending.
//
// The input mode of reusable-release-build.yml comes in RELEASE_MODE. "auto" (the default) gives the decision above.
// "publish" gives the mode publish also when changesets wait. A caller with its own gate of version commits uses it: the
// run of a version commit publishes the versions of its commit, also when a newer changeset waits at that commit.
//
// The script reads only files. It needs no install, so it starts before the install of the repository.

import { appendFileSync, existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { globToRegExp, parseChangeset } from "../../.github/actions/changeset-check/check.ts";
import { root, workspacePackages } from "./workspace.ts";

/** The two modes of a release run. */
export type ReleaseMode = "publish" | "version";

/** The mode of a run, the pending changesets, and the reason in one line. */
export interface ModeDecision {
  readonly mode: ReleaseMode;
  readonly changesets: readonly string[];
  readonly reason: string;
}

/** This function gives the names (without ".md") that the pre mode of Changesets consumed, or undefined out of pre mode. */
function consumedInPre(dir: string): ReadonlySet<string> | undefined {
  const file = join(dir, "pre.json");
  if (!existsSync(file)) return undefined;
  let pre: unknown;
  try {
    pre = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(`.changeset/pre.json is not JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  const { mode, changesets } = (pre ?? {}) as { readonly mode?: unknown; readonly changesets?: unknown };
  if (mode === "exit") return new Set();
  if (mode !== "pre" || !Array.isArray(changesets) || !changesets.every((name) => typeof name === "string")) {
    throw new Error('.changeset/pre.json must have "mode" "pre" or "exit", and "changesets" as a list of names.');
  }
  return new Set(changesets as string[]);
}

/**
 * This function gives the changesets that wait in a repository, as `.changeset/<file>`, in order. It gives undefined
 * when the repository has no `.changeset/config.json`: then the repository does not use Changesets.
 */
export function pendingChangesetFiles(repo: string): string[] | undefined {
  const dir = join(repo, ".changeset");
  if (!existsSync(join(dir, "config.json"))) return undefined;
  const consumed = consumedInPre(dir) ?? new Set<string>();
  return readdirSync(dir)
    .filter((file) => file.endsWith(".md") && file.toLowerCase() !== "readme.md" && !consumed.has(file.slice(0, -".md".length)))
    .sort()
    .map((file) => `.changeset/${file}`);
}

/** This function gives a list of files for a line of the log: at most 10 files, then a count. */
function listFiles(files: readonly string[]): string {
  return files.length > 10 ? `${files.slice(0, 10).join(", ")} and ${String(files.length - 10)} more` : files.join(", ");
}

/**
 * This function gives the names of the packages that `changeset version` never versions: each package that matches
 * the "ignore" of .changeset/config.json (names or globs), and each private package when "privatePackages" is false or
 * its "version" is false. A config that does not parse gives no name, so the version step stops on it.
 */
export function unversionedPackages(repo: string): ReadonlySet<string> {
  let config: Record<string, unknown>;
  try {
    config = JSON.parse(readFileSync(join(repo, ".changeset", "config.json"), "utf8")) as Record<string, unknown>;
  } catch {
    return new Set();
  }
  const ignore = (Array.isArray(config["ignore"]) ? config["ignore"] : []).filter((x): x is string => typeof x === "string").map(globToRegExp);
  // "privatePackages": false is the short form of { version: false, tag: false }.
  const privatePackages = config["privatePackages"];
  const versionPrivate = privatePackages !== false && (privatePackages as { version?: unknown } | undefined)?.version !== false;
  return new Set(
    workspacePackages(repo)
      .filter(({ manifest }) => ignore.some((re) => re.test(manifest.name)) || (manifest.private === true && !versionPrivate))
      .map(({ manifest }) => manifest.name),
  );
}

/**
 * True when the changeset names a package that `changeset version` versions, or when it does not parse (then the
 * version step stops on it). A name that is not in the workspace also counts, so the version step stops on it.
 */
function releases(repo: string, file: string, unversioned: ReadonlySet<string>): boolean {
  try {
    return Object.keys(parseChangeset(readFileSync(join(repo, file), "utf8"))).some((name) => !unversioned.has(name));
  } catch {
    return true;
  }
}

/** True when the changeset parses and names no package. */
function empty(repo: string, file: string): boolean {
  try {
    return Object.keys(parseChangeset(readFileSync(join(repo, file), "utf8"))).length === 0;
  } catch {
    return false;
  }
}

/** This function gives the mode of a release run of a repository. */
export function releaseMode(repo: string): ModeDecision {
  const changesets = pendingChangesetFiles(repo);
  if (changesets === undefined) {
    return { mode: "publish", changesets: [], reason: "The repository does not use Changesets. The release publishes each version that npm does not have." };
  }
  if (changesets.length === 0) {
    return { mode: "publish", changesets, reason: "No changeset waits. The release publishes each version that npm does not have." };
  }
  const unversioned = unversionedPackages(repo);
  if (!changesets.some((file) => releases(repo, file, unversioned))) {
    if (changesets.every((file) => empty(repo, file))) {
      return {
        mode: "publish",
        changesets,
        reason:
          `Only empty changesets wait: ${listFiles(changesets)}. They raise no version, so the release publishes each version that ` +
          "npm does not have. The next version pull request removes them.",
      };
    }
    const dead = changesets.filter((file) => !empty(repo, file));
    return {
      mode: "publish",
      changesets,
      reason:
        `No changeset raises a version: ${listFiles(changesets)}. ${listFiles(dead)} name only packages that changesets does not ` +
        'version (the "ignore" of .changeset/config.json, or private packages with "privatePackages" version false). ' +
        "changeset version keeps such a file for good, so the release publishes each version that npm does not have. Delete those files.",
    };
  }
  return {
    mode: "version",
    changesets,
    reason:
      `${String(changesets.length)} changesets wait: ${listFiles(changesets)}. The release opens or updates the pull request "Version the packages", ` +
      "and it publishes nothing. The merge of that pull request starts the publish.",
  };
}

/** The values of the input mode of reusable-release-build.yml (RELEASE_MODE). */
export const MODE_INPUTS: readonly string[] = ["auto", "publish"];

/**
 * This function gives the mode of a run for the input mode of reusable-release-build.yml. The input "auto" (or no input)
 * gives the decision of releaseMode. The input "publish" gives the mode publish, also when changesets wait. An unknown
 * input stops the decision.
 */
export function modeForInput(repo: string, input: string | undefined): ModeDecision {
  const value = input === undefined || input.trim() === "" ? "auto" : input.trim();
  if (!MODE_INPUTS.includes(value)) {
    throw new Error(`The input mode "${value}" is not known. Use ${MODE_INPUTS.map((x) => `"${x}"`).join(" or ")}.`);
  }
  if (value === "auto") return releaseMode(repo);
  const changesets = pendingChangesetFiles(repo) ?? [];
  return {
    mode: "publish",
    changesets,
    reason:
      changesets.length === 0
        ? 'The caller gave the input mode "publish". The release publishes each version that npm does not have.'
        : `The caller gave the input mode "publish", so the waiting changesets do not stop the publish: ${listFiles(changesets)}. ` +
          "The release publishes each version that npm does not have. A later run opens the version pull request for them.",
  };
}

/**
 * This function writes the mode to GITHUB_OUTPUT, and the reason to the log and to the summary. It gives the exit code.
 * RELEASE_MODE is the input mode of reusable-release-build.yml ("auto" or "publish").
 */
export function main(repo: string = root, env: Readonly<Record<string, string | undefined>> = process.env): number {
  let decision: ModeDecision;
  try {
    decision = modeForInput(repo, env["RELEASE_MODE"]);
  } catch (error) {
    process.stdout.write(`::error title=Release mode::${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  }
  process.stdout.write(`The release mode is ${decision.mode}. ${decision.reason}\n`);
  const output = env["GITHUB_OUTPUT"];
  if (output) appendFileSync(output, `mode=${decision.mode}\n`);
  const summary = env["GITHUB_STEP_SUMMARY"];
  if (summary) appendFileSync(summary, `Release mode: **${decision.mode}**. ${decision.reason}\n`);
  return 0;
}

if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) process.exitCode = main();
