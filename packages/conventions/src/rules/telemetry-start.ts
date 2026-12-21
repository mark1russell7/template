/**
 * The read of the rule `service-otel`: does the entry of a server package start the telemetry? The read parses each file
 * (a parse, not a text search), so a comment, a string and an import with no call are not a start. It starts at the
 * entry, and it follows the relative imports. A function counts only when the code of the entry can reach its name.
 *
 * A start is one of these calls:
 * - `startNodeTelemetry()` of `@mark1russell7/otel-ts/node`.
 * - `startNodeContext()` of `@mark1russell7/otel-ts/node/context` with a span processor, a meter provider or a logger
 *   provider. With none of them, it exports nothing.
 * - `run()` of `@mark1russell7/service` 0.13 or later in the entry, without `telemetry: false`.
 *
 * A call of `startNodeTelemetry()` or `startNodeContext()` with the option `contextAttributes: false` is a fault, also
 * next to `run()`. That start copies no context key (`request.id`, `enduser.id`, `session.id`) to the spans and the log
 * records. Then a record does not tell its request, user or session.
 *
 * The read does not follow an import of another package. When it is not sure that code runs, it counts the code as reached.
 */
import * as nodeModule from "node:module";
import { posix } from "node:path";
import { parse, type AnyNode, type CallExpression, type Program } from "acorn";
import { errorMessage } from "@mark1russell7/text";
import { reachOf } from "./published-minor.ts";

/** The calls of otel-ts that start the telemetry, by the entry that gives them. */
const STARTS: ReadonlyMap<string, string> = new Map([
  ["@mark1russell7/otel-ts/node", "startNodeTelemetry"],
  ["@mark1russell7/otel-ts/node/context", "startNodeContext"],
]);

/** The options of `startNodeContext()` that let a signal leave the process. */
const EXPORT_OPTIONS: ReadonlySet<string> = new Set(["spanProcessors", "meterProvider", "loggerProvider"]);

/** The first minor of `@mark1russell7/service` whose `run()` starts the telemetry of otel-ts: 0.13. */
const RUN_START_MINOR: readonly [major: number, minor: number] = [0, 13];

/** The files that the read parses. A file of JSX has no parse, and a server has none. */
const PARSED_FILE = /\.([cm]?)[jt]s$/;

/** The name of the import of a whole module (`import * as`). */
const WHOLE = "*";

/** A name of another module: the specifier of the module and the exported name. */
interface Binding {
  readonly from: string;
  readonly name: string;
}

/** A start of otel-ts with the option `contextAttributes: false`: the line of the call and its name. */
interface ContextOff {
  readonly line: number;
  readonly call: string;
}

/** A call of `run()` on a value. */
interface RunCall {
  readonly line: number;
  readonly off: boolean;
}

/** A part of a module that runs as one: the code of the import, or one top-level function. */
interface Unit {
  /** The names that the code uses. */
  readonly names: Set<string>;
  /** The modules that the code loads with `import()`, with a result that the read does not follow by name. */
  readonly loads: Set<string>;
  readonly runs: RunCall[];
  /** The starts of otel-ts that turn off the context keys. */
  readonly contextOff: ContextOff[];
  starts: boolean;
}

/** The parts of one module. */
interface ModuleParts {
  readonly body: Unit;
  readonly functions: Map<string, Unit>;
  readonly bindings: Map<string, Binding>;
  /** The exported names, each with its local name or with its name in another module. */
  readonly exports: Map<string, string | Binding>;
  /** The modules of the static imports, in their order. */
  readonly imports: string[];
  /** The modules of `export * from`. */
  readonly stars: string[];
}

/** This function tells if a value of the tree is a node. */
const isNode = (value: unknown): value is AnyNode => typeof value === "object" && value !== null && typeof (value as { type?: unknown }).type === "string";

/** This function gives the child nodes of a node, without the names that are no references: a property, a key and a label. */
function childrenOf(node: AnyNode): AnyNode[] {
  const skipped =
    node.type === "MemberExpression" && !node.computed ? node.property
    : (node.type === "Property" || node.type === "MethodDefinition" || node.type === "PropertyDefinition") && !node.computed ? node.key
    : node.type === "LabeledStatement" || node.type === "BreakStatement" || node.type === "ContinueStatement" ? node.label
    : undefined;
  return Object.values(node)
    .flat()
    .filter((value): value is AnyNode => isNode(value) && value !== skipped);
}

