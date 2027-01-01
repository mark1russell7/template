/**
 * The packages of a repository that npm gets, in the order of a release. Each package comes after its dependencies of the same
 * repository.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildLeveledDAG, getTopologicalOrder } from "@mark1russell7/collections/dag";
import type { Manifest } from "./rule.ts";
import { reportFolders } from "./workspace.ts";

/** A package that is not private: its folder and its `package.json`. */
export interface PublishedPackage {
  readonly dir: string;
  readonly manifest: Manifest & { readonly name: string };
}

/** The fields with the packages that an install from npm brings. A development dependency is not one of them. */
const INSTALLED_FIELDS = ["dependencies", "peerDependencies", "optionalDependencies"] as const;

/** This function tells if a value is the `package.json` of a published package: it has a name, and it is not private. */
function isPublished(value: unknown): value is PublishedPackage["manifest"] {
  return typeof value === "object" && value !== null && "name" in value && typeof value.name === "string" && !("private" in value && value.private === true);
}

/** This function reads the `package.json` of a folder. It throws an error with the path of a file that is not JSON. */
function readManifest(dir: string): unknown {
  const file = join(dir, "package.json");
  try {
    return JSON.parse(readFileSync(file, "utf8")) as unknown;
  } catch (cause) {
    throw new Error(`${file} is not JSON`, { cause });
  }
}

/**
 * This function gives the packages in the order of their dependencies, peer dependencies and optional dependencies. A dependency that is
 * not in the list has no effect. It throws for a circle of dependencies and for two packages with one name.
 *
 * @example
 * ```ts
 * const app = { dir: "packages/app", manifest: { name: "app", dependencies: { core: "workspace:*" } } };
 * const core = { dir: "packages/core", manifest: { name: "core" } };
 * inDependencyOrder([app, core]).map(({ manifest }) => manifest.name); // ["core", "app"]
 * ```
 */
export function inDependencyOrder(packages: readonly PublishedPackage[]): PublishedPackage[] {
  const nodes = new Map<string, { id: string; dependencies: string[]; data: PublishedPackage }>();
  for (const item of packages) {
    const { name } = item.manifest;
    if (nodes.has(name)) throw new Error(`two packages have the name ${name}: ${nodes.get(name)?.data.dir ?? ""} and ${item.dir}`);
    nodes.set(name, { id: name, dependencies: INSTALLED_FIELDS.flatMap((field) => Object.keys(item.manifest[field] ?? {})), data: item });
  }
  return getTopologicalOrder(buildLeveledDAG(nodes)).map(({ data }) => data);
}

/**
 * This function gives the published packages of the repository at `root`, in the order of their dependencies. It reads the package
 * folders of the workspace, and also a public root that the globs of the workspace leave out.
 *
 * @example
 * ```ts
 * for (const { dir, manifest } of publishedPackages(".")) pack(manifest.name, dir);
 * ```
 */
export function publishedPackages(root: string): PublishedPackage[] {
  return inDependencyOrder(
    reportFolders(root).flatMap((dir) => {
      const manifest = readManifest(dir);
      return isPublished(manifest) ? [{ dir, manifest }] : [];
    }),
  );
}
