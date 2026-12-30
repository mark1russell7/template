// The published packages with a command, as a person gets them from npm: a pack, and an install in an empty folder.
//
// In the workspace, a command starts from its source. The npm package has the bundle of the build, and the bundle puts a
// module in a different folder. Thus a path relative to a module can be correct in the source and wrong in the package.
// On 2026-12-29, `site-pages cue` of @mark1russell7/site-pages 0.14.2 stopped with ENOENT for this reason: its style file
// was in the package, but the command looked for the file outside the package.
//
// The test packed-bins.test.ts uses these functions. The list of the packages comes from the package.json files.
import { spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, posix } from "node:path";
import { parse } from "yaml";
import { tarballFiles } from "../release/unchanged.ts";
import type { Manifest, PublishedPackage } from "../release/workspace.ts";

/** One packed package: its npm name, its tarball, and the bytes of each file. */
export interface PackedPackage {
  readonly name: string;
  readonly tarball: string;
  readonly files: ReadonlyMap<string, Buffer>;
}

/** The exit code and the output of one start of a command. */
export interface BinRun {
  readonly code: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

/** A file of a package that looks for another file, and the package does not have that file. */
export interface MissingRead {
  readonly file: string;
  readonly reads: string;
}

/** This function gives the names of the commands of a package. The field `bin` of `publishConfig` replaces the field `bin`. */
export function binNames(manifest: Manifest): string[] {
  const published = manifest["publishConfig"] as { readonly bin?: unknown } | undefined;
  const bin = published?.bin ?? manifest["bin"];
  if (typeof bin === "string") return [(manifest.name ?? "").replace(/^@[^/]+\//u, "")];
  return bin !== null && typeof bin === "object" ? Object.keys(bin) : [];
}

/** This function gives the packages of the list that have a command. */
export function packagesWithBin(packages: readonly PublishedPackage[]): PublishedPackage[] {
  return packages.filter(({ manifest }) => binNames(manifest).length > 0);
}

/** This function gives each word of a command whose help the help text names, for example `semver` of `api-report semver --help`. */
export function helpWords(bin: string, help: string): string[] {
  const named = [...help.matchAll(/([\w-]+) ([a-z][\w-]*) --help\b/gu)].filter((match) => match[1] === bin);
  return [...new Set(named.map((match) => match[2] ?? ""))];
}

const URL_READ = /new URL\(((?:[^()]|\([^()]*\))*?),\s*import\.meta\.url\)/gu;
const FOLDER_READ = /\b(?:join|resolve)\(import\.meta\.dirname((?:,\s*["'][^"']*["'])+)\)/gu;

/**
 * This function gives each path of the packed JavaScript that starts at its module and names no file and no folder of the
 * package. It reads two forms: `new URL("<path>", import.meta.url)` and `join(import.meta.dirname, "<part>", ...)`, each
 * with literal texts. A URL can have more than one path, for example one for the source and one for the build. Then one
 * path that exists is sufficient.
 */
export function missingReads(files: Iterable<readonly [string, string]>): MissingRead[] {
  const texts = [...files];
  const names = texts.map(([name]) => name);
  const exists = (file: string, path: string): boolean => {
    const full = posix.join(posix.dirname(file), path).replace(/\/$/u, "");
    return full === "." || names.some((name) => name === full || name.startsWith(`${full}/`));
  };
  return texts.flatMap(([file, text]) => {
    if (!/\.[cm]?js$/u.test(file)) return [];
    const urls = [...text.matchAll(URL_READ)].map(([, expression = ""]) => [...expression.matchAll(/["'](\.{1,2}\/[^"']*)["']/gu)].map((match) => match[1] ?? ""));
    const joins = [...text.matchAll(FOLDER_READ)].map(([, parts = ""]) => [posix.join(...[...parts.matchAll(/["']([^"']*)["']/gu)].map((match) => match[1] ?? ""))]);
    return [...urls, ...joins].filter((paths) => paths.length > 0 && !paths.some((path) => exists(file, path))).map((paths) => ({ file, reads: paths.join(" or ") }));
  });
}

/** This function starts pnpm and stops with its output after a failure. The output has the reason, for example a break of publint. */
function pnpm(cwd: string, args: readonly string[]): void {
  const { status, stdout, stderr, error } = spawnSync("pnpm", args, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });
  if (error !== undefined) throw error;
  if (status !== 0) throw new Error(`pnpm ${args.join(" ")} ended with ${status}.\n${stdout}${stderr}`);
}

/** This function builds the packages of the list and packs each one into its own folder in `out`, as the release does. */
export function packPackages(repo: string, packages: readonly PublishedPackage[], out: string): PackedPackage[] {
  const filters = packages.flatMap(({ manifest }) => ["--filter", manifest.name]);
  pnpm(repo, [...filters, "run", "build"]);
  return packages.map(({ dir, manifest }, index) => {
    const folder = join(out, String(index));
    mkdirSync(folder, { recursive: true });
    pnpm(dir, ["pack", "--pack-destination", folder]);
    const [file, ...more] = readdirSync(folder);
    if (file === undefined || more.length > 0) throw new Error(`pnpm pack of ${manifest.name} did not make one tarball.`);
    const tarball = join(folder, file);
    return { name: manifest.name, tarball, files: tarballFiles(readFileSync(tarball)) };
  });
}

/**
 * This function writes the two files of a new project that has one dependency: the tarball of a package. The other packed
 * packages of the repository replace their npm versions, because a new version is not on npm before its release. The
 * settings of the install, for example the lowest age of a version, are the settings of the repository.
 */
export function writeProject(repo: string, folder: string, name: string, packed: readonly PackedPackage[]): void {
  const settings = parse(readFileSync(join(repo, "pnpm-workspace.yaml"), "utf8")) as Record<string, unknown>;
  const overrides = Object.fromEntries(packed.map((entry) => [entry.name, `file:${entry.tarball}`]));
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "package.json"), JSON.stringify({ name: "packed-bins", private: true, dependencies: { [name]: overrides[name] } }));
  // JSON is also YAML. The project is the one package of its own workspace
  writeFileSync(join(folder, "pnpm-workspace.yaml"), JSON.stringify({ ...settings, packages: ["."], overrides }));
}

/** This function starts a command of an installed project. The command gets only `PATH`, so no variable of the workspace helps it. */
export function startBin(folder: string, bin: string, args: readonly string[]): BinRun {
  const { status, stdout, stderr, error } = spawnSync(join(folder, "node_modules", ".bin", bin), args, {
    cwd: folder,
    encoding: "utf8",
    env: { PATH: process.env["PATH"] },
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (error !== undefined) throw error;
  return { code: status, stdout, stderr };
}
