/**
 * The rule `properties-awaited`: a repository with `fast-check` 5 has a test that looks for properties with no `await`.
 *
 * From version 5, `fc.assert` gives a promise. A test that does not wait for it is shown as passed, also when the property
 * fails. `unawaitedProperties` of `@mark1russell7/rigor-testkit/awaits` finds these calls in a folder. One test for each
 * repository is enough, because that test reads the folder of all the packages.
 *
 * The rule proves that a test calls the check. It does not prove which folder the check reads.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import intersects from "semver/ranges/intersects.js";
import type { AnyNode } from "acorn";
import { DEPENDENCY_FIELDS, inFolder, keyLine, rootAndCodePackages, specifiersOf, type PackageInfo, type Rule, type RuleContext } from "../rule.ts";
import { CAN_READ_TYPESCRIPT, nameOf, nodesOf, programOf } from "../syntax-tree.ts";
import { packageKey } from "./known-packages.ts";
import { isTestFile } from "./tsconfig-test.ts";

/** The package whose calls give a promise from version 5, and the ranges before and from that version. */
const FAST_CHECK = "fast-check";
const BEFORE = "<5.0.0";
const FROM = ">=5.0.0";
const PEER = "peerDependencies";

/** The package that gives the check, and its entry. */
const TESTKIT = "@mark1russell7/rigor-testkit";
const AWAITS_ENTRY = `${TESTKIT}/awaits`;

/** The functions of the entry that find the calls with no `await`. */
const CHECKS: ReadonlySet<string> = new Set(["unawaitedProperties", "unawaitedPropertiesOf"]);

/** A file of a script. */
const SCRIPT = /\.(?:[cm]?[jt]s|[jt]sx)$/;

/** The source file of the entry, for a test in the package of the check itself. */
const OWN_ENTRY = /^\.{1,2}\/(?:.*\/)?awaits(?:\.[jt]s)?$/;

/** A specifier of `fast-check`: the package, the field, and if an install gives version 5. A specifier that is not a range gives null. */
interface FastCheck {
  readonly info: PackageInfo;
  readonly field: string;
  readonly specifier: string;
  readonly isNew: boolean | null;
}

/** This function tells if a version can satisfy the two ranges, or null when `range` is not a range (`catalog:`, a tag). */
function accepts(range: string, other: string): boolean | null {
  try {
    return intersects(range, other);
  } catch {
    return null;
  }
}

/**
 * This function gives each specifier of `fast-check` in the packages of the repository, the root first. An install takes
 * the highest version of a range, so a range that accepts version 5 counts. A peer range can also accept an earlier
 * version. It then counts only when no other field has `fast-check`, because such a field gives the version.
 */
function fastChecksOf(context: RuleContext): FastCheck[] {
  const all = rootAndCodePackages(context).flatMap((info) =>
    DEPENDENCY_FIELDS.flatMap((field) =>
      specifiersOf(info.manifest, field)
        .filter(([name]) => name === FAST_CHECK)
        .map(([, specifier]) => ({ info, field, specifier, isNew: accepts(specifier, FROM) })),
    ),
  );
  if (all.every(({ field }) => field === PEER)) return all;
  return all.map((each) => (each.field === PEER && accepts(each.specifier, BEFORE) === true ? { ...each, isNew: false } : each));
}

