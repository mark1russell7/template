/**
 * The registry of the files that the scripts of a repository write, and the one rule for these files:
 *
 * 1. A view is a file that a script makes from other files of the repository. A person reads it, but does not review it
 *    line by line, for example a catalog. Git does not keep a view, and `.gitignore` ignores it. CI and the site make it
 *    from the commit. Thus a merge cannot make a view stale, and two pull requests cannot conflict on it.
 * 2. A record is a file that a script writes and that a person reviews in the diff. The report of a public API is a
 *    record, and also a floor that only goes up. Git keeps a record. It has one file for each package, in the folder of the
 *    package. Two branches that change two packages change two files, so they merge with no conflict.
 * 3. A record of the whole repository is an exception. Its entry states the end of the exception: the change that moves it
 *    to one file for each package.
 *
 * The registry is a JSON file at the root of the repository. `schema/generated-files.schema.json` tells its form.
 */
import { isObject } from "./config.ts";
import { matchesAny } from "./rule.ts";

/** A file that a script makes from other files, and that git does not keep. */
export interface ViewFile {
  readonly kind: "view";
  /** The path from the root of the repository. */
  readonly path: string;
  /** The command that writes the file. */
  readonly writer: string;
  /** The place where a person reads the file without a build. */
  readonly readAt: string;
}

/** A file that a script writes and that a person reviews in the diff. Git keeps it. */
export interface RecordFile {
  readonly kind: "record";
  /** The path from the root of the repository. It can be a glob, for example `packages/*` and then a file. */
  readonly path: string;
  /** The command that writes the file. */
  readonly writer: string;
  /** `package`: one file for each package. `repository`: one file for all packages (an exception). */
  readonly scope: "package" | "repository";
  /** The reason why git keeps the file. */
  readonly reason: string;
  /** For a record of the repository: the change that ends the exception. */
  readonly end?: string;
}

/** An entry of the registry. */
export type GeneratedFile = ViewFile | RecordFile;

/** The facts of a repository that the rule reads. */
export interface GeneratedFacts {
  /** The files that git keeps, from the root, with `/`. */
  readonly tracked: readonly string[];
  /** This function tells if `.gitignore` ignores a path. */
  readonly ignored: (path: string) => boolean;
  /** The folders of the packages of the workspace, from the root. The list is empty when the repository is one package. */
  readonly packages: readonly string[];
}

/** A fault of an entry: the path of the entry, and what is wrong. */
export interface GeneratedFault {
  readonly path: string;
  readonly message: string;
}

/** The fields of each kind of entry that hold a text. */
const FIELDS = { view: ["path", "writer", "readAt"], record: ["path", "writer", "reason"] } as const;

/** This function tells if a field of an entry has a text that is not empty. */
const hasText = (entry: Readonly<Record<string, unknown>>, field: string): boolean => typeof entry[field] === "string" && entry[field].trim() !== "";

/**
 * This function reads the text of the registry. It gives the entries with the right shape, and one text for each entry
 * with a wrong shape. A registry that is not JSON gives one text and no entry.
 */
export function parseRegistry(text: string): { readonly files: readonly GeneratedFile[]; readonly problems: readonly string[] } {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { files: [], problems: ["The registry is not JSON."] };
  }
  const list = isObject(value) ? value["files"] : undefined;
  if (!Array.isArray(list)) return { files: [], problems: ["The registry has no list `files`."] };
  const files: GeneratedFile[] = [];
  const problems: string[] = [];
  list.forEach((entry: unknown, index) => {
    const kind = isObject(entry) ? entry["kind"] : undefined;
    if (!isObject(entry) || (kind !== "view" && kind !== "record")) {
      problems.push(`The entry ${index + 1} has no kind "view" or "record".`);
      return;
    }
    const missing: string[] = FIELDS[kind].filter((field) => !hasText(entry, field));
    if (kind === "record" && entry["scope"] !== "package" && entry["scope"] !== "repository") missing.push("scope");
    if (missing.length > 0) problems.push(`The entry ${index + 1} (${hasText(entry, "path") ? String(entry["path"]) : kind}) has no ${missing.join(", ")}.`);
    else files.push(entry as unknown as GeneratedFile);
  });
  return { files, problems };
}

/** This function tells if a path or a glob is in the folder of a package. Each file of a repository with one package is. */
function inPackage(path: string, packages: readonly string[]): boolean {
  if (packages.length === 0) return true;
  const segments = path.split("/");
  return packages.some((folder) => {
    const depth = folder.split("/").length;
    return segments.length > depth && matchesAny(folder, [segments.slice(0, depth).join("/")]);
  });
}

/** This function gives each fault of the entries of a registry, from the facts of the repository. */
export function registryFaults(files: readonly GeneratedFile[], facts: GeneratedFacts): GeneratedFault[] {
  const faults: GeneratedFault[] = [];
  for (const file of files) {
    const { path } = file;
    const add = (message: string): number => faults.push({ path, message });
    const kept = facts.tracked.some((tracked) => matchesAny(tracked, [path]));
    if (file.kind === "view") {
      if (kept) add(`${path} is a view, but git keeps it. Start \`git rm --cached ${path}\`: \`${file.writer}\` writes it, and a person reads it at ${file.readAt}.`);
      if (!facts.ignored(path)) add(`${path} is a view, but .gitignore does not ignore it.`);
      continue;
    }
    if (!kept) add(`${path} is a record, but git keeps no such file. Remove the entry, or correct its path.`);
    if (file.scope === "package" && !inPackage(path, facts.packages)) add(`${path} is a record of a package, but it is not in the folder of a package.`);
    if (file.scope === "repository" && (file.end ?? "").trim() === "") add(`${path} is a record of the whole repository with no \`end\`. State the change that moves it to one file for each package.`);
  }
  return faults;
}

/** The first lines of a file that can hold the mark of a generated file. */
const MARK_LINES = 6;

/** A mark that a tool writes in the first lines of its output, for example `@generated` or `Generated by x. Do not edit.` */
const MARK = /@generated\b|\bgenerated\b[^\n]*\bdo not edit\b|\bdo not edit\b[^\n]*\bgenerated\b/i;

/** This function tells if the first lines of a text say that a tool made the file. */
export function isMarkedGenerated(text: string): boolean {
  return MARK.test(text.split("\n", MARK_LINES).join("\n"));
}
