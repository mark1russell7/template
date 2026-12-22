/**
 * The precise read of three files that selected everything before (CI.md, "The selection"): the lockfile, a
 * `package.json` with new dependency versions, and a workflow.
 *
 * - `lockfileChange` compares two texts of `pnpm-lock.yaml`. It gives each package of the workspace whose resolved
 *   dependencies changed, at each depth, with the direct dependencies that bring the change.
 * - `dependencyOnly` tells that a manifest changed only in the fields that the lockfile resolves.
 * - `workflowClosure` gives the workflows that one run loads, so a change of another workflow does not change that run.
 *
 * The functions are pure, and they fail open: a part that they do not know gives a reason to select everything.
 */
import { parse, parseAllDocuments } from "yaml";
import { byCode } from "./workspace.ts";

/** A package of the workspace whose resolved dependencies changed. */
export interface LockfileImporter {
  /** The folder of the package from the workspace root, as in the lockfile. The root is `.`. */
  readonly id: string;
  /** The direct dependencies whose version, or whose own dependencies at a depth, changed. */
  readonly deps: readonly string[];
}

/** The change between two lockfiles. */
export interface LockfileChange {
  /** The reason why the change selects everything, or `null` when `importers` has the full effect. */
  readonly everything: string | null;
  readonly importers: readonly LockfileImporter[];
}

type Fields = Readonly<Record<string, unknown>>;

const fields = (value: unknown): Fields => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Fields) : {});

/** This function gives a value as JSON text with sorted keys, for a compare of two values. */
const canonical = (value: unknown): string =>
  JSON.stringify(value, (_key, item: unknown) =>
    typeof item === "object" && item !== null && !Array.isArray(item) ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => byCode(a, b))) : item,
  ) ?? "";

/**
 * The top-level keys of a lockfile whose effect is in the importers and the snapshots. An override and a package
 * extension change the resolved versions, and a patch changes the key of its snapshot. A change of each other key
 * selects everything.
 */
const RESOLVED_KEYS: ReadonlySet<string> = new Set(["importers", "packages", "snapshots", "catalogs", "overrides", "packageExtensionsChecksum", "patchedDependencies", "time"]);

/** This function gives the documents of a lockfile. pnpm 12 writes its own dependencies as a first document. */
function documentsOf(text: string): { readonly manager: string; readonly project: Fields } {
  const documents = parseAllDocuments(text);
  if (!Array.isArray(documents) || documents.length === 0) throw new Error("the lockfile has no document");
  for (const document of documents) if (document.errors.length > 0) throw new Error(`the lockfile is not valid YAML: ${document.errors[0]?.message.split("\n")[0] ?? ""}`);
  const values = documents.map((document) => document.toJS() as unknown);
  const project = fields(values.at(-1));
  if (project["importers"] === undefined) throw new Error("the lockfile has no importers");
  return { manager: canonical(values.slice(0, -1)), project };
}

/** The key of the snapshot of a dependency. An alias and a URL have the full key as the version. A link has no snapshot. */
function snapshotKey(name: string, version: string, snapshots: Fields): string | undefined {
  if (version.startsWith("link:")) return undefined;
  const plain = `${name}@${version}`;
  return plain in snapshots || !(version in snapshots) ? plain : version;
}

/** The dependencies of a snapshot, from both of its fields. */
const snapshotDeps = (snapshot: unknown): [string, string][] =>
  ["dependencies", "optionalDependencies"].flatMap((field) => Object.entries(fields(fields(snapshot)[field])).filter((entry): entry is [string, string] => typeof entry[1] === "string"));

/** The entry of a snapshot in `packages`: its key has no peer suffix. */
const packageKey = (key: string): string => {
  const at = key.indexOf("(");
  return at < 0 ? key : key.slice(0, at);
};

/**
 * This function compares two texts of a lockfile. A package of the workspace is in the result when a direct dependency
 * changed. It is also in the result when its closure has a new package or a changed entry. The closure of the head is
 * sufficient: a package that goes out of a closure changes the entry of its parent. The text `undefined` is a file that is not there.
 */
