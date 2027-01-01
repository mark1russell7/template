/// <reference path="./semver.d.ts" />
/**
 * The plan of a security update of a lockfile. The lockfile itself takes the target version of a transitive package,
 * when each range that asks for the package admits the target. An override of the package manager has no end, so it is
 * the second choice. The plan gives the reasons when the lockfile edit is not safe.
 *
 * The functions are pure. The caller reads the files, and it gives the manifests of the parents. A `pnpm-lock.yaml`
 * does not have the ranges of the dependencies of a package. A `package-lock.json` has them.
 */
import satisfies from "semver/functions/satisfies.js";
import { parseAllDocuments } from "yaml";

/** The version that a bump writes, with the facts of its manifest that a lockfile repeats. */
export interface BumpTarget {
  readonly version: string;
  /** The field `dist.integrity` of the registry. */
  readonly integrity: string;
  readonly engines: Readonly<Record<string, string>>;
  readonly dependencies: Readonly<Record<string, string>>;
}

/** A security update of a package, as data. */
export interface SharedBump {
  readonly name: string;
  /** The first version of the release line of the target. The plan does not read a version below it. */
  readonly from: string;
  /** The first version of the line with no advisory. A version from `from` to below `fixed` is a bad version. */
  readonly fixed: string;
  /** The target has no install script, no `os`, `cpu` or `libc` limit, no `bin` and no peer dependency. */
  readonly target: BumpTarget;
  /** The advisories that the bump closes. */
  readonly advisories: readonly string[];
}

/** The dependency fields of the manifest of a parent. */
export type ParentManifest = Readonly<Partial<Record<"dependencies" | "optionalDependencies" | "peerDependencies", Readonly<Record<string, string>>>>>;

/** This function gives the manifest of the package `name` at `version`, or undefined when it has no read. */
export type ManifestOf = (name: string, version: string) => ParentManifest | undefined;

/**
 * The plan for one lockfile. The kind `none` has no bad version. The kind `bump` has the new text of the lockfile. The
 * kind `override` has the reasons why the lockfile edit is not safe, so a person or an override must do the update.
 */
export type LockPlan =
  | { readonly kind: "none" }
  | { readonly kind: "bump"; readonly versions: readonly string[]; readonly text: string }
  | { readonly kind: "override"; readonly versions: readonly string[]; readonly reasons: readonly string[] };

/** A map of unknown values, as a parser gives it. */
type Fields = Readonly<Record<string, unknown>>;

/** This function gives a value as a map, or an empty map. */
const fields = (value: unknown): Fields => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Fields) : {});

/** This function gives the names of the values of a map that are strings, with the strings. */
const texts = (value: unknown): [string, string][] => Object.entries(fields(value)).filter((entry): entry is [string, string] => typeof entry[1] === "string");

/** This function gives a map of strings as one text with a fixed order and no spaces, for a compare. */
const canonical = (value: unknown): string =>
  JSON.stringify(
    texts(value)
      .map(([name, text]) => [name, text.replace(/\s+/g, "")])
      .sort(([a = ""], [b = ""]) => (a < b ? -1 : 1)),
  );

/** This function tells if `version` is a release version that the bump replaces. */
export const isBadVersion = (bump: Pick<SharedBump, "from" | "fixed">, version: string): boolean => /^\d+\.\d+\.\d+$/.test(version) && satisfies(version, `>=${bump.from} <${bump.fixed}`);

/** This function tells if a range of npm admits the target. A range that is not a range of npm (`link:`, a git URL) admits nothing. */
const admits = (range: string, bump: SharedBump): boolean => satisfies(bump.target.version, range);

/** This function gives the parts of a key `name@version` of `pnpm-lock.yaml`. The version keeps its peer suffix. */
function splitKey(key: string): { readonly name: string; readonly version: string } {
  const at = key.indexOf("@", 1);
  return at < 0 ? { name: key, version: "" } : { name: key.slice(0, at), version: key.slice(at + 1) };
}

