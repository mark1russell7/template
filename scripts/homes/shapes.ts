// Writes the index of the shapes of the home functions: packages/conventions/src/home-shapes.ts.
// The rule home-shape of conventions reads it. A function of a repository that contains the body of an exported
// function of a home is a copy that belongs in that home, also with another name (STRATEGY direction 18, the map of homes).
//
//   node scripts/homes/shapes.ts
//
// For each package of a published home of the map (indexPackages of exports.ts), the script takes the tarball of its
// latest version from npm, as exports.ts does. It reads the names of the exports of each entry from its API report, and the top-level
// functions of each built JavaScript file with functionsOf of @mark1russell7/code-shape. For each exported function it keeps
// the body (bodyTokens of the same package): the tokens in the braces, with no parameters and no first `return`. Thus a function that puts the
// body in its own body, also in an `if`, contains it. It keeps a body of MIN_SHAPE_TOKENS to MAX_SHAPE_TOKENS tokens, and
// one function for each shape: the first in the order of the map. The index holds the key of each body (shapeKey of
// code-shape: the count of the tokens and their rolling hash) and its weight (shapeWeight of the rule), not its tokens.
// Thus the index is the published code, not the source of a branch. Run it again after each release of a home package
// that changes the body of an export, and after each change of the published homes of the map.
import { mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { bodyTokens, functionsOf, MIN_SHAPE_TOKENS, shapeKey, type FunctionShape } from "@mark1russell7/code-shape";
import { HOMES } from "../../packages/conventions/src/map.ts";
import { shapeWeight } from "../../packages/conventions/src/rules/home-shape.ts";
import { packageReport } from "@mark1russell7/api-report";
import { indexPackages, unpackPackage, valueNames } from "./exports.ts";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
export const SHAPES_FILE: string = join(ROOT, "packages/conventions/src/home-shapes.ts");

/**
 * The most tokens of the body of a function of the index. A longer body is rare as a whole copy. On 2026-11-26 the 88
 * home packages had 4234 exported bodies of 16 to 400 tokens: 2.7 MB as tokens. As keys, each body is one line of
 * approximately 45 bytes. When the index does not fit in SHAPES_LIMIT_BYTES, the writer lowers this cap (fitShapes).
 */
export const MAX_SHAPE_TOKENS: number = 400;

/** The limit of the index: it has fewer bytes. A test holds it, so a change of the format does not make the index big. */
export const SHAPES_LIMIT_BYTES: number = 300 * 1024;

/** The built JavaScript files of a package, and the files that the index does not read. */
const BUILT_FILE = /\.[cm]?js$/;
const SKIPPED = /(?:^|[\\/])node_modules[\\/]/;

/**
 * One function of the index. It has the exported name, the count of the tokens of the body, the weight of the body and
 * the hash of the tokens (shapeKey). A function that the root does not export also has the
 * path of its entry, for example `/read`. The path has no package name, because the name in each row made the index 15% bigger.
 */
export type HomeFunction = readonly [name: string, length: number, weight: number, hash: string, entry?: string];

/** The functions of one home package at one version. */
export interface PackageShapes {
  readonly version: string;
  readonly functions: readonly HomeFunction[];
}

/**
 * This function gives the names of the values of each entry of an API report, keyed by the entry (`.`, `./read`), in
 * the order of the report. It gives no types and no `default`.
 */
export function entryNames(report: string): Map<string, string[]> {
  const entries = new Map<string, string[]>();
  let entry: string | undefined;
  const lines: string[] = [];
  const flush = (): void => {
    if (entry !== undefined) entries.set(entry, valueNames(lines.join("\n")));
    lines.length = 0;
  };
  for (const line of report.split("\n")) {
    const header = /^## (\.\S*) \(/.exec(line);
    if (header?.[1] !== undefined) {
      flush();
      entry = header[1];
    } else if (line.startsWith("## ")) {
      flush();
      entry = undefined;
    } else if (entry !== undefined) lines.push(line);
  }
  flush();
  return entries;
}

/**
 * This function gives the specifier that imports a name of a package: the package when its root entry exports the name,
 * else the package and the first entry that exports it, for example `@o/p/read`. It gives undefined when no entry exports it.
 */
export function specifierOf(pkg: string, entries: ReadonlyMap<string, readonly string[]>, name: string): string | undefined {
  if (entries.get(".")?.includes(name) === true) return pkg;
  for (const [entry, names] of entries) if (names.includes(name)) return `${pkg}${entry.slice(1)}`;
  return undefined;
}

/** One package before the selection: its version, the names of each entry, and the functions of its built files. */
export interface PackageFunctions {
  readonly version: string;
  readonly entries: ReadonlyMap<string, readonly string[]>;
  readonly functions: readonly FunctionShape[];
}

/**
 * This function selects the functions of the index from the functions of each package, in the order of `packages`:
 * each exported function with a body (bodyTokens) of MIN_SHAPE_TOKENS to `max` tokens. A shape that an earlier function has already is not
 * kept again, also in another package. A bundler can give a copy of a name a suffix `$1`, so the suffix goes first.
 */
export function selectShapes(packages: readonly (readonly [string, PackageFunctions])[], max: number = MAX_SHAPE_TOKENS): Record<string, PackageShapes> {
  const seen = new Set<string>();
  const index: Record<string, PackageShapes> = {};
  for (const [name, entry] of packages) {
    const functions: HomeFunction[] = [];
    for (const fn of entry.functions) {
      const exported = fn.name.replace(/\$\d+$/, "");
      const body = bodyTokens(fn.tokens);
      const from = specifierOf(name, entry.entries, exported);
      if (from === undefined || body.length < MIN_SHAPE_TOKENS || body.length > max) continue;
      const key = shapeKey(body);
      if (seen.has(`${key.length}:${key.hash}`)) continue;
      seen.add(`${key.length}:${key.hash}`);
      functions.push(from === name ? [exported, key.length, shapeWeight(body), key.hash] : [exported, key.length, shapeWeight(body), key.hash, from.slice(name.length)]);
    }
    index[name] = { version: entry.version, functions: functions.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)) };
  }
  return index;
}

