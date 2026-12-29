/**
 * The semver gate: the version bump of a change fits the change of its public API.
 *
 * The gate has three steps. `classifyReports` compares the report at the base with the report at the
 * head, and gives each removed, changed and added export. `fitChanges` asks the TypeScript checker if
 * each changed export still fits each old use. A line diff is not sufficient: an optional member that a
 * `Pick` keeps changes a line and breaks nothing. `apiLevel` and `checkBump` then give the bump that
 * the change needs by the rules of Semantic Versioning, and compare it with the bump of the version.
 *
 * The functions of this module do no I/O. The type check is a parameter: `tscTypecheck` of
 * `semver-run.ts` starts `tsc` on the files of `fitProgram`.
 */
import { getAncestors } from "@mark1russell7/collections/dag";
import { afterGroup, declarationKinds, splitTopLevel, statementsOf } from "./declarations.ts";
import { byCode } from "./entries.ts";
import { findingRole, NOTE_CODES } from "./findings.ts";
import { apiModel, type ApiDeclaration, type ApiNameKind } from "./model.ts";

/** One export of a report: a name of an entry with its declaration, or a command of the field `bin`. */
export interface ApiExport {
  /** The key of the declaration, `file#name`. An external name has `pkg#name`. A command has its path. */
  readonly key: string;
  /** True when the entry exports the name as a type only. */
  readonly isType: boolean;
  /** The kind of the name. A command has the kind `declaration`. */
  readonly kind: ApiNameKind;
  /** The text of the declaration in the report. A name with no declaration in the report has an empty text. */
  readonly text: string;
}

/** The kind of a change of an export. Only the base has a removed export, and only the head has an added export. */
export type ApiChangeKind = "removed" | "changed" | "added";

/** One change of the public API between two reports. */
export interface ApiChange {
  readonly change: ApiChangeKind;
  /** The subpath of the entry, for example `.` or `./svg`. A command of the field `bin` has the subpath `bin`. */
  readonly subpath: string;
  /** The exported name or the command. A change of a whole entry has an empty name. */
  readonly name: string;
  /** The export in the base report. A change `added` has no `before`. */
  readonly before?: ApiExport;
  /** The export in the head report. A change `removed` has no `after`. */
  readonly after?: ApiExport;
}

/** The API of one report, by a key of the subpath and the name. */
interface ReportApi {
  readonly entries: ReadonlySet<string>;
  readonly exports: ReadonlyMap<string, { readonly subpath: string; readonly name: string; readonly value: ApiExport }>;
  readonly declarations: Readonly<Record<string, ApiDeclaration>>;
}

/** This function gives the key of an export in the maps of this module. */
const idOf = (subpath: string, name: string): string => `${subpath}\u0000${name}`;

/** This function reads the entries, the names, the commands and the declarations of a report. */
function reportApi(report: string): ReportApi {
  const model = apiModel(report, "");
  const entries = new Set<string>();
  const exports = new Map<string, { subpath: string; name: string; value: ApiExport }>();
  for (const entry of model.entries) {
    entries.add(entry.subpath);
    for (const name of entry.names) {
      const text = model.declarations[name.key]?.text ?? "";
      exports.set(idOf(entry.subpath, name.name), { subpath: entry.subpath, name: name.name, value: { key: name.key, isType: name.isType, kind: name.kind, text } });
    }
  }
  let inBin = false;
  for (const line of report.replace(/\r\n/g, "\n").split("\n")) {
    if (line.startsWith("## ")) {
      inBin = line.startsWith("## bin:");
      continue;
    }
    const command = inBin ? /^(\S+): (.+)$/.exec(line) : null;
    if (command?.[1] !== undefined) {
      exports.set(idOf("bin", command[1]), { subpath: "bin", name: command[1], value: { key: command[2] ?? "", isType: false, kind: "declaration", text: "" } });
    }
  }
  return { entries, exports, declarations: model.declarations };
}

