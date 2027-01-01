/** The check of one rule on the files of a test, with no start of git. */
import { join } from "node:path";
import { writeFileSync } from "node:fs";
import type { GitFixtures } from "@mark1russell7/rigor-testkit/git-fixture";
import { defaultOptions } from "../src/config.ts";
import { createContext, parseConfig, type Break, type Options, type Rule } from "../src/index.ts";

/** The files of a repository, by their paths. */
export type Files = Readonly<Record<string, string>>;

/** This function gives the folder of a repository of one package. The cases with the same manifest and files share it. */
export function repositoryOf(repos: GitFixtures, manifest: Readonly<Record<string, unknown>>, files: Files, stage = false): string {
  return repos.shared(JSON.stringify([manifest, files, stage]), () => {
    const root = repos.folder();
    writeFileSync(join(root, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
    repos.write(root, files);
    if (stage) repos.stageAll(root);
    return root;
  });
}

/** This function gives the breaks of a rule, also as the check of the GitHub repository `repository`. The files of the test are the files that git tracks, so the check starts no git. */
export function breaksOnFiles(repos: GitFixtures, rule: Rule, manifest: Readonly<Record<string, unknown>>, files: Files, options: Options = {}, repository?: string): readonly Break[] {
  const root = repositoryOf(repos, manifest, files);
  const context = { ...createContext(root, parseConfig(undefined, []), { env: repository === undefined ? {} : { GITHUB_REPOSITORY: repository } }), gitFiles: () => Object.keys(files), git: () => undefined };
  const outcome = rule.check(context, { ...defaultOptions(rule), ...options });
  if ("skipped" in outcome) throw new Error(outcome.skipped);
  return outcome;
}
