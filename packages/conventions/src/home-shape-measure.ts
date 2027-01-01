/**
 * The measure of the false hits of the rule `home-shape`. The entry is `@mark1russell7/conventions/home-shape-measure`.
 *
 * A rule that reads the shape of code can refuse a good function. So a person measures it before it fails a check. The measure
 * examines the open pull requests and the last merged commits of each repository, and a person reads each hit. The gate passes only
 * with 0 false hits. With one false hit, the rule gets narrower first.
 *
 * This module is the pure core of the measure. It has no I/O. A case is the change of one pull request or one commit, with the text
 * of each changed file before and after it. The tool that uses the module reads the cases from git and writes the files. The core
 * uses the same functions as the rule, so a hit here is a break of the rule.
 */
import { isObject } from "./config.ts";
import { HOMES } from "./map.ts";
import { containedHome, examinedShapes, homeShapesOf, isExamined, isMoved, SHAPE_FLOOR, shapeMessage, shapesOfSource, spansOf, type BaseFunction, type HomeShape } from "./rules/home-shape.ts";

/** The merged commits that the measure reads in each repository. */
export const COMMITS_PER_REPO: number = 200;

/** The lines of the text of a function that a hit keeps for the reader. */
export const SNIPPET_LINES: number = 30;

/** One changed file of a case. `before` is undefined for a new file. `after` is undefined for a deleted file. */
export interface CaseFile {
  readonly path: string;
  /** The numbers of the lines that the change adds, in the text `after`. */
  readonly added: readonly number[];
  readonly before: string | undefined;
  readonly after: string | undefined;
}

/** One change that the measure reads: an open pull request, or a merged commit of the default branch. */
export interface Case {
  /** The repository, as `owner/name`. */
  readonly repo: string;
  readonly kind: "pull" | "commit";
  /** The number of the pull request, or the hash of the commit. */
  readonly ref: string;
  readonly files: readonly CaseFile[];
}

/**
 * This function tells if the measure examines the file `path`, as the rule does. A tool that makes the cases thus reads no other text.
 * A file that is no code, a declaration file and a file of a build folder have no examination.
 *
 * @example
 * ```ts
 * isMeasured("src/list.ts"); // true
 * isMeasured("dist/list.js"); // false
 * ```
 */
export function isMeasured(path: string): boolean {
  return isExamined(path);
}

/** One hit of the rule in one case. A person reads it and gives its verdict. */
export interface Hit {
  /** The key of the hit. It names the case, the file and the function, not the line, so a new read finds the same key. */
  readonly id: string;
  readonly repo: string;
  readonly kind: Case["kind"];
  readonly ref: string;
  readonly file: string;
  readonly line: number;
  readonly name: string;
  /** The exported function of the home that the function contains, and the specifier to import it from. */
  readonly home: string;
  readonly pkg: string;
  readonly message: string;
  /** The first lines of the function, for the reader. */
  readonly snippet: string;
}

/** This function gives the key of a hit. */
export function hitId(repo: string, kind: Case["kind"], ref: string, file: string, name: string): string {
  return `${repo}#${kind}:${ref}:${file}:${name}`;
}

/**
 * This function gives the numbers of the added lines of a unified diff of one file (`git diff -U0`, or with more context).
 * Each hunk header `@@ -a,b +c,d @@` sets the line of the new text. A line with `+` adds one, a line with a space moves on,
 * and a line with `-` does not move the new text.
 */
export function addedLinesOfPatch(patch: string): number[] {
  const added: number[] = [];
  let next = 0;
  let inHunk = false;
  for (const line of patch.split(/\r?\n/)) {
    const header = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
    if (header !== null) {
      next = Number(header[1]);
      inHunk = true;
    } else if (!inHunk) {
      continue;
    } else if (line.startsWith("+")) {
      added.push(next);
      next += 1;
    } else if (line.startsWith(" ")) {
      next += 1;
    }
  }
  return added;
}

/**
 * This function gives the shapes that the rule examines in a repository: the shapes of the homes on npm with the weight `floor` or
 * more. The shapes of the home that the repository holds are not in the list.
 */
export function shapesFor(repo: string, shapes: readonly HomeShape[] = homeShapesOf(HOMES), floor: number = SHAPE_FLOOR): HomeShape[] {
  return examinedShapes(shapes, repo.toLowerCase(), new Set(), floor);
}