/** This function is true when two exports of one name differ. */
function differs(a: ApiExport, b: ApiExport, subpath: string): boolean {
  // The path of a command is not part of the API: a user starts the command by its name
  if (subpath === "bin") return false;
  return a.key !== b.key || a.isType !== b.isType || a.kind !== b.kind || a.text !== b.text;
}

/**
 * This function compares the report `base` with the report `head`. It gives each removed, changed and
 * added export, in the order of the subpath and the name. A removed or added entry gives one change with an
 * empty name, and no change for each of its names. A command of the field `bin` has the subpath `bin`.
 */
export function classifyReports(base: string, head: string): ApiChange[] {
  const before = reportApi(base);
  const after = reportApi(head);
  const changes: ApiChange[] = [];
  for (const subpath of before.entries) if (!after.entries.has(subpath)) changes.push({ change: "removed", subpath, name: "" });
  for (const subpath of after.entries) if (!before.entries.has(subpath)) changes.push({ change: "added", subpath, name: "" });
  // The names of a removed or added entry go with the change of the entry
  const shared = (subpath: string): boolean => subpath === "bin" || (before.entries.has(subpath) && after.entries.has(subpath));
  for (const [id, old] of before.exports) {
    if (!shared(old.subpath)) continue;
    const current = after.exports.get(id);
    if (current === undefined) changes.push({ change: "removed", subpath: old.subpath, name: old.name, before: old.value });
    else if (differs(old.value, current.value, old.subpath)) changes.push({ change: "changed", subpath: old.subpath, name: old.name, before: old.value, after: current.value });
  }
  for (const [id, current] of after.exports) {
    if (shared(current.subpath) && !before.exports.has(id)) changes.push({ change: "added", subpath: current.subpath, name: current.name, after: current.value });
  }
  return changes.sort((a, b) => byCode(a.subpath, b.subpath) || byCode(a.name, b.name));
}

/** The result of the fit of one changed export. */
export type FitVerdict = "fits" | "breaks" | "unchecked";

/** The fit of one change `changed`: each old use of the export still compiles (`fits`), or not (`breaks`), or the gate cannot tell (`unchecked`). */
export interface FitResult {
  readonly change: ApiChange;
  readonly verdict: FitVerdict;
  /** The reason of a verdict `breaks` or `unchecked`, for example the error of the checker. A verdict `fits` has an empty reason. */
  readonly reason: string;
  /**
   * The findings of the checker in the declarations that this export uses, when the findings change no type
   * (`NOTE_CODES`). Each is one sentence. They do not change the verdict. A result with no note has no field.
   */
  readonly notes?: readonly string[];
}

/** One error of the type check: the file of `fitProgram`, the line (1 is the first line), the code `TS2322` as 2322, and the text. */
export interface TypeDiagnostic {
  readonly file: string;
  readonly line: number;
  readonly code: number;
  readonly text: string;
}

/** A type check of a set of files, by name. The result has each error. */
export type Typecheck = (files: Readonly<Record<string, string>>) => readonly TypeDiagnostic[];

/** The names of the files of a fit program. The old declarations hold the checks, and they import the new declarations. */
export const FIT_FILES: { readonly old: "old.ts"; readonly new: "new.ts"; readonly stubs: "stubs.d.ts" } = { old: "old.ts", new: "new.ts", stubs: "stubs.d.ts" };

/**
 * The global names that the declarations use and the reports do not declare: names of other packages,
 * of Node.js or of private declarations. Each stub has the type `any` in the two versions.
 */
export interface FitStubs {
  readonly names: readonly string[];
  /** Each namespace, with the names of its members. */
  readonly namespaces: Readonly<Record<string, readonly string[]>>;
  /** Each module, with the names of its exports. */
  readonly modules: Readonly<Record<string, readonly string[]>>;
}

