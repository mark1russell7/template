/**
 * The stamp: it makes a new repository from a commit of the template. Start it with
 * `node scripts/stamp/main.ts <name> --description <line>`. `new-repo.ps1` calls it.
 *
 * The stamp copies only what `KEEP` names, so a new folder of the template stays out by default.
 * It stops when the result has a part that cannot work, and the test of `ci.yml` installs, checks
 * and builds the result. On 2026-11-04 the repository `collections` needed five hand edits.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { checkOwner, DEFAULT_OWNER, writePackage } from "../../packages/cli/src/commands/package/add.ts";
import { repositoryWorkflow, templateGaps } from "../../packages/conventions/src/template-current.ts";
import { rootScripts, TEMPLATE_FILES } from "../../packages/conventions/src/template-files.ts";

/** The files that each new repository gets from the template. The list is in conventions, because the rule `template-current` reads it too. */
export const KEEP: readonly string[] = TEMPLATE_FILES;

/**
 * The files that only a public repository gets. The license is MIT, and it gives rights to each reader. The owner of a
 * private repository did not choose that.
 */
export const KEEP_PUBLIC: readonly string[] = ["LICENSE"];

/**
 * The license field of each manifest of a private repository. npm reads this word as "no right for anybody". It also
 * stops the rule `license-file` from the MIT text when the repository becomes public later.
 */
export const PRIVATE_LICENSE = "UNLICENSED";

/** This function gives the files that a repository gets from the template. */
export const keptFiles = (publicRepo = false): readonly string[] => (publicRepo ? [...KEEP, ...KEEP_PUBLIC] : KEEP);

/** The form of the name of a new repository. */
const NAME = /^[a-z0-9][a-z0-9-]*$/;

/** The first roadmap of a new repository. The rule `roadmap-parses` refuses a table with no row, and the Status page reads this row. */
export function firstRoadmap(name: string): string {
  return `# Roadmap\n\nThis file is the plan of ${name}. The Status page of the site reads it, and the tracker of the project mirrors it.\n\n| ID | Item | Status | Summary |\n| --- | --- | --- | --- |\n| R1 | The first package | open | Make the first package with \`pnpm package add\`, and replace the first site with a demo. |\n`;
}

/** The input of `stamp`. */
export interface StampOptions {
  /** The name of the new repository. */
  readonly name: string;
  /** This one line tells what the project does. The home page shows it. */
  readonly description: string;
  /** The npm name of the first package. Without it, the home page gives `git clone`. */
  readonly npm?: string | undefined;
  /** The clone of the template. */
  readonly template: string;
  /** The folder of the new repository. It must not exist. */
  readonly out: string;
  /** The commit of the template to copy, and the commit that the workflows pin. */
  readonly ref: string;
  /** This function gives the newest version of an npm package. */
  readonly latest: (name: string) => string;
  /**
   * With `link`, each package of the template is a `link:` to its folder in the clone, not a range from npm. The job
   * `stamp` of `ci.yml` uses it with `--ref HEAD`. Thus the files of a commit run with the packages of the same commit.
   */
  readonly link?: boolean | undefined;
  /**
   * With `publicRepo`, the repository also gets the files of `KEEP_PUBLIC`: the MIT license. The default is a private
   * repository, and each of its manifests gets `PRIVATE_LICENSE`.
   */
  readonly publicRepo?: boolean | undefined;
  /** The GitHub owner of the new repository. The default is `DEFAULT_OWNER`. */
  readonly owner?: string | undefined;
}

const git = (cwd: string, ...args: string[]): Buffer => execFileSync("git", ["-C", cwd, ...args], { maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "inherit"] });

/** The root package.json, in the fields that the stamp sets. */
export interface RootManifest {
  name: string;
  scripts: Record<string, string>;
  devDependencies: Record<string, string>;
  readonly [field: string]: unknown;
}

/** This function gives the folder of each package of the template at a commit, by its npm name. */
function templatePackages(template: string, sha: string, tracked: readonly string[]): Map<string, string> {
  const folders = new Map<string, string>();
  for (const path of tracked.filter((file) => /^packages\/[^/]+\/package\.json$/.test(file))) {
    folders.set((JSON.parse(git(template, "show", `${sha}:${path}`).toString("utf8")) as { name: string }).name, dirname(path));
  }
  return folders;
}

/**
 * The conventions of a new repository. It starts with no console call, so the first call fails at once. Output for a
 * person goes to the printer of @mark1russell7/text/print, and a diagnostic goes to a log record of otel-ts.
 */