/**
 * This function gives the hits of the rule `home-shape` (scope `change`) in one case. It follows the check of the rule.
 * A function counts when a line from its name to the next function is added. It is a hit when its body contains a home body.
 * It is no hit when a function of the same name at the base contains the same home body. A function that the case moves from another
 * file is no hit too.
 */
export function hitsOfCase(change: Case, shapes: readonly HomeShape[], floor: number = SHAPE_FLOOR): Hit[] {
  const usable = shapesFor(change.repo, shapes, floor);
  if (usable.length === 0) return [];
  const examined = change.files.filter((file) => isMeasured(file.path));
  // Only a match needs the functions of the other files, so the read starts at the first match
  let moved: readonly BaseFunction[] | undefined;
  const base = (): readonly BaseFunction[] =>
    (moved ??= examined.flatMap((file) => (file.before === undefined ? [] : shapesOfSource(file.path, file.before).map((fn) => ({ file: file.path, name: fn.name, tokens: fn.tokens })))));
  const after = (path: string): ReturnType<typeof shapesOfSource> => shapesOfSource(path, examined.find((file) => file.path === path)?.after ?? "");
  const hits: Hit[] = [];
  for (const file of examined) {
    if (file.after === undefined || file.added.length === 0) continue;
    const functions = shapesOfSource(file.path, file.after);
    const lines = file.after.split(/\r?\n/);
    const spans = spansOf(functions, lines.length);
    const baseFunctions = file.before === undefined ? [] : shapesOfSource(file.path, file.before);
    functions.forEach((fn, index) => {
      const [from, to] = spans[index] ?? [fn.line, fn.line];
      if (!file.added.some((line) => line >= from && line <= to)) return;
      const shape = containedHome(fn.tokens, usable);
      if (shape === undefined) return;
      const old = baseFunctions.find((item) => item.name === fn.name);
      if (old !== undefined && containedHome(old.tokens, [shape]) !== undefined) return;
      if (isMoved(fn.name, shape, base(), after)) return;
      hits.push({
        id: hitId(change.repo, change.kind, change.ref, file.path, fn.name),
        repo: change.repo,
        kind: change.kind,
        ref: change.ref,
        file: file.path,
        line: fn.line,
        name: fn.name,
        home: shape.name,
        pkg: shape.pkg,
        message: shapeMessage(fn.name, file.path, fn.line, shape),
        snippet: lines.slice(Math.max(0, fn.line - 1), Math.min(to, fn.line - 1 + SNIPPET_LINES)).join("\n"),
      });
    });
  }
  return hits;
}

/** The read of one repository: what the measure wanted, what it read, and what failed. */
export interface RepoSample {
  readonly repo: string;
  readonly commits: number;
  readonly pulls: number;
  /** A read that failed (a clone, a fetch, a base that git did not find). Each one is a gap of the sample. */
  readonly failures: readonly string[];
}

/** The verdict of a person on one hit. `true`: the hit is a real copy of the home function. `false`: the rule is wrong here. */
export interface Review {
  readonly id: string;
  readonly verdict: "true" | "false";
  /** The reason. A false verdict needs it: it tells how to make the rule narrower. */
  readonly note: string;
}

/** This function reads the file of the reviews: a JSON list of `{ id, verdict, note }`. It throws, with the place of the fault, on a wrong list. */
export function parseReviews(text: string): Review[] {
  const list: unknown = JSON.parse(text);
  if (!Array.isArray(list)) throw new Error("reviews: the file is not a list");
  const seen = new Set<string>();
  return list.map((row: unknown, index): Review => {
    if (!isObject(row)) throw new Error(`reviews[${index}]: not a record`);
    const { id, verdict, note } = row;
    if (typeof id !== "string" || id === "") throw new Error(`reviews[${index}].id: not a text`);
    if (verdict !== "true" && verdict !== "false") throw new Error(`reviews[${index}].verdict: "true" or "false"`);
    if (typeof note !== "string") throw new Error(`reviews[${index}].note: not a text`);
    if (verdict === "false" && note.trim() === "") throw new Error(`reviews[${index}].note: a false verdict needs its reason`);
    if (seen.has(id)) throw new Error(`reviews[${index}].id: a second review of ${id}`);
    seen.add(id);
    return { id, verdict, note };
  });
}

