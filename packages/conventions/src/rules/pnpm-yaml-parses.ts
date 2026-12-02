/**
 * The rule `pnpm-yaml-parses`: each file `pnpm-lock.yaml` and each file `pnpm-workspace.yaml` parses as YAML, with no
 * duplicate key.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { byCode } from "../workspace.ts";
import type { Break, Rule } from "../rule.ts";
import { yamlFaults } from "../workflow.ts";

/** A YAML file that pnpm reads: a lockfile or a workspace file, in the root or in a folder. */
export const PNPM_YAML: RegExp = /(?:^|\/)pnpm-(?:lock|workspace)\.yaml$/;

export const pnpmYamlParses: Rule = {
  id: "pnpm-yaml-parses",
  title: "Each file `pnpm-lock.yaml` and `pnpm-workspace.yaml` parses as YAML, with no duplicate key.",
  reason:
    "Git merges two branches that add the same package to the lockfile with no conflict, and the result can hold the block of the package two times. pnpm then refuses the lockfile (`ERR_PNPM_BROKEN_LOCKFILE`, duplicate mapping key), and each install of CI fails. On 2026-12-02 a merge of main gave a lockfile two blocks of one package, and the pre-push checks passed.",
  fix: "Remove the second copy of each duplicate key, in `packages:` and in `snapshots:`. Then check the file with `pnpm install --frozen-lockfile --lockfile-only --ignore-scripts`.",
  sources: [
    { repo: "private", rule: "pnpm-yaml-parses", doc: "a merge of 2026-12-02: two equal blocks of one package in packages and in snapshots, ERR_PNPM_BROKEN_LOCKFILE in CI" },
    { repo: "template", rule: "frozen-lockfile", doc: "reusable-ci.yml and ci.yml install with pnpm install --frozen-lockfile, so a lockfile that does not parse stops the install" },
    { repo: "client", rule: "frozen-lockfile", doc: "ci.yml starts its jobs with pnpm install --frozen-lockfile (3 times), and nightly.yml too" },
    { repo: "Vex", rule: "frozen-lockfile", doc: "ci.yml calls reusable-ci.yml of the template and starts its own jobs with pnpm install --frozen-lockfile" },
  ],
  options: {},
  failsFrom: "2026-12-16",
  check(context) {
    const files = context.gitFiles();
    if (files === undefined) return { skipped: "the root is not in a git repository" };
    const breaks: Break[] = [];
    for (const file of files.filter((path) => PNPM_YAML.test(path)).sort(byCode)) {
      let text: string;
      try {
        text = readFileSync(join(context.root, file), "utf8");
      } catch {
        continue;
      }
      // A fault often causes more faults after it, so the break names the first fault of the file and counts the others
      const [first, ...more] = yamlFaults(text);
      if (first === undefined) continue;
      const others = more.length === 0 ? "" : ` The parser finds ${more.length} more ${more.length === 1 ? "fault" : "faults"} after it.`;
      breaks.push({ file, line: first.line, message: `${file} does not parse as YAML, so pnpm refuses it: ${first.message}.${others}` });
    }
    return breaks;
  },
};