/** This function gives each node of a tree, the root first. */
function* nodesOf(root: AnyNode): Generator<AnyNode> {
  const open: AnyNode[] = [root];
  for (let node = open.pop(); node !== undefined; node = open.pop()) {
    yield node;
    open.push(...childrenOf(node).reverse());
  }
}

/** This function gives the text of a name or of a string key, or undefined for another node. */
const nameOf = (node: AnyNode | null | undefined): string | undefined =>
  node?.type === "Identifier" ? node.name : node?.type === "Literal" && typeof node.value === "string" ? node.value : undefined;

/** This function gives the specifier of `import("x")`, also after `await`, or undefined for another node. */
function loadedBy(node: AnyNode | null | undefined): string | undefined {
  const load = node?.type === "AwaitExpression" ? node.argument : node;
  return load?.type === "ImportExpression" ? nameOf(load.source) : undefined;
}

/** This function tells if a node is a function: a declaration, an expression or an arrow function. */
const isFunction = (node: AnyNode | null | undefined): boolean => node?.type === "FunctionDeclaration" || node?.type === "FunctionExpression" || node?.type === "ArrowFunctionExpression";

/** This function gives the bindings of `const x = await import("y")`, or undefined when a name of the pattern is not plain. */
function loadBindings(pattern: AnyNode, from: string): (readonly [string, Binding])[] | undefined {
  if (pattern.type === "Identifier") return [[pattern.name, { from, name: WHOLE }]];
  if (pattern.type !== "ObjectPattern") return undefined;
  const out: (readonly [string, Binding])[] = [];
  for (const property of pattern.properties) {
    if (property.type !== "Property" || property.value.type !== "Identifier") return undefined;
    const name = property.computed ? undefined : nameOf(property.key);
    if (name === undefined) return undefined;
    out.push([property.value.name, { from, name }]);
  }
  return out;
}

/** This function gives the options of a call: its first argument. */
const optionsOf = (call: CallExpression): AnyNode | undefined => call.arguments[0];

/** This function tells if a call of `startNodeContext()` gives an export. A value that is not an object literal counts as one. */
function givesExport(call: CallExpression): boolean {
  const options = optionsOf(call);
  if (options?.type !== "ObjectExpression") return options !== undefined;
  return options.properties.some((property) => property.type === "SpreadElement" || property.computed || EXPORT_OPTIONS.has(nameOf(property.key) ?? ""));
}

/** This function tells if the options of a call have the option `name` with the literal value `false`. */
function hasFalse(call: CallExpression, name: string): boolean {
  const options = optionsOf(call);
  if (options?.type !== "ObjectExpression") return false;
  return options.properties.some((property) => property.type === "Property" && nameOf(property.key) === name && property.value.type === "Literal" && property.value.value === false);
}

/** This function tells if a call of `run()` has the option `telemetry: false`. */
const turnsOff = (call: CallExpression): boolean => hasFalse(call, "telemetry");

/** This function gives the exported name that a call uses and its module, or undefined for a local function. */
function calleeOf(call: CallExpression, bindings: ReadonlyMap<string, Binding>): Binding | undefined {
  const { callee } = call;
  if (callee.type === "Identifier") return bindings.get(callee.name);
  if (callee.type !== "MemberExpression") return undefined;
  const name = nameOf(callee.property);
  const from = loadedBy(callee.object) ?? (callee.object.type === "Identifier" && bindings.get(callee.object.name)?.name === WHOLE ? bindings.get(callee.object.name)?.from : undefined);
  return name === undefined || from === undefined ? undefined : { from, name };
}

/** This function reads the code of one part of a module. */
function unitOf(roots: readonly AnyNode[], bindings: ReadonlyMap<string, Binding>): Unit {
  const unit: Unit = { names: new Set(), loads: new Set(), runs: [], contextOff: [], starts: false };
  for (const root of roots) {
    for (const node of nodesOf(root)) {
      if (node.type === "Identifier") unit.names.add(node.name);
      else if (node.type === "ImportExpression") {
        const from = nameOf(node.source);
        if (from !== undefined) unit.loads.add(from);
      } else if (node.type === "CallExpression") {
        const callee = calleeOf(node, bindings);
        const start = callee !== undefined && STARTS.get(callee.from) === callee.name;
        if (start && hasFalse(node, "contextAttributes")) unit.contextOff.push({ line: node.loc?.start.line ?? 1, call: callee.name });
        else if (start && (callee.name !== "startNodeContext" || givesExport(node))) unit.starts = true;
        if (node.callee.type === "MemberExpression" && node.callee.object.type !== "ThisExpression" && nameOf(node.callee.property) === "run") {
          unit.runs.push({ line: node.loc?.start.line ?? 1, off: turnsOff(node) });
        }
      }
    }
  }
  return unit;
}