/** The program of a fit: its files, and the line of each check in `old.ts`. */
export interface FitProgram {
  readonly files: Readonly<Record<string, string>>;
  /** The first line of the checks in `old.ts`. An error on a line before it is an error of the old declarations. */
  readonly firstCheckLine: number;
  /** The change of each line of a check in `old.ts`. */
  readonly checkLines: ReadonlyMap<number, ApiChange>;
  /** The changes that the program does not check, with the verdict and the reason. */
  readonly decided: readonly FitResult[];
}

const IDENTIFIER = /^[\p{ID_Start}$_][\p{ID_Continue}$\u200C\u200D]*$/u;

/** The place of one declaration in the text of a module. The first line of the text is 1. */
interface DeclarationPlace {
  readonly key: string;
  /** The local name of the declaration in the module. */
  readonly local: string;
  /** The text of the declaration in the module. */
  readonly text: string;
  /** The first line of the declaration. */
  readonly line: number;
  /** The line after the last line of the declaration. */
  readonly end: number;
}

/** The text of a set of declarations in one module. It has the local name of each key, and the reason of each key that the text does not have. */
interface ModuleText {
  readonly text: string;
  /** The place of each declaration, in the order of the lines. */
  readonly places: readonly DeclarationPlace[];
  readonly locals: ReadonlyMap<string, string>;
  readonly dropped: ReadonlyMap<string, string>;
}

/** This function gives the name of the declaration of a key: the part after the last `#`. */
const localOf = (key: string): string => key.slice(key.lastIndexOf("#") + 1);

/**
 * This function puts the declarations of a report into the text of one module. A top-level `export` becomes
 * `declare`. A `protected` member becomes public: the checker compares the `protected` members of two
 * classes by their declaration, not by their type.
 */
function moduleText(declarations: Readonly<Record<string, ApiDeclaration>>): ModuleText {
  const locals = new Map<string, string>();
  const dropped = new Map<string, string>();
  const used = new Map<string, string>();
  const parts: string[] = [];
  const places: DeclarationPlace[] = [];
  let line = 1;
  for (const key of Object.keys(declarations).sort(byCode)) {
    const local = localOf(key);
    if (!IDENTIFIER.test(local) || local === "default") {
      dropped.set(key, `The declaration ${key} has no name: an ambient declaration or a default export with no name.`);
      continue;
    }
    const other = used.get(local);
    if (other !== undefined) {
      dropped.set(key, `The declarations ${other} and ${key} have one name, and the check puts them in one module.`);
      continue;
    }
    used.set(local, key);
    locals.set(key, local);
    const text = (declarations[key]?.text ?? "")
      .split("\n")
      .map((line) => {
        if (!line.startsWith("export ")) return line.replace(/^(\s+)protected (?=\S)/, "$1");
        const rest = line.replace(/^export (?:default )?(?:declare )?/, "");
        return rest.startsWith("import ") ? rest : `declare ${rest}`;
      })
      .join("\n");
    parts.push(text);
    const end = line + text.split("\n").length;
    places.push({ key, local, text, line, end });
    line = end;
  }
  return { text: parts.join("\n"), places, locals, dropped };
}

