/**
 * The rule `home-shape`: a change does not add a function that contains the body of an exported function of another home.
 * This is also true for a copy with another name.
 */
import { containsShapeKey, functionsOf, MIN_SHAPE_TOKENS, windowHashes, type FunctionShape, type ShapeKey } from "@mark1russell7/code-shape";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { addedLines, pathsBefore, rangeOf } from "../change.ts";
import { HOME_SHAPES } from "../home-shapes.ts";
import { HOMES, type Home } from "../map.ts";
import { showFiles, type Break, type Rule, type RuleContext } from "../rule.ts";
import { byCode } from "../workspace.ts";
import { CODE_FILE, repoOf, reposOf, SKIPPED_FILE } from "./home-package.ts";

/**
 * One function of a home: its name, the specifier to import it from (the package, or an entry of it), its home, and its body.
 * The body is a key (`shapeKey` of code-shape: the count of the tokens and their rolling hash) and a weight (`shapeWeight`).
 */
export interface HomeShape {
  readonly name: string;
  readonly pkg: string;
  readonly home: Home;
  readonly key: ShapeKey;
  readonly weight: number;
}

/**
 * The smallest weight (shapeWeight) of a home shape that the rule examines. On 2026-12-19, a sweep with no floor over 16 public
 * repositories of the map gave 1029 matches, and each match has a mark (scripts/homes/shape-sweep.jsonl). Under the weight 2,
 * 43 of 836 matches (5%) were real copies. From the weight 2, 125 of 193 matches (65%) were real copies. A floor of the count of
 * the tokens removed the real copies first. The length floor of the sweep (35) kept 5 of the 168 real copies.
 */
export const SHAPE_FLOOR: number = 2;

/** This function gives the package of a specifier: `@o/p` for `@o/p/read`, and `p` for `p/sub`. */
export function packageOfSpecifier(specifier: string): string {
  const parts = specifier.split("/");
  return (specifier.startsWith("@") ? parts.slice(0, 2) : parts.slice(0, 1)).join("/");
}

/**
 * This function gives the home shapes that the rule examines in a repository. It removes the shapes of the homes of the
 * repository and the shapes under `floor`. It also removes the shapes of the packages of the repository: their source is not a copy.
 */
export function examinedShapes(shapes: readonly HomeShape[], repo: string | undefined, ownPackages: ReadonlySet<string>, floor: number = SHAPE_FLOOR): HomeShape[] {
  return shapes.filter((shape) => !reposOf(shape.home).includes(repo ?? "") && !ownPackages.has(packageOfSpecifier(shape.pkg)) && shape.weight >= floor);
}

/** The files of TypeScript: the read removes their types first. */
const TYPESCRIPT_FILE = /\.[cm]?tsx?$/;

/**
 * This function gives the functions of the homes of `index` that a repository can use. These are the homes on npm, and
 * the homes in a repository with a pin. A package that no home of `homes` names gives no function.
 */
export function homeShapesOf(homes: readonly Home[], index: typeof HOME_SHAPES = HOME_SHAPES): HomeShape[] {
  const usable = homes.filter((home) => home.state === "published" || home.state === "unpublished");
  return Object.entries(index).flatMap(([pkg, entry]) => {
    const home = usable.find((item) => item.packages.includes(pkg));
    return home === undefined ? [] : entry.functions.map(([name, length, weight, hash, path = ""]) => ({ name, pkg: `${pkg}${path}`, home, key: { length, hash }, weight }));
  });
}

/** This function gives the top-level functions of a source, or an empty list when the read fails (for example an `enum` in TypeScript). */
export function shapesOfSource(file: string, text: string): FunctionShape[] {
  try {
    return functionsOf(text, { typescript: TYPESCRIPT_FILE.test(file) });
  } catch {
    return [];
  }
}

/**
 * This function gives the lines of each function. They start at the line of its name. They stop at the line before the
 * next function, or at the last line. The tokens of a function do not give its last line, so a line after its end counts too.
 */
export function spansOf(functions: readonly FunctionShape[], lineCount: number): (readonly [number, number])[] {
  const starts = functions.map((fn) => fn.line);
  return functions.map((fn, index) => {
    const next = starts.slice(index + 1).find((line) => line > fn.line);
    return [fn.line, next === undefined ? lineCount : next - 1] as const;
  });
}

/** The index of each key of a list of shapes: for each count of tokens, from the largest, the first shape of each hash. */
const LOOKUPS = new WeakMap<readonly HomeShape[], readonly (readonly [number, ReadonlyMap<string, HomeShape>])[]>();

