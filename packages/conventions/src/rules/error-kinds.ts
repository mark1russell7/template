/**
 * The rule `error-kinds`: a package sets only the error kinds that its table has.
 *
 * The entry `@mark1russell7/otel-ts/error-kind` gives the common kinds of an error, each with its action. A package can
 * add its own kind. Its README then has a table with the columns `Kind` and `Action`. The rule examines a package that
 * imports the entry, a package with such a table, and each package of the option `packages`.
 *
 * The rule parses the source files. These texts are kinds:
 * - the second argument of `withErrorKind(error, "busy")`
 * - an object with a `kind` and one of the three actions: `{ kind: "read-only", action: "report" }`
 * - the value of the attribute `error.type`, as a property, an assignment or a call of `setAttribute`
 *
 * A kind that comes from a function (`errorType(error)`, `error.name`) has no text, so the rule does not read it.
 */
import type { AnyNode } from "acorn";
import { codePackages, type Break, type Rule } from "../rule.ts";
import { CAN_READ_TYPESCRIPT, nameOf, nodesOf } from "../syntax-tree.ts";
import { applyKnown, KNOWN_OPTION, packageKey } from "./known-packages.ts";
import { lineAt } from "./no-raw-loop.ts";
import { readmeRows, SourceConstants, sourcesOf, unknownPackages, writtenTexts, type PackageSource, type ReadmeRows } from "./source-constants.ts";

/** The entry of otel-ts that gives the kinds. */
export const ERROR_KIND_ENTRY = "@mark1russell7/otel-ts/error-kind";

/** The common kinds of `ERROR_KINDS` of `@mark1russell7/otel-ts/error-kind`, each with its action. The home of the table is otel-ts. */
export const COMMON_ERROR_KINDS: ReadonlyMap<string, string> = new Map([
  ["aborted", "stop"],
  ["busy", "retry"],
  ["timeout", "retry"],
  ["unavailable", "retry"],
  ["refused", "stop"],
  ["invalid", "stop"],
  ["not-found", "stop"],
  ["conflict", "stop"],
  ["exhausted", "report"],
  ["corrupt", "report"],
  ["bug", "report"],
]);

/** The actions of a kind. */
const ACTIONS: ReadonlySet<string> = new Set(["retry", "stop", "report"]);

/** The attribute that carries the kind on a span, a log record and a metric point. */
const ERROR_TYPE = "error.type";

/** The names of the constant of the attribute in the semantic conventions. */
const ERROR_TYPE_NAME = "ATTR_ERROR_TYPE";

/** The value of the semantic conventions for an error with no known kind. */
const OTHER = "_OTHER";

/** The form of a kind in otel-ts: words in lowercase with hyphens, and 40 characters or fewer. */
const isKind = (text: string): boolean => text.length <= 40 && /^[a-z]/.test(text) && text.split("-").every((word) => /^[a-z0-9]+$/.test(word));

/** A kind that the source sets. */
export interface KindUse {
  readonly file: string;
  readonly line: number;
  readonly kind: string;
  /** The action next to the kind, when the source gives one. */
  readonly action?: string;
}

/** This function gives the nodes that the source gives to the attribute `error.type` in one node. */
function errorTypeValue(node: AnyNode, file: string, constants: SourceConstants): AnyNode | undefined {
  /** This function tells if an expression is the name of the attribute. */
  const isAttribute = (name: AnyNode): boolean =>
    (name.type === "Identifier" && constants.importOf(name.name, file)?.name === ERROR_TYPE_NAME) || constants.textsOf(name, file).texts.includes(ERROR_TYPE);
  if (node.type === "Property" && node.kind === "init") return (node.computed ? isAttribute(node.key) : nameOf(node.key) === ERROR_TYPE) ? node.value : undefined;
  if (node.type === "AssignmentExpression") return node.left.type === "MemberExpression" && node.left.computed && isAttribute(node.left.property) ? node.right : undefined;
  if (node.type !== "CallExpression" || node.callee.type !== "MemberExpression" || nameOf(node.callee.property) !== "setAttribute") return undefined;
  const [name, value] = node.arguments;
  return name !== undefined && isAttribute(name) ? value : undefined;
}

/** This function gives the kinds that the source files of a package set. */
export function kindUses(sources: readonly PackageSource[], constants: SourceConstants = new SourceConstants(sources)): KindUse[] {
  const uses: KindUse[] = [];
  for (const { file, text, program } of sources) {
    if (program === undefined) continue;
    /** This function adds each text of an expression as a kind. */
    const add = (at: AnyNode, value: AnyNode, action?: string): void => {
      for (const kind of constants.textsOf(value, file).texts) uses.push({ file, line: lineAt(text, at.start), kind, ...(action === undefined ? {} : { action }) });
    };
    for (const node of nodesOf(program)) {
      const value = errorTypeValue(node, file, constants);
      if (value !== undefined) add(node, value);
      if (node.type === "ObjectExpression") {
        const field = (name: string): AnyNode | undefined => {
          const property = node.properties.find((item) => constants.keyOf(item, file) === name);
          return property?.type === "Property" ? property.value : undefined;
        };
        const [kind, action] = [field("kind"), field("action")];
        const actions = action === undefined ? [] : constants.textsOf(action, file).texts.filter((each) => ACTIONS.has(each));
        if (kind !== undefined) for (const each of actions) add(node, kind, each);
      }
      if (node.type === "CallExpression" && node.callee.type === "Identifier" && node.arguments[1] !== undefined) {
        const name = constants.importOf(node.callee.name, file)?.name ?? node.callee.name;
        if (name === "withErrorKind") add(node, node.arguments[1]);
      }
    }
  }
  return uses;
}