/** This function parses a source. It removes the types first, and each node keeps its line. It throws on a source with a fault. */
function programOf(text: string, file: string): Program {
  const code = /ts$/.test(file) ? nodeModule.stripTypeScriptTypes(text, { mode: "strip" }) : text;
  return parse(code, { ecmaVersion: "latest", sourceType: "module", locations: true, allowHashBang: true });
}

/** This function gives the parts of a module: its functions, its imports, its exports and the code of its import. */
function partsOf(program: Program): ModuleParts {
  const bindings = new Map<string, Binding>();
  const exports = new Map<string, string | Binding>();
  const imports: string[] = [];
  const stars: string[] = [];
  const body: AnyNode[] = [];
  const functions = new Map<string, AnyNode>();
  // A name of `const x = await import("y")` is a binding of the whole module, also when a function declares it.
  for (const node of nodesOf(program)) {
    if (node.type !== "VariableDeclarator") continue;
    const from = loadedBy(node.init);
    for (const [local, binding] of (from === undefined ? undefined : loadBindings(node.id, from)) ?? []) bindings.set(local, binding);
  }
  const declare = (node: AnyNode): void => {
    if (node.type === "FunctionDeclaration" && node.id) functions.set(node.id.name, node);
    else if (node.type === "VariableDeclaration") {
      for (const item of node.declarations) {
        if (item.id.type === "Identifier" && isFunction(item.init)) functions.set(item.id.name, item);
        else body.push(item);
      }
    } else body.push(node);
  };
  for (const node of program.body) {
    if (node.type === "ImportDeclaration") {
      const from = String(node.source.value);
      imports.push(from);
      for (const item of node.specifiers) {
        const name = item.type === "ImportSpecifier" ? nameOf(item.imported) : item.type === "ImportDefaultSpecifier" ? "default" : WHOLE;
        bindings.set(item.local.name, { from, name: name ?? WHOLE });
      }
    } else if (node.type === "ExportAllDeclaration") {
      const from = String(node.source.value);
      imports.push(from);
      if (node.exported) exports.set(nameOf(node.exported) ?? "", { from, name: WHOLE });
      else stars.push(from);
    } else if (node.type === "ExportNamedDeclaration") {
      const from = node.source ? String(node.source.value) : undefined;
      if (from !== undefined) imports.push(from);
      for (const item of node.specifiers) {
        const local = nameOf(item.local) ?? "";
        exports.set(nameOf(item.exported) ?? "", from === undefined ? local : { from, name: local });
      }
      if (node.declaration) {
        declare(node.declaration);
        const names = node.declaration.type === "VariableDeclaration" ? node.declaration.declarations.map((item) => nameOf(item.id)) : [nameOf(node.declaration.id)];
        for (const name of names) if (name !== undefined) exports.set(name, name);
      }
    } else if (node.type === "ExportDefaultDeclaration") {
      const local = node.declaration.type === "FunctionDeclaration" ? (node.declaration.id?.name ?? "default") : "default";
      exports.set("default", local);
      if (isFunction(node.declaration)) functions.set(local, node.declaration);
      else body.push(node.declaration);
    } else declare(node);
  }
  return {
    body: unitOf(body, bindings),
    functions: new Map([...functions].map(([name, node]) => [name, unitOf([node], bindings)])),
    bindings,
    exports,
    imports,
    stars,
  };
}

