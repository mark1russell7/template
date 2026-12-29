/**
 * The semver gate: the version bump of a change fits the change of its public API.
 *
 * The gate has three steps. `classifyReports` compares the report at the base with the report at the
 * head, and gives each removed, changed and added export. `fitChanges` asks the TypeScript checker if
 * each changed export still fits each old use. A line diff is not sufficient: an optional member that a
 * `Pick` keeps changes a line and breaks nothing. `apiLevel` and `checkBump` then give the bump that
 * the change needs by the rules of Semantic Versioning, and compare it with the bump of the version.
 *
 * The functions of this module do no I/O. The module `fit.ts` has `fitChanges`.
 */
import { byCode } from "./entries.ts";
import type { FitResult } from "./fit.ts";
import { isPrivateKey, reportGraph, type ReportGraph } from "./links.ts";
import { apiModel, type ApiNameKind } from "./model.ts";

/** One export of a report: a name of an entry with its declaration, or a command of the field `bin`. */
export interface ApiExport {
  /** The key of the declaration, `file#name`. An external name has `pkg#name`. A command has its path. */
  readonly key: string;
  /** True when the entry exports the name as a type only. */
  readonly isType: boolean;
  /** The kind of the name. A command has the kind `declaration`. */
  readonly kind: ApiNameKind;
  /** The text of the declaration in the report. A name with no declaration in the report has an empty text. */
  readonly text: string;
}

/** The kind of a change of an export. Only the base has a removed export, and only the head has an added export. */
export type ApiChangeKind = "removed" | "changed" | "added";

/** One change of the public API between two reports. */
export interface ApiChange {
  readonly change: ApiChangeKind;
  /** The subpath of the entry, for example `.` or `./svg`. A command of the field `bin` has the subpath `bin`. */
  readonly subpath: string;
  /** The exported name or the command. A change of a whole entry has an empty name. */
  readonly name: string;
  /** The export in the base report. A change `added` has no `before`. */
  readonly before?: ApiExport;
  /** The export in the head report. A change `removed` has no `after`. */
  readonly after?: ApiExport;
}

/** The API of one report, by a key of the subpath and the name. */
interface ReportApi {
  readonly entries: ReadonlySet<string>;
  readonly exports: ReadonlyMap<string, { readonly subpath: string; readonly name: string; readonly value: ApiExport }>;
}

/** This function gives the key of an export in the maps of this module. */
const idOf = (subpath: string, name: string): string => `${subpath}\u0000${name}`;

/** This function reads the entries, the names, the commands and the declarations of a report. */
function reportApi(report: string): ReportApi {
  const model = apiModel(report, "");
  const entries = new Set<string>();
  const exports = new Map<string, { subpath: string; name: string; value: ApiExport }>();
  for (const entry of model.entries) {
    entries.add(entry.subpath);
    for (const name of entry.names) {
      const text = model.declarations[name.key]?.text ?? "";
      exports.set(idOf(entry.subpath, name.name), { subpath: entry.subpath, name: name.name, value: { key: name.key, isType: name.isType, kind: name.kind, text } });
    }
  }
  let inBin = false;
  for (const line of report.replace(/\r\n/g, "\n").split("\n")) {
    if (line.startsWith("## ")) {
      inBin = line.startsWith("## bin:");
      continue;
    }
    const command = inBin ? /^(\S+): (.+)$/.exec(line) : null;
    if (command?.[1] !== undefined) {
      exports.set(idOf("bin", command[1]), { subpath: "bin", name: command[1], value: { key: command[2] ?? "", isType: false, kind: "declaration", text: "" } });
    }
  }
  return { entries, exports };
}

/**
 * This function gives a comparison of two declarations that have one text. They differ when a name in the text has
 * a different target. A private declaration is a part of each declaration that uses it, so the comparison goes
 * into it. An exported declaration has its own change, so its key is sufficient.
 */