/** This function gives the type parameters of the interface, type or class `name` in `text`: the list as text and the names. */
export function typeParametersOf(text: string, name: string): { readonly list: string; readonly names: readonly string[] } {
  for (const statement of statementsOf(text)) {
    const head = /^(?:export )?(?:default )?(?:declare )?(?:abstract )?(?:interface|type|class) (\S+?)\s*(<|\{|=|extends|implements|$)/u.exec(statement.replace(/\s+/g, " "));
    if (head?.[1] !== name) continue;
    if (head[2] !== "<") return { list: "", names: [] };
    const flat = statement.replace(/\s+/g, " ");
    const start = flat.indexOf("<", (head.index ?? 0) + head[0].length - 1);
    const end = afterGroup(flat, start);
    if (start < 0 || end < 0) return { list: "", names: [] };
    const list = flat.slice(start + 1, end - 1).trim();
    const names = splitTopLevel(list).map((part) => /^(?:const\s+)?(?:in\s+)?(?:out\s+)?([\p{ID_Start}$_][\p{ID_Continue}$]*)/u.exec(part.trim())?.[1] ?? "");
    return { list, names };
  }
  return { list: "", names: [] };
}

/** This function gives the text of the stubs: `any` for each name, each member of a namespace, and each module. */
function stubText(stubs: FitStubs): string {
  const params = "<A0 = any, A1 = any, A2 = any, A3 = any, A4 = any>";
  const lines = ["// The names that the declarations use and the reports do not declare. Each has the type any."];
  for (const [module, members] of Object.entries(stubs.modules)) {
    lines.push(`declare module ${JSON.stringify(module)} {`, ...members.map((member) => `  export type ${member}${params} = any;\n  export const ${member}: any;`), "}");
  }
  for (const name of stubs.names) lines.push(`type ${name}${params} = any;`, `declare var ${name}: any;`);
  for (const [name, members] of Object.entries(stubs.namespaces)) {
    lines.push(`declare namespace ${name} {`, ...members.map((member) => `  type ${member}${params} = any;`), "}");
  }
  return `${lines.join("\n")}\n`;
}

/** The empty set of stubs. */
const NO_STUBS: FitStubs = { names: [], namespaces: {}, modules: {} };

/** One of the two modules of a fit: its file, its declarations, and its place in the file and in the report. */
interface FitSide {
  readonly file: string;
  /** The report of the module, in words. */
  readonly report: string;
  readonly module: ModuleText;
  /** The number of lines of the file before the text of the module. */
  readonly before: number;
  /** The line of each declaration in the report, by its key. */
  readonly reportLines: ReadonlyMap<string, number>;
}

/** The program of a fit with its two modules: `fitChanges` finds the declaration of each error with them. */
interface PlacedProgram extends FitProgram {
  readonly old: FitSide;
  readonly current: FitSide;
}

/** This function gives the line of the first text line of each declaration of a report, by its key. */
function reportLinesOf(report: string): Map<string, number> {
  const lines = new Map<string, number>();
  let inDeclarations = false;
  for (const [index, line] of report.split("\n").entries()) {
    if (line.trimEnd() === "## Declarations") inDeclarations = true;
    else if (inDeclarations && line.startsWith("### ")) lines.set(line.slice(4).trimEnd(), index + 2);
  }
  return lines;
}

/** This function gives the verdict of a change that needs no type check, or undefined. */
function decide(change: ApiChange, before: ApiExport, after: ApiExport): FitResult | undefined {
  const what = change.subpath === "." ? change.name : `${change.name} of ${change.subpath}`;
  if (!before.isType && after.isType) return { change, verdict: "breaks", reason: `The export ${what} is now a type only: a use as a value does not compile.` };
  if (before.kind !== "declaration" || after.kind !== "declaration") {
    if (before.key === after.key && before.text === after.text) return { change, verdict: "fits", reason: "" };
    return { change, verdict: "unchecked", reason: `The gate checks only declarations of the report. The export ${what} is a ${before.kind} before and a ${after.kind} after the change.` };
  }
  return undefined;
}

/**
 * This function gives the program that checks each change `changed`. The file `old.ts` has the declarations of
 * the base, and `new.ts` has the declarations of the head. For each change, `old.ts` has a function that
 * assigns the new export to the old type: each use of the old value still compiles. An interface or a type
 * alias is also an input, so a second function assigns the old type to the new type. A class has a value and
 * an instance type: the gate checks the two in the direction from new to old.
 */
export function fitProgram(base: string, head: string, changes: readonly ApiChange[], stubs: FitStubs = NO_STUBS): FitProgram {
  const { files, firstCheckLine, checkLines, decided } = placedProgram(base, head, changes, stubs);
  return { files, firstCheckLine, checkLines, decided };
}

/** This function gives the program of `fitProgram` with its two modules. */
function placedProgram(base: string, head: string, changes: readonly ApiChange[], stubs: FitStubs): PlacedProgram {
  const old = moduleText(reportApi(base).declarations);
  const current = moduleText(reportApi(head).declarations);
  const decided: FitResult[] = [];
  const checks: { change: ApiChange; lines: string[] }[] = [];
  for (const change of changes) {
    if (change.change !== "changed" || change.before === undefined || change.after === undefined) continue;
    const { before, after } = change;
    const known = decide(change, before, after);
    if (known !== undefined) {
      decided.push(known);
      continue;
    }
    const lb = old.locals.get(before.key);
    const la = current.locals.get(after.key);
    if (lb === undefined || la === undefined) {
      const reason = old.dropped.get(before.key) ?? current.dropped.get(after.key) ?? `The report has no declaration of ${before.key}.`;
      decided.push({ change, verdict: before.text === after.text ? "fits" : "unchecked", reason: before.text === after.text ? "" : reason });
      continue;
    }
    const kinds = declarationKinds(before.text);
    const value = kinds.some((kind) => kind === "function" || kind === "variable" || kind === "class");
    const type = kinds.some((kind) => kind === "interface" || kind === "type" || kind === "class");
    const other = kinds.find((kind) => kind === "enum" || kind === "alias" || kind === "other" || (kind === "namespace" && !value));
    if (other !== undefined || (!value && !type)) {
      const same = before.text === after.text;
      decided.push({ change, verdict: same ? "fits" : "unchecked", reason: same ? "" : `The gate does not check a declaration of the kind ${other ?? "unknown"}: ${before.key}.` });
      continue;
    }
    const id = checks.length;
    const lines: string[] = [];
    if (value) lines.push(`function __fit${id}v(__n: typeof __New.${la}): typeof ${lb} { return __n; }`);
    if (type) {
      const { list, names } = typeParametersOf(before.text, lb);
      const generic = list === "" ? "" : `<${list}>`;
      const args = names.length === 0 ? "" : `<${names.join(", ")}>`;
      lines.push(`function __fit${id}o${generic}(__n: __New.${la}${args}): ${lb}${args} { return __n; }`);
      if (!kinds.includes("class")) lines.push(`function __fit${id}i${generic}(__o: ${lb}${args}): __New.${la}${args} { return __o; }`);
    }
    checks.push({ change, lines });
  }
  const header = [`import type * as __New from "./${FIT_FILES.new}";`, old.text];
  const firstCheckLine = header.join("\n").split("\n").length + 1;
  const checkLines = new Map<number, ApiChange>();
  const body: string[] = [];
  for (const check of checks) {
    for (const line of check.lines) {
      checkLines.set(firstCheckLine + body.length, check.change);
      body.push(line);
    }
  }
  const locals = [...current.locals.values()];
  const files: Record<string, string> = {
    [FIT_FILES.old]: `${[...header, ...body].join("\n")}\n`,
    [FIT_FILES.new]: `${current.text}\nexport { ${locals.join(", ")} };\n`,
    [FIT_FILES.stubs]: stubText(stubs),
    "package.json": '{ "type": "module" }\n',
  };
  return {
    files,
    firstCheckLine,
    checkLines,
    decided,
    old: { file: FIT_FILES.old, report: "the report at the base", module: old, before: 1, reportLines: reportLinesOf(base) },
    current: { file: FIT_FILES.new, report: "the report at the head", module: current, before: 0, reportLines: reportLinesOf(head) },
  };
}

/** One error of the checker in the declarations: the side and the declaration that hold it. An error outside each declaration has no place. */
interface PlacedFinding {
  readonly item: TypeDiagnostic;
  readonly side?: FitSide;
  readonly place?: DeclarationPlace;
}

/** This function finds the declaration of the error `item` by its file and its line. */
function placeOf(program: PlacedProgram, item: TypeDiagnostic): PlacedFinding {
  const side = [program.old, program.current].find(({ file }) => file === item.file);
  const place = side?.module.places.find(({ line, end }) => line <= item.line - side.before && item.line - side.before < end);
  return side === undefined || place === undefined ? { item } : { item, side, place };
}

/** Each name in a text. It also finds words in strings and names of members, so it finds each name that the declaration uses. */
const NAMES = /[\p{ID_Start}$_][\p{ID_Continue}$\u200C\u200D]*/gu;

/**
 * This function gives a search of the declarations that one declaration of a module uses, directly or through
 * a different declaration. The declaration itself is in the answer. The search reads names in the text, so the
 * answer can have more declarations than the checker reads. It does not have fewer.
 */
function usesOf(module: ModuleText): (local: string) => ReadonlySet<string> {
  const nodes = new Map(module.places.map(({ local, text }) => [local, { id: local, dependencies: [...new Set(text.match(NAMES))] }]));
  return (local) => getAncestors(nodes, local).add(local);
}

/** This function gives the text of an error with its place: the file of the check, and the line and the key of the report. */
function findingText({ item, side, place }: PlacedFinding): string {
  const where = `${item.file}(${item.line}): TS${item.code}: ${item.text}`;
  if (side === undefined || place === undefined) return where;
  const first = side.reportLines.get(place.key);
  const line = first === undefined ? "" : `line ${first + item.line - side.before - place.line} of `;
  return `${where} The place is ${line}${side.report}, in ${place.key}.`;
}

/** This function gives the stubs that the errors `diagnostics` ask for, added to `stubs`. */
function moreStubs(stubs: FitStubs, diagnostics: readonly TypeDiagnostic[]): FitStubs {
  const names = new Set(stubs.names);
  const modules = new Map(Object.entries(stubs.modules).map(([name, members]) => [name, new Set(members)]));
  const namespaces = new Map(Object.entries(stubs.namespaces).map(([name, members]) => [name, new Set(members)]));
  for (const { text } of diagnostics) {
    const name = /^Cannot find name '([^']+)'/.exec(text)?.[1];
    if (name !== undefined && IDENTIFIER.test(name)) names.add(name);
    const space = /^Cannot find namespace '([^']+)'/.exec(text)?.[1];
    if (space !== undefined && IDENTIFIER.test(space) && !namespaces.has(space)) namespaces.set(space, new Set());
    const module = /^Cannot find module '([^']+)'/.exec(text)?.[1];
    if (module !== undefined && !modules.has(module)) modules.set(module, new Set());
    const member = /^(?:Namespace|Module) '([^']+)' has no exported member(?: named)? '([^']+)'/.exec(text);
    if (member?.[1] !== undefined && member[2] !== undefined && IDENTIFIER.test(member[2])) {
      // The checker quotes the name of a module: '"other"'
      const quoted = /^"(.*)"$/.exec(member[1])?.[1];
      (quoted === undefined ? namespaces.get(member[1]) : modules.get(quoted))?.add(member[2]);
    }
  }
  const sorted = (map: Map<string, Set<string>>): Record<string, string[]> =>
    Object.fromEntries([...map].sort(([a], [b]) => byCode(a, b)).map(([name, members]) => [name, [...members].sort(byCode)]));
  return { names: [...names].sort(byCode), modules: sorted(modules), namespaces: sorted(namespaces) };
}