/** This function gives the text of the index module: one line for each function, under its package. */
export function shapesModule(index: Readonly<Record<string, PackageShapes>>): string {
  const lines = [
    "// Generated by scripts/homes/shapes.ts from the latest version of each home package on npm. Do not edit by hand.",
    "/**",
    " * The keys of the bodies of the exported functions of each home package, with the version that the functions come from.",
    " * Each function is [name, count of the tokens of the body, weight of the body, hash of the tokens (shapeKey of code-shape), entry].",
    " * A function that the root does not export has the path of its entry, for example /read.",
    " */",
    "export const HOME_SHAPES: Readonly<Record<string, { readonly version: string; readonly functions: readonly (readonly [name: string, length: number, weight: number, hash: string, entry?: string])[] }>> = {",
  ];
  for (const name of Object.keys(index).sort()) {
    const entry = index[name];
    if (entry === undefined) continue;
    if (entry.functions.length === 0) {
      lines.push(`  ${JSON.stringify(name)}: { version: ${JSON.stringify(entry.version)}, functions: [] },`);
      continue;
    }
    lines.push(`  ${JSON.stringify(name)}: { version: ${JSON.stringify(entry.version)}, functions: [`);
    for (const fn of entry.functions) lines.push(`  ${JSON.stringify(fn)},`);
    lines.push("  ] },");
  }
  lines.push("};", "");
  return lines.join("\n");
}

/** An index that fits in a limit: the functions, the text of the module, and the most tokens of a body that it keeps. */
export interface FittedShapes {
  readonly index: Record<string, PackageShapes>;
  readonly text: string;
  readonly max: number;
}

/**
 * This function gives the index with the highest cap of tokens, up to MAX_SHAPE_TOKENS, whose text has fewer than `limit` bytes.
 * The homes grow with each release. Thus a fixed cap makes the index too big on some day, and then each refresh of the index
 * fails its size test. A long body is the rarest whole copy, so the longest bodies go first. A higher cap only adds
 * functions, so the search halves the range. An index that does not fit at MIN_SHAPE_TOKENS is an error.
 */
export function fitShapes(packages: readonly (readonly [string, PackageFunctions])[], limit: number = SHAPES_LIMIT_BYTES): FittedShapes {
  const at = (max: number): FittedShapes & { readonly fits: boolean } => {
    const index = selectShapes(packages, max);
    const text = shapesModule(index);
    return { index, text, max, fits: Buffer.byteLength(text) < limit };
  };
  const full = at(MAX_SHAPE_TOKENS);
  if (full.fits) return full;
  let best = at(MIN_SHAPE_TOKENS);
  if (!best.fits) throw new Error(`The index has ${Buffer.byteLength(best.text)} bytes with only the bodies of ${MIN_SHAPE_TOKENS} tokens. The limit is ${limit} bytes.`);
  let tooBig = MAX_SHAPE_TOKENS;
  while (tooBig - best.max > 1) {
    const next = at(Math.floor((best.max + tooBig) / 2));
    if (next.fits) best = next;
    else tooBig = next.max;
  }
  return best;
}

/** This function gives the top-level functions of each built JavaScript file of a folder, in the order of the paths. */
export function builtFunctions(dir: string): FunctionShape[] {
  const files = readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((file) => BUILT_FILE.test(file) && !SKIPPED.test(file))
    .sort();
  return files.flatMap((file) => {
    try {
      return functionsOf(readFileSync(join(dir, file), "utf8"));
    } catch {
      return [];
    }
  });
}

async function main(): Promise<number> {
  const temp = mkdtempSync(join(tmpdir(), "home-shapes-"));
  try {
    const packages: [string, PackageFunctions][] = [];
    for (const name of [...new Set(indexPackages(HOMES))]) {
      const unpacked = await unpackPackage(name, "latest", temp);
      packages.push([name, { version: unpacked.version, entries: entryNames(packageReport(unpacked.dir)), functions: builtFunctions(unpacked.dir) }]);
    }
    const { index, text, max } = fitShapes(packages);
    writeFileSync(SHAPES_FILE, text);
    const count = Object.values(index).reduce((sum, entry) => sum + entry.functions.length, 0);
    process.stdout.write(`${Object.keys(index).length} packages, ${count} functions of ${MIN_SHAPE_TOKENS} to ${max} tokens, ${Buffer.byteLength(text)} bytes: packages/conventions/src/home-shapes.ts\n`);
    return 0;
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  process.exitCode = await main();
}