function linksDiffer(base: ReportGraph, head: ReportGraph): (before: string, after: string) => boolean {
  const known = new Map<string, boolean>();
  return (before, after) => {
    const seen = new Set<string>();
    const pending: [string, string][] = [[before, after]];
    const id = `${before} ${after}`;
    const answer = known.get(id);
    if (answer !== undefined) return answer;
    let differ = false;
    for (let next = pending.pop(); next !== undefined && !differ; next = pending.pop()) {
      const [a, b] = next;
      if (seen.has(`${a} ${b}`)) continue;
      seen.add(`${a} ${b}`);
      const old = base.nodes.get(a);
      const current = head.nodes.get(b);
      if (old === undefined || current === undefined) differ = old !== current;
      else if (old.text !== current.text || old.links.size !== current.links.size) differ = true;
      else {
        for (const [name, target] of old.links) {
          const other = current.links.get(name) ?? "";
          if (isPrivateKey(target) && isPrivateKey(other)) pending.push([target, other]);
          else if (target !== other) differ = true;
        }
      }
    }
    known.set(id, differ);
    return differ;
  };
}

/** This function is true when two exports of one name differ. */
function differs(a: ApiExport, b: ApiExport, subpath: string): boolean {
  // The path of a command is not part of the API: a user starts the command by its name
  if (subpath === "bin") return false;
  return a.key !== b.key || a.isType !== b.isType || a.kind !== b.kind || a.text !== b.text;
}

/**
 * This function compares the report `base` with the report `head`. It gives each removed, changed and
 * added export, in the order of the subpath and the name. A removed or added entry gives one change with an
 * empty name, and no change for each of its names. A command of the field `bin` has the subpath `bin`.
 *
 * When the two reports have the form 2, an export with the same text is also `changed` when a name in the text has
 * a new target, or when a private declaration that it uses changes.
 */
export function classifyReports(base: string, head: string): ApiChange[] {
  const before = reportApi(base);
  const after = reportApi(head);
  const graphs = [reportGraph(base), reportGraph(head)] as const;
  const inLinks = graphs[0].form > 1 && graphs[1].form > 1 ? linksDiffer(...graphs) : () => false;
  const changes: ApiChange[] = [];
  for (const subpath of before.entries) if (!after.entries.has(subpath)) changes.push({ change: "removed", subpath, name: "" });
  for (const subpath of after.entries) if (!before.entries.has(subpath)) changes.push({ change: "added", subpath, name: "" });
  // The names of a removed or added entry go with the change of the entry
  const shared = (subpath: string): boolean => subpath === "bin" || (before.entries.has(subpath) && after.entries.has(subpath));
  for (const [id, old] of before.exports) {
    if (!shared(old.subpath)) continue;
    const current = after.exports.get(id);
    if (current === undefined) changes.push({ change: "removed", subpath: old.subpath, name: old.name, before: old.value });
    else if (differs(old.value, current.value, old.subpath) || (old.value.kind === "declaration" && old.subpath !== "bin" && inLinks(old.value.key, current.value.key))) changes.push({ change: "changed", subpath: old.subpath, name: old.name, before: old.value, after: current.value });
  }
  for (const [id, current] of after.exports) {
    if (shared(current.subpath) && !before.exports.has(id)) changes.push({ change: "added", subpath: current.subpath, name: current.name, after: current.value });
  }
  return changes.sort((a, b) => byCode(a.subpath, b.subpath) || byCode(a.name, b.name));
}

/** The level of a change of an API: a break, a feature (only added exports or changes that fit), or no change. */
export type ApiLevel = "break" | "feature" | "none";

/**
 * This function gives the level of the changes of an API. A removed export and a change that does not fit
 * (`breaks` or `unchecked`) are a break: an unclear change counts as a break. An added export and a change
 * that fits are a feature.
 */
export function apiLevel(changes: readonly ApiChange[], fits: readonly FitResult[]): ApiLevel {
  if (changes.some((change) => change.change === "removed")) return "break";
  if (fits.some((fit) => fit.verdict !== "fits")) return "break";
  const fitted = new Set(fits.map((fit) => fit.change));
  if (changes.some((change) => change.change === "changed" && !fitted.has(change))) return "break";
  return changes.length > 0 ? "feature" : "none";
}

/** A bump of a version, from the smallest to the largest: none, patch, minor, major. */
export type Bump = "none" | "patch" | "minor" | "major";

