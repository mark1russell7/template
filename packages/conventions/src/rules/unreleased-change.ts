/**
 * The rule `unreleased-change`: a change does not set a version that npm has. With the option `versionEachChange`, a
 * change of the files that a published package ships also raises its version. Else the release skips the change.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { changedPaths, forkOf, rangeOf, type Range } from "../change.ts";
import { fetchTexts } from "../fetch-texts.ts";
import { cleanPath, hasFile, lineOf, matchesAny, readJsonc, showFiles, versionedPackages, type Break, type Manifest, type PackageInfo, type Rule, type RuleContext } from "../rule.ts";

/**
 * The answer of the registry for one package, or an error. The answer has each version that npm has or had (none for a
 * new package), the time of each publish (ISO 8601) and the version of the tag `latest`.
 */
export type RegistryAnswer = { readonly versions: readonly string[]; readonly times?: Readonly<Record<string, string>>; readonly latest?: string } | { readonly error: string };

/** This function gives the answer of the registry at the URL `registry` for each package name of `names`. */
export type RegistryLookup = (names: readonly string[], registry: string) => ReadonlyMap<string, RegistryAnswer>;

/** The registry of npm. */
export const NPM_REGISTRY = "https://registry.npmjs.org";

/** The globs of the files of a package, relative to its folder, that do not ship: tests, fixtures, docs and configs. */
export const UNSHIPPED_FILES: readonly string[] = [
  "**/*.md",
  "**/*.{test,spec}.*",
  "**/{test,tests,__tests__,fixtures,__fixtures__,__snapshots__,bench,benches,benchmarks,e2e}/**",
  "**/*.{bench,e2e}.*",
  "**/.*/**",
  "**/tsconfig*.json",
  "**/*.config.*",
  "docs/**",
  "examples/**",
  "scripts/**",
  "site/**",
  "LICENSE*",
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
];

/**
 * The globs of the inputs of a build output, relative to the folder of the package. They are each file of `src/`, and
 * each script, module and JSON file. The rule counts no other file as an input, for example `go.mod` or a `Dockerfile`.
 */
export const BUILD_INPUTS: readonly string[] = ["src/**", "**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs,json}"];

/**
 * This function gives the globs of the inputs of a build, from the field `include` of the `tsconfig.json` of the package.
 * The globs are relative to the folder of the package. A folder with no wildcard becomes the folder with `/**`, because
 * the compiler reads each file under it. A path outside the folder and a negative glob give no glob. A config with no
 * `include` gives no glob.
 */