/** This function gives the files that a relative specifier can name, in the order of the search. */
function candidatesOf(file: string, specifier: string): string[] {
  const path = posix.join(posix.dirname(file), specifier.replace(/[?#].*$/, ""));
  return [path, path.replace(/\.([cm]?)js$/, ".$1ts"), `${path}.ts`, `${path}.js`, `${path}/index.ts`, `${path}/index.js`].filter((item) => PARSED_FILE.test(item));
}

/** The input of the read of a server package. */
export interface TelemetryStartInput {
  /** The path of the entry, with `/`. */
  readonly entry: string;
  /** This function gives the text of a file, or undefined when the file does not exist. */
  readonly read: (path: string) => string | undefined;
  /** The range of `@mark1russell7/service` in the manifest. A range with no plain version, for example `workspace:*`, counts as new. */
  readonly serviceRange: string;
}

/** The reason that a server package does not start the telemetry: the file (the entry when absent), the line and the cause. */
export interface TelemetryStartFault {
  readonly file?: string | undefined;
  readonly line: number;
  readonly cause: string;
}

/** True when this Node.js can remove the types of a source (Node.js 22.13 and later). Without it, the read cannot parse TypeScript. */
export const CAN_READ_TYPESCRIPT: boolean = typeof nodeModule.stripTypeScriptTypes === "function";

/** This function gives the reason that the entry of a server package does not start the telemetry, or undefined when it does. */
export function telemetryStartFault({ entry, read, serviceRange }: TelemetryStartInput): TelemetryStartFault | undefined {
  const modules = new Map<string, ModuleParts | undefined>();
  const unread: string[] = [];
  const seen = new Set<Unit | string>();
  const runs: RunCall[] = [];
  const contextOff: (ContextOff & { readonly file: string })[] = [];
  let starts = false;

  const visitUnit = (file: string, parts: ModuleParts, unit: Unit): void => {
    if (seen.has(unit)) return;
    seen.add(unit);
    if (unit.starts) starts = true;
    contextOff.push(...unit.contextOff.map((off) => ({ ...off, file })));
    if (file === entry) runs.push(...unit.runs);
    for (const name of unit.names) visitLocal(file, parts, name);
    const named = new Set([...unit.names].map((name) => parts.bindings.get(name)?.from));
    for (const from of unit.loads) {
      if (named.has(from)) visitModule(locate(file, from));
      else visitName(locate(file, from), WHOLE);
    }
  };
  const visitLocal = (file: string, parts: ModuleParts, name: string): void => {
    const unit = parts.functions.get(name);
    const binding = parts.bindings.get(name);
    if (unit !== undefined) visitUnit(file, parts, unit);
    else if (binding !== undefined) visitName(locate(file, binding.from), binding.name);
  };
  /** This reads a module one time, and then the code that its import runs. */
  const visitModule = (file: string | undefined): ModuleParts | undefined => {
    if (file === undefined || modules.has(file)) return file === undefined ? undefined : modules.get(file);
    modules.set(file, undefined);
    let parts: ModuleParts;
    try {
      parts = partsOf(programOf(read(file) ?? "", file));
    } catch (error) {
      unread.push(`${file} (${errorMessage(error).split("\n", 1)[0] ?? ""})`);
      return undefined;
    }
    modules.set(file, parts);
    for (const from of parts.imports) visitModule(locate(file, from));
    visitUnit(file, parts, parts.body);
    return parts;
  };
  /** This reads an exported name of a module: the function of the name, or each function for the whole module. */
  const visitName = (file: string | undefined, name: string): void => {
    const parts = visitModule(file);
    const key = `${file ?? ""}#${name}`;
    if (file === undefined || parts === undefined || seen.has(key)) return;
    seen.add(key);
    const target = parts.exports.get(name);
    if (name === WHOLE) for (const each of parts.exports.keys()) visitName(file, each);
    if (typeof target === "string") visitLocal(file, parts, target);
    else if (target !== undefined) visitName(locate(file, target.from), target.name);
    else for (const from of parts.stars) visitName(locate(file, from), name);
  };
  const locate = (file: string, specifier: string): string | undefined => (/^\.\.?\//.test(specifier) ? candidatesOf(file, specifier).find((path) => read(path) !== undefined) : undefined);

  visitModule(entry);
  const off = contextOff[0];
  if (off !== undefined) {
    return { file: off.file, line: off.line, cause: `${off.call}() in ${off.file} has the option contextAttributes: false, so the spans and the log records get no context keys (request.id, enduser.id, session.id).` };
  }
  if (starts) return undefined;
  const run = runs.find((call) => !call.off) ?? runs[0];
  const reach = reachOf(serviceRange);
  const [major, minor] = RUN_START_MINOR;
  const old = reach !== undefined && (reach[0] < major || (reach[0] === major && reach[1] < minor));
  if (run !== undefined && !run.off && !old) return undefined;
  const files = unread.length === 0 ? "" : ` The check could not parse ${unread.join(", ")}.`;
  const cause =
    run === undefined ? "no code that it reaches calls startNodeTelemetry(), and it has no call of run()"
    : run.off ? "run() has the option telemetry: false, and no code that it reaches calls startNodeTelemetry()"
    : `run() starts the telemetry from @mark1russell7/service ${major}.${minor}.0, and the range is ${serviceRange}`;
  return { line: run?.line ?? 1, cause: `${cause}.${files}` };
}
