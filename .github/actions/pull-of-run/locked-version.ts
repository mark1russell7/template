// The version of a package that pnpm-lock.yaml gives for the root package (CI.md, "The packages of the workflow scripts").
// A workflow that installs a package with npm, outside pnpm, starts it before the install:
//
//   version="$(node .github/actions/pull-of-run/locked-version.ts pnpm-lock.yaml @mark1russell7/text)"
//
// The script is in the folder of the action pull-of-run, so each checkout of that action has it. A job that checks out
// only .github/actions, as the job pull of reusable-ci.yml does, has the script and the root files of the template.
// Thus a bump of the lockfile also moves each such install, and no version pin in a workflow stays behind. The script
// imports only Node.js modules, because it starts before each install. It writes the version and a line end to stdout.
// It exits with code 1 when the lockfile has no such package for the root package, and with code 2 for a wrong command.
//
// The file is also the home of the other reads of a lockfile: LockReader gives the packages and the direct dependencies
// of a lockfile, from a stream of chunks. The bisect of updates (scripts/workflows/update-bisect.ts) uses it.
import { createReadStream, readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** The facts of a pnpm lockfile that a compare of two lockfiles needs. */
export interface LockFacts {
  /** The versions of each package of the sections `packages`, by name. Only versions in the form of SemVer count. */
  readonly packages: ReadonlyMap<string, ReadonlySet<string>>;
  /** The name of each dependency of each importer (a package of the workspace): a direct dependency. */
  readonly direct: ReadonlySet<string>;
}

/** The keys of the groups of an importer that hold dependencies. */
const DEPENDENCY_GROUPS: ReadonlySet<string> = new Set(["dependencies", "devDependencies", "optionalDependencies"]);

/** The keys of an importer that only the document of pnpm itself has (the first document of a lockfile of pnpm 12). */
const ENV_GROUPS: ReadonlySet<string> = new Set(["configDependencies", "packageManagerDependencies"]);

/** A version in the form of SemVer 2.0.0: no range, no tarball, no link and no git source. */
const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

/** This function gives the key of a line of a map (`key:` or `key: value`), with no quotes. */
function keyOf(text: string): string {
  const quote = text[0];
  if (quote === "'" || quote === '"') {
    const end = text.indexOf(quote, 1);
    return end < 0 ? text.slice(1) : text.slice(1, end);
  }
  const at = text.indexOf(": ");
  return (at < 0 ? text : text.slice(0, at)).replace(/:$/, "");
}

/**
 * This function gives the name and the version of a key of the section `packages`. The key of a lockfile 9 is
 * `name@version`. A key of a lockfile 6 has a "/" at the start and can have a peer suffix (`(react@19.0.0)`).
 */
export function packageOfKey(key: string): { readonly name: string; readonly version: string } | undefined {
  const text = key.replace(/^\//, "").replace(/\(.*$/, "");
  const at = text.lastIndexOf("@");
  if (at <= 0) return undefined;
  const version = text.slice(at + 1);
  return SEMVER.test(version) ? { name: text.slice(0, at), version } : undefined;
}

/**
 * A reader of a pnpm lockfile, one chunk of text at a time: it holds one line and the facts, not the file. A lockfile of
 * pnpm 12 has two YAML documents. The reader does not read the packages of the document of pnpm itself, because a
 * project does not depend on them.
 */
export class LockReader {
  #rest = "";
  #section = "";
  #group = "";
  #env = false;
  #document = new Map<string, Set<string>>();
  readonly #packages = new Map<string, Set<string>>();
  readonly #direct = new Set<string>();

  /** This method reads one chunk. A line can end in a later chunk. */
  push(chunk: string): void {
    const lines = (this.#rest + chunk).split("\n");
    this.#rest = lines.pop() ?? "";
    for (const line of lines) this.#line(line.replace(/\r$/, ""));
  }

  /** This method reads the last line and gives the facts of the file. */
  end(): LockFacts {
    if (this.#rest !== "") this.#line(this.#rest.replace(/\r$/, ""));
    this.#rest = "";
    this.#close();
    return { packages: this.#packages, direct: this.#direct };
  }

  #close(): void {
    if (!this.#env) {
      for (const [name, versions] of this.#document) {
        const all = this.#packages.get(name) ?? new Set<string>();
        for (const version of versions) all.add(version);
        this.#packages.set(name, all);
      }
    }
    this.#document = new Map();
    this.#env = false;
    this.#section = "";
    this.#group = "";
  }

  #line(line: string): void {
    if (line === "---" || line.startsWith("--- ")) {
      this.#close();
      return;
    }
    if (line.trim() === "" || line.trimStart().startsWith("#")) return;
    if (!line.startsWith(" ")) {
      this.#section = keyOf(line);
      this.#group = "";
      return;
    }
    if (this.#section === "importers") {
      if (/^ {4}\S/.test(line)) {
        this.#group = keyOf(line.slice(4));
        if (ENV_GROUPS.has(this.#group)) this.#env = true;
      } else if (/^ {2}\S/.test(line)) {
        this.#group = "";
      } else if (/^ {6}\S/.test(line) && DEPENDENCY_GROUPS.has(this.#group)) {
        this.#direct.add(keyOf(line.slice(6)));
      }
      return;
    }
    if (this.#section === "packages" && /^ {2}\S/.test(line)) {
      const found = packageOfKey(keyOf(line.slice(2)));
      if (found === undefined) return;
      const versions = this.#document.get(found.name) ?? new Set<string>();
      this.#document.set(found.name, versions.add(found.version));
    }
  }
}

/** This function reads a lockfile as a stream of chunks, and gives its facts. */
export async function readLockFile(path: string): Promise<LockFacts> {
  const reader = new LockReader();
  for await (const chunk of createReadStream(path, { encoding: "utf8", highWaterMark: 64 * 1024 })) reader.push(chunk as string);
  return reader.end();
}

/**
 * This function gives the version that the root importer (`.`) of a pnpm lockfile resolves for a package, or undefined.
 * A lockfile of pnpm 12 has two YAML documents, and the function reads the root importer of each one. A peer suffix of
 * the version (`1.2.3(typescript@6.0.0)`) is not part of the result.
 */
export function lockedVersion(lock: string, name: string): string | undefined {
  const lines = lock.split(/\r?\n/);
  // pnpm writes a key with a "@" or a "/" in quotes
  const keys = new Set([`      ${name}:`, `      '${name}':`, `      "${name}":`]);
  let importers = false;
  let root = false;
  for (const [at, line] of lines.entries()) {
    if (line.trim() === "" || line.trimStart().startsWith("#")) continue;
    if (!line.startsWith(" ")) {
      // A key at the start of a line, or the line "---" of the next document, ends the block importers
      importers = line === "importers:";
      root = false;
      continue;
    }
    if (!importers) continue;
    if (/^ {2}\S/.test(line)) {
      root = line === "  .:" || line === "  '.':";
      continue;
    }
    if (!root || !keys.has(line)) continue;
    for (const next of lines.slice(at + 1)) {
      if (!next.startsWith("        ")) break;
      const version = /^ {8}version: '?([^\s'(]+)/.exec(next)?.[1];
      if (version !== undefined) return version;
    }
  }
  return undefined;
}

function main(): number {
  const [file, name, ...rest] = process.argv.slice(2);
  if (file === undefined || name === undefined || rest.length > 0) {
    process.stderr.write("locked-version: give the path of pnpm-lock.yaml and the name of a package\n");
    return 2;
  }
  const version = lockedVersion(readFileSync(file, "utf8"), name);
  if (version === undefined) {
    process.stderr.write(`locked-version: ${file} resolves no ${name} for the root package\n`);
    return 1;
  }
  process.stdout.write(`${version}\n`);
  return 0;
}

if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  process.exitCode = main();
}
