/**
 * The rule `git-pin-on-npm`: a package that is on npm comes from npm, not from a git pin.
 */
import { npmPackagesOf } from "../map.ts";
import { keyLine, type Break, type Rule } from "../rule.ts";
import { dependencySpecifiers, isGitSpecifier } from "./pinned-git-deps.ts";

export const gitPinOnNpm: Rule = {
  id: "git-pin-on-npm",
  title: "A dependency that the map of homes gives as on npm uses an npm range, not a git specifier.",
  reason:
    "A git pin of a package on npm falls behind each release, and pnpm builds it at each install. On 2026-12-03, 11 repositories had 53 such pins, each 31 to 511 commits behind npm. pnpm 10 refused one of them (ERR_PNPM_GIT_DEP_PREPARE_NOT_ALLOWED), and the CI of that repository failed.",
  fix: "Use a caret range of the npm version. Before the move, read the version of the pinned commit (`npm view <name> gitHead`). A move over a major version, or over a 0.x minor version, can need code changes. To keep a pin, name the package in the option `allow`, with a reason.",
  sources: [
    { repo: "coeval", rule: "github-pin-only-off-npm", doc: "CLAUDE.md:40" },
    { repo: "headroom", rule: "github-pin-only-off-npm", doc: "CLAUDE.md:36" },
    { repo: "client", rule: "general-npm-version", doc: "CLAUDE.md:51" },
    { repo: "private", rule: "git-pins-to-npm", doc: "a scan of the public repositories on 2026-12-03, and a CI failure of pnpm 10" },
  ],
  options: {
    allow: {
      type: "strings",
      default: [],
      description: "The packages that keep a git pin, for example a pin that an experiment measures. An entry with no git pin is a break.",
    },
  },
  failsFrom: "2026-12-18",
  check(context, options) {
    const allowed = options["allow"];
    const allow = new Set<string>(Array.isArray(allowed) ? allowed : []);
    const onNpm = npmPackagesOf();
    const own = new Set([context.rootPackage, ...context.packages].map((info) => info.manifest["name"]).filter((name): name is string => typeof name === "string"));
    const breaks: Break[] = [];
    const pinned = new Set<string>();
    for (const info of [context.rootPackage, ...context.packages]) {
      for (const [field, name, spec] of dependencySpecifiers(info.manifest)) {
        if (!isGitSpecifier(spec) || !onNpm.has(name) || own.has(name)) continue;
        pinned.add(name);
        if (allow.has(name)) continue;
        const line = keyLine(info.text, field, name);
        breaks.push({
          file: info.file,
          ...(line === undefined ? {} : { line }),
          message: `${field} "${name}" is "${spec}": a git pin of a package that is on npm. Use a caret range of its npm version.`,
        });
      }
    }
    for (const name of [...allow].sort()) {
      if (pinned.has(name)) continue;
      breaks.push({
        file: context.rootPackage.file,
        message: `The option allow of git-pin-on-npm names "${name}", but no package.json takes "${name}" from git. Remove the entry.`,
      });
    }
    return breaks;
  },
};
