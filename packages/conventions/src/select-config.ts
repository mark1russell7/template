/**
 * The facts of a changed config for the test selection over an import graph (`select-reach.ts`). An import graph does not
 * have a config: no test imports `package.json`. This module reads the text of a config before and after the change, and
 * gives the dependencies, the scripts and the fields that changed. A caller finds the tests of a dependency in its graph.
 *
 * The functions are pure, and they fail open: a text that they cannot read selects each test.
 */
import { posix } from "node:path";
import { isRecord } from "@mark1russell7/optional/read";
import { lockfileChange } from "./select-lockfile.ts";
import type { ReachChange } from "./select-reach.ts";
import { byCode } from "./workspace.ts";

/** A changed file with its text before and after the change. A file that is not there has no text. */
export interface ConfigTexts {
  readonly path: string;
  readonly before?: string | undefined;
  readonly after?: string | undefined;
}

/** The facts of a changed config, in the form of a change of `selectReach`. */
export interface ConfigFacts extends Pick<ReachChange, "path" | "folder" | "every"> {
  /**
   * The direct dependencies with a new version, or with a change at a depth. A caller that finds the tests of each one gives
   * them as `users` of the change. With no `users`, one dependency selects each test.
   */
  readonly dependencies: readonly string[];
  /** The scripts of a `package.json` with a new command. */
  readonly scripts: readonly string[];
  /** The other fields of a `package.json` that changed: the settings of a tool. A module that reads one can change. */
  readonly fields: readonly string[];
  /**
   * The words of the change: the dependencies, the scripts, the fields and the commands of the field `bin`. A workflow
   * gives the name of its file.
   */
  readonly words: readonly string[];
}

type Fields = Readonly<Record<string, unknown>>;

const fieldsOf = (value: unknown): Fields => (isRecord(value) ? value : {});

/** The fields of a `package.json` that change no test: no install and no module resolution uses them. */
const TEXT_FIELDS: ReadonlySet<string> = new Set(["version", "description", "keywords", "license", "author", "contributors", "repository", "bugs", "homepage", "funding", "private"]);

/** The fields of a `package.json` with dependencies. */
const DEPENDENCY_FIELDS: readonly string[] = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"];

/** The fields of a `package.json` that change how Node.js or pnpm finds a module. */
const RESOLUTION_FIELDS: ReadonlySet<string> = new Set(["name", "type", "main", "module", "exports", "imports", "browser", "workspaces", "pnpm", "packageManager", "overrides", "resolutions", "dependenciesMeta", "bundledDependencies"]);

const changedKeys = (before: Fields, after: Fields): string[] => [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((key) => JSON.stringify(before[key]) !== JSON.stringify(after[key])).sort(byCode);

/** This function gives the commands of the field `bin`. A text names one command: the last part of the name of the package. */
function commandsOf(fields: Fields): Fields {
  const { bin, name } = fields;
  return typeof bin === "string" ? { [typeof name === "string" ? posix.basename(name) : "bin"]: bin } : fieldsOf(bin);
}

/** This function gives the facts of a `package.json`. */
function manifestFacts({ path, before, after }: ConfigTexts): ConfigFacts {
  const folder = posix.dirname(path) === "." ? "" : posix.dirname(path);
  if (before === undefined && after === undefined) return { path, every: "a package.json with no text", dependencies: [], scripts: [], fields: [], words: [] };
  let was: Fields;
  let is: Fields;
  try {
    was = before === undefined ? {} : fieldsOf(JSON.parse(before));
    is = after === undefined ? {} : fieldsOf(JSON.parse(after));
  } catch {
    return { path, every: "a package.json that is not valid JSON", dependencies: [], scripts: [], fields: [], words: [] };
  }
  const dependencies = [...new Set(DEPENDENCY_FIELDS.flatMap((field) => changedKeys(fieldsOf(was[field]), fieldsOf(is[field]))))].sort(byCode);
  const scripts = changedKeys(fieldsOf(was["scripts"]), fieldsOf(is["scripts"]));
  const other = changedKeys(was, is).filter((key) => !TEXT_FIELDS.has(key) && key !== "scripts" && !DEPENDENCY_FIELDS.includes(key));
  const fields = other.filter((key) => !RESOLUTION_FIELDS.has(key));
  return { path, dependencies, scripts, fields, words: [...new Set([...dependencies, ...scripts, ...fields, ...changedKeys(commandsOf(was), commandsOf(is))])], ...(other.length > fields.length ? { folder } : {}) };
}

/**
 * This function gives the facts of a changed config, or `undefined` for a file that it does not know as a config. The
 * lockfile gives its changed dependencies. The file `pnpm-workspace.yaml` selects each test. A `package.json` with a change
 * of the module resolution gives its folder. A workflow gives its file name as a word.
 */
export function configFacts(texts: ConfigTexts): ConfigFacts | undefined {
  const { path, before, after } = texts;
  const none = { path, dependencies: [], scripts: [], fields: [], words: [] };
  if (path.startsWith(".github/workflows/")) return { ...none, words: [posix.basename(path)] };
  switch (posix.basename(path)) {
    case "package.json":
      return manifestFacts(texts);
    case "pnpm-workspace.yaml":
      return { ...none, every: "the packages and the settings of the workspace" };
    case "pnpm-lock.yaml": {
      const change = lockfileChange(before, after);
      if (change.everything !== null) return { ...none, every: change.everything };
      const dependencies = [...new Set(change.importers.flatMap((item) => item.deps))].sort(byCode);
      return { ...none, dependencies, words: dependencies };
    }
    default:
      return undefined;
  }
}