/** This function gives the number of stubs: the loop of `fitChanges` stops when it does not grow. */
const stubCount = (stubs: FitStubs): number =>
  stubs.names.length + [...Object.values(stubs.modules), ...Object.values(stubs.namespaces)].reduce((sum, members) => sum + 1 + members.length, 0);

/** The most type checks of one fit: each check after the first one can add stubs. */
const MAX_ROUNDS = 6;

/**
 * This function gives the fit of each change `changed` between the reports `base` and `head`. It starts
 * `typecheck` on the program of `fitProgram`. A name that the declarations use and the reports do not
 * declare gets a stub of the type `any`, and the check starts again.
 *
 * An error in the declarations has one of three roles (`findingRole`). A note changes no type, so it goes to
 * the field `notes` and the comparison continues. An error that can make a type unknown gives `unchecked` to
 * each change that uses its declaration, directly or through a different declaration. A syntax error or a
 * limit of the checker gives `unchecked` to each change of the check.
 */
export function fitChanges(base: string, head: string, typecheck: Typecheck, changes: readonly ApiChange[] = classifyReports(base, head)): FitResult[] {
  let stubs = NO_STUBS;
  let program = placedProgram(base, head, changes, stubs);
  if (program.checkLines.size === 0) return [...program.decided];
  let diagnostics: readonly TypeDiagnostic[] = [];
  const inDeclarations = (item: TypeDiagnostic): boolean => item.file !== FIT_FILES.old || item.line < program.firstCheckLine;
  for (let round = 0; round < MAX_ROUNDS; round++) {
    diagnostics = typecheck(program.files);
    const next = moreStubs(stubs, diagnostics.filter(inDeclarations));
    if (stubCount(next) === stubCount(stubs)) break;
    stubs = next;
    program = placedProgram(base, head, changes, stubs);
  }
  const checked = [...new Set(program.checkLines.values())];
  const findings = diagnostics.filter(inDeclarations).map((item) => placeOf(program, item));
  const errors = new Map<ApiChange, string>();
  for (const item of diagnostics) {
    const change = inDeclarations(item) ? undefined : program.checkLines.get(item.line);
    if (change !== undefined && !errors.has(change)) errors.set(change, `TS${item.code}: ${item.text}`);
  }
  const usesOld = usesOf(program.old.module);
  const usesCurrent = usesOf(program.current.module);
  const results = checked.map((change): FitResult => {
    const old = findings.length === 0 ? undefined : usesOld(localOf(change.before?.key ?? ""));
    const current = findings.length === 0 ? undefined : usesCurrent(localOf(change.after?.key ?? ""));
    /** This function is true when the change uses the declaration of a finding. A finding with no place is a finding of each change. */
    const uses = ({ side, place }: PlacedFinding): boolean => place === undefined || (side === program.old ? old : current)?.has(place.local) === true;
    const notes = findings.filter((finding) => findingRole(finding.item.code) === "note" && uses(finding)).map((finding) => `${findingText(finding)} ${NOTE_CODES[finding.item.code] ?? ""}`);
    const noted = notes.length === 0 ? {} : { notes };
    const fault = findings.find((finding) => {
      const role = findingRole(finding.item.code);
      return role === "whole" || (role === "unknown" && uses(finding));
    });
    if (fault !== undefined) return { change, verdict: "unchecked", reason: `The declarations do not compile in the check: ${findingText(fault)}`, ...noted };
    const error = errors.get(change);
    return error === undefined ? { change, verdict: "fits", reason: "", ...noted } : { change, verdict: "breaks", reason: error, ...noted };
  });
  return [...program.decided, ...results];
}