const RANK: Readonly<Record<Bump, number>> = { none: 0, patch: 1, minor: 2, major: 3 };

/** This function gives the larger of two bumps. */
export const largerBump = (a: Bump, b: Bump): Bump => (RANK[a] >= RANK[b] ? a : b);

/** A version of SemVer 2.0.0. */
export interface Version {
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
  /** The pre-release part after `-`, or an empty text. */
  readonly prerelease: string;
}

const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

/** This function reads a version of SemVer 2.0.0, or gives undefined. */
export function parseVersion(text: string): Version | undefined {
  const match = SEMVER.exec(text.trim());
  if (match === null) return undefined;
  return { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]), prerelease: match[4] ?? "" };
}

/** This function reads a version, or throws an error that names the version. */
function versionOf(text: string): Version {
  const version = parseVersion(text);
  if (version === undefined) throw new Error(`The version ${JSON.stringify(text)} is not a version of Semantic Versioning.`);
  return version;
}

/**
 * This function gives the bump that a change of the level `level` needs from the version `version`. Before
 * 1.0.0, a break needs MINOR and a feature needs PATCH. From 1.0.0, a break needs MAJOR and a feature needs MINOR.
 *
 * @throws Error when `version` is not a version of Semantic Versioning
 */
export function neededBump(level: ApiLevel, version: string): Bump {
  if (level === "none") return "none";
  const stable = versionOf(version).major > 0;
  if (level === "break") return stable ? "major" : "minor";
  return stable ? "minor" : "patch";
}

/**
 * This function gives the bump from the version `base` to the version `head`: the first part of the
 * version core that changes. A pre-release part is not a bump: `1.2.0-rc.1` after `1.1.0` is a MINOR bump.
 *
 * @throws Error when a version is not a version of Semantic Versioning, or when `head` is below `base`
 */
export function bumpOf(base: string, head: string): Bump {
  const a = versionOf(base);
  const b = versionOf(head);
  const order = b.major - a.major || b.minor - a.minor || b.patch - a.patch;
  if (order < 0) throw new Error(`The version ${head} is below the version ${base}.`);
  if (b.major !== a.major) return "major";
  if (b.minor !== a.minor) return "minor";
  if (b.patch !== a.patch) return "patch";
  return "none";
}

/** The check of a bump against a level of change. */
export interface BumpCheck {
  /** True when the bump is equal to or larger than the bump that the level needs. */
  readonly ok: boolean;
  readonly level: ApiLevel;
  readonly needed: Bump;
  readonly actual: Bump;
  /** A sentence for a person. */
  readonly message: string;
}

/**
 * This function checks the bump `actual` from the version `base` against the level `level`. A larger bump
 * than the needed bump passes.
 *
 * @throws Error when `base` is not a version of Semantic Versioning
 */
export function checkBump(level: ApiLevel, base: string, actual: Bump): BumpCheck {
  const needed = neededBump(level, base);
  const ok = RANK[actual] >= RANK[needed];
  const what = level === "break" ? "a break of the API" : level === "feature" ? "a new feature of the API" : "no change of the API";
  const message = ok
    ? `${what}: the bump ${actual} from ${base} is sufficient.`
    : `${what} needs a ${needed.toUpperCase()} bump from ${base}, and the change gives ${actual === "none" ? "no bump" : `a ${actual.toUpperCase()} bump`}.`;
  return { ok, level, needed, actual, message };
}

/**
 * This function gives the largest bump of each package in the changesets `files` (the text of each file
 * `.changeset/*.md`). The frontmatter of a changeset has a line `"name": minor` for each package.
 */
export function changesetBumps(files: readonly string[]): Map<string, Bump> {
  const bumps = new Map<string, Bump>();
  for (const file of files) {
    const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(file.trimStart())?.[1];
    if (front === undefined) continue;
    for (const line of front.split(/\r?\n/)) {
      const match = /^\s*(["']?)([^"':\s][^"':]*)\1\s*:\s*(major|minor|patch|none)\s*$/.exec(line);
      if (match?.[2] === undefined) continue;
      const bump = match[3] as Bump;
      bumps.set(match[2], largerBump(bumps.get(match[2]) ?? "none", bump));
    }
  }
  return bumps;
}