/** This function gives a version with no peer suffix `(...)`. */
const withoutPeers = (version: string): string => version.replace(/\(.*$/s, "");

/** The fields of a block of `packages` that the target can replace. Each other field is a fact that the target does not have. */
const PNPM_FIELDS: ReadonlySet<string> = new Set(["resolution", "engines", "deprecated"]);

/** This function gives the reasons against a bump in one document of `pnpm-lock.yaml`. */
function pnpmReasons(document: Fields, bump: SharedBump, bad: ReadonlySet<string>, manifestOf: ManifestOf): string[] {
  const { name, target } = bump;
  const reasons: string[] = [];
  for (const [selector, range] of texts(document["overrides"])) {
    const child = selector.slice(selector.lastIndexOf(">") + 1);
    if (splitKey(child).name === name) reasons.push(`the override "${selector}": "${range}" sets the version`);
  }
  // The specifier of an importer is in the lockfile. A specifier `catalog:` names a range of the block `catalogs`
  const catalogs = fields(document["catalogs"]);
  for (const [catalog, entries] of Object.entries(catalogs)) {
    const entry = fields(fields(entries)[name]);
    if (bad.has(String(entry["version"])) && !admits(String(entry["specifier"]), bump)) reasons.push(`the catalog "${catalog}" asks for ${String(entry["specifier"])}`);
  }
  for (const [path, importer] of Object.entries(fields(document["importers"]))) {
    for (const group of Object.values(fields(importer))) {
      const entry = fields(fields(group)[name]);
      const specifier = String(entry["specifier"]);
      if (bad.has(String(entry["version"])) && !specifier.startsWith("catalog:") && !admits(specifier, bump)) reasons.push(`the importer "${path}" asks for ${specifier}`);
    }
  }
  const packages = fields(document["packages"]);
  for (const [key, value] of Object.entries(fields(document["snapshots"]))) {
    const own = splitKey(key);
    const snapshot = fields(value);
    const resolved = [...texts(snapshot["dependencies"]), ...texts(snapshot["optionalDependencies"])];
    if (own.name === name && bad.has(own.version)) {
      // The versions that the bad version uses must be the versions that the target can use
      const names = resolved.map(([dependency]) => dependency).sort();
      const wanted = Object.keys(target.dependencies).sort();
      if (names.join(" ") !== wanted.join(" ")) reasons.push(`${key} has other dependencies than ${target.version}`);
      else for (const [dependency, version] of resolved) if (!satisfies(withoutPeers(version), target.dependencies[dependency] ?? "")) reasons.push(`${key} uses ${dependency} ${version}, and ${target.version} asks for ${target.dependencies[dependency] ?? ""}`);
      const facts = fields(packages[key]);
      for (const field of Object.keys(facts)) if (!PNPM_FIELDS.has(field)) reasons.push(`${key} has the field ${field}, and ${target.version} does not`);
      if (canonical(facts["engines"]) !== canonical(target.engines)) reasons.push(`${key} has other engines than ${target.version}`);
      if (typeof fields(facts["resolution"])["integrity"] !== "string" || Object.keys(fields(facts["resolution"])).length !== 1) reasons.push(`${key} does not come from the registry`);
      continue;
    }
    if (!resolved.some(([dependency, version]) => dependency === name && bad.has(version))) continue;
    const version = withoutPeers(own.version);
    const manifest = manifestOf(own.name, version);
    if (manifest === undefined) {
      reasons.push(`no read of the range of ${own.name}@${version}`);
      continue;
    }
    // An optional dependency wins over a dependency with the same name, as in npm
    const range = manifest.optionalDependencies?.[name] ?? manifest.dependencies?.[name] ?? manifest.peerDependencies?.[name];
    if (range === undefined) reasons.push(`the manifest of ${own.name}@${version} has no range`);
    else if (!admits(range, bump)) reasons.push(`${own.name}@${version} asks for ${range}`);
  }
  return reasons;
}

/** This function gives the value of the scalar of a line of YAML, with no quotes. */
const scalar = (text: string): string => text.trim().replace(/^(['"])(.*)\1$/, "$2");

/** This function gives a line of YAML with no empty map `{}` at its end. */
const withoutEmptyMap = (line: string): string => (line.endsWith("{}") ? line.slice(0, -2).trimEnd() : line);

/**
 * This function gives the indent, the key and the value of a line `key: value` of YAML. It gives undefined for a comment and for a
 * line with no key. It reads the line one time from left to right, so a long line of a lockfile does not make it slow.
 */
function entryOf(line: string): { readonly indent: number; readonly key: string; readonly value: string } | undefined {
  let indent = 0;
  while (line[indent] === " ") indent++;
  if (/^[\s#]?$/.test(line.charAt(indent))) return undefined;
  const space = line.indexOf(": ", indent + 1);
  if (space >= 0) return { indent, key: line.slice(indent, space), value: line.slice(space + 2) };
  return line.endsWith(":") && line.length > indent + 1 ? { indent, key: line.slice(indent, -1), value: "" } : undefined;
}

/** This function writes the target in the lines of `pnpm-lock.yaml`. Each other line stays as it is. */
function pnpmText(text: string, bump: SharedBump, bad: ReadonlySet<string>, eol: string): string {
  const { name, target } = bump;
  const quote = name.startsWith("@") ? "'" : "";
  const targetKey = `  ${quote}${name}@${target.version}${quote}:`;
  const engines = Object.entries(target.engines).map(([engine, range]) => `${engine}: '${range}'`);
  const block = [targetKey, `    resolution: {integrity: ${target.integrity}}`, ...(engines.length > 0 ? [`    engines: {${engines.join(", ")}}`] : [])];
  // Each document has its own blocks, so the search for a target that is there reads one document at a time
  return text
    .split(/^(?=---\r?$)/m)
    .map((document) => {
      const lines = document.split(/\r?\n/);
      const out: string[] = [];
      const keys: string[] = [];
      const written = new Set<string>();
      let section = "";
      const present = (at: string): boolean => {
        const start = lines.indexOf(`${at}:`);
        if (start < 0) return false;
        for (let index = start + 1; index < lines.length && !/^\S/.test(lines[index] ?? ""); index++) if (withoutEmptyMap(lines[index] ?? "") === targetKey) return true;
        return false;
      };
      for (const at of ["packages", "snapshots"]) if (present(at)) written.add(at);
      for (let index = 0; index < lines.length; index++) {
        const line = lines[index] ?? "";
        const entry = entryOf(line);
        if (entry === undefined) {
          out.push(line);
          continue;
        }
        const depth = entry.indent / 2;
        const key = scalar(entry.key);
        const value = scalar(entry.value);
        keys.length = depth;
        keys[depth] = key;
        section = keys[0] ?? "";
        const own = splitKey(key);
        if (depth === 1 && (section === "packages" || section === "snapshots") && own.name === name && bad.has(own.version)) {
          // The block ends at the blank line after it
          let end = index + 1;
          while (end < lines.length && (lines[end] ?? "").startsWith("    ")) end++;
          if (written.has(section)) {
            index = (lines[end] ?? "") === "" ? end : end - 1;
          } else {
            written.add(section);
            out.push(...(section === "packages" ? block : [line.replace(entry.key, () => targetKey.trim().slice(0, -1)), ...lines.slice(index + 1, end)]));
            index = end - 1;
          }
          continue;
        }
        const reference = section === "snapshots" ? depth === 3 && key === name : (section === "importers" && depth === 4 && key === "version" && keys[3] === name) || (section === "catalogs" && depth === 3 && key === "version" && keys[2] === name);
        out.push(reference && bad.has(value) ? line.replace(value, () => target.version) : line);
      }
      return out.join(eol);
    })
    .join("");
}

/** This function gives the plan of a bump for the text of a `pnpm-lock.yaml` file of version 9. */
export function planPnpmLock(text: string, bump: SharedBump, manifestOf: ManifestOf): LockPlan {
  // The parse of a large lockfile is slow, and most lockfiles do not have the package in a bad version
  const mark = `${bump.name}@`;
  if (!text.split(mark).some((rest, index) => index > 0 && isBadVersion(bump, /^[\d.]+/.exec(rest)?.[0] ?? ""))) return { kind: "none" };
  const documents = parseAllDocuments(text).map((document) => fields(document.toJS()));
  const bad = new Set<string>();
  const reasons: string[] = [];
  for (const document of documents) {
    if (!/^9\./.test(String(document["lockfileVersion"]))) reasons.push(`the lockfile has the version ${String(document["lockfileVersion"])}, and the plan reads version 9`);
    for (const key of [...Object.keys(fields(document["packages"])), ...Object.keys(fields(document["snapshots"]))]) {
      const own = splitKey(key);
      if (own.name === bump.name && isBadVersion(bump, withoutPeers(own.version))) bad.add(withoutPeers(own.version));
    }
  }
  if (bad.size === 0) return { kind: "none" };
  const versions = [...bad].sort();
  for (const document of documents) reasons.push(...pnpmReasons(document, bump, bad, manifestOf));
  const after = pnpmText(text, bump, bad, text.includes("\r\n") ? "\r\n" : "\n");
  // An alias, a patch and a peer suffix name the version in a form that the edit does not write
  for (const version of versions) if (new RegExp(`(?:^|[^\\w./-])${bump.name.replaceAll(".", "\\.")}@${version.replaceAll(".", "\\.")}(?![\\w.-])`, "m").test(after)) reasons.push(`an alias, a patch or a peer suffix names ${bump.name}@${version}`);
  return reasons.length > 0 ? { kind: "override", versions, reasons: [...new Set(reasons)] } : { kind: "bump", versions, text: after };
}

/** The fields of an entry of `package-lock.json` that the target can replace or that npm calculates from the tree. */
const NPM_FIELDS: ReadonlySet<string> = new Set(["version", "resolved", "integrity", "license", "engines", "dependencies", "dev", "optional", "devOptional", "peer", "funding", "deprecated"]);

/** The dependency fields of an entry of `package-lock.json`. */
const NPM_GROUPS = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"] as const;

/** This function gives the path of the entry that `name` resolves to from the entry `path`, as Node.js finds it. */
function resolvedPath(packages: Fields, path: string, name: string): string | undefined {
  for (let folder = path; ; folder = folder.slice(0, Math.max(0, folder.lastIndexOf("/")))) {
    const candidate = folder === "" ? `node_modules/${name}` : `${folder}/node_modules/${name}`;
    if (!folder.endsWith("node_modules") && packages[candidate] !== undefined) return candidate;
    if (folder === "") return undefined;
  }
}

/** This function gives the URL of the tarball of a version on the registry of npm. */
const tarballOf = (name: string, version: string): string => `https://registry.npmjs.org/${name}/-/${name.slice(name.lastIndexOf("/") + 1)}-${version}.tgz`;

/** This function gives the plan of a bump for the text of a `package-lock.json` file of version 3. */
export function planNpmLock(text: string, bump: SharedBump): LockPlan {
  if (!text.includes(bump.name)) return { kind: "none" };
  let lock: Fields;
  try {
    lock = fields(JSON.parse(text));
  } catch {
    return { kind: "override", versions: [], reasons: ["the lockfile is not JSON"] };
  }
  const { name, target } = bump;
  const packages = fields(lock["packages"]);
  const suffix = `node_modules/${name}`;
  const isOwn = (path: string, entry: Fields): boolean => (typeof entry["name"] === "string" ? entry["name"] === name : path === suffix || path.endsWith(`/${suffix}`));
  const paths = Object.keys(packages).filter((path) => isOwn(path, fields(packages[path])) && isBadVersion(bump, String(fields(packages[path])["version"])));
  if (paths.length === 0) return { kind: "none" };
  const versions = [...new Set(paths.map((path) => String(fields(packages[path])["version"])))].sort();
  const reasons: string[] = [];
  if (lock["lockfileVersion"] !== 3) reasons.push(`the lockfile has the version ${String(lock["lockfileVersion"])}, and the plan reads version 3`);
  for (const path of paths) {
    const entry = fields(packages[path]);
    for (const field of Object.keys(entry)) if (!NPM_FIELDS.has(field)) reasons.push(`${path} has the field ${field}, and ${target.version} does not`);
    if (entry["resolved"] !== tarballOf(name, String(entry["version"]))) reasons.push(`${path} does not come from the registry of npm`);
    if (canonical(entry["engines"]) !== canonical(target.engines)) reasons.push(`${path} has other engines than ${target.version}`);
    if (canonical(entry["dependencies"]) !== canonical(target.dependencies)) reasons.push(`${path} has other dependencies than ${target.version}`);
  }
  for (const [path, value] of Object.entries(packages)) {
    for (const group of NPM_GROUPS) {
      const range = fields(fields(value)[group])[name];
      if (typeof range !== "string" || !paths.includes(resolvedPath(packages, path, name) ?? "")) continue;
      if (!admits(range, bump)) reasons.push(`${path === "" ? "the root package" : path} asks for ${range}`);
    }
  }
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const indent = /^\{\r?\n([ \t]+)/.exec(text)?.[1] ?? "";
  const end = text.slice(text.trimEnd().length);
  const write = (value: unknown): string => JSON.stringify(value, null, indent).replaceAll("\n", () => eol) + end;
  if (write(lock) !== text) reasons.push("the lockfile does not have the form that npm writes");
  if (reasons.length > 0) return { kind: "override", versions, reasons: [...new Set(reasons)] };
  const next = Object.fromEntries(
    Object.entries(packages).map(([path, value]) => {
      if (!paths.includes(path)) return [path, value];
      const { deprecated: _, ...entry } = fields(value);
      return [path, { ...entry, version: target.version, resolved: tarballOf(name, target.version), integrity: target.integrity, ...(entry["engines"] === undefined ? {} : { engines: target.engines }) }];
    }),
  );
  return { kind: "bump", versions, text: write({ ...lock, packages: next }) };
}

/** This function gives each parent whose manifest `planPnpmLock` asks for, so that the caller can read them in one call. */
export function parentsToRead(text: string, bump: SharedBump): readonly { readonly name: string; readonly version: string }[] {
  const parents = new Map<string, { name: string; version: string }>();
  planPnpmLock(text, bump, (name, version) => {
    parents.set(`${name}@${version}`, { name, version });
    return undefined;
  });
  return [...parents.values()];
}