/** The level of a change of an API: a break, a feature (only added exports or changes that fit), or no change. */
export type ApiLevel = "break" | "feature" | "none";

/**
 * This function gives the level of the changes of an API. A removed export and a change that does not fit
 * (`breaks` or `unchecked`) are a break: an unclear change counts as a break. An added export and a change
 * that fits are a feature.
 */
export function apiLevel(changes: readonly ApiChange[], fits: readonly FitResult[]): ApiLevel {
  if (changes.some((change) => change.change === "removed")) return "break";
  if (fits.some((fit) => fit.verdict !== "fits")) return "break";
  const fitted = new Set(fits.map((fit) => fit.change));
  if (changes.some((change) => change.change === "changed" && !fitted.has(change))) return "break";
  return changes.length > 0 ? "feature" : "none";
}

/** A bump of a version, from the smallest to the largest: none, patch, minor, major. */
export type Bump = "none" | "patch" | "minor" | "major";

const RANK: Readonly<Record<Bump, number>> = { none: 0, patch: 1, minor: 2, major: 3 };

/** This function gives the larger of two bumps. */
export const largerBump = (a: Bump, b: Bump): Bump => (RANK[a] >= RANK[b] ? a : b);

/** A version of SemVer 2.0.0. */
export interface Version {
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
  /** The pre-release part after `-`, or an empty text. */
  readonly prerelease: string;
}

