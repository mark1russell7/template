/**
 * The import boundaries of a workspace, as a dependency-cruiser configuration. Each package is a
 * unit. Another package imports it only through an entry of its package.json (`exports`, `main`,
 * `module`, `types`, `bin`). A relative path or a deep path into its folder is not an entry.
 *
 * A repository uses it from its `.dependency-cruiser.ts`:
 *
 * ```ts
 * import { boundaries, type Config } from "@mark1russell7/boundaries";
 * const config: Config = boundaries(import.meta.dirname, { apps: "private" });
 * export default config;
 * ```
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join, posix } from "node:path";
import { escapeRegExp } from "@mark1russell7/text";
import { lessStrictPackages, lockedVersions, type LockedVersion, type SpacePolicy } from "./spaces.ts";

export { type LessStrictPackages, lessStrictPackages, type LockedVersion, lockedVersions, type SpacePolicy, type SpaceVet } from "./spaces.ts";

/** A rule of dependency-cruiser (the `forbidden` list). The package does not depend on the types of dependency-cruiser. */
export interface Rule {
  name: string;
  severity: "error" | "warn" | "info" | "ignore";
  comment?: string;
  from: Record<string, unknown>;
  to: Record<string, unknown>;
}

/** A dependency-cruiser configuration. */
export interface Config {
  forbidden: Rule[];
  options: Record<string, unknown>;
}

/** A package of the workspace. */
export interface WorkspacePackage {
  /** The name in package.json. */
  name: string;
  /** The folder, relative to the root, with "/". */
  dir: string;
  private: boolean;
  /** RegExp sources of the files that other packages can import. */
  entries: string[];
  /** The names of the dependencies in package.json: dependencies, devDependencies, peerDependencies and optionalDependencies. */
  dependencies?: string[];
  /** The names that are only in devDependencies of package.json: not in dependencies, peerDependencies or optionalDependencies. */
  devOnly?: string[];
  /** True when the folder has a config file of a bundler: the build holds each import, also an import of a dev dependency. */
  bundled?: boolean;
}

/**
 * The scopes of the rule unknown-workspace-package. A list replaces the scopes of the workspace
 * packages. `add` and `remove` change that list. An empty list turns off the rule.
 */
export type ScopeOptions = string[] | { add?: string[]; remove?: string[] };

export interface BoundaryOptions {
  /**
   * Globs of the package folders, for example `["packages/*"]`. The default is the `packages` list of
   * pnpm-workspace.yaml, or `["packages/*"]` when the file does not exist.
   */
  packages?: string[];
  /** The apps: the leaves of the graph, which no other package imports. "private" means each private package. */
  apps?: "private" | string[];
  /** A text before each comment, for example the decision record of the rules. The comments of `forbidden` get it too. */
  reference?: string;
  /**
   * The scopes (for example "@x") in which an import that does not resolve must name a workspace
   * package or a declared dependency. The default is the scopes of the workspace package names.
   */
  scopes?: ScopeOptions;
  /**
   * The build folders of each package, for example `["dist", "build"]` (the default). The analysis
   * does not follow the imports of their files, and it does not start from them.
   */
  buildFolders?: string[];
  /**
   * The names of the packages whose build holds each import, for example a site that vite builds. The rule
   * run-time-import-of-a-dev-dependency does not apply to them. The default is each package with a config file of a
   * bundler: vite, tsdown, tsup, rollup, rolldown or webpack.
   */
  bundled?: string[];
  /**
   * The source folders of each package, for example `["src"]` (the default). The rule run-time-import-of-a-dev-dependency
   * applies to their files. A test, a config file and a script outside these folders can import a dev dependency.
   */
  sourceFolders?: string[];
  /**
   * The severity of the rule no-import-cycle: a source file imports itself through other files, also through a
   * type-only import. The default is "warn", so a repository sees its cycles and fails on none. "error" makes each
   * cycle fail the check. "off" turns off the rule.
   */
  cycles?: "error" | "warn" | "off";
  /**
   * The spaces of the packages. The rule dependency-on-a-less-strict-space then refuses an import of a package whose space
   * lacks a guard of this repository. A vet of each version in pnpm-lock.yaml, pinned by its hash, permits the import.
   */
  spaces?: SpacePolicy;
  /** More rules, after the rules of the boundaries. */
  forbidden?: Rule[];
  /** More options of dependency-cruiser. They replace the default options with the same key. */
  options?: Record<string, unknown>;
}