export const FIRST_CONVENTIONS = {
  rules: {
    "no-console": {
      fail: true,
      reason: "A new repository starts with no console call. Output for a person goes to the printer of @mark1russell7/text/print, and a diagnostic goes to a log record of @mark1russell7/otel-ts.",
    },
  },
} as const;

/** The dependencies of each package that a new repository has, by the folder of the package, for example `packages/site`. */
export type PackageDependencies = ReadonlyMap<string, ReadonlySet<string>>;

/**
 * This function gives the field `releaseTrain` of a new repository. Each entry of `keep` holds back a package in a
 * folder of the template, and its reason names a file of the template. An entry stays only when the new repository
 * has that folder and the package of the folder has that dependency. The field goes when no entry stays.
 */
export function stampReleaseTrain(releaseTrain: unknown, have: PackageDependencies): Record<string, unknown> | undefined {
  if (typeof releaseTrain !== "object" || releaseTrain === null || Array.isArray(releaseTrain)) return undefined;
  const { keep, ...rest } = releaseTrain as Record<string, unknown>;
  const kept: Record<string, Record<string, unknown>> = {};
  if (typeof keep === "object" && keep !== null && !Array.isArray(keep)) {
    for (const [folder, entries] of Object.entries(keep)) {
      if (typeof entries !== "object" || entries === null) continue;
      const present = Object.entries(entries as Record<string, unknown>).filter(([dep]) => have.get(folder)?.has(dep) === true);
      if (present.length > 0) kept[folder] = Object.fromEntries(present);
    }
  }
  const result = { ...rest, ...(Object.keys(kept).length > 0 ? { keep: kept } : {}) };
  return Object.keys(result).length > 0 ? result : undefined;
}

/**
 * This function gives the root package.json of a repository from the one of the template. A package of the template
 * gets the range that `range` gives, because the repository does not have the workspace of the template. The field
 * `conventions` goes: it holds the exceptions of the template, and each one names a file of the template. A new
 * repository does not get these files, so the runner reports each such exception as stale. In their place, the repository
 * gets `FIRST_CONVENTIONS`. The field `releaseTrain` keeps only the entries of a package that `have` names (see
 * `stampReleaseTrain`). A new repository has no package yet, so `have` is empty by default. The field `apiReport` gives
 * no `undocumented`, because its limits name the packages of the template.
 */
export function stampRoot(
  template: RootManifest,
  name: string,
  packages: ReadonlySet<string> | ReadonlyMap<string, string>,
  range: (name: string) => string,
  have: PackageDependencies = new Map(),
): RootManifest {
  const dev = { ...template.devDependencies, "@mark1russell7/template-cli": "workspace:*" };
  const { conventions: _ownExceptions, releaseTrain, apiReport, ...shared } = template;
  const { undocumented: _ownLimits, ...reports } = (apiReport ?? {}) as Record<string, unknown>;
  const train = stampReleaseTrain(releaseTrain, have);
  return {
    ...shared,
    ...(apiReport === undefined ? {} : { apiReport: reports }),
    ...(train === undefined ? {} : { releaseTrain: train }),
    name: `${name}-monorepo`,
    scripts: rootScripts(template.scripts),
    devDependencies: Object.fromEntries(
      Object.entries(dev)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([dep, given]) => [dep, packages.has(dep) && given === "workspace:*" ? range(dep) : given]),
    ),
    conventions: FIRST_CONVENTIONS,
  };
}

/** The state of one file of `keptFiles` in a repository, as `checkStamp` gives it. */
export interface StampFileCheck {
  readonly path: string;
  /** `missing`: the repository has no such file. `differs`: the file does not have each part of the template. */
  readonly state: "same" | "differs" | "missing";
  /** The places of the parts that the file does not have, or has with a different value. */
  readonly fields?: readonly string[];
}

/**
/**
 * This function tells, for each file of `keptFiles`, if an existing repository has each part of the file at a commit of the
 * template. It uses the compare of the rule `template-current` of conventions, so the parts that the repository adds do not
 * count. It writes nothing and uses no network. The site and docs/ROADMAP.md are made only at the first stamp, so it
 * does not examine them.
 */
export function checkStamp({ repo, template, ref, publicRepo }: { readonly repo: string; readonly template: string; readonly ref: string; readonly publicRepo?: boolean | undefined }): { sha: string; files: StampFileCheck[] } {
  const sha = git(template, "rev-parse", `${ref}^{commit}`).toString().trim();
  const has = (path: string): boolean => existsSync(join(repo, path));
  const files = keptFiles(publicRepo).map((path): StampFileCheck => {
    if (!has(path)) return { path, state: "missing" };
    const gaps = templateGaps(path, git(template, "show", `${sha}:${path}`).toString("utf8"), readFileSync(join(repo, path), "utf8"), has);
    return gaps.length > 0 ? { path, state: "differs", fields: gaps.map((gap) => gap.place) } : { path, state: "same" };
  });
  return { sha, files };
}