const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

/** This function reads a version of SemVer 2.0.0, or gives undefined. */
export function parseVersion(text: string): Version | undefined {
  const match = SEMVER.exec(text.trim());
  if (match === null) return undefined;
  return { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]), prerelease: match[4] ?? "" };
}

/** This function reads a version, or throws an error that names the version. */
function versionOf(text: string): Version {
  const version = parseVersion(text);
  if (version === undefined) throw new Error(`The version ${JSON.stringify(text)} is not a version of Semantic Versioning.`);
  return version;
}

/**
 * This function gives the bump that a change of the level `level` needs from the version `version`. Before
 * 1.0.0, a break needs MINOR and a feature needs PATCH. From 1.0.0, a break needs MAJOR and a feature needs MINOR.
 *
 * @throws Error when `version` is not a version of Semantic Versioning
 */
export function neededBump(level: ApiLevel, version: string): Bump {
  if (level === "none") return "none";
  const stable = versionOf(version).major > 0;
  if (level === "break") return stable ? "major" : "minor";
  return stable ? "minor" : "patch";
}

/**
 * This function gives the bump from the version `base` to the version `head`: the first part of the
 * version core that changes. A pre-release part is not a bump: `1.2.0-rc.1` after `1.1.0` is a MINOR bump.
 *
 * @throws Error when a version is not a version of Semantic Versioning, or when `head` is below `base`
 */