export function lockfileChange(base: string | undefined, head: string | undefined): LockfileChange {
  const all = (everything: string): LockfileChange => ({ everything, importers: [] });
  if (base === undefined || head === undefined) return all("the lockfile is new or removed");
  let before: ReturnType<typeof documentsOf>;
  let after: ReturnType<typeof documentsOf>;
  try {
    before = documentsOf(base);
    after = documentsOf(head);
  } catch (error) {
    return all(error instanceof Error ? error.message : String(error));
  }
  if (before.manager !== after.manager) return all("the package manager of the lockfile");
  for (const key of new Set([...Object.keys(before.project), ...Object.keys(after.project)])) {
    if (!RESOLVED_KEYS.has(key) && canonical(before.project[key]) !== canonical(after.project[key])) return all(`the field ${key} of the lockfile`);
  }
  const old = { snapshots: fields(before.project["snapshots"]), packages: fields(before.project["packages"]), importers: fields(before.project["importers"]) };
  const now = { snapshots: fields(after.project["snapshots"]), packages: fields(after.project["packages"]), importers: fields(after.project["importers"]) };
  // The mark spreads from each changed key to its dependents, so the order of a cycle has no effect.
  const parents = new Map<string, string[]>();
  const changed = new Set<string>();
  for (const [key, snapshot] of Object.entries(now.snapshots)) {
    const own = packageKey(key);
    if (!(key in old.snapshots) || canonical(old.snapshots[key]) !== canonical(snapshot) || canonical(old.packages[own]) !== canonical(now.packages[own])) changed.add(key);
    for (const [name, version] of snapshotDeps(snapshot)) {
      const dep = snapshotKey(name, version, now.snapshots);
      if (dep === undefined) continue;
      // A dependency with no snapshot has no known content.
      if (!(dep in now.snapshots)) changed.add(key);
      const list = parents.get(dep);
      if (list === undefined) parents.set(dep, [key]);
      else list.push(key);
    }
  }
  for (const key of changed) for (const parent of parents.get(key) ?? []) changed.add(parent);
  const importers: LockfileImporter[] = [];
  for (const id of new Set([...Object.keys(old.importers), ...Object.keys(now.importers)])) {
    const deps = new Set<string>();
    const was = fields(old.importers[id]);
    const is = fields(now.importers[id]);
    for (const field of new Set([...Object.keys(was), ...Object.keys(is)])) {
      const wasField = fields(was[field]);
      const isField = fields(is[field]);
      for (const name of new Set([...Object.keys(wasField), ...Object.keys(isField)])) {
        const version = fields(isField[name])["version"];
        // The specifier alone changes no installed file, but it is in the manifest, and the manifest selects the package.
        if (version !== fields(wasField[name])["version"]) deps.add(name);
        else if (typeof version === "string") {
          const key = snapshotKey(name, version, now.snapshots);
          if (key !== undefined && (changed.has(key) || !(key in now.snapshots))) deps.add(name);
        }
      }
    }
    if (deps.size > 0) importers.push({ id, deps: [...deps].sort(byCode) });
  }
  return { everything: null, importers: importers.sort((a, b) => byCode(a.id, b.id)) };
}

/**
 * This function gives the resolved dependencies of each package of a workspace, at each depth. A dependency is an entry of
 * the lockfile, as JSON text by its key. A setting of the lockfile is an entry of each package. A text that is not a
 * lockfile gives an error.
 */
export function lockfileClosures(text: string): Map<string, Record<string, string>> {
  const { manager, project } = documentsOf(text);
  const snapshots = fields(project["snapshots"]);
  const packages = fields(project["packages"]);
  const settings: Record<string, string> = { "": manager };
  for (const [key, value] of Object.entries(project)) if (!RESOLVED_KEYS.has(key)) settings[`#${key}`] = canonical(value);
  const closures = new Map<string, Record<string, string>>();
  for (const [id, importer] of Object.entries(fields(project["importers"]))) {
    const closure = { ...settings };
    const queue: [string, string][] = [];
    for (const field of Object.values(fields(importer))) {
      for (const [name, dep] of Object.entries(fields(field))) {
        const version = fields(dep)["version"];
        if (typeof version !== "string") continue;
        closure[`=${name}`] = version;
        queue.push([name, version]);
      }
    }
    for (const [name, version] of queue) {
      const key = snapshotKey(name, version, snapshots);
      if (key === undefined || key in closure) continue;
      closure[key] = canonical([snapshots[key], packages[packageKey(key)]]);
      queue.push(...snapshotDeps(snapshots[key]));
    }
    closures.set(id, closure);
  }
  return closures;
}