/** This function gives the shapes by count of tokens and hash, with the longest shapes first. It keeps the first shape of a key. */
function lookupOf(shapes: readonly HomeShape[]): readonly (readonly [number, ReadonlyMap<string, HomeShape>])[] {
  const known = LOOKUPS.get(shapes);
  if (known !== undefined) return known;
  const byLength = new Map<number, Map<string, HomeShape>>();
  for (const shape of shapes) {
    if (shape.key.length < MIN_SHAPE_TOKENS) continue;
    const byHash = byLength.get(shape.key.length) ?? new Map<string, HomeShape>();
    if (!byHash.has(shape.key.hash)) byHash.set(shape.key.hash, shape);
    byLength.set(shape.key.length, byHash);
  }
  const lookup = [...byLength].sort(([a], [b]) => b - a);
  LOOKUPS.set(shapes, lookup);
  return lookup;
}

/**
 * This function gives each function of `shapes` whose body is a contiguous run of `tokens`, with the longest bodies first.
 * It compares keys, not tokens. For each count of tokens of a key, it takes the hash of each run of that count (windowHashes).
 */
export function* containedShapes(tokens: readonly string[], shapes: readonly HomeShape[]): Generator<HomeShape, void> {
  for (const [length, byHash] of lookupOf(shapes)) {
    if (length > tokens.length) continue;
    for (const hash of new Set(windowHashes(tokens, length))) {
      const shape = byHash.get(hash);
      if (shape !== undefined) yield shape;
    }
  }
}

/**
 * This function gives the function of `shapes` with the longest body that is a contiguous run of `tokens`, or undefined. A long
 * body frequently contains a short home body, for example the body of `isRecord`. Thus the short body does not hide the copy of the long body.
 */
export function containedHome(tokens: readonly string[], shapes: readonly HomeShape[]): HomeShape | undefined {
  for (const shape of containedShapes(tokens, shapes)) return shape;
  return undefined;
}

/** One function of a file at the base of a change. */
export interface BaseFunction {
  readonly file: string;
  readonly name: string;
  readonly tokens: readonly string[];
}

/**
 * This function tells if a change moves the function `name` that contains the home body `shape`.
 * In a move, a file of `before` has a function with this name and this body, and the file does not have it in `after`.
 * A copy whose first place stays is not a move.
 */
export function isMoved(name: string, shape: HomeShape, before: readonly BaseFunction[], after: (file: string) => readonly FunctionShape[]): boolean {
  const same = (fn: { readonly name: string; readonly tokens: readonly string[] }): boolean => fn.name === name && containsShapeKey(fn.tokens, shape.key);
  return before.some((fn) => same(fn) && !after(fn.file).some(same));
}

/**
 * This function gives the longest home body that a change adds to the function `name`, or undefined. A body that the function
 * `old` at the base has too is not new, and a body that the change moves from another file (`moved`) is not new. Such a body does not hide
 * a shorter body that is new.
 */
export function addedHome(tokens: readonly string[], old: readonly string[] | undefined, shapes: readonly HomeShape[], moved: (shape: HomeShape) => boolean): HomeShape | undefined {
  for (const shape of containedShapes(tokens, shapes)) {
    if (old !== undefined && containsShapeKey(old, shape.key)) continue;
    if (!moved(shape)) return shape;
  }
  return undefined;
}

/** This function tells if the rule reads the functions of a file: a code file that is not a test or generated. */
export const isExamined = (path: string): boolean => CODE_FILE.test(path) && !SKIPPED_FILE.test(path);

/** This function gives the functions at the base of each file of code that the change removes, renames or changes. */
function baseFunctionsOf(context: RuleContext): readonly BaseFunction[] {
  const range = rangeOf(context);
  if ("skipped" in range) return [];
  const files = pathsBefore(context, range).filter(isExamined);
  const texts = showFiles(context, files.map((file) => `${range.ends[0]}:${file}`));
  return files.flatMap((file, index) => {
    const text = texts[index];
    return text === undefined ? [] : shapesOfSource(file, text).map(({ name, tokens }) => ({ file, name, tokens }));
  });
}

/** This function gives the text of a file of the checkout, or undefined when the checkout does not have it. */
function readText(root: string, file: string): string | undefined {
  try {
    return readFileSync(join(root, file), "utf8");
  } catch {
    return undefined;
  }
}

/** This function gives the message of a break. */
export function shapeMessage(name: string, file: string, line: number, shape: HomeShape): string {
  return `${name} at ${file}:${line} contains the body of ${shape.name} of ${shape.pkg}. Import ${shape.name} from ${shape.pkg}.`;
}

/**
 * This function gives the names `<base>:<path>` of the code files at the start of the change. They are each file with an
 * added line, and each file before a change.
 */
function shownAtBase(context: RuleContext): string[] {
  const range = rangeOf(context);
  if ("skipped" in range) return [];
  const files = new Set([...(addedLines(context)?.keys() ?? []), ...pathsBefore(context, range)]);
  return [...files].filter(isExamined).map((file) => `${range.ends[0]}:${file}`);
}