export function bumpOf(base: string, head: string): Bump {
  const a = versionOf(base);
  const b = versionOf(head);
  const order = b.major - a.major || b.minor - a.minor || b.patch - a.patch;
  if (order < 0) throw new Error(`The version ${head} is below the version ${base}.`);
  if (b.major !== a.major) return "major";
  if (b.minor !== a.minor) return "minor";
  if (b.patch !== a.patch) return "patch";
  return "none";
}

/** The check of a bump against a level of change. */
export interface BumpCheck {
  /** True when the bump is equal to or larger than the bump that the level needs. */
  readonly ok: boolean;
  readonly level: ApiLevel;
  readonly needed: Bump;
  readonly actual: Bump;
  /** A sentence for a person. */
  readonly message: string;
}

/**
 * This function checks the bump `actual` from the version `base` against the level `level`. A larger bump
 * than the needed bump passes.
 *
 * @throws Error when `base` is not a version of Semantic Versioning
 */
export function checkBump(level: ApiLevel, base: string, actual: Bump): BumpCheck {
  const needed = neededBump(level, base);
  const ok = RANK[actual] >= RANK[needed];
  const what = level === "break" ? "a break of the API" : level === "feature" ? "a new feature of the API" : "no change of the API";
  const message = ok
    ? `${what}: the bump ${actual} from ${base} is sufficient.`
    : `${what} needs a ${needed.toUpperCase()} bump from ${base}, and the change gives ${actual === "none" ? "no bump" : `a ${actual.toUpperCase()} bump`}.`;
  return { ok, level, needed, actual, message };
}

/**
 * This function gives the largest bump of each package in the changesets `files` (the text of each file
 * `.changeset/*.md`). The frontmatter of a changeset has a line `"name": minor` for each package.
 */
export function changesetBumps(files: readonly string[]): Map<string, Bump> {
  const bumps = new Map<string, Bump>();
  for (const file of files) {
    const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(file.trimStart())?.[1];
    if (front === undefined) continue;
    for (const line of front.split(/\r?\n/)) {
      const match = /^\s*(["']?)([^"':\s][^"':]*)\1\s*:\s*(major|minor|patch|none)\s*$/.exec(line);
      if (match?.[2] === undefined) continue;
      const bump = match[3] as Bump;
      bumps.set(match[2], largerBump(bumps.get(match[2]) ?? "none", bump));
    }
  }
  return bumps;
}