export function tsconfigInputs(file: string): readonly string[] {
  const config = readJsonc(file) as { include?: unknown } | undefined;
  if (config === undefined || config === null || typeof config !== "object" || !Array.isArray(config.include)) return [];
  const globs: string[] = [];
  for (const entry of config.include) {
    if (typeof entry !== "string") continue;
    let glob = cleanPath(entry.trim());
    while (glob.endsWith("/")) glob = glob.slice(0, -1);
    if (glob === "" || glob === "." || glob.startsWith("..") || glob.startsWith("/") || glob.startsWith("!")) continue;
    const last = glob.slice(glob.lastIndexOf("/") + 1);
    globs.push(/[*?{]/.test(glob) || last.includes(".") ? glob : `${glob}/**`);
  }
  return globs;
}

/** The fields of `package.json` that change what the package gives to a user. A change of the dependencies is not here. */
export const SHIPPED_FIELDS: readonly string[] = ["main", "module", "types", "typings", "exports", "imports", "bin", "files", "type", "publishConfig", "sideEffects", "browser"];

/** The fields of a document of the registry that the rule reads. */
interface RegistryDocument {
  readonly versions?: Readonly<Record<string, unknown>>;
  readonly time?: Readonly<Record<string, string>>;
  readonly "dist-tags"?: { readonly latest?: string };
}

/**
 * This function asks the registry for the versions of each package, with no child process. A version that npm removed
 * stays in the answer, because npm does not accept it again.
 */
export const npmLookup: RegistryLookup = (names, registry) => {
  let base = registry;
  while (base.endsWith("/")) base = base.slice(0, -1);
  const urlOf = (name: string): string => `${base}/${name.replaceAll("/", "%2f")}`;
  const answers = fetchTexts(names.map(urlOf), { timeoutMs: 20_000, headers: { accept: "application/json" } });
  return new Map(
    names.map((name): [string, RegistryAnswer] => {
      const answer = answers.get(urlOf(name)) ?? { error: "no answer" };
      if ("error" in answer) return [name, answer];
      if (answer.status === 404) return [name, { versions: [] }];
      if (answer.status < 200 || answer.status > 299) return [name, { error: `HTTP ${String(answer.status)}` }];
      try {
        const data = JSON.parse(answer.text) as RegistryDocument;
        const times = Object.fromEntries(Object.entries(data.time ?? {}).filter(([key]) => key !== "created" && key !== "modified"));
        const latest = data["dist-tags"]?.latest;
        return [name, { versions: [...new Set([...Object.keys(data.versions ?? {}), ...Object.keys(times)])], times, ...(latest === undefined ? {} : { latest }) }];
      } catch {
        return [name, { error: "the registry gave no JSON" }];
      }
    }),
  );
};

/** This function gives the strings of a field of `package.json` that is a list of strings. */
const stringsOf = (manifest: Manifest, field: string): readonly string[] => {
  const value = manifest[field];
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
};

/** This function tells if a path relative to the root is in the folder `folder`. The root is `""`. */
const inside = (folder: string, path: string): boolean => folder === "" || path.startsWith(`${folder}/`);

/** This function gives the globs of an entry of the field `files`: the entry, and each path under it. */
const entryGlobs = (entry: string): readonly string[] => {
  let glob = cleanPath(entry);
  while (glob.endsWith("/")) glob = glob.slice(0, -1);
  return [glob, `${glob}/**`];
};

/** This function gives the files that npm packs for each value of the field `files`: the file of `main` and each file of `bin`. */
const alwaysPacked = (manifest: Manifest): string[] => {
  const bin = manifest["bin"];
  const values = typeof bin === "string" ? [bin] : bin !== null && typeof bin === "object" ? Object.values(bin) : [];
  return [manifest["main"], ...values].filter((path): path is string => typeof path === "string").map(cleanPath);
};

/** This function reads the manifest of the text of a `package.json` file, or gives undefined. */
function parseManifest(text: string | undefined): Manifest | undefined {
  if (text === undefined) return undefined;
  try {
    const parsed: unknown = JSON.parse(text);
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? (parsed as Manifest) : undefined;
  } catch {
    return undefined;
  }
}

/** This function tells if a version is a placeholder before the first release: `0.0.0` or `0.0.0-<stage>`. */
const isPlaceholder = (version: string): boolean => /^0\.0\.0(?:[-+].*)?$/.test(version);

/** A published package of the change: its versions, and the shipped files that the change changes. */
interface Candidate {
  readonly pkg: PackageInfo;
  readonly name: string;
  /** The version at HEAD. */
  readonly version: string;
  /** The version that the commits of the change set, from the merge base to the head of the change, or undefined. */
  readonly sets: string | undefined;
  /** The version at the start of the range: the base branch, or the commit before the push. */
  readonly start: string | undefined;
  /** The shipped files that the change changes, relative to the folder. Only the option `versionEachChange` reads them. */
  readonly files: readonly string[];
}

/** This function gives the time of the push in milliseconds, from the field `repository.pushed_at` of the event file. */
function pushedAt(context: RuleContext): number | undefined {
  const file = context.env["GITHUB_EVENT_PATH"];
  if (file === undefined || file === "" || !existsSync(file)) return undefined;
  try {
    const event = JSON.parse(readFileSync(file, "utf8")) as { repository?: { pushed_at?: unknown } };
    const value = event.repository?.pushed_at;
    if (typeof value === "number") return value * 1000;
    return typeof value === "string" && !Number.isNaN(Date.parse(value)) ? Date.parse(value) : undefined;
  } catch {
    return undefined;
  }
}

/** This function gives the shipped files of `pkg` in the list `changed`, relative to the folder of the package. */
function shippedFiles(pkg: PackageInfo, changed: readonly string[], before: Manifest | undefined, context: RuleContext, unshipped: readonly string[], fields: readonly string[]): string[] {
  const folders = context.packages.map((other) => other.folder).filter((folder) => folder !== "");
  // The root package does not have the files of the packages of the workspace
  const own = (path: string): boolean => inside(pkg.folder, path) && (pkg.folder !== "" || !folders.some((folder) => inside(folder, path)));
  const relative = (path: string): string => (pkg.folder === "" ? path : path.slice(pkg.folder.length + 1));
  // A tracked entry of `files` ships its own files. An entry that git does not track is build output: its inputs ship
  const entries = stringsOf(pkg.manifest, "files");
  const positive = entries.filter((entry) => !entry.startsWith("!"));
  const negative = entries.filter((entry) => entry.startsWith("!")).flatMap((entry) => entryGlobs(entry.slice(1)));
  const ownTracked = (context.gitFiles() ?? []).filter(own).map(relative);
  const tracked = positive.filter((entry) => ownTracked.some((path) => matchesAny(path, entryGlobs(entry))));
  // The inputs of a build are the default globs and the `include` of the `tsconfig.json` of the package
  const inputs = tracked.length < positive.length ? [...BUILD_INPUTS, ...tsconfigInputs(join(context.root, pkg.folder, "tsconfig.json"))] : [];
  const whitelist = [...tracked.flatMap(entryGlobs), ...inputs];
  const packed = alwaysPacked(pkg.manifest);
  const listed = (path: string): boolean => packed.includes(path) || (matchesAny(path, whitelist) && !matchesAny(path, negative));
  const ships = (path: string): boolean => path !== "package.json" && !matchesAny(path, unshipped) && (positive.length === 0 || listed(path));
  const files = changed.filter(own).map(relative).filter(ships);
  if (changed.includes(pkg.file) && before !== undefined && fields.some((field) => JSON.stringify(before[field]) !== JSON.stringify(pkg.manifest[field]))) files.push("package.json");
  return files;
}

/** A change of published packages, and the commits whose manifests the rule reads. */
interface PublishedChange {
  readonly published: readonly PackageInfo[];
  readonly range: Range;
  /** True when the change is a push. */
  readonly push: boolean;
  /**
   * The start of the commits of the change itself: the merge base, or the commit before a push. The version of the merge
   * commit is not the version of the change, because the base branch can change it too.
   */
  readonly fork: string | undefined;
  /** The names `<commit>:<path>` of the manifest of each package at each commit that the rule reads. */
  readonly specs: readonly string[];
}

/** This function gives the change of the published packages, or the reason why there is none. */
function publishedChange(context: RuleContext): PublishedChange | { readonly skipped: string } {
  if (hasFile(context.root, ".changeset/config.json")) return { skipped: "the repository uses Changesets: the changesets raise the versions, and the changeset check examines them" };
  const published = versionedPackages(context).filter((pkg) => !isPlaceholder(String(pkg.manifest["version"])));
  if (published.length === 0) return { skipped: "the repository has no published package with a release version" };
  const range = rangeOf(context, { push: true });
  if ("skipped" in range) return range;
  const push = context.base === undefined && context.env["GITHUB_EVENT_NAME"] === "push";
  const fork = push ? range.ends[0] : forkOf(context, range);
  const refs = [...new Set([range.ends[0], range.ends[1], ...(fork === undefined ? [] : [fork])])].filter((ref) => ref !== "HEAD");
  return { published, range, push, fork, specs: published.flatMap((pkg) => refs.map((ref) => `${ref}:${pkg.file}`)) };
}

/** This function makes the rule with the registry lookup `lookup`. The tests give a fake lookup. */
export function unreleasedChangeRule(lookup: RegistryLookup = npmLookup): Rule {
  return {
    id: "unreleased-change",
    changeScoped: true,
    title: "A change does not set a version that npm has. With `versionEachChange`, a change of the shipped files also raises the version.",
    reason:
      "The release workflow publishes each version that npm does not have, and it skips the others. When two pull requests set the same version, the second merge changes the code but no version, and nothing fails (rigor #18 and #20, 2026-11-02).",
    fix: "Raise the version of the package in a pull request to a version that npm does not have, with the SemVer rules (RELEASING.md). Then the release workflow publishes the change.",
    sources: [
      { repo: "rigor", rule: "unreleased-change", doc: "pull requests #18 and #20 (2026-11-02): two pull requests set the same version" },
      ...["crawler", "coeval", "template"].map((repo) => ({ repo, rule: "unreleased-change", doc: ".github/workflows/release.yml (it starts on a change of a version, and it skips each version that npm has)" })),
    ],
    options: {
      versionEachChange: {
        type: "boolean",
        default: false,
        description:
          "True when each pull request sets its version: a change of the shipped files with a version that npm has breaks, also on a push. False when a separate pull request raises the version.",
      },
      unshipped: {
        type: "strings",
        default: UNSHIPPED_FILES,
        description: "With `versionEachChange`: the globs of the files of a package, relative to its folder, that do not ship. This list replaces the default list. To keep the default list, use `alsoUnshipped`.",
      },
      alsoUnshipped: {
        type: "strings",
        default: [],
        description: "With `versionEachChange`: more globs of the files of a package, relative to its folder, that do not ship. They add to the list of `unshipped`, so the default list stays.",
      },
      fields: {
        type: "strings",
        default: SHIPPED_FIELDS,
        description: "With `versionEachChange`: the fields of `package.json` whose change ships. The dependencies are not in the default list.",
      },
      registry: { type: "string", default: NPM_REGISTRY, description: "The URL of the registry that has the versions." },
    },
    shows(context) {
      const change = publishedChange(context);
      return "skipped" in change ? [] : change.specs;
    },
    check(context, options) {
      const change = publishedChange(context);
      if ("skipped" in change) return change;
      const { published, range, push, fork, specs } = change;
      const strict = options["versionEachChange"] === true;
      const changed = strict ? changedPaths(context, range) : [];
      if (changed === undefined) return { skipped: "git cannot give the changed files of the change" };
      const listOf = (name: string, fallback: readonly string[]): readonly string[] => (Array.isArray(options[name]) ? (options[name] as readonly string[]) : fallback);
      // The option `alsoUnshipped` adds to the list, and the option `unshipped` replaces the default list
      const unshipped = [...listOf("unshipped", UNSHIPPED_FILES), ...listOf("alsoUnshipped", [])];
      const fields = Array.isArray(options["fields"]) ? (options["fields"] as readonly string[]) : SHIPPED_FIELDS;
      const registry = typeof options["registry"] === "string" ? options["registry"] : NPM_REGISTRY;
      const notes: string[] = [];
      if (fork === undefined) notes.push(`the checkout does not have the merge base of ${range.ends.join(" and ")}, so the rule cannot tell if the change sets a version`);
      const shown = showFiles(context, specs);
      const texts = new Map(specs.map((spec, index) => [spec, shown[index]] as const));
      const manifestAt = (ref: string, pkg: PackageInfo): Manifest | undefined => (ref === "HEAD" ? pkg.manifest : parseManifest(texts.get(`${ref}:${pkg.file}`)));
      const versionOf = (manifest: Manifest | undefined): string | undefined => (typeof manifest?.["version"] === "string" ? manifest["version"] : undefined);

      const candidates: Candidate[] = [];
      for (const pkg of published) {
        const atStart = manifestAt(range.ends[0], pkg);
        const set = versionOf(manifestAt(range.ends[1], pkg));
        const before = fork === undefined ? undefined : versionOf(fork === range.ends[0] ? atStart : manifestAt(fork, pkg));
        const sets = fork !== undefined && set !== undefined && !isPlaceholder(set) && set !== before ? set : undefined;
        const files = strict ? shippedFiles(pkg, changed, atStart, context, unshipped, fields) : [];
        if (sets === undefined && files.length === 0) continue;
        candidates.push({ pkg, name: String(pkg.manifest["name"]), version: String(pkg.manifest["version"]), sets, start: versionOf(atStart), files });
      }
      if (candidates.length === 0) return notes.length > 0 ? { skipped: notes.join("; ") } : [];

      const answers = lookup(
        candidates.map((candidate) => candidate.name),
        registry,
      );
      const pushTime = push ? pushedAt(context) : undefined;
      const breaks: Break[] = [];
      for (const candidate of candidates) {
        const answer = answers.get(candidate.name) ?? { error: "no answer" };
        if ("error" in answer) {
          notes.push(`the registry did not answer for ${candidate.name}: ${answer.error}`);
          continue;
        }
        const line = lineOf(candidate.pkg.text, '"version"');
        const at = { file: candidate.pkg.file, ...(line === undefined ? {} : { line }) };
        if (candidate.sets !== undefined) {
          const sets = candidate.sets;
          if (!answer.versions.includes(sets)) continue;
          // On a push, the release of the same push can publish the version that the push sets. Only a version that npm
          // had before the push is a break.
          if (push) {
            const time = Date.parse(answer.times?.[sets] ?? "");
            if (pushTime === undefined || Number.isNaN(time)) {
              notes.push(`the rule cannot tell if npm had ${candidate.name}@${sets} before the push`);
              continue;
            }
            if (time >= pushTime) continue;
          }
          breaks.push({ ...at, message: `${candidate.name}: the change sets the version ${sets}, but ${sets} is on npm already. Raise the version (SemVer) in a pull request.` });
        } else if (strict && candidate.files.length > 0 && candidate.start === candidate.version && answer.versions.includes(candidate.version)) {
          const shown = candidate.files.slice(0, 3).map((file) => (candidate.pkg.folder === "" ? file : `${candidate.pkg.folder}/${file}`));
          const more = candidate.files.length > shown.length ? ` and ${String(candidate.files.length - shown.length)} more` : "";
          breaks.push({
            ...at,
            message: `${candidate.name}: the change is not released, because ${candidate.version} is on npm already. Raise the version (SemVer) in a pull request. The change ships ${shown.join(", ")}${more}.`,
          });
        }
      }
      if (breaks.length === 0 && notes.length > 0) return { skipped: notes.join("; ") };
      return breaks;
    },
  };
}

export const unreleasedChange: Rule = unreleasedChangeRule();