/** The gate of the measure. */
export interface Gate {
  /** True: the sample is whole, a person read each hit, and no hit is false. Then the rule can move to level `fail`. */
  readonly pass: boolean;
  /** The level that the measure permits: `fail` when the gate passes, else `warn`. */
  readonly level: "fail" | "warn";
  readonly repos: number;
  readonly cases: number;
  readonly hits: number;
  readonly trueHits: readonly string[];
  readonly falseHits: readonly string[];
  /** The hits that no person read. */
  readonly unread: readonly string[];
  /** The reviews of a hit that the read does not find. They do not change the verdict. */
  readonly stale: readonly string[];
  /** The reads that failed. */
  readonly gaps: readonly string[];
  /** One sentence for each reason that the gate does not pass, and the notes. */
  readonly reasons: readonly string[];
}

/**
 * This function gives the gate of a sample. The rule can fail only with 0 false hits. A hit with no review, a gap in the sample
 * or an empty sample blocks the gate. A measure that did not read everything proves nothing.
 */
export function gateOf(hits: readonly Hit[], reviews: readonly Review[], samples: readonly RepoSample[]): Gate {
  const verdicts = new Map(reviews.map((review) => [review.id, review.verdict]));
  const ids = new Set(hits.map((hit) => hit.id));
  const trueHits = hits.filter((hit) => verdicts.get(hit.id) === "true").map((hit) => hit.id);
  const falseHits = hits.filter((hit) => verdicts.get(hit.id) === "false").map((hit) => hit.id);
  const unread = hits.filter((hit) => !verdicts.has(hit.id)).map((hit) => hit.id);
  const stale = reviews.filter((review) => !ids.has(review.id)).map((review) => review.id);
  const gaps = samples.flatMap((sample) => sample.failures.map((failure) => `${sample.repo}: ${failure}`));
  const cases = samples.reduce((sum, sample) => sum + sample.commits + sample.pulls, 0);
  const reasons: string[] = [];
  if (samples.length === 0 || cases === 0) reasons.push("The sample is empty: no repository and no case was read.");
  if (gaps.length > 0) reasons.push(`The sample has ${gaps.length} gap${gaps.length === 1 ? "" : "s"}: a read failed.`);
  if (unread.length > 0) reasons.push(`${unread.length} hit${unread.length === 1 ? " has" : "s have"} no review: read each hit by hand.`);
  if (falseHits.length > 0) reasons.push(`${falseHits.length} false hit${falseHits.length === 1 ? "" : "s"}: make the rule narrower, then measure again.`);
  const pass = reasons.length === 0;
  if (pass && hits.length === 0) reasons.push("Note: the sample has no hit, so it proves no recall of the rule. The gate holds for the false hits only.");
  return { pass, level: pass ? "fail" : "warn", repos: samples.length, cases, hits: hits.length, trueHits, falseHits, unread, stale, gaps, reasons };
}

/** This function gives the text of the report of a measure, for the strategist. */
export function reportText(gate: Gate, hits: readonly Hit[], reviews: readonly Review[], version: string): string {
  const notes = new Map(reviews.map((review) => [review.id, review]));
  const lines = [
    "# Measure of the false hits of the rule home-shape",
    "",
    `Rule index: @mark1russell7/conventions ${version}. Sample: ${gate.repos} repositories, ${gate.cases} cases (open pull requests and up to ${COMMITS_PER_REPO} merged commits of each repository).`,
    `Hits: ${gate.hits}. True: ${gate.trueHits.length}. False: ${gate.falseHits.length}. Not read: ${gate.unread.length}.`,
    "",
    gate.pass ? "**Gate: pass.** The rule can move to level `fail`." : "**Gate: no pass.** The rule stays at level `warn`.",
    "",
    ...gate.reasons.map((reason) => `- ${reason}`),
    ...gate.gaps.map((gap) => `- gap: ${gap}`),
    ...gate.stale.map((id) => `- stale review: ${id}`),
  ];
  for (const hit of hits) {
    const review = notes.get(hit.id);
    lines.push("", `## ${hit.id}`, "", `- Verdict: ${review === undefined ? "not read" : review.verdict}${review !== undefined && review.note !== "" ? ` (${review.note})` : ""}`, `- ${hit.message}`, "", "```", hit.snippet, "```");
  }
  return `${lines.join("\n")}\n`;
}