/** The default build folders of a package. */
const BUILD_FOLDERS = ["dist", "build"];

/** The default source folders of a package. */
const SOURCE_FOLDERS = ["src"];

/**
 * The files and the folders that run only with the dev dependencies: tests, benchmarks and their helpers. The default
 * options exclude them, and the rule of the dev dependencies skips them. A test file has the suffix `.test`, `.spec`
 * or `.e2e`. A benchmark file has the suffix `.bench`, as in vitest bench. A helper adds one word with a hyphen to the
 * suffix, for example `fixtures.test-util.ts`, `setup.spec-helpers.ts` or `slow.test-setup.ts` (a setup file of
 * vitest).
 *
 * The word is an alternative, not an optional group: dependency-cruiser refuses a pattern with a repetition inside a
 * repetition, as a slow pattern. A folder `bench` or `benchmarks` holds the cases of a bench harness, for example
 * @mark1russell7/rigor-bench. CI starts them with the dev dependencies.
 */
const TEST_FILES = "\\.(test|spec|e2e|bench)(\\.|-[a-z]+\\.)[cm]?[jt]sx?$";
const TEST_FOLDER_NAMES = ["test", "tests", "e2e", "__tests__", "fixtures", "bench", "benchmarks"];

/**
 * This function gives the pattern of the test folders: a whole path segment with a name of `TEST_FOLDER_NAMES`, for
 * example `packages/core/test/`. The folder of a package is not a test folder, also if its name is `bench` or `test`.
 * So for each such package, the pattern does not match the segment of the package folder: `packages/bench/src/a.ts`
 * is a source file.
 */
export function testFolders(packages: Pick<WorkspacePackage, "dir">[] = []): string {
  const parents = new Set<string>();
  for (const pkg of packages) {
    const dir = pkg.dir.replace(/\/$/, "");
    const cut = dir.lastIndexOf("/");
    // A package folder at the root has no "/" before its name, so the pattern does not match it.
    if (cut > 0 && TEST_FOLDER_NAMES.includes(dir.slice(cut + 1))) parents.add(dir.slice(0, cut));
  }
  const skips = [...parents].sort().map((parent) => `(?<!^${escapeRegExp(parent)})`).join("");
  return `${skips}/(${TEST_FOLDER_NAMES.join("|")})/`;
}

/**
 * This function gives the source folders of the packages that a list of exclude patterns removes from the analysis.
 * It reads one probe file, `<package>/<source folder>/index.ts`, for each package. An excluded source folder is a fault:
 * the rules do not see its files, and the check passes with no read of them.
 */
