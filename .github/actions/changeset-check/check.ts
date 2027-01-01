// The changeset check of a pull request (action.yml). Each published package that the pull request
// changes must have a changeset, so that its next release has the right version and a CHANGELOG
// line. evaluate() has the rules and no I/O, so the tests call it directly
// (scripts/workflows/changeset-check.test.ts). main() reads git and the event.
import { execFileSync } from "node:child_process";
import { appendFileSync, realpathSync } from "node:fs";
import { dirname, posix } from "node:path";
import { fileURLToPath } from "node:url";
import { globToRegExp as homeGlob } from "./files.mjs";
import { compareVersions, parseVersion } from "./versions.ts";

/** A version bump of a changeset. */
export type Bump = "patch" | "minor" | "major";

/** A package of the repository. The dir "." is the root. */
export interface PackageEntry {
  readonly name: string;
  readonly dir: string;
  readonly version?: string | undefined;
  readonly private?: boolean | undefined;
}

/** A changeset file of the pull request: its releases, or the error of its text. */
export type ChangesetEntry =
  | { readonly file: string; readonly releases: Readonly<Record<string, Bump>>; readonly error?: undefined }
  | { readonly file: string; readonly error: string; readonly releases?: undefined };

/** The input of evaluate(). */
export interface EvaluateInput {
  readonly packages: readonly PackageEntry[];
  readonly changedFiles: readonly string[];
  readonly packageJsonChanges?: Readonly<Record<string, boolean>>;
  /** For the changed package.json files: true when the change is only a release (packageJsonReleaseOnly). */
  readonly releaseOnly?: Readonly<Record<string, boolean>>;
  /**
   * For the changed package.json files: true when the pull request carries its own version (packageSelfVersioned).
   * The version changes, the change is only a release, and the CHANGELOG.md of the package gets the entry of the new version.
   */
  readonly selfVersioned?: Readonly<Record<string, boolean>>;
  /** The changeset files that the pull request deletes: a version pull request consumes them. */
  readonly consumedChangesets?: readonly string[];
  readonly changesets: readonly ChangesetEntry[];
  readonly headRef?: string;
  readonly labels?: readonly string[];
  readonly ignore?: readonly string[];
  readonly fixed?: readonly (readonly string[])[];
  /** The "ignore" of .changeset/config.json: names or globs of the packages that changesets does not release. */
  readonly releaseIgnore?: readonly string[];
  /** The result of versionsPrivate(). False (the default of Changesets 3): changesets ignores each private package. */
  readonly versionPrivate?: boolean;
}

/** A row of the summary table. */
export interface Row {
  readonly name: string;
  readonly changed: boolean;
  readonly bump: Bump | "";
}

/** The output of evaluate(). */
export interface Evaluation {
  readonly skipped?: string;
  readonly errors: string[];
  readonly rows: Row[];
  readonly notes: string[];
  readonly publishedCount?: number;
}

export const DEFAULT_IGNORE: readonly string[] = [
  "**/*.md",
  "**/*.test.*",
  "**/*.spec.*",
  "**/test/**",
  "**/tests/**",
  "**/__tests__/**",
  "**/fixtures/**",
  // The lockfiles, the CI files and the Renovate config are not in a published package. They count when the root of a
  // repository is a published package. A change of a version range is in a package.json, and packageJsonChanged reads it.
  "**/pnpm-lock.yaml",
  "**/package-lock.json",
  "**/yarn.lock",
  ".github/**",
  "renovate.json",
];

// package.json fields that do not go into the published package's behavior.
const DEV_ONLY_FIELDS = ["devDependencies", "scripts", "packageManager", "devEngines", "pnpm"];

// package.json fields with the version ranges that "changeset version" changes for the packages of the repository.
const RANGE_FIELDS = ["dependencies", "peerDependencies", "optionalDependencies"];

const BUMPS: readonly Bump[] = ["patch", "minor", "major"];

const isBump = (value: string): value is Bump => (BUMPS as readonly string[]).includes(value);

/**
 * The glob function of @mark1russell7/files, from the bundle beside this file: the action starts with no install. The
 * type has only the glob, thus list.map(globToRegExp) is permitted: the home reads no option from the index of a list.
 * The scripts mode.ts and check-plan.ts of scripts/release import it from this file.
 */
export const globToRegExp: (glob: string) => RegExp = homeGlob;

/**
 * The packages of a changeset file: { name: bump }. An empty front matter is a changeset with no release. The empty
 * YAML map `{}` is one too: `changeset add --empty` of @changesets/cli 3 writes it.
 */
