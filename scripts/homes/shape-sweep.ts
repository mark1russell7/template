// A sweep of the rule home-shape over local clones of repositories: each match of a home body, with the size of the shape.
// It gives the data of the floor of the rule (SHAPE_FLOOR of packages/conventions/src/rules/home-shape.ts).
//
//   node scripts/homes/shape-sweep.ts <clone>...               prints one JSON line for each match
//   node scripts/homes/shape-sweep.ts --floor <marked.jsonl>   prints the counts by length and by weight, and the floor
//
// The sweep is the option scope `all` of the rule with no floor: each function of each tracked code file, against each
// home shape of the index. A clone of the repository of a home, or of the package of a shape, gives no match of that shape.
// A person then marks each match: the field `verdict` is true for a real copy of the home function, else false.
// The marked sweep of 2026-12-19 is shape-sweep.jsonl. A match is real when the function computes what the home function
// computes, so it can call the home function in place of its copy.
import { spawnSync } from "node:child_process";
import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { containsShape } from "@mark1russell7/code-shape";
import { HOMES } from "../../packages/conventions/src/map.ts";
import { CODE_FILE, SKIPPED_FILE } from "../../packages/conventions/src/rules/home-package.ts";
import { examinedShapes, homeShapesOf, shapesOfSource, shapeWeight, type HomeShape } from "../../packages/conventions/src/rules/home-shape.ts";

/** One match of the sweep: a function of a repository that contains the body of a home function. */
export interface ShapeMatch {
  readonly repo: string;
  readonly file: string;
  readonly line: number;
  readonly name: string;
  readonly home: string;
  readonly pkg: string;
  /** The count of the tokens of the home body. */
  readonly length: number;
  /** The weight of the home body (shapeWeight): the count of its keywords and operators. */
  readonly weight: number;
  /** The mark of a person: true for a real copy of the home function, false for a false match. */
  readonly verdict?: boolean;
}

/** This function gives each match of the functions of one file. A function that contains two home bodies gives two matches. */
export function matchesOfSource(repo: string, file: string, text: string, shapes: readonly HomeShape[]): ShapeMatch[] {
  return shapesOfSource(file, text).flatMap((fn) =>
    shapes
      .filter((shape) => containsShape(fn.tokens, shape.tokens))
      .map((shape) => ({ repo, file, line: fn.line, name: fn.name, home: shape.name, pkg: shape.pkg, length: shape.tokens.length, weight: shapeWeight(shape.tokens) })),
  );
}

/** One row of a count: the matches with one size of shape, and the marks of them. */
export interface SizeRow {
  readonly size: number;
  readonly matches: number;
  readonly real: number;
  readonly unmarked: number;
}

/** This function gives the count of the matches for each size of shape (`length` or `weight`), from the smallest. */
export function countBySize(matches: readonly ShapeMatch[], size: "length" | "weight"): SizeRow[] {
  const rows = new Map<number, { matches: number; real: number; unmarked: number }>();
  for (const match of matches) {
    const row = rows.get(match[size]) ?? { matches: 0, real: 0, unmarked: 0 };
    row.matches++;
    if (match.verdict === true) row.real++;
    if (match.verdict === undefined) row.unmarked++;
    rows.set(match[size], row);
  }
  return [...rows].sort(([a], [b]) => a - b).map(([value, row]) => ({ size: value, ...row }));
}

/**
 * This function gives the floor of a size. The floor is the smallest value at which half of the matches or more of that size
 * or more are real copies. The function gives undefined when a match has no mark, or when no value gives half.
 */
export function floorOf(matches: readonly ShapeMatch[], size: "length" | "weight"): number | undefined {
  if (matches.some((match) => match.verdict === undefined)) return undefined;
  const values = [...new Set(matches.map((match) => match[size]))].sort((a, b) => a - b);
  return values.find((value) => {
    const above = matches.filter((match) => match[size] >= value);
    return above.filter((match) => match.verdict === true).length * 2 >= above.length;
  });
}

/** This function gives the repository of a clone from the URL of its remote `origin`, in lower case, or the folder. */
export function repoOfClone(root: string): string {
  const url = spawnSync("git", ["-C", root, "remote", "get-url", "origin"], { encoding: "utf8" }).stdout.trim();
  return /github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?\/?$/.exec(url)?.[1]?.toLowerCase() ?? root;
}

/** This function gives the names of the packages of a clone: each tracked `package.json` file outside `node_modules`. */
export function packagesOfClone(root: string, files: readonly string[]): Set<string> {
  const names = new Set<string>();
  for (const file of files.filter((item) => /(?:^|\/)package\.json$/.test(item) && !item.includes("node_modules/"))) {
    try {
      const name: unknown = (JSON.parse(readFileSync(join(root, file), "utf8")) as Record<string, unknown>)["name"];
      if (typeof name === "string") names.add(name);
    } catch {
      // A package.json file that does not parse names no package.
    }
  }
  return names;
}

/** This function gives each match of each tracked code file of a clone, against the shapes of `shapes` with no floor. */
export function sweepClone(root: string, shapes: readonly HomeShape[]): ShapeMatch[] {
  const repo = repoOfClone(root);
  const listed = spawnSync("git", ["-C", root, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 1 << 28 });
  if (listed.status !== 0) throw new Error(`${root} is not a git clone: ${listed.stderr}`);
  const files = listed.stdout.split("\0").filter((file) => file !== "");
  const examined = examinedShapes(shapes, repo, packagesOfClone(root, files), 0);
  return files
    .filter((file) => CODE_FILE.test(file) && !SKIPPED_FILE.test(file))
    .sort()
    .flatMap((file) => {
      let text: string;
      try {
        text = readFileSync(join(root, file), "utf8");
      } catch {
        return [];
      }
      return matchesOfSource(repo, file, text, examined);
    });
}

function main(args: readonly string[]): number {
  if (args[0] === "--floor") {
    const matches = readFileSync(args[1] ?? "", "utf8")
      .split("\n")
      .filter((line) => line.trim() !== "")
      .map((line) => JSON.parse(line) as ShapeMatch);
    for (const size of ["length", "weight"] as const) {
      process.stdout.write(`${size}\tmatches\treal\tunmarked\n`);
      for (const row of countBySize(matches, size)) process.stdout.write(`${row.size}\t${row.matches}\t${row.real}\t${row.unmarked}\n`);
      process.stdout.write(`floor of the ${size}: ${floorOf(matches, size) ?? "none"}\n\n`);
    }
    return 0;
  }
  const shapes = homeShapesOf(HOMES);
  for (const root of args) for (const match of sweepClone(root, shapes)) process.stdout.write(`${JSON.stringify(match)}\n`);
  return 0;
}

if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  process.exitCode = main(process.argv.slice(2));
}