/** The keys of `pnpm-workspace.yaml` that only give versions. The lockfile has the result of each. */
const VERSION_KEYS: readonly string[] = ["catalog", "catalogs", "overrides"];

/** The fields of `package.json` that a lockfile resolves. A peer dependency is not in it, so a change of one is not a version change. */
const VERSION_FIELDS: readonly string[] = ["dependencies", "devDependencies", "optionalDependencies"];

/**
 * This function tells that a manifest (`package.json` or `pnpm-workspace.yaml`) changed only in fields that the lockfile
 * resolves. It gives `false` for a text that it cannot read, and for a file that is new or removed.
 */
export function dependencyOnly(path: string, base: string | undefined, head: string | undefined): boolean {
  if (base === undefined || head === undefined) return false;
  const yaml = path.endsWith(".yaml");
  const names: readonly string[] = yaml ? VERSION_KEYS : VERSION_FIELDS;
  const rest = (text: string): string => canonical(Object.fromEntries(Object.entries(fields(yaml ? parse(text) : JSON.parse(text))).filter(([key]) => !names.includes(key))));
  try {
    return rest(base) === rest(head);
  } catch {
    return false;
  }
}

/** A local reusable workflow of a job: `uses: ./.github/workflows/<file>`. */
const LOCAL_WORKFLOW = /\buses:\s*["']?\.\/(\.github\/workflows\/[^\s"'#]+)/g;

/** A path of the actions or the workflows of another repository: `owner/repo/.github/`. */
const REMOTE_PATH = /[\w.-]+\/[\w.-]+\/\.github\//g;

/** The files of `.github` that a run loads. */
export interface WorkflowClosure {
  readonly workflows: readonly string[];
  /** The value `true` tells that a workflow of the run names a local action. */
  readonly actions: boolean;
}

/**
 * This function gives the workflows that the run of one workflow loads: the workflow, and each local reusable workflow at
 * each depth. The input is the path of the workflow from the repository root, and the text of each workflow by its path.
 * It gives `undefined` when a workflow has no text.
 */
export function workflowClosure(start: string, texts: ReadonlyMap<string, string>): WorkflowClosure | undefined {
  const seen = new Set<string>([start]);
  let actions = false;
  for (const path of seen) {
    const text = texts.get(path);
    if (text === undefined) return undefined;
    for (const match of text.matchAll(LOCAL_WORKFLOW)) seen.add(match[1] ?? "");
    if (text.replace(REMOTE_PATH, "").includes(".github/actions")) actions = true;
  }
  return { workflows: [...seen].sort(byCode), actions };
}

/** This function gives the path of the workflow of a run from the variable `GITHUB_WORKFLOW_REF`, or `undefined`. */
export function workflowPath(ref: string | undefined): string | undefined {
  return /^[^/]+\/[^/]+\/(\.github\/workflows\/[^@]+)@/.exec(ref ?? "")?.[1];
}

/**
 * The jobs that read a tool of the root `package.json`. The scripts of the job `checks` start these tools, and no build
 * and no test of a package loads them. A change of another root dependency selects everything.
 */
export const TOOL_JOBS: ReadonlyMap<string, readonly string[]> = new Map([
  ["@changesets/cli", ["checks", "release-check"]],
  ["@mark1russell7/api-report", ["checks"]],
  ["@mark1russell7/boundaries", ["checks"]],
  ["@mark1russell7/conventions", ["checks"]],
  ["@mark1russell7/ste-lint", ["checks"]],
  ["dependency-cruiser", ["checks"]],
  ["eslint", ["checks"]],
  ["knip", ["checks"]],
  ["oxfmt", ["checks"]],
  ["oxlint", ["checks"]],
  ["oxlint-tsgolint", ["checks"]],
  ["prettier", ["checks"]],
]);

/** This function gives the jobs that read a set of root dependencies, or `undefined` when one of them is not a known tool. */
export function toolJobs(deps: readonly string[]): string[] | undefined {
  const jobs = new Set<string>();
  for (const dep of deps) {
    const list = TOOL_JOBS.get(dep);
    if (list === undefined) return undefined;
    for (const job of list) jobs.add(job);
  }
  return [...jobs].sort(byCode);
}
