/**
 * The rule `manifest-in-gate-paths`: a gate that starts on the code of a package starts on its `package.json` too. The
 * action `changes` or `pass-stamp` skips the jobs of a gate when no file of `paths` changed. The fields `type`,
 * `exports`, `imports` and `scripts` of a manifest decide which code the gate runs. A change of these fields does not
 * change the lock file, so the rule `lock-in-gate-paths` does not find it.
 *
 * A release changes the line `version` of each manifest. The input `version-bumps: skip` of the action `changes` takes
 * that change out, so a release pull request does not start each gate.
 */
import { byCode, globToRegExp } from "../workspace.ts";
import { codePackages, type Break, type PackageInfo, type Rule } from "../rule.ts";
import { addPatterns, pathGateFiles, pathsMatch, readPatterns, type PathStep } from "./lock-in-gate-paths.ts";

/** A file of code: TypeScript or JavaScript, but not a declaration file. */
const CODE = /\.[cm]?[jt]sx?$/;
const DECLARATION = /\.d\.[cm]?ts$/;
/** The input of the action `changes` that takes a change of only the version out. */
const SKIP_VERSIONS = "version-bumps: skip";

/** A package whose code starts a gate, while its manifest does not. */
export interface ManifestGap {
  /** The folder of the package, or an empty text for the root. */
  readonly folder: string;
  /** The path of its `package.json`. */
  readonly manifest: string;
  /** The first pattern that names its code. */
  readonly pattern: string;
}

/** This function gives the package that owns the file: the package with the longest folder. */
function ownerOf(file: string, packages: readonly PackageInfo[]): PackageInfo | undefined {
  let owner: PackageInfo | undefined;
  for (const info of packages) {
    if ((info.folder === "" || file.startsWith(`${info.folder}/`)) && (owner === undefined || info.folder.length > owner.folder.length)) owner = info;
  }
  return owner;
}

/**
 * This function gives the packages whose code the patterns match with a glob, and whose `package.json` they do not
 * match. A pattern with no glob names one file, for example one script of a different package, so it does not count.
 */
export function manifestGaps(patterns: readonly string[], files: readonly string[], packages: readonly PackageInfo[]): ManifestGap[] {
  const globs = patterns.filter((pattern) => !pattern.startsWith("!") && /[*?[]/.test(pattern)).map((pattern) => ({ pattern, matches: globToRegExp(pattern) }));
  const open = packages.filter((info) => !pathsMatch(patterns, info.file));
  if (globs.length === 0 || open.length === 0) return [];
  const gaps = new Map<string, ManifestGap>();
  for (const file of files) {
    if (!CODE.test(file) || DECLARATION.test(file)) continue;
    const owner = ownerOf(file, packages);
    if (owner === undefined || gaps.has(owner.file) || !open.includes(owner)) continue;
    const glob = globs.find(({ matches }) => matches.test(file));
    if (glob !== undefined && pathsMatch(patterns, file)) gaps.set(owner.file, { folder: owner.folder, manifest: owner.file, pattern: glob.pattern });
  }
  return [...gaps.values()].sort((a, b) => byCode(a.manifest, b.manifest));
}

/**
 * This function gives the patterns that close the gaps. It keeps the glob of the folder (`packages/*` + `/package.json`)
 * when that glob matches no other manifest that the gate leaves out. Else it names each manifest.
 */
export function manifestPatterns(gaps: readonly ManifestGap[], patterns: readonly string[], packages: readonly PackageInfo[]): string[] {
  const missed = new Set(gaps.map((gap) => gap.manifest));
  const others = packages.map((info) => info.file).filter((file) => !missed.has(file) && !pathsMatch(patterns, file));
  const found = new Set<string>();
  for (const gap of gaps) {
    if ([...found].some((pattern) => globToRegExp(pattern).test(gap.manifest))) continue;
    const parts = gap.pattern.split("/").slice(0, gap.folder === "" ? 0 : gap.folder.split("/").length);
    const wide = [...parts, "package.json"].join("/");
    const matches = globToRegExp(wide);
    found.add(!parts.includes("**") && matches.test(gap.manifest) && !others.some((file) => matches.test(file)) ? wide : gap.manifest);
  }
  return [...found];
}

export const manifestInGatePaths: Rule = {
  id: "manifest-in-gate-paths",
  title: "A gate with the code of a package in its paths has the package.json of that package in its paths.",
  reason:
    "The fields `type`, `exports`, `imports` and `scripts` of a `package.json` decide which code a gate runs. A change of these fields changes no lock file. The action `changes` skips the jobs of a gate when no file of `paths` changed, and the summary check passes by that skip. So a change of `exports` to a slower file merges with no run of the speed gate.",
  fix: `Add the \`package.json\` of the package to \`paths\`. \`conventions fix\` writes it at the end of a block text (\`paths: |\`). For the action \`changes\`, it also writes \`${SKIP_VERSIONS}\`, so a release pull request does not start the gate. A gate that a manifest cannot change gets an entry in \`ignore\` with its reason.`,
  sources: [
    { repo: "systems", rule: "manifest-in-gate-paths", doc: "2026-12-29: 9 gates, for example .github/workflows/redis.yml, have the source of a package in their paths, but not its package.json" },
    { repo: "typeset", rule: "manifest-in-gate-paths", doc: "2026-12-29: .github/workflows/bench.yml, bidi-order.yml, fonts.yml and hyphen-train.yml have the source of a package, but not its package.json" },
    { repo: "headroom", rule: "manifest-in-gate-paths", doc: "2026-12-29: .github/workflows/speed.yml has the source of packages/core, but not its package.json" },
    { repo: "rigor", rule: "manifest-in-gate-paths", doc: ".github/workflows/ci.yml has the package.json of packages/generators and of packages/statistics in the paths of its gate" },
  ],
  options: {},
  failsFrom: "2027-01-15",
  check(context) {
    const files = context.gitFiles();
    if (files === undefined) return { skipped: "the root is not in a git repository" };
    const packages = codePackages(context);
    const gapsOf = (step: PathStep): ManifestGap[] => {
      const patterns = readPatterns(step.with["paths"]);
      return patterns === undefined ? [] : manifestGaps(patterns, files, packages);
    };
    const breaks: Break[] = [];
    for (const { file, text, steps } of pathGateFiles(context, files)) {
      for (const step of steps(text)) {
        const gaps = gapsOf(step);
        if (gaps.length === 0) continue;
        const patterns = readPatterns(step.with["paths"]) ?? [];
        const add = manifestPatterns(gaps, patterns, packages);
        // A gate that already starts on a manifest keeps its own choice about the version
        const chosen = step.action !== "changes" || step.with["version-bumps"] !== undefined || packages.some((info) => pathsMatch(patterns, info.file));
        const after = addPatterns(text, step.line, add, chosen ? [] : [SKIP_VERSIONS]);
        const fixed = after !== undefined && steps(after).some((other) => other.line === step.line && gapsOf(other).length === 0);
        breaks.push({
          file,
          line: step.line,
          message: `${file}: the paths of the action ${step.action} in the job ${step.job} have the code of ${gaps.map((gap) => gap.folder || "the root package").join(", ")}, but not ${add.join(", ")}. A change of \`exports\`, \`type\` or \`scripts\` there does not start the gate.`,
          ...(fixed ? { edits: [{ file, before: text, after }] } : {}),
        });
      }
    }
    return breaks;
  },
};