/** This function tells if a source file imports the entry of the error kinds. */
const importsEntry = ({ program }: PackageSource): boolean =>
  program?.body.some((node) => (node.type === "ImportDeclaration" || node.type === "ExportNamedDeclaration") && node.source?.value === ERROR_KIND_ENTRY) === true;

/** This function compares the kinds that a package sets with the common kinds and with the table of its README. */
export function kindBreaks(table: ReadmeRows, uses: readonly KindUse[], written: ReadonlySet<string>): Break[] {
  const { file, rows } = table;
  const breaks: Break[] = [];
  const own = new Map<string, string>();
  for (const { line, cells } of rows) {
    const [kind, action] = [cells.get("kind") ?? "", cells.get("action") ?? ""];
    const common = COMMON_ERROR_KINDS.get(kind);
    if (!isKind(kind)) breaks.push({ file, line, message: `The kind "${kind}" of ${file} is not lowercase words with hyphens, in 40 characters or fewer.` });
    if (own.has(kind)) breaks.push({ file, line, message: `The table of the error kinds of ${file} has two rows for ${kind}. Keep one row.` });
    if (!ACTIONS.has(action)) breaks.push({ file, line, message: `The kind ${kind} of ${file} has the action "${action}". An action is retry, stop or report.` });
    else if (common !== undefined && common !== action) breaks.push({ file, line, message: `${file} gives the common kind ${kind} the action ${action}, and ${ERROR_KIND_ENTRY} gives it ${common}. Give the other case its own kind.` });
    if (common === undefined && !written.has(kind)) breaks.push({ file, line, message: `${file} has a row for the error kind ${kind}, and no source file of the package has it. Remove the row.` });
    own.set(kind, action);
  }
  for (const use of uses) {
    if (use.kind === OTHER) continue;
    const at = { file: use.file, line: use.line };
    const action = COMMON_ERROR_KINDS.get(use.kind) ?? own.get(use.kind);
    if (action === undefined) {
      breaks.push({ ...at, message: `${use.file} sets the error kind "${use.kind}", which is not a common kind of ${ERROR_KIND_ENTRY} and has no row in the table Kind and Action of ${file}.` });
    } else if (use.action !== undefined && use.action !== action) {
      breaks.push({ ...at, message: `${use.file} gives the error kind ${use.kind} the action ${use.action}, and its table gives it ${action}.` });
    }
  }
  return breaks;
}

export const errorKinds: Rule = {
  id: "error-kinds",
  title: "A package with typed errors sets only the kinds of `@mark1russell7/otel-ts/error-kind` and the kinds of the table Kind and Action of its README.",
  reason:
    "A caller decides with the kind of an error: it tries again, it stops, or a person must act. The error view groups the errors by error.type. A kind that no table has gives a group with no action, and two words for one fault (not_found and not-found) give two groups. The rule examines a package only when it imports the entry, when its README has the table, or when the option packages names it. So a package joins with its typed errors, and no repository breaks before.",
  fix: "Use a common kind of @mark1russell7/otel-ts/error-kind. A fault that no common kind fits gets its own kind: add a row with its kind and its action (retry, stop or report) to the table Kind and Action of the README.",
  sources: [{ repo: "private", rule: "d112", doc: "a decision of 2026-12-07: each new piece of work ships as procedures, with all kinds of observability and with tests" }],
  options: {
    known: KNOWN_OPTION,
    packages: { type: "strings", default: [], description: "The names of the packages that must import the entry of the error kinds. The rule also examines each package that imports it or that has the table." },
  },
  failsFrom: "2027-01-18",
  check(context, options) {
    const files = context.gitFiles();
    if (files === undefined) return { skipped: "the root is not in a git repository" };
    if (!CAN_READ_TYPESCRIPT) return { skipped: "this Node.js cannot remove the types of TypeScript: the rule needs Node.js 22.13 or later" };
    const listed = new Set(options["packages"] as readonly string[]);
    const all = codePackages(context);
    const byPackage = new Map<string, Break[]>();
    for (const info of all) {
      const key = packageKey(info);
      const table = readmeRows(context, info, [["kind"], ["action"]]);
      // A package with no telemetry of its own has no dependency on otel-ts, so the rule does not parse its files.
      if (!table.found && !listed.has(key) && !info.text.includes('"@mark1russell7/otel-ts"')) continue;
      const sources = sourcesOf(context, info, all, files);
      // A file that does not have the text of the entry does not import it, so a package with no typed error costs no parse.
      const imports = sources.some((source) => source.text.includes(ERROR_KIND_ENTRY) && importsEntry(source));
      if (!table.found && !listed.has(key) && !imports) continue;
      const breaks: Break[] = listed.has(key) && !imports ? [{ file: info.file, line: 1, message: `${key} imports nothing of ${ERROR_KIND_ENTRY}, so its errors have no kind.` }] : [];
      byPackage.set(key, [...breaks, ...kindBreaks(table, kindUses(sources), writtenTexts(sources))]);
    }
    return [...unknownPackages("error-kinds", options, all), ...applyKnown("error-kinds", options, context.rootPackage.text, byPackage)];
  },
};