export function parseChangeset(text: string): Record<string, Bump> {
  const match = /^---\r?\n([\s\S]*?)\r?\n?---/.exec(text);
  if (!match) throw new Error("it has no front matter (--- ... ---)");
  const releases: Record<string, Bump> = {};
  for (const raw of (match[1] ?? "").split(/\r?\n/)) {
    const line = raw.trim();
    if (line === "" || line === "{}") continue;
    const m = /^["']?([^"':]+)["']?\s*:\s*["']?(\w+)["']?$/.exec(line);
    if (!m) throw new Error(`the line "${line}" is not "<package>": <patch|minor|major>`);
    const name = m[1] ?? "";
    const bump = m[2] ?? "";
    if (!isBump(bump)) throw new Error(`"${bump}" for ${name} is not patch, minor or major`);
    releases[name] = bump;
  }
  return releases;
}

/** True when the change of a package.json touches more than the fields of the development. */
export function packageJsonChanged(before: Readonly<Record<string, unknown>> | undefined, after: Readonly<Record<string, unknown>> | undefined): boolean {
  if (before === undefined || after === undefined) return true;
  const strip = (pkg: Readonly<Record<string, unknown>>): string => {
    const copy = { ...pkg };
    for (const field of DEV_ONLY_FIELDS) delete copy[field];
    return JSON.stringify(copy);
  };
  return strip(before) !== strip(after);
}

/**
 * True when the change of a package.json is only what "changeset version" writes: the field version, and the
 * ranges of the packages of the repository (internal). A new or a deleted package.json is more than a release.
 */
export function packageJsonReleaseOnly(
  before: Readonly<Record<string, unknown>> | undefined,
  after: Readonly<Record<string, unknown>> | undefined,
  internal: ReadonlySet<string>,
): boolean {
  if (before === undefined || after === undefined) return false;
  const strip = (pkg: Readonly<Record<string, unknown>>): string => {
    const copy: Record<string, unknown> = { ...pkg };
    delete copy["version"];
    for (const field of DEV_ONLY_FIELDS) delete copy[field];
    for (const field of RANGE_FIELDS) {
      const ranges = copy[field];
      if (ranges !== null && typeof ranges === "object") {
        copy[field] = Object.fromEntries(Object.entries(ranges as Record<string, unknown>).filter(([name]) => !internal.has(name)));
      }
    }
    return JSON.stringify(copy);
  };
  return strip(before) === strip(after);
}

/**
 * True when the text of a CHANGELOG.md has a heading of the version ("## 1.2.3", "## v1.2.3" or "## [1.2.3] - date").
 * "changeset version" writes "## 1.2.3".
 */
export function changelogHasVersion(text: string | undefined, version: string): boolean {
  if (text === undefined || version === "") return false;
  const escaped = version.replace(/[.+^${}()|[\]\\*?]/g, "\\$&");
  return new RegExp(`^##[ \\t]+\\[?v?${escaped}\\]?(?:[ \\t].*)?$`, "m").test(text);
}

/**
 * True when a pull request carries its own version for a package (version in the pull request). Three facts must hold.
 * The field version changes. The change of the package.json is only a release (packageJsonReleaseOnly). The CHANGELOG.md
 * gets the entry of the new version in the same change. The pull request adds and consumes its changeset
 * ("changeset version"), so the diff has no changeset file. A bump with no CHANGELOG entry is not a release.
 */
export function packageSelfVersioned(
  before: Readonly<Record<string, unknown>> | undefined,
  after: Readonly<Record<string, unknown>> | undefined,
  internal: ReadonlySet<string>,
  changelogBefore: string | undefined,
  changelogAfter: string | undefined,
): boolean {
  if (before === undefined || after === undefined) return false;
  const was = before["version"];
  const now = after["version"];
  if (typeof now !== "string" || now === "" || typeof was !== "string" || was === now) return false;
  if (!packageJsonReleaseOnly(before, after, internal)) return false;
  return changelogHasVersion(changelogAfter, now) && !changelogHasVersion(changelogBefore, now);
}

/**
 * This function tells if `changeset version` versions the private packages. The setting `privatePackages` of
 * .changeset/config.json decides: `false` is the short form of { version: false, tag: false }. With no setting, the
 * default of the major version decides: Changesets 2 versions the private packages, and Changesets 3 does not. The value
 * `cli` comes from changesetsVersion(). A value with no number counts as Changesets 3 or later.
 */
export function versionsPrivate(privatePackages: unknown, cli: unknown): boolean {
  if (typeof privatePackages === "boolean") return privatePackages;
  const version = (privatePackages as { version?: unknown } | null | undefined)?.version;
  if (typeof version === "boolean") return version;
  const major = typeof cli === "string" ? /\d+/.exec(cli)?.[0] : undefined;
  return major !== undefined && Number(major) < 3;
}

/** The entry of @changesets/cli of an importer in pnpm-lock.yaml. The importer of the root comes first. */
const LOCKED_CLI = /^ {6}'@changesets\/cli':\r?\n {8}specifier: .*\r?\n {8}version: (\d\S*)/m;

/**
 * This function gives the version of @changesets/cli in pnpm-lock.yaml. Thus a range with no number, for example
 * `catalog:`, gives its version too. With no such entry, the function gives the range in the root package.json.
 */
export function changesetsVersion(manifest: Readonly<Record<string, unknown>> | undefined, lock = ""): unknown {
  const locked = LOCKED_CLI.exec(lock)?.[1];
  if (locked !== undefined) return locked;
  const groups = [manifest?.["devDependencies"], manifest?.["dependencies"]] as readonly (Readonly<Record<string, unknown>> | undefined)[];
  return groups.map((group) => group?.["@changesets/cli"]).find((range) => range !== undefined);
}

/**
 * The rules. Input:
 * - packages: [{ name, dir, version, private }] (dir "." is the root)
 * - changedFiles: [path] (paths from the root, with "/")
 * - packageJsonChanges: { path: boolean } for the changed package.json files (packageJsonChanged)
 * - releaseOnly: { path: boolean } for the changed package.json files (packageJsonReleaseOnly)
 * - selfVersioned: { path: boolean } for the changed package.json files (packageSelfVersioned)
 * - consumedChangesets: [path] of the changeset files that the pull request deletes
 * - changesets: [{ file, releases }] or [{ file, error }] for the changeset files that the pull request adds or changes
 * - headRef, labels, ignore, fixed (the "fixed" groups of .changeset/config.json)
 * - releaseIgnore (the "ignore" of .changeset/config.json), versionPrivate (the result of versionsPrivate)
 * Output: { skipped?, errors: [string], rows: [{ name, changed, bump }], notes: [string] }
 */
export function evaluate({
  packages,
  changedFiles,
  packageJsonChanges = {},
  releaseOnly = {},
  selfVersioned = {},
  consumedChangesets = [],
  changesets,
  headRef = "",
  labels = [],
  ignore = DEFAULT_IGNORE,
  fixed = [],
  releaseIgnore = [],
  versionPrivate = false,
}: EvaluateInput): Evaluation {
  if (headRef.startsWith("changeset-release/")) return { skipped: "the version pull request of changesets", errors: [], rows: [], notes: [] };
  if (labels.includes("no-changeset")) return { skipped: 'the label "no-changeset"', errors: [], rows: [], notes: [] };

  const errors: string[] = [];
  const notes: string[] = [];
  const ignored = ignore.map(globToRegExp);
  const published = packages.filter((p) => !p.private && p.name);
  const byName = new Map(packages.map((p) => [p.name, p]));
  // The deepest package folder that holds the file. A file of a private package belongs to no published package.
  const owner = (file: string): PackageEntry | undefined => {
    let best: PackageEntry | undefined;
    for (const p of packages) {
      const inside = p.dir === "." || file === p.dir || file.startsWith(`${p.dir}/`);
      if (inside && (!best || p.dir.length > best.dir.length)) best = p;
    }
    return best && !best.private ? best : undefined;
  };

  // A version pull request consumes changesets and adds none, on any branch. Its change of a package.json that is
  // only a release (the version and the internal ranges) is the release of those changesets, not a change. Each other
  // change of a package in it needs a changeset, as in each pull request.
  const versionPullRequest = consumedChangesets.length > 0 && changesets.length === 0;
  const released = new Set<string>();
  const changed = new Set<string>();
  // A package that carries its own version (version in the pull request): its bump and its CHANGELOG entry are its
  // release, and each other change of the package in this pull request ships with that version.
  const selfReleased = new Set<string>();
  for (const file of changedFiles) {
    if (posix.basename(file) !== "package.json" || selfVersioned[file] !== true) continue;
    const pkg = owner(file);
    if (pkg && (pkg.dir === "." ? file : file.slice(pkg.dir.length + 1)) === "package.json") selfReleased.add(pkg.name);
  }
  for (const file of changedFiles) {
    if (file.startsWith(".changeset/")) continue;
    const pkg = owner(file);
    if (!pkg) continue;
    if (selfReleased.has(pkg.name)) continue;
    const local = pkg.dir === "." ? file : file.slice(pkg.dir.length + 1);
    if (ignored.some((re) => re.test(file) || re.test(local))) continue;
    if (posix.basename(file) === "package.json" && local === "package.json") {
      if (packageJsonChanges[file] === false) continue;
      if (versionPullRequest && releaseOnly[file] === true) {
        released.add(pkg.name);
        continue;
      }
    }
    changed.add(pkg.name);
  }

  if (released.size > 0) {
    notes.push(
      `The pull request consumes ${consumedChangesets.length} changesets and adds none: it is a version pull request. ` +
        `It releases ${released.size} packages, and their version changes need no changeset.`,
    );
  }

  if (selfReleased.size > 0) {
    notes.push(
      `The pull request carries its own version for ${[...selfReleased].sort().join(", ")}: the version changes and the CHANGELOG.md ` +
        "has the entry of the new version. The check needs no changeset for them.",
    );
  }

  /** This function gives the CHANGELOG.md of each package, for the text of a package that changesets never versions. */
  const changelogs = (names: readonly string[]): string => names.map((name) => posix.join(byName.get(name)?.dir ?? ".", "CHANGELOG.md")).join(", ");
  const bumps = new Map<string, Bump>();
  const releaseIgnoreRes = releaseIgnore.map(globToRegExp);
  let emptyChangeset = false;
  for (const cs of changesets) {
    if (cs.error !== undefined) {
      errors.push(`${cs.file}: ${cs.error}.`);
      continue;
    }
    const names = Object.keys(cs.releases);
    if (names.length === 0) emptyChangeset = true;
    // changesets version stops at a changeset that names an ignored package and a released one ("Found mixed
    // changeset"), and then the release of the main branch fails (alerts run 46359630934 on 11-30, visuals run
    // 52574844822 on 12-29). Catch it here.
    const ignoredNames = names.filter((name) => {
      const pkg = byName.get(name);
      return pkg !== undefined && (releaseIgnoreRes.some((re) => re.test(name)) || (pkg.private === true && !versionPrivate));
    });
    const releasedNames = names.filter((name) => byName.has(name) && !ignoredNames.includes(name));
    if (ignoredNames.length > 0 && releasedNames.length > 0) {
      errors.push(
        `${cs.file}: the changeset names packages that changesets ignores (${ignoredNames.join(", ")}) and packages that it releases ` +
          `(${releasedNames.join(", ")}). changesets version stops at a mixed changeset, and the release fails. Split it: keep only the lines and the ` +
          `text of ${releasedNames.join(", ")} in this file, and write the text of the others in ${changelogs(ignoredNames)}.`,
      );
    }
    // A changeset of only ignored packages raises no version, and changesets version keeps it for good (alerts PR 725 on
    // 11-30 and visuals PR 308 on 12-29 were empty version pull requests because of such files). While it waits, the
    // release run opens a version pull request and publishes nothing. So the pull request that adds the file fails.
    if (ignoredNames.length > 0 && releasedNames.length === 0 && ignoredNames.length === names.length) {
      errors.push(
        `${cs.file}: the changeset names only packages that changesets ignores (${ignoredNames.join(", ")}). It raises no ` +
          "version, and changesets version never removes it, so the release publishes nothing while it waits. Delete it: a change of an ignored " +
          `package needs no changeset. Write its text in ${changelogs(ignoredNames)}.`,
      );
    }
    for (const name of names) {
      const bump = cs.releases[name];
      const pkg = byName.get(name);
      if (bump === undefined) continue;
      if (!pkg) {
        errors.push(`${cs.file}: the repository has no package "${name}".`);
        continue;
      }
      const prev = bumps.get(name);
      if (!prev || BUMPS.indexOf(bump) > BUMPS.indexOf(prev)) bumps.set(name, bump);
      // changesets makes 1.0.0 from a major of a 0.x version. Only a decided 1.0 release may do that.
      if (bump === "major" && /^0\./.test(pkg.version ?? "") && !labels.includes("release-1.0")) {
        errors.push(
          `${cs.file}: "${name}": major makes ${pkg.version} into 1.0.0. Before 1.0, a breaking change is a minor. For a decided 1.0 release, add the label "release-1.0".`,
        );
      }
    }
  }

  // In a fixed group, one changeset of a member sets the version of all members. The other changed
  // members get a note, not an error: their release is right, only their CHANGELOG line is missing.
  const groupOf = (name: string): readonly string[] | undefined => fixed.find((group) => group.includes(name));
  const coveredByGroup = [...changed].filter((name) => !bumps.has(name) && groupOf(name)?.some((m) => bumps.has(m))).sort();
  if (coveredByGroup.length > 0) {
    notes.push(`The changesets of the fixed group also release ${coveredByGroup.join(", ")}. Name them in a changeset for a CHANGELOG line of their own.`);
  }
  const missing = [...changed].filter((name) => !bumps.has(name) && !coveredByGroup.includes(name)).sort();
  if (missing.length > 0 && !emptyChangeset) {
    errors.push(
      `These published packages change and have no changeset: ${missing.join(", ")}. Add one with "pnpm changeset" (patch, minor or major). ` +
        'For a change with no release, add an empty changeset ("pnpm changeset --empty") or the label "no-changeset".',
    );
  }
  if (missing.length > 0 && emptyChangeset) notes.push(`An empty changeset says that ${missing.join(", ")} need no release.`);

  for (const group of fixed) {
    const members = group.filter((name) => byName.has(name));
    const groupBump = members
      .map((n) => bumps.get(n))
      .filter((bump): bump is Bump => bump !== undefined)
      .sort((a, b) => BUMPS.indexOf(b) - BUMPS.indexOf(a))[0];
    if (!groupBump) continue;
    const version = byName.get(members[0] ?? "")?.version ?? "";
    const breaking = /^0\./.test(version) ? groupBump !== "patch" : groupBump === "major";
    notes.push(
      `The fixed group of ${members.length} packages (${members[0]} ...) gets a ${groupBump} release from ${version}` +
        (breaking ? ": a breaking change. The CHANGELOG needs a migration note." : "."),
    );
  }

  const rows = [...new Set([...changed, ...bumps.keys()])]
    .sort()
    .map((name): Row => ({ name, changed: changed.has(name), bump: bumps.get(name) ?? "" }));
  return { errors, rows, notes, publishedCount: published.length };
}

/** A package whose version the pull request sets by hand. */
export interface HandVersion {
  readonly name: string;
  readonly before: string;
  readonly after: string;
  /** The version at the tip of the base branch. It is not `before` when main set a version after the branch started. */
  readonly main?: string | undefined;
}

/** The changesets that a pull request consumes, and the files of those that came to main after its merge base. */
export interface OwnRelease {
  readonly consumed: readonly ChangesetEntry[];
  readonly late: ReadonlySet<string>;
}

/** True when the version a is lower than the version b by SemVer. A text that is not a version is not lower. */
function isLower(a: string, b: string): boolean {
  const [left, right] = [parseVersion(a), parseVersion(b)];
  return left !== undefined && right !== undefined && compareVersions(left, right) < 0;
}

/**
 * The errors of a version that a pull request sets by hand while changesets of the package wait. The number of a hand
 * knows nothing of those changesets, so a patch can carry their breaking change to each caret range. pending is the
 * changesets after the merge: also those that main holds. A changeset of a fixed group counts for each member.
 *
 * Two repairs of a broken version pull request pass, because this rule must not hold the way out:
 *
 *   - A lower version. It takes a wrong number back, and the next version pull request raises it with the changesets.
 *   - A version pull request on a branch of its own. It consumes changesets of the package, and the ones that wait came
 *     to main after its merge base (release.late). They wait for the next version pull request. A changeset that the
 *     branch already had and that it leaves is not late, so it still fails.
 */
export function handVersionErrors(versions: readonly HandVersion[], pending: readonly ChangesetEntry[], fixed: readonly (readonly string[])[] = [], release: OwnRelease = { consumed: [], late: new Set() }): string[] {
  return versions.flatMap(({ name, before, after }) => {
    if (isLower(after, before)) return [];
    const group = fixed.find((members) => members.includes(name)) ?? [name];
    const names = (cs: ChangesetEntry): boolean => cs.releases !== undefined && group.some((member) => cs.releases[member] !== undefined);
    const ownRelease = release.consumed.some(names);
    const waiting = pending.filter((cs) => names(cs) && !(ownRelease && release.late.has(cs.file))).map((cs) => cs.file);
    if (waiting.length === 0) return [];
    return [
      `${name}: the pull request sets the version ${before} to ${after} by hand, and changesets of the package wait (${waiting.join(", ")}). ` +
        'The release would leave their changes out of the number and the CHANGELOG. Take the version back: the pull request "Version the packages" raises it.',
    ];
  });
}

/**
 * The errors of two pull requests that set the same version. The first merge sets it on main. The second pull request then
 * changes no version, and git merges the equal lines with no conflict, so its change ships under a number that main already
 * used. main is the version at the tip of the base branch, and before is the version at the merge base. A join of main moves
 * the merge base, so the rule then passes, and the other rules ask for a version or a changeset of the change. The label
 * "no-changeset" and an empty changeset turn those rules off, so joinedVersionErrors finds that case in the commits of the pull request.
 */
export function versionClashErrors(versions: readonly HandVersion[]): string[] {
  return versions.flatMap(({ name, before, after, main }) => {
    if (main === undefined || main === before || isLower(after, before) || isLower(main, after)) return [];
    return [
      `${name}: the pull request sets the version ${before} to ${after}, but main has ${main} since the branch started. ` +
        "The release skips a version that it already has, so this change would not get a number of its own. Merge main into the branch, and set a version above it or add a changeset.",
    ];
  });
}

/** A function that reads the GitHub API with the argument list of the GitHub CLI and gives its output. It throws for a failed read. */
export type GhRunner = (args: readonly string[], token: string) => string;

// An own runner can have no gh. Then curl reads the labels, with the token on its standard input and not in its arguments.
// GitHub holds at most 100 labels for each pull request, so one page has all of them.
function labelsWithCurl(path: string, token: string): string {
  const args = ["--config", "-", "--silent", "--show-error", "--fail", "--location", "--connect-timeout", "10", "--max-time", "20", "--header", "Accept: application/vnd.github+json", "--header", "X-GitHub-Api-Version: 2022-11-28", `${process.env["GITHUB_API_URL"] ?? "https://api.github.com"}/${path}`];
  const body = execFileSync("curl", args, { encoding: "utf8", input: `header = "Authorization: Bearer ${token}"\n`, timeout: 30_000, stdio: ["pipe", "pipe", "pipe"] });
  return (JSON.parse(body) as readonly { readonly name: string }[]).map((label) => label.name).join("\n");
}

const runGh: GhRunner = (args, token) => {
  try {
    return execFileSync("gh", [...args], { encoding: "utf8", env: { ...process.env, GH_TOKEN: token }, timeout: 30_000, stdio: ["ignore", "pipe", "pipe"] });
  } catch (error) {
    // Only a runner with no gh takes the other way. A failed read of gh stays a failed read.
    const path = args.find((arg) => arg.startsWith("repos/"));
    if ((error as NodeJS.ErrnoException).code !== "ENOENT" || path === undefined) throw error;
    return labelsWithCurl(path, token);
  }
};

/** The labels of a pull request, and where they come from. The warning is set when the live read failed. */
export interface LabelRead {
  readonly labels: readonly string[];
  readonly source: "live" | "event";
  readonly warning?: string | undefined;
}

/**
 * This function gives the labels of the pull request. It reads them with the GitHub API at run time, because the
 * event payload of a rerun is old and a label does not start a run. When the call has no pull request number or
 * no token, or the read fails, it uses the labels of the event (LABELS) and it sets a warning for a failed read.
 */
export function resolveLabels(env: Readonly<Record<string, string | undefined>>, run: GhRunner = runGh): LabelRead {
  const eventLabels = JSON.parse(env["LABELS"] || "[]") as string[];
  const number = env["PULL_NUMBER"];
  const repository = env["REPOSITORY"];
  const token = env["GH_TOKEN"];
  if (!number || !repository || !token) return { labels: eventLabels, source: "event" };
  try {
    const out = run(["api", "--paginate", `repos/${repository}/issues/${number}/labels?per_page=100`, "--jq", ".[].name"], token);
    return { labels: out.split("\n").map((line) => line.trim()).filter(Boolean), source: "live" };
  } catch (error) {
    const reason = error instanceof Error ? error.message.split("\n")[0] : String(error);
    return { labels: eventLabels, source: "event", warning: `The live read of the labels failed (${reason}). The check uses the labels of the event, which a rerun does not update.` };
  }
}

const git = (...args: string[]): string => execFileSync("git", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });

function readTextAt(ref: string, path: string): string | undefined {
  try {
    return git("show", `${ref}:${path}`);
  } catch {
    return undefined;
  }
}

function readJsonAt(ref: string, path: string): Record<string, unknown> | undefined {
  try {
    return JSON.parse(git("show", `${ref}:${path}`)) as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

function readChangeset(ref: string, file: string): ChangesetEntry {
  try {
    return { file, releases: parseChangeset(git("show", `${ref}:${file}`)) };
  } catch (error) {
    return { file, error: error instanceof Error ? error.message : String(error) };
  }
}

/** The published packages whose version the pull request changes. The merge base is the version before: main can be newer. */
function handVersions(base: string, head: string, changedFiles: readonly string[], packages: readonly PackageEntry[]): HandVersion[] {
  const changed = packages.filter((pkg) => pkg.private !== true && changedFiles.includes(posix.join(pkg.dir, "package.json")));
  if (changed.length === 0) return [];
  const from = git("merge-base", base, head).trim();
  return changed.flatMap(({ name, dir, version }) => {
    const before = readJsonAt(from, posix.join(dir, "package.json"))?.["version"];
    if (typeof before !== "string" || version === undefined || before === version) return [];
    const main = readJsonAt(base, posix.join(dir, "package.json"))?.["version"];
    return [{ name, before, after: version, main: typeof main === "string" ? main : undefined }];
  });
}

/**
 * The errors of the packages whose version the pull request set in a commit of its own, and that main passed or has too
 * after a join of main. Only the commits show it, because the version is then no change of the pull request. The names are
 * the packages with a change that ships and with no changeset, so a change of a test gives no error.
 */
function joinedVersionErrors(base: string, head: string, packages: readonly PackageEntry[], unreleased: ReadonlySet<string>): string[] {
  return packages.flatMap(({ name, dir, version }) => {
    const file = posix.join(dir, "package.json");
    if (version === undefined || !unreleased.has(name) || readJsonAt(base, file)?.["version"] !== version) return [];
    // Without --full-history, git follows only the side of main at the join and hides the commit
    const own = git("log", "--full-history", "--no-merges", "--format=%H", `${base}..${head}`, "--", file).split("\n").filter(Boolean).flatMap((commit) => {
      const [before, after] = [`${commit}^`, commit].map((ref) => readJsonAt(ref, file)?.["version"]);
      return typeof before === "string" && typeof after === "string" && isLower(before, after) && !isLower(version, after) ? [after] : [];
    })[0];
    if (own === undefined) return [];
    return [
      `${name}: a commit of the pull request sets the version ${own}, and main already has ${version}. The change would not get a number of its own. ` +
        "Set a version above it or add a changeset. Is the commit from a different pull request that main has? Then rebase the branch onto main.",
    ];
  });
}

/** The changesets that wait after the merge: those of the base and of the head, without those that the pull request consumes. */
function pendingChangesets(base: string, head: string, dir: string, consumed: readonly string[]): { readonly pending: ChangesetEntry[]; readonly release: OwnRelease } {
  const filesAt = (ref: string): string[] =>
    git("ls-tree", "--name-only", ref, `${dir}/`)
      .split("\n")
      .filter((f) => f.endsWith(".md") && posix.basename(f).toLowerCase() !== "readme.md");
  const atBase = new Set(filesAt(base));
  const mergeBase = git("merge-base", base, head).trim();
  const from = new Set(filesAt(mergeBase));
  // A file of the merge base that the base no longer has: a release consumed it after the branch started.
  const atHead = filesAt(head).filter((file) => atBase.has(file) || !from.has(file));
  const own = new Set(atHead);
  // The mode "pre" keeps each consumed changeset, and pre.json names it.
  const pre = readJsonAt(head, `${dir}/pre.json`)?.["changesets"];
  const done = new Set([...consumed, ...(Array.isArray(pre) ? pre.map((id) => `${dir}/${String(id)}.md`) : [])]);
  const waiting = [...atHead.map((file) => [head, file] as const), ...[...atBase].filter((file) => !own.has(file)).map((file) => [base, file] as const)];
  return {
    pending: waiting.filter(([, file]) => !done.has(file)).map(([ref, file]) => readChangeset(ref, file)),
    release: { consumed: consumed.map((file) => readChangeset(mergeBase, file)), late: new Set([...atBase].filter((file) => !from.has(file) && !own.has(file))) },
  };
}

export function main(env: Readonly<Record<string, string | undefined>> = process.env): number {
  const base = env["BASE_SHA"];
  const head = env["HEAD_SHA"];
  if (!base || !head) throw new Error("BASE_SHA and HEAD_SHA are needed (the check runs on a pull request, or on the pull request of a dispatched run).");
  const dir = env["CHANGESET_DIR"] || ".changeset";
  // Everything is read at the head commit of the pull request, not from the working tree.
  const config = readJsonAt(head, `${dir}/config.json`);
  if (!config) {
    process.stdout.write(`${dir}/config.json does not exist: the repository does not use changesets. The check passes.\n`);
    return 0;
  }
  const range = `${base}...${head}`;
  const changedFiles = git("diff", "--name-only", "--no-renames", range).split("\n").filter(Boolean);
  const csFiles = git("diff", "--name-only", "--no-renames", "--diff-filter=AM", range, "--", `${dir}/*.md`)
    .split("\n")
    .filter((f) => f && posix.basename(f).toLowerCase() !== "readme.md");

  const packages = git("ls-tree", "-r", "--name-only", head)
    .split("\n")
    .filter((f) => posix.basename(f) === "package.json" && !f.split("/").includes("node_modules"))
    .flatMap((file): PackageEntry[] => {
      const pkg = readJsonAt(head, file) ?? {};
      const name = pkg["name"];
      if (typeof name !== "string" || name === "") return [];
      const version = typeof pkg["version"] === "string" ? pkg["version"] : undefined;
      return [{ name, version, private: pkg["private"] === true, dir: dirname(file).replace(/\\/g, "/") }];
    });

  const consumedChangesets = git("diff", "--name-only", "--no-renames", "--diff-filter=D", range, "--", `${dir}/*.md`)
    .split("\n")
    .filter((f) => f && posix.basename(f).toLowerCase() !== "readme.md");
  const internal = new Set(packages.map((p) => p.name));
  const packageJsonChanges: Record<string, boolean> = {};
  const releaseOnly: Record<string, boolean> = {};
  for (const file of changedFiles.filter((f) => posix.basename(f) === "package.json")) {
    const before = readJsonAt(base, file);
    const after = readJsonAt(head, file);
    packageJsonChanges[file] = packageJsonChanged(before, after);
    releaseOnly[file] = packageJsonReleaseOnly(before, after, internal);
  }
  const selfVersioned: Record<string, boolean> = {};
  for (const file of changedFiles.filter((f) => posix.basename(f) === "package.json")) {
    const changelog = posix.join(posix.dirname(file), "CHANGELOG.md");
    selfVersioned[file] = packageSelfVersioned(readJsonAt(base, file), readJsonAt(head, file), internal, readTextAt(base, changelog), readTextAt(head, changelog));
  }
  const changesets = csFiles.map((file) => readChangeset(head, file));
  const fixed = (config["fixed"] as string[][] | undefined) ?? [];
  const headRef = env["HEAD_REF"] ?? "";
  const read = resolveLabels(env);
  if (read.warning) process.stdout.write(`::warning::${read.warning}\n`);
  const extra = (env["IGNORE"] ?? "").split(/\s+/).filter(Boolean);
  const input: EvaluateInput = {
    packages,
    changedFiles,
    packageJsonChanges,
    releaseOnly,
    selfVersioned,
    consumedChangesets,
    changesets,
    headRef,
    labels: read.labels,
    ignore: [...DEFAULT_IGNORE, ...extra],
    fixed,
    releaseIgnore: Array.isArray(config["ignore"]) ? config["ignore"].filter((x): x is string => typeof x === "string") : [],
    versionPrivate: versionsPrivate(config["privatePackages"], changesetsVersion(readJsonAt(head, "package.json"), readTextAt(head, "pnpm-lock.yaml"))),
  };
  const result = evaluate(input);

  // The label "no-changeset" does not skip this rule: a version set by hand often has that label. Only the version pull
  // request of changesets sets versions while changesets stay (the mode "pre" keeps them).
  const { pending, release } = pendingChangesets(base, head, dir, consumedChangesets);
  const versions = headRef.startsWith("changeset-release/") ? [] : handVersions(base, head, changedFiles, packages);
  const handErrors = [...handVersionErrors(versions, pending, fixed, release), ...versionClashErrors(versions)];
  // The label and an empty changeset both say "no release". A pull request that set a version says the opposite, so these
  // rows come from an evaluation with no label.
  const { rows } = evaluate({ ...input, labels: [] });
  handErrors.push(...joinedVersionErrors(base, head, packages, new Set(rows.filter((row) => row.changed && !row.bump).map((row) => row.name))));

  const summary: string[] = [];
  if (result.skipped) {
    summary.push(`### Changesets\n\nThe check skips ${result.skipped}. Labels read from ${read.source === "live" ? "the API" : "the event"}.`);
    process.stdout.write(`The check skips ${result.skipped}.\n`);
  } else {
    summary.push("### Changesets", "", "| Package | Changed | Changeset |", "|---|---|---|");
    for (const row of result.rows) summary.push(`| \`${row.name}\` | ${row.changed ? "yes" : "no"} | ${row.bump || "none"} |`);
    if (result.rows.length === 0) summary.push("| (no published package changes) | | |");
    for (const note of result.notes) {
      summary.push("", note);
      process.stdout.write(`${note}\n`);
    }
    for (const error of result.errors) process.stdout.write(`::error::${error}\n`);
  }
  for (const error of handErrors) {
    summary.push("", error);
    process.stdout.write(`::error::${error}\n`);
  }
  const stepSummary = env["GITHUB_STEP_SUMMARY"];
  if (stepSummary) appendFileSync(stepSummary, `${summary.join("\n")}\n`);
  return result.errors.length + handErrors.length > 0 ? 1 : 0;
}

if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) process.exitCode = main();
