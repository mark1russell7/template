/**
 * The rule `changesets-config`: a repository that publishes to npm from its release workflow uses Changesets. Then a
 * pull request states the kind of its change (a changeset: patch, minor or major), and the release on main computes
 * each version at the merge. A pull request does not set a version number, so a release of main during its CI cannot
 * take the number.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { lineOf, hasFile, type Break, type PackageInfo, type Rule, type RuleContext } from "../rule.ts";
import { isWorkspaceFolder, parseWorkspaceGlobs } from "../workspace.ts";

/** The workspace file of pnpm. Changesets finds its packages with the globs of this file (@manypkg/get-packages). */
export const WORKSPACE_FILE = "pnpm-workspace.yaml";

/**
 * This function gives the text of `pnpm-workspace.yaml` with the glob `"."` as the first item of the block list
 * `packages`. The new item has the indent of the other items. The function gives undefined when the file has no block
 * list `packages`, so a flow list `[...]` gets no edit.
 */
export function withRootGlob(text: string): string | undefined {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((line) => /^packages\s*:\s*(#.*)?$/.test(line));
  if (start < 0) return undefined;
  let indent = "  ";
  for (const line of lines.slice(start + 1)) {
    const item = /^(\s*)-\s/.exec(line);
    if (item) {
      indent = item[1] ?? indent;
      break;
    }
    if (/^\S/.test(line)) break;
  }
  lines.splice(start + 1, 0, `${indent}- "."`);
  return lines.join(eol);
}

/**
 * This function gives the break of a workspace whose globs do not name the root, when the root goes to npm.
 * Changesets takes as packages only the folders of the globs, so it then sees no root package. Then
 * `changeset version` does not raise the version of the root. And `changeset add` stops with "No versionable packages
 * found".
 */
function rootGlobBreak(context: Pick<RuleContext, "root" | "rootPackage">): Break | undefined {
  if (!published(context.rootPackage) || !hasFile(context.root, WORKSPACE_FILE)) return undefined;
  const text = readFileSync(join(context.root, WORKSPACE_FILE), "utf8");
  let globs: string[] | undefined;
  try {
    globs = parseWorkspaceGlobs(text);
  } catch {
    return undefined;
  }
  if (globs === undefined || isWorkspaceFolder(".", globs)) return undefined;
  const after = withRootGlob(text);
  const line = lineOf(text, "packages:");
  return {
    file: WORKSPACE_FILE,
    ...(line === undefined ? {} : { line }),
    message: `The root package goes to npm, and the globs of ${WORKSPACE_FILE} do not name the root. Changesets takes only the folders of the globs as packages, so it does not see the root: the version of the root does not change, and \`changeset add\` stops with "No versionable packages found".`,
    ...(after === undefined ? { fix: `Add the glob "." to the list packages of ${WORKSPACE_FILE}.` } : { edits: [{ file: WORKSPACE_FILE, before: text, after }] }),
  };
}

/** The file of the release workflow that the template gives each repository. */
export const RELEASE_WORKFLOW = ".github/workflows/release.yml";

/** The configuration file of Changesets. The release mode (scripts/release/mode.ts) looks for this file. */
export const CHANGESET_CONFIG = ".changeset/config.json";

/** The CLI that the version job of the release starts (`pnpm exec changeset version`). */
export const CHANGESET_CLI = "@changesets/cli";

/** This function tells if a package goes to npm: it has a name, and it is not private. */
const published = (pkg: PackageInfo): boolean => typeof pkg.manifest["name"] === "string" && pkg.manifest["private"] !== true;

/** This function gives the packages of a repository that go to npm: the root and each package of the workspace. */
export function publishedPackages(context: Pick<RuleContext, "rootPackage" | "packages">): readonly PackageInfo[] {
  return [context.rootPackage, ...context.packages].filter(published);
}

/**
 * This function gives the text of a first `.changeset/config.json`, with public access and the branch main. Its
 * `ignore` holds each private package of the workspace, so that no changeset names it.
 */
export function defaultConfig(context: Pick<RuleContext, "rootPackage" | "packages">): string {
  const ignore = context.packages
    .filter((pkg) => typeof pkg.manifest["name"] === "string" && pkg.manifest["private"] === true)
    .map((pkg) => pkg.manifest["name"] as string)
    .sort();
  const config = {
    $schema: "https://unpkg.com/@changesets/config@3.1.1/schema.json",
    changelog: "@changesets/cli/changelog",
    commit: false,
    fixed: [],
    linked: [],
    access: "public",
    baseBranch: "main",
    updateInternalDependencies: "patch",
    ignore,
  };
  return `${JSON.stringify(config, null, 2)}\n`;
}

/** This function tells if the root `package.json` has the CLI of Changesets in a dependency field. */
function hasCli(rootPackage: PackageInfo): boolean {
  for (const field of ["devDependencies", "dependencies"] as const) {
    const deps = rootPackage.manifest[field];
    if (typeof deps === "object" && deps !== null && CHANGESET_CLI in deps) return true;
  }
  return false;
}

export const changesetsConfig: Rule = {
  id: "changesets-config",
  title: "A repository with a release workflow and a published package has `.changeset/config.json` and the CLI of Changesets.",
  reason:
    "With a version number in each pull request, each release of main during the CI of a pull request takes that number, and the pull request must bump again. On 11-27 alerts PR 634 took 5 CI runs: main took 0.5.7, 0.6.0, 0.6.1 and 0.6.2. With Changesets, a pull request states only the kind of its change, and the release computes the version at the merge. Open pull requests then also change no version, so the pin moves of the template (bump-pins) can go at any time.",
  fix: "Run `conventions fix --rule changesets-config` to write `.changeset/config.json`, then add `@changesets/cli` to the root devDependencies (`pnpm add -Dw @changesets/cli`). From then on, each pull request that changes a published package adds a changeset (`pnpm exec changeset`), and it does not change the version field.",
  sources: [
    { repo: "vex", rule: "changesets", doc: ".changeset/config.json" },
    { repo: "client", rule: "changesets", doc: ".changeset/config.json" },
    { repo: "private", rule: "changesets-default", doc: "a decision of the owner on 2026-11-28, after the 5 CI runs of alerts PR 634" },
  ],
  options: {},
  failsFrom: "2026-12-14",
  check(context) {
    if (!hasFile(context.root, RELEASE_WORKFLOW)) return { skipped: `the repository has no ${RELEASE_WORKFLOW}` };
    if (publishedPackages(context).length === 0) return { skipped: "the repository publishes no package to npm" };
    const breaks: Break[] = [];
    const cli = hasCli(context.rootPackage);
    if (!hasFile(context.root, CHANGESET_CONFIG)) {
      // The config turns the release workflow to its Changesets path, and that path runs the CLI. Thus the fix writes the
      // config only when the root has the CLI: else a fix with no install (the release train, cue#135 on 11-30) breaks the release
      breaks.push({
        file: CHANGESET_CONFIG,
        message: `The repository publishes from ${RELEASE_WORKFLOW}, and it has no ${CHANGESET_CONFIG}. Each pull request then sets a version number, and each release of main during its CI takes that number.`,
        ...(cli
          ? { edits: [{ file: CHANGESET_CONFIG, before: "", after: defaultConfig(context) }] }
          : { fix: `Add ${CHANGESET_CLI} first (\`pnpm add -Dw ${CHANGESET_CLI}\`), then run \`conventions fix --rule changesets-config\`. The fix does not write the config before the CLI is in the install.` }),
      });
    }
    if (!cli) {
      const line = lineOf(context.rootPackage.text, '"devDependencies"');
      breaks.push({
        file: context.rootPackage.file,
        ...(line === undefined ? {} : { line }),
        message: `The root package.json has no ${CHANGESET_CLI}. The version job of the release runs \`pnpm exec changeset version\`, so it needs the CLI in the install.`,
        fix: `Run \`pnpm add -Dw ${CHANGESET_CLI}\`, so that the lockfile has it too.`,
      });
    }
    const rootGlob = rootGlobBreak(context);
    if (rootGlob !== undefined) breaks.push(rootGlob);
    return breaks;
  },
};