/** This function gives each path of a package manifest under a folder. */
function manifests(root: string, folder = ""): string[] {
  return readdirSync(join(root, folder), { withFileTypes: true }).flatMap((entry) => {
    const path = folder ? `${folder}/${entry.name}` : entry.name;
    if (entry.name === "node_modules" || entry.name === ".git") return [];
    if (entry.isDirectory()) return manifests(root, path);
    return entry.name === "package.json" ? [path] : [];
  });
}

/**
 * This function makes the new repository.
 *
 * @throws Error when the name is not valid, the folder exists, or the result has a part that cannot work
 */
export async function stamp({ name, description, npm, template, out, ref, latest, link, publicRepo, owner = DEFAULT_OWNER }: StampOptions): Promise<string> {
  if (!NAME.test(name)) throw new Error(`The repository name must match ${String(NAME)}.`);
  checkOwner(owner);
  if (existsSync(out)) throw new Error(`The folder exists: ${out}`);
  const sha = git(template, "rev-parse", `${ref}^{commit}`).toString().trim();

  const tracked = git(template, "ls-tree", "-r", "--name-only", sha).toString().split("\n").filter(Boolean);
  const kept = keptFiles(publicRepo);
  for (const path of kept) if (!tracked.includes(path)) throw new Error(`The template at ${sha} has no file ${path}.`);
  for (const path of kept) {
    const target = join(out, path);
    mkdirSync(dirname(target), { recursive: true });
    const blob = git(template, "show", `${sha}:${path}`);
    writeFileSync(target, path.startsWith(".github/workflows/") ? repositoryWorkflow(blob.toString("utf8"), sha) : blob);
  }

  const folders = templatePackages(template, sha, tracked);
  const folder = (dep: string): string | undefined => (link === true ? folders.get(dep) : undefined);
  const range = (dep: string): string => {
    const local = folder(dep);
    return local === undefined ? `^${latest(dep)}` : `link:${resolve(template, local).replace(/\\/g, "/")}`;
  };
  const rootFile = join(out, "package.json");
  const license = publicRepo === true ? {} : { license: PRIVATE_LICENSE };
  const root = { ...stampRoot(JSON.parse(readFileSync(rootFile, "utf8")) as RootManifest, name, folders, range), ...license };
  writeFileSync(rootFile, `${JSON.stringify(root, null, 2)}\n`);

  mkdirSync(join(out, "docs"), { recursive: true });
  writeFileSync(join(out, "docs", "ROADMAP.md"), firstRoadmap(name));

  // The site needs the workflows above: the CLI reads the pin from them
  // No face: the stamp installs no packages for it. `pnpm package add` gives each later package the face and its gate.
  const written = await writePackage(out, "site", "site", undefined, { description, npm }, { face: false, owner });
  if (written.skipped.length > 0) throw new Error(`The preset site did not write ${written.skipped.join(", ")}.`);
  const siteFile = join(written.dir, "package.json");
  const site = JSON.parse(readFileSync(siteFile, "utf8")) as { devDependencies: Record<string, string> };
  for (const dep of ["vite", "@mark1russell7/site-pages"]) site.devDependencies[dep] = range(dep);
  site.devDependencies = Object.fromEntries(Object.entries(site.devDependencies).sort(([a], [b]) => a.localeCompare(b)));
  writeFileSync(siteFile, `${JSON.stringify({ ...site, ...license }, null, 2)}\n`);

  for (const path of manifests(out)) {
    if (readFileSync(join(out, path), "utf8").includes('"workspace:')) throw new Error(`${path} has a workspace range of a package that is not in the new repository.`);
  }
  execFileSync("git", ["init", "-q", "-b", "main", out]);
  // The rule reads the files that git tracks, and its fix sets the schedule minutes of this repository
  git(out, "add", "-A");
  const conventions = join(template, "packages", "conventions", "src", "cli.ts");
  execFileSync(process.execPath, [conventions, "fix", "--rule", "runner-budget"], { cwd: out, env: { ...process.env, GITHUB_REPOSITORY: `${owner}/${name}` }, stdio: "ignore" });
  git(out, "add", "-A");
  return sha;
}