/** This function tells if the lines of a text, without the comment lines, name the entry and call the check, also with another local name. */
function textCallsCheck(text: string, isEntry: (source: string) => boolean): boolean {
  const lines = text.split("\n").filter((line) => !/^\s*(?:\/\/|\/?\*)/.test(line));
  if (!lines.some((line) => line.split(/["']/).some(isEntry))) return false;
  const code = lines.join("\n");
  const names = [...CHECKS, ...[...code.matchAll(/\bunawaitedProperties(?:Of)?(?: as |: )(\w+)/g)].map((match) => match[1] ?? "")];
  return names.some((name) => new RegExp(`\\b${name}\\(`).test(code));
}

/**
 * This function tells if a script imports the entry of the check and calls one of its functions. An import with another
 * local name counts, and so does a namespace or a dynamic import. A comment and a string do not count. The parser does not
 * read JSX or an `enum`: for such a script, the function reads the lines of the text.
 */
function callsCheck(text: string, file: string, isEntry: (source: string) => boolean): boolean {
  if (!text.includes("unawaitedProperties")) return false;
  let nodes: AnyNode[];
  try {
    nodes = [...nodesOf(programOf(text, file))];
  } catch {
    return textCallsCheck(text, isEntry);
  }
  const dynamic = nodes.some((node) => node.type === "ImportExpression" && isEntry(nameOf(node.source) ?? ""));
  const locals = new Set<string>();
  const namespaces = new Set<string>();
  for (const node of nodes) {
    if (dynamic && node.type === "ObjectPattern") {
      for (const each of node.properties) if (each.type === "Property" && CHECKS.has(nameOf(each.key) ?? "")) locals.add(nameOf(each.value) ?? "");
    }
    if (node.type !== "ImportDeclaration" || !isEntry(nameOf(node.source) ?? "")) continue;
    for (const each of node.specifiers) {
      if (each.type === "ImportNamespaceSpecifier") namespaces.add(each.local.name);
      else if (each.type === "ImportSpecifier" && CHECKS.has(nameOf(each.imported) ?? "")) locals.add(each.local.name);
    }
  }
  return nodes.some((node) => {
    if (node.type !== "CallExpression") return false;
    const { callee } = node;
    if (callee.type === "Identifier") return locals.has(callee.name);
    if (callee.type !== "MemberExpression" || !CHECKS.has(nameOf(callee.property) ?? "")) return false;
    return dynamic || (callee.object.type === "Identifier" && namespaces.has(callee.object.name));
  });
}

/** This function looks for a test that git tracks and that calls the check. It also gives the tests with no read. */
function findCheck(context: RuleContext, files: readonly string[]): { readonly found: boolean; readonly unread: readonly string[] } {
  const own = rootAndCodePackages(context).filter((info) => info.manifest["name"] === TESTKIT);
  const unread: string[] = [];
  for (const path of files) {
    if (!SCRIPT.test(path) || !isTestFile(path)) continue;
    let text: string;
    try {
      text = readFileSync(join(context.root, path), "utf8");
    } catch {
      unread.push(path);
      continue;
    }
    const inHome = own.some((info) => path.startsWith(inFolder(info.folder, "")));
    if (callsCheck(text, path, (source) => source === AWAITS_ENTRY || (inHome && OWN_ENTRY.test(source)))) return { found: true, unread: [] };
  }
  return { found: false, unread };
}

/** This rule needs a test that calls `unawaitedProperties` in a repository with `fast-check` 5, so a property with no `await` fails the build. */
export const propertiesAwaited: Rule = {
  id: "properties-awaited",
  title: "A repository with `fast-check` 5 has a test that calls `unawaitedProperties` of `@mark1russell7/rigor-testkit/awaits`.",
  reason:
    "From version 5, `fc.assert` gives a promise. A test that does not wait for it is shown as passed, also when the property fails. Vitest then gives an unhandled error, but it names no failed test. On 2026-12-29, 16 of the 22 public repositories with fast-check 5 had no such test. On 2027-01-01, none of them fails the rule.",
  fix: "Copy `property-awaits.test.ts` from a repository that has it (`packages/scheduler/src` of scheduler), and set `FLOOR` to the count of calls. If a mutation lane copies that package, leave the test out of the lane.",
  sources: ["scheduler", "coeval", "collections"].map((repo) => ({ repo, rule: "property-awaits", doc: "property-awaits.test.ts: the build fails when a property has no await" })),
  options: {},
  failsFrom: "2027-01-25",
  check(context) {
    const files = context.gitFiles();
    if (files === undefined) return { skipped: "the root is not in a git repository" };
    const first = fastChecksOf(context).find(({ isNew }) => isNew === true);
    if (first === undefined) return [];
    if (!CAN_READ_TYPESCRIPT) return { skipped: "this Node.js cannot remove the types of TypeScript: the rule needs Node.js 22.13 or later" };
    if (findCheck(context, files).found) return [];
    const { info, field } = first;
    return [{ file: info.file, line: keyLine(info.text, field, FAST_CHECK) ?? 1, message: `${packageKey(info)} has ${FAST_CHECK} 5 or later, and no test of the repository calls unawaitedProperties of ${AWAITS_ENTRY}.` }];
  },
  noRead(context) {
    const files = context.gitFiles();
    const all = fastChecksOf(context);
    const unknown = all.find(({ isNew }) => isNew === null);
    const hasNew = all.some(({ isNew }) => isNew === true);
    if (files === undefined || !CAN_READ_TYPESCRIPT || (!hasNew && unknown === undefined)) return undefined;
    const { found, unread } = findCheck(context, files);
    if (found) return undefined;
    if (unread.length > 0) return `the rule cannot read ${String(unread.length)} test file(s) that git tracks, the first is ${unread[0] ?? ""}`;
    if (hasNew || unknown === undefined) return undefined;
    return `the specifier "${unknown.specifier}" of ${FAST_CHECK} in ${unknown.info.file} is not a version range, so the rule does not know its version`;
  },
};