export function excludedSourceFolders(packages: Pick<WorkspacePackage, "dir">[], exclude: unknown, sourceFolders: string[] = SOURCE_FOLDERS): string[] {
  const raw = typeof exclude === "object" && exclude !== null && !Array.isArray(exclude) ? (exclude as { path?: unknown }).path : exclude;
  const patterns = (Array.isArray(raw) ? raw : [raw]).filter((item): item is string => typeof item === "string").map((item) => new RegExp(item));
  const folders = sourceFolders.map((folder) => folder.replace(/^\.\//, "").replace(/\/$/, "")).filter((folder) => folder !== "");
  return packages
    .filter((pkg) => pkg.dir !== "" && pkg.dir !== ".")
    .flatMap((pkg) => folders.map((folder) => `${pkg.dir.replace(/\/$/, "")}/${folder}`))
    .filter((folder) => patterns.some((pattern) => pattern.test(`${folder}/index.ts`)));
}

/**
 * A config file of a bundler. Its package is bundled: the build holds each import. A tsdown build, for example,
 * puts each package that is not in dependencies or peerDependencies into the build.
 */
const BUNDLER_CONFIG = /^(vite|tsdown|tsup|rollup|rolldown|webpack)\.config\.[cm]?[jt]s$/;

const DEPENDENCY_FIELDS = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"];

/** The names of the dependencies of a package.json, from each dependency field. */
export function declaredDependencies(manifest: Record<string, unknown>): string[] {
  const names = new Set<string>();
  for (const field of DEPENDENCY_FIELDS) {
    const value = manifest[field];
    if (value && typeof value === "object" && !Array.isArray(value)) for (const name of Object.keys(value)) names.add(name);
  }
  return [...names].sort();
}

/** The scopes of the package names, for example "@x" for "@x/a", changed by the option `scopes`. A name with no scope gives no scope. */
export function workspaceScopes(packages: Pick<WorkspacePackage, "name">[], opts: ScopeOptions = {}): string[] {
  const normal = (scope: string): string => (scope.startsWith("@") ? scope : `@${scope}`).replace(/\/$/, "");
  if (Array.isArray(opts)) return [...new Set(opts.map(normal))].sort();
  const scopes = new Set(packages.filter((p) => p.name.startsWith("@") && p.name.includes("/")).map((p) => p.name.slice(0, p.name.indexOf("/"))));
  for (const scope of opts.add ?? []) scopes.add(normal(scope));
  for (const scope of opts.remove ?? []) scopes.delete(normal(scope));
  return [...scopes].sort();
}

/** The `packages` list of a pnpm-workspace.yaml file. It reads only that list, with no YAML library. */
export function workspaceGlobs(yaml: string): string[] {
  const globs: string[] = [];
  let inList = false;
  // String operations, not one large RegExp: a RegExp with nested whitespace groups can be slow on some input.
  for (const raw of yaml.split(/\r?\n/)) {
    const hash = raw.indexOf(" #");
    const line = (hash === -1 ? raw : raw.slice(0, hash)).trimEnd();
    const trimmed = line.trimStart();
    if (trimmed === "" || trimmed.startsWith("#")) continue;
    if (/^packages\s*:/.test(line)) {
      inList = true;
      continue;
    }
    if (!inList) continue;
    if (trimmed === line) break;
    if (!trimmed.startsWith("-")) continue;
    const item = trimmed.slice(1).trim().replace(/^["']/, "").replace(/["']$/, "");
    if (item) globs.push(item);
  }
  return globs;
}

function isDir(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/** The folders that a glob of pnpm-workspace.yaml gives: "a/b", "a/*" and "a/**". */
function expand(root: string, glob: string): string[] {
  const clean = glob.replace(/^\.\//, "").replace(/\/$/, "");
  const star = clean.indexOf("*");
  if (star === -1) return isDir(join(root, clean)) ? [clean] : [];
  const base = clean.slice(0, star).replace(/\/$/, "");
  const recursive = clean.slice(star).startsWith("**");
  const found: string[] = [];
  const walk = (dir: string, depth: number): void => {
    let entries;
    try {
      entries = readdirSync(join(root, dir), { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name === "node_modules" || entry.name.startsWith(".")) continue;
      const child = dir === "" ? entry.name : `${dir}/${entry.name}`;
      found.push(child);
      if (recursive && depth < 6) walk(child, depth + 1);
    }
  };
  walk(base, 0);
  return found;
}

/** The leaf strings of an `exports` value, with their subpath keys. */
function exportTargets(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) for (const item of value) exportTargets(item, out);
  else if (value && typeof value === "object") for (const item of Object.values(value)) exportTargets(item, out);
  return out;
}

/**
 * The RegExp source of an entry target of a package. The extension can change, because
 * dependency-cruiser resolves "./x.js" to the source file x.ts, and "*" of a subpath pattern matches
 * each path.
 */
export function entryPattern(dir: string, target: string): string {
  const path = posix.normalize(posix.join(dir, target.replace(/^\.\//, "")));
  const stem = path.replace(/\.d\.[cm]?ts$|\.[cm]?[jt]sx?$/, "");
  const source = stem.split("*").map(escapeRegExp).join(".*");
  // A flat list, because dependency-cruiser refuses a RegExp with nested quantifiers (safe-regex).
  return `^${source}(${EXTENSIONS})?$`;
}

const EXTENSIONS = [".js", ".mjs", ".cjs", ".jsx", ".ts", ".mts", ".cts", ".tsx", ".d.ts", ".d.mts", ".d.cts"].map(escapeRegExp).join("|");

/** The entries of a package.json: the files that other packages can import. */
export function packageEntries(dir: string, manifest: Record<string, unknown>): string[] {
  const targets = exportTargets(manifest["exports"]);
  for (const field of ["main", "module", "types", "typings"]) {
    const value = manifest[field];
    if (typeof value === "string") targets.push(value);
  }
  if (typeof manifest["bin"] === "string") targets.push(manifest["bin"]);
  else if (manifest["bin"] && typeof manifest["bin"] === "object") targets.push(...exportTargets(manifest["bin"]));
  // With no entry field, Node resolves the package to index.js.
  if (targets.length === 0 && manifest["exports"] === undefined) targets.push("./index.js");
  return [...new Set(targets.filter((t) => !t.endsWith(".json") || t === "./package.json").map((t) => entryPattern(dir, t)))];
}

/** The packages of the workspace in the folder `root`. */
export function workspacePackages(root: string, globs?: string[]): WorkspacePackage[] {
  let list = globs;
  if (!list) {
    try {
      list = workspaceGlobs(readFileSync(join(root, "pnpm-workspace.yaml"), "utf8"));
    } catch {
      list = [];
    }
    if (list.length === 0) list = ["packages/*"];
  }
  const excluded = list.filter((g) => g.startsWith("!")).flatMap((g) => expand(root, g.slice(1)));
  const dirs = [...new Set(list.filter((g) => !g.startsWith("!")).flatMap((g) => expand(root, g)))].filter((d) => !excluded.includes(d));
  const found: WorkspacePackage[] = [];
  for (const dir of dirs.sort()) {
    let manifest: Record<string, unknown>;
    try {
      manifest = JSON.parse(readFileSync(join(root, dir, "package.json"), "utf8")) as Record<string, unknown>;
    } catch {
      continue;
    }
    if (typeof manifest["name"] !== "string") continue;
    found.push({
      name: manifest["name"],
      dir,
      private: manifest["private"] === true,
      entries: packageEntries(dir, manifest),
      dependencies: declaredDependencies(manifest),
      devOnly: devOnlyDependencies(manifest),
      ...(hasBundlerConfig(join(root, dir)) ? { bundled: true } : {}),
    });
  }
  return found;
}

/** The names that are only in devDependencies of a package.json. An install with --prod does not have them. */
export function devOnlyDependencies(manifest: Record<string, unknown>): string[] {
  const run = new Set(declaredDependencies({ ...manifest, devDependencies: undefined }));
  return declaredDependencies({ devDependencies: manifest["devDependencies"] }).filter((name) => !run.has(name));
}

/** This function tells if the folder `dir` has a config file of a bundler. A folder that it cannot read has none. */
function hasBundlerConfig(dir: string): boolean {
  try {
    return readdirSync(dir).some((name) => BUNDLER_CONFIG.test(name));
  } catch {
    return false;
  }
}

/** The options of `boundaryRules()`. */
export interface RuleOptions extends Pick<BoundaryOptions, "apps" | "reference" | "scopes" | "bundled" | "sourceFolders" | "cycles" | "spaces"> {
  /** More declared dependencies, for example the dependencies of the root package.json. */
  dependencies?: string[];
  /** The versions of the lockfile, for the vets of the option `spaces`. With no list, no vet permits an import. */
  locked?: LockedVersion[];
}

/** The RegExp source of a package key: a name, or a pattern with a final `*`. */
function keyPattern(key: string): string {
  return key.endsWith("*") ? `${escapeRegExp(key.slice(0, -1))}` : `${escapeRegExp(key)}(/|$)`;
}

/**
 * The rules of the spaces: two for each package key whose space lacks a guard. The first finds an import that resolves into
 * node_modules. The second finds the name of an import that does not resolve. A package of the workspace is in the space of
 * its repository, so no rule examines it.
 */
function spaceRules(policy: SpacePolicy, locked: LockedVersion[], why: (text: string) => string): Rule[] {
  return lessStrictPackages(policy, locked).flatMap(({ key, space, missing, except, vetted }) => {
    const permitted = [...except, ...vetted];
    const to = (start: string): Record<string, unknown> => {
      const path = (keys: string[]): string => `${start}(${keys.map(keyPattern).join("|")})`;
      return { path: path([key]), ...(permitted.length > 0 ? { pathNot: path(permitted) } : {}) };
    };
    const rule = {
      name: `dependency-on-a-less-strict-space-${slug(key).replace(/-$/, "") || "each-package"}`,
      severity: "error" as const,
      comment: why(
        `A package of the space ${policy.space} imports a package of ${key}, which is in ${space === null ? "no space" : `the space ${space}`}. That space does not have the guards ${missing.join(", ")}. Add a vet of each version in pnpm-lock.yaml, with its integrity and these guards, or remove the import.`,
      ),
      from: {},
    };
    return [
      { ...rule, to: to("(^|/)node_modules/") },
      { ...rule, to: { ...to("^"), couldNotResolve: true } },
    ];
  });
}

/** The rules of the boundaries for a list of packages. `boundaries()` reads the list from the workspace. */
export function boundaryRules(packages: WorkspacePackage[], opts: RuleOptions = {}): Rule[] {
  const why = (text: string): string => (opts.reference ? `${opts.reference} ${text}` : text);
  const anyPackage = packages.map((p) => `^${escapeRegExp(p.dir)}/`);
  const rules: Rule[] = [];
  for (const pkg of packages) {
    const own = `^${escapeRegExp(pkg.dir)}/`;
    const others = anyPackage.filter((path) => path !== own);
    if (others.length > 0) {
      rules.push({
        name: `relative-import-out-of-${slug(pkg.name)}`,
        severity: "error",
        comment: why(`A relative import leaves the package ${pkg.name}. Import the other package by its name, through an entry of its package.json.`),
        from: { path: own },
        to: { path: others, pathNot: own, dependencyTypes: ["local"] },
      });
    }
    rules.push({
      name: `deep-import-into-${slug(pkg.name)}`,
      severity: "error",
      comment: why(
        `An import reaches into the folder of ${pkg.name} at a file that is not an entry of its package.json (exports, main, module, types or bin). Import an entry, or add the file to the exports of ${pkg.name}.`,
      ),
      from: { pathNot: own },
      to: pkg.entries.length > 0 ? { path: own, pathNot: pkg.entries } : { path: own },
    });
  }
  const names = packages.map((p) => escapeRegExp(p.name));
  if (names.length > 0) {
    rules.push({
      name: "not-a-declared-export",
      severity: "error",
      comment: why("An import of a package of this workspace does not resolve. The path is not an entry of its exports, or the package is not built."),
      from: {},
      to: { path: `^(${names.join("|")})(/|$)`, couldNotResolve: true },
    });
  }
  const scopes = workspaceScopes(packages, opts.scopes);
  if (scopes.length > 0) {
    const inScope = (name: string): boolean => scopes.some((scope) => name.startsWith(`${scope}/`));
    const declared = [...packages.flatMap((p) => p.dependencies ?? []), ...(opts.dependencies ?? [])];
    const known = [...new Set([...packages.map((p) => p.name), ...declared].filter(inScope))].sort().map(escapeRegExp);
    rules.push({
      name: "unknown-workspace-package",
      severity: "error",
      comment: why(
        `An import names a package of the scope ${scopes.join(", ")}, but the import does not resolve. The name is not a package of this workspace and not a declared dependency. Correct the name, or add the package.`,
      ),
      from: {},
      to: { path: `^(${scopes.map(escapeRegExp).join("|")})/`, ...(known.length > 0 ? { pathNot: `^(${known.join("|")})(/|$)` } : {}), couldNotResolve: true },
    });
  }
  const bundled = opts.bundled ?? packages.filter((p) => p.bundled === true).map((p) => p.name);
  const run = packages.filter((p) => !bundled.includes(p.name) && p.dir !== "" && p.dir !== ".").map((p) => escapeRegExp(p.dir));
  const sources = (opts.sourceFolders ?? SOURCE_FOLDERS).map((folder) => folder.replace(/^\.\//, "").replace(/\/$/, "")).filter((folder) => folder !== "");
  if (run.length > 0 && sources.length > 0) {
    rules.push({
      name: "run-time-import-of-a-dev-dependency",
      severity: "error",
      comment: why(
        "A source file imports a package that is only in devDependencies. An install with --prod does not have it, so the import fails at run time. Move the package to dependencies, or import only its types.",
      ),
      from: { path: `^(${run.join("|")})/(${sources.map(escapeRegExp).join("|")})/`, pathNot: [TEST_FILES, testFolders(packages)] },
      // A package in devDependencies and in one more field (a peer, for example) is not only a dev dependency.
      to: { dependencyTypes: ["npm-dev"], dependencyTypesNot: ["type-only", "npm", "npm-peer", "npm-optional"] },
    });
    // A workspace package resolves to its folder, not into node_modules, so the npm types do not show it. A rule for each package finds it.
    for (const pkg of packages.filter((p) => !bundled.includes(p.name) && p.dir !== "" && p.dir !== ".")) {
      const devOnly = new Set(pkg.devOnly ?? []);
      const targets = packages.filter((p) => p !== pkg && devOnly.has(p.name)).map((p) => `^${escapeRegExp(p.dir)}/`);
      if (targets.length === 0) continue;
      rules.push({
        name: `run-time-import-of-a-dev-workspace-package-in-${slug(pkg.name)}`,
        severity: "error",
        comment: why(
          `A source file of ${pkg.name} imports a workspace package that is only in its devDependencies. An install with --prod does not link it, so the import fails at run time. Move the package to dependencies, or import only its types.`,
        ),
        from: { path: `^${escapeRegExp(pkg.dir)}/(${sources.map(escapeRegExp).join("|")})/`, pathNot: [TEST_FILES, testFolders(packages)] },
        to: { path: targets, dependencyTypesNot: ["type-only"] },
      });
    }
  }
  const apps =
    opts.apps === "private" ? packages.filter((p) => p.private) : packages.filter((p) => (opts.apps ?? []).includes(p.name));
  for (const app of apps) {
    rules.push({
      name: `import-of-the-app-${slug(app.name)}`,
      severity: "error",
      comment: why(`A package imports the app ${app.name}. An app is a leaf: no other package imports it. Move the shared code to a library package.`),
      from: { pathNot: `^${escapeRegExp(app.dir)}/` },
      to: { path: `^${escapeRegExp(app.dir)}/` },
    });
  }
  const cycles = opts.cycles ?? "warn";
  if (cycles !== "off" && anyPackage.length > 0) {
    rules.push({
      name: "no-import-cycle",
      severity: cycles,
      comment: why("A file imports itself through other files, also through a type-only import. Move the shared values or types to a leaf module that the files import."),
      from: { path: `(${anyPackage.join("|")})` },
      to: { circular: true },
    });
  }
  if (opts.spaces) rules.push(...spaceRules(opts.spaces, opts.locked ?? [], why));
  return rules;
}

const slug = (name: string): string => name.replace(/^@/, "").replace(/[^A-Za-z0-9]+/g, "-");

/**
 * The parser of the TypeScript source. dependency-cruiser reads TypeScript with the TypeScript
 * compiler of the repository only for TypeScript 2 to 6. With TypeScript 7 or no TypeScript, it reads
 * TypeScript with swc when @swc/core is installed. Else it reads only JavaScript (acorn): that is
 * enough for a check of built JavaScript.
 */
export function parserOptions(root?: string): Record<string, unknown> {
  if (!root) return {};
  const require = createRequire(join(root, "package.json"));
  try {
    const { version } = require("typescript/package.json") as { version: string };
    // A type-only import is a boundary too. This option needs the TypeScript compiler.
    if (Number(version.split(".")[0]) < 7) return { tsPreCompilationDeps: true };
  } catch {
    // No TypeScript in the repository
  }
  // @swc/core from the repository, or next to this package (a peer dependency)
  for (const from of [require, createRequire(import.meta.url)]) {
    try {
      from.resolve("@swc/core");
      return { parser: "swc" };
    } catch {
      // Not there
    }
  }
  return {};
}

/** The options of `defaultOptions()`. */
export interface DefaultOptionsInput {
  /** The packages of the workspace. The default is `workspacePackages(root)`. */
  packages?: WorkspacePackage[];
  /** The build folders of each package. The default is `["dist", "build"]`. */
  buildFolders?: string[];
}

/** The RegExp sources of the paths that the analysis does not follow: node_modules and the build folders of each package. */
export function doNotFollowPaths(packages: Pick<WorkspacePackage, "dir">[], buildFolders: string[] = BUILD_FOLDERS): string[] {
  const paths = ["(^|/)node_modules/"];
  const dirs = packages.map((p) => p.dir).filter((dir) => dir !== "" && dir !== ".");
  const folders = buildFolders.map((folder) => folder.replace(/^\.\//, "").replace(/\/$/, "")).filter((folder) => folder !== "");
  if (dirs.length > 0 && folders.length > 0) paths.push(`^(${dirs.map(escapeRegExp).join("|")})/(${folders.map(escapeRegExp).join("|")})/`);
  return paths;
}

/**
 * The default options: the source of the packages, with type-only imports, resolved as Node resolves
 * an ESM import. There is no `includeOnly`, because it also removes the imports that do not resolve,
 * and the rule not-a-declared-export needs them. The analysis does not follow node_modules and the
 * build folders of the packages: an import of a package stops at its entry. The "types" condition is
 * not used: it resolves to a declaration file, and the analysis excludes declaration files, so a deep
 * import does not show. The `require` condition is not used: an ESM import does not resolve to an
 * entry that is only for `require`.
 */
export function defaultOptions(root?: string, input: DefaultOptionsInput = {}): Record<string, unknown> {
  const packages = input.packages ?? (root ? workspacePackages(root) : []);
  return {
    ...parserOptions(root),
    // node_modules is not in the exclude list: the rule run-time-import-of-a-dev-dependency needs each import of a
    // package in the graph. The analysis does not follow node_modules (doNotFollow), so a package is a leaf.
    exclude: {
      path: [TEST_FILES, "\\.d\\.[cm]?ts$", testFolders(packages)],
    },
    doNotFollow: { path: doNotFollowPaths(packages, input.buildFolders) },
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "node", "default"],
      mainFields: ["module", "main"],
    },
    skipAnalysisNotInRules: true,
  };
}

/** A rule with the reference before its comment, when the comment does not start with it. */
function withReference(rule: Rule, reference?: string): Rule {
  if (!reference || rule.comment?.startsWith(reference)) return rule;
  return { ...rule, comment: rule.comment ? `${reference} ${rule.comment}` : reference };
}

/** The versions of the pnpm-lock.yaml in the folder `root`. With no lockfile the list is empty, so no vet permits an import. */
function readLockfile(root: string): LockedVersion[] {
  try {
    return lockedVersions(readFileSync(join(root, "pnpm-lock.yaml"), "utf8"));
  } catch {
    return [];
  }
}

/**
 * The dependency-cruiser configuration of the boundaries for the workspace in the folder `root`.
 *
 * @throws Error if the exclude patterns of the options remove a source folder of a package (`excludedSourceFolders`).
 */
export function boundaries(root: string, opts: BoundaryOptions = {}): Config {
  const packages = workspacePackages(root, opts.packages);
  let rootManifest: Record<string, unknown> = {};
  try {
    rootManifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as Record<string, unknown>;
  } catch {
    // No package.json at the root
  }
  const options = { ...defaultOptions(root, { packages, ...(opts.buildFolders ? { buildFolders: opts.buildFolders } : {}) }), ...opts.options };
  const lost = excludedSourceFolders(packages, options["exclude"], opts.sourceFolders);
  if (lost.length > 0) {
    throw new Error(`The exclude patterns remove the source folders ${lost.join(", ")}, so no rule reads their files. Correct the patterns of options.exclude.`);
  }
  const rules = boundaryRules(packages, { ...opts, dependencies: declaredDependencies(rootManifest), ...(opts.spaces ? { locked: readLockfile(root) } : {}) });
  return {
    forbidden: [...rules, ...(opts.forbidden ?? []).map((rule) => withReference(rule, opts.reference))],
    options,
  };
}
