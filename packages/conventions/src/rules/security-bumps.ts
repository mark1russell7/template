/**
 * The rule `security-bumps`: a lockfile has no version with an advisory of `SHARED_BUMPS`. The fix writes the fixed
 * version in the lockfile, when each parent range admits it. It is the first choice before an override of
 * `security-overrides`, because an override stays in the repository after its reason ends.
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parentsToRead, planNpmLock, planPnpmLock, type LockPlan, type ParentManifest, type SharedBump } from "../lock-bump.ts";
import { hasFile, type Break, type Rule } from "../rule.ts";
import { NPM_REGISTRY } from "./unreleased-change.ts";

const PNPM_LOCK = "pnpm-lock.yaml";
const NPM_LOCK = "package-lock.json";

/** The shared bumps. The versions of cross-spawn 7 from 7.0.0 have the same dependencies and engines as 7.1.2. */
export const SHARED_BUMPS: readonly SharedBump[] = [
  {
    name: "cross-spawn",
    from: "7.0.0",
    fixed: "7.1.1",
    target: {
      version: "7.1.2",
      integrity: "sha512-8BPK2r+sKWC8sDinRwLwrFMq2lXTBBwzYYEB9LiCznfMurOi4FOvQflq3XOLGG+HPdMSVpe+k/s96+AtDEOgPg==",
      engines: { node: ">= 8" },
      dependencies: { "path-key": "^3.1.0", "shebang-command": "^2.0.0", which: "^2.0.1" },
    },
    advisories: ["GHSA-w3gc-668g-rf8f", "GHSA-m6qr-m48x-3xhh", "GHSA-ghv9-86vm-4v8m", "GHSA-3xgq-45jj-v275"],
  },
];

/** The answer of the registry for one version of a package: its manifest, or an error. */
export type ManifestAnswer = { readonly manifest: ParentManifest } | { readonly error: string };

/** This function gives the answer of the registry for each `name@version` of `packages`. */
export type ManifestLookup = (packages: readonly { readonly name: string; readonly version: string }[], registry: string) => ReadonlyMap<string, ManifestAnswer>;

/** The script that `npmManifests` starts in a child process of Node, so that the rule stays synchronous. */
const MANIFEST_SCRIPT = `
const [base, ...keys] = process.argv.slice(1);
const read = async (key) => {
  const at = key.indexOf("@", 1);
  try {
    const response = await fetch(base + "/" + key.slice(0, at).replace("/", "%2f") + "/" + encodeURIComponent(key.slice(at + 1)), { headers: { accept: "application/json" }, signal: AbortSignal.timeout(20000) });
    if (!response.ok) return [key, { error: "HTTP " + response.status }];
    const { dependencies, optionalDependencies, peerDependencies } = await response.json();
    return [key, { manifest: { dependencies, optionalDependencies, peerDependencies } }];
  } catch (error) {
    return [key, { error: String(error && error.message ? error.message : error) }];
  }
};
const entries = [];
const next = async () => { for (let key = keys.pop(); key !== undefined; key = keys.pop()) entries.push(await read(key)); };
Promise.all(Array.from({ length: 8 }, next)).then(() => process.stdout.write(JSON.stringify(Object.fromEntries(entries))));
`;

/** This function asks the registry for the manifest of each version, in one child process of Node, 8 at a time. */
export const npmManifests: ManifestLookup = (packages, registry) => {
  if (packages.length === 0) return new Map();
  const keys = packages.map(({ name, version }) => `${name}@${version}`);
  const result = spawnSync(process.execPath, ["-e", MANIFEST_SCRIPT, registry, ...keys], { encoding: "utf8", timeout: 60_000, windowsHide: true });
  let answers: Record<string, ManifestAnswer> = {};
  try {
    answers = JSON.parse(result.stdout) as Record<string, ManifestAnswer>;
  } catch {
    // A child process with no JSON gives no answer for each key
  }
  return new Map(keys.map((key) => [key, answers[key] ?? { error: "no answer" }]));
};

/** This function makes the rule with the manifest lookup `lookup` and the data `bumps`. The tests give fake ones. */
export function securityBumpsRule(lookup: ManifestLookup = npmManifests, bumps: readonly SharedBump[] = SHARED_BUMPS): Rule {
  return {
    id: "security-bumps",
    title: "A lockfile has no version with an advisory of the shared bumps.",
    reason:
      "The update bot does no update of a transitive package in a pnpm lockfile, so a fixed version waits for a person. An override closes the advisory, but it has no end, so it stays as debt. Most parent ranges admit the fixed version. Then the lockfile alone can take it, with no line in the manifest.",
    fix: "Start `conventions fix`, which writes the fixed version in the lockfile, then start the install and commit the lockfile. When a parent range refuses the fixed version, update the parent. An override is the last choice: add it to `SHARED_OVERRIDES`.",
    sources: [
      { repo: "template", rule: "security-bumps", doc: "the update of cross-spawn on 2026-12-03 in each repository: a version bump in the lockfile, with a script that no repository had" },
      { repo: "vex", rule: "security-bumps", doc: "vex #494 (2026-12-03): cross-spawn 7.1.2 as a version bump in pnpm-lock.yaml, with no override" },
      { repo: "client", rule: "security-bumps", doc: "client #873 (2026-12-03): the same bump of cross-spawn in pnpm-lock.yaml" },
    ],
    options: {
      registry: { type: "string", default: NPM_REGISTRY, description: "The registry that gives the manifests of the parents of a bad version." },
    },
    failsFrom: "2027-01-08",
    check(context, options) {
      const files = [PNPM_LOCK, NPM_LOCK].filter((file) => hasFile(context.root, file));
      if (files.length === 0) return { skipped: `the repository has no ${PNPM_LOCK} and no ${NPM_LOCK}` };
      const breaks: Break[] = [];
      for (const file of files) {
        // The edits of one file follow each other, so the second bump reads the text after the first one
        const before = readFileSync(join(context.root, file), "utf8");
        let text = before;
        const fixed: { readonly bump: SharedBump; readonly plan: Extract<LockPlan, { kind: "bump" }> }[] = [];
        for (const bump of bumps) {
          let plan: LockPlan;
          if (file === NPM_LOCK) plan = planNpmLock(text, bump);
          else {
            const answers = lookup(parentsToRead(text, bump), String(options["registry"]));
            plan = planPnpmLock(text, bump, (name, version) => {
              const answer = answers.get(`${name}@${version}`);
              return answer !== undefined && "manifest" in answer ? answer.manifest : undefined;
            });
          }
          const head = `${file} has ${bump.name} ${plan.kind === "none" ? "" : plan.versions.join(", ")} (${bump.advisories.join(", ")})`;
          if (plan.kind === "override") breaks.push({ file, message: `${head}. The lockfile alone cannot take ${bump.target.version}: ${plan.reasons.join("; ")}.` });
          if (plan.kind !== "bump") continue;
          text = plan.text;
          fixed.push({ bump, plan });
        }
        // All bumps of a file are one edit, because an edit applies only to the text that the check read
        if (fixed.length > 0)
          breaks.push({
            file,
            message: `${file} has ${fixed.map(({ bump, plan }) => `${bump.name} ${plan.versions.join(", ")} (${bump.advisories.join(", ")}), and each parent range admits ${bump.target.version}`).join(". It has ")}. Write the fixed version in the lockfile.`,
            edits: [{ file, before, after: text }],
          });
      }
      return breaks;
    },
  };
}

/** The rule with the registry of npm and the shared bumps. */
export const securityBumps: Rule = securityBumpsRule();