export const homeShape: Rule = {
  id: "home-shape",
  title: "A change does not add a function that contains the body of an exported function of another home of the map of homes, also with another name.",
  reason:
    "Each area of code has one home package (conventions map). The rule home-package finds a copy by its name, so it does not find a renamed copy, or a copy that puts the body of a home function in a bigger function. On 2026-11-26 the tenets audit found local readers of records (recordOf, numberOf, textOf) with the bodies of the readers of @mark1russell7/optional/read. This rule compares the shape of the body: each name and each literal becomes its kind, so a copy with other names has the same tokens. A shape with fewer than 2 keywords and operators (the option floor) matches almost any code, so the rule does not examine it (a sweep of 2026-12-19 over 16 repositories). The index of the shapes is src/home-shapes.ts, from the published code of each home: the key of each body of 16 to 400 tokens, not its tokens. The rule examines only the functions that a change adds or changes, so the copies that exist do not break. A function that the change moves to another file is not a new copy.",
  fix: "Import the function of the home in place of the copy. A function that only has the shape of a home function and does another thing is rare: it goes in `ignore` with a reason.",
  sources: [{ repo: "private", rule: "direction-18", doc: "a decision of 2026-11-02: one map of homes, checked when the code is written" }],
  options: {
    scope: {
      type: "string",
      default: "change",
      description: "`change`: only the functions with a line that the change adds (a pull request, or `--base`). `all`: each function of each tracked file, for a sweep of the copies that exist.",
    },
    floor: {
      type: "number",
      default: SHAPE_FLOOR,
      description: "The smallest weight of a home shape that the rule examines: the count of its keywords and operators. A shorter shape matches almost any code.",
    },
    level: {
      type: "string",
      default: "warn",
      description: "`warn`: a break is a warning, until a measure over the repositories gives the count of the false breaks. `fail`: a break fails the check.",
    },
  },
  changeScoped: true,
  failsFrom: "2026-12-10",
  warnOnly(options) {
    return options["level"] === "fail" ? undefined : "The rule warns until a measure of its breaks over the repositories (the option level is warn).";
  },
  shows: (context, options) => (options["scope"] === "change" ? shownAtBase(context) : []),
  check(context, options) {
    const scope = options["scope"];
    if (scope !== "change" && scope !== "all") throw new Error(`The option scope is "change" or "all", not ${JSON.stringify(scope)}.`);
    const level = options["level"];
    if (level !== "warn" && level !== "fail") throw new Error(`The option level is "warn" or "fail", not ${JSON.stringify(level)}.`);
    const floor = options["floor"];
    if (typeof floor !== "number" || !Number.isInteger(floor) || floor < 0) throw new Error(`The option floor is a whole number from 0, not ${JSON.stringify(floor)}.`);
    const ownPackages = new Set([context.rootPackage, ...context.packages].map((item) => item.manifest["name"]).filter((name): name is string => typeof name === "string"));
    const shapes = examinedShapes(homeShapesOf(HOMES), repoOf(context), ownPackages, floor);
    if (shapes.length === 0) return [];
    let files: readonly string[];
    let added: ReadonlyMap<string, ReadonlySet<number>> | undefined;
    let base: string | undefined;
    if (scope === "change") {
      added = addedLines(context);
      if (added === undefined) return { skipped: "no change: the rule examines the functions that a pull request or --base changes (option scope: all examines each function)" };
      const range = rangeOf(context);
      base = "skipped" in range ? undefined : range.ends[0];
      files = [...added.keys()];
    } else {
      const tracked = context.gitFiles();
      if (tracked === undefined) return { skipped: "the root is not in a git repository" };
      files = tracked;
    }
    files = files.filter(isExamined).sort(byCode);
    // The text of each file at the base: a function that contains the same home body there is a copy that exists.
    const before = base === undefined ? files.map(() => undefined) : showFiles(context, files.map((file) => `${base}:${file}`));
    // Only a match needs the functions of the other files of the change, so the rule reads them at the first match
    let moved: readonly BaseFunction[] | undefined;
    const now = (file: string): readonly FunctionShape[] => shapesOfSource(file, readText(context.root, file) ?? "");
    const breaks: Break[] = [];
    files.forEach((file, fileIndex) => {
      const text = readText(context.root, file);
      if (text === undefined) return;
      const lines = added?.get(file);
      const functions = shapesOfSource(file, text);
      const spans = spansOf(functions, text.split(/\r?\n/).length);
      const baseText = before[fileIndex];
      const baseFunctions = baseText === undefined ? [] : shapesOfSource(file, baseText);
      functions.forEach((fn, index) => {
        const [from, to] = spans[index] ?? [fn.line, fn.line];
        if (lines !== undefined && ![...lines].some((line) => line >= from && line <= to)) return;
        const old = baseFunctions.find((item) => item.name === fn.name);
        // A function that the change moves from another file is not a new copy (visuals#138: a new file of the same package)
        const shape = addedHome(fn.tokens, old?.tokens, shapes, (item) => base !== undefined && isMoved(fn.name, item, (moved ??= baseFunctionsOf(context)), now));
        if (shape === undefined) return;
        breaks.push({ file, line: fn.line, message: shapeMessage(fn.name, file, fn.line, shape) });
      });
    });
    return breaks;
  },
};
