/**
 * The files that a script writes, from a parse of the script. The read folds the path of each write call to a text:
 *
 * - It knows strings, templates, `join`, `resolve`, `dirname` and `new URL`.
 * - It knows the folder of the script (`import.meta`), and it counts the root of the repository as the working folder.
 * - It follows the constants of the script, and the constants that the script imports from a file of the repository.
 *
 * The read gives only a path that it knows in full. A path with an unknown part, for example a parameter or an argument
 * of the command line, gives nothing. Thus a script that writes a file for each package needs an entry by hand.
 */
import * as nodeModule from "node:module";
import { posix } from "node:path";
import { parse, type AnyNode, type CallExpression } from "acorn";

/** The folder that stands for the root of the repository in a folded path. */
const ROOT = "/repository";

/** A call that writes its second argument: a copy or a rename to the last path. */
const WRITES_SECOND: ReadonlySet<string> = new Set(["rename", "renameSync", "copyFile", "copyFileSync", "cp", "cpSync"]);

/** A call that writes its first argument. The name of a local helper, for example `writeJson`, counts too. */
const WRITES_FIRST = /^(?:write|atomicWrite|output|createWriteStream)(?:$|[A-Z])/;

/**
 * The write calls of Node.js. A relative path of one of them starts at the working folder. A local helper can put a
 * relative path in a temporary folder, so the read takes only a full path from a helper.
 */
const NODE_WRITES: ReadonlySet<string> = new Set(["writeFile", "writeFileSync", "createWriteStream", ...WRITES_SECOND]);

/** A quick test of the text, so that the read parses only a script that can write a file. */
const CAN_WRITE = /\b(?:write|atomicWrite|output|createWriteStream|rename|copyFile|cp)[A-Za-z]*\s*\(/;

/** A script that Node.js can parse after the strip of its types. A file of JSX has no parse. */
const PARSED_FILE = /\.[cm]?[jt]s$/;

/** The deepest chain of constants that the read follows. It also stops a circle. */
const MAX_DEPTH = 20;

/** A file that a script writes: its path from the root of the repository, and the line of the call. */
export interface SourceWrite {
  readonly path: string;
  readonly line: number;
}

/** A parsed script: its full path, the values of its names, the names that it imports, and its calls. */
interface Script {
  readonly file: string;
  /** The constants by name. A name with two declarations at the same level has no value, because the read knows no scopes. */
  readonly constants: ReadonlyMap<string, AnyNode | undefined>;
  readonly imports: ReadonlyMap<string, { readonly from: string; readonly name: string }>;
  readonly calls: readonly CallExpression[];
}

/** This function gives each node of a tree, in the order of the source. */
function* nodesOf(node: AnyNode): Generator<AnyNode> {
  yield node;
  for (const value of Object.values(node)) {
    for (const item of Array.isArray(value) ? value : [value]) {
      if (typeof item === "object" && item !== null && typeof (item as { type?: unknown }).type === "string") yield* nodesOf(item as AnyNode);
    }
  }
}

/** This function gives the name of a call or of a member: `join` for `join` and for `path.join`. */
function nameOf(node: AnyNode): string {
  if (node.type === "Identifier") return node.name;
  return node.type === "MemberExpression" && !node.computed && node.property.type === "Identifier" ? node.property.name : "";
}

/** This function parses a script, or gives undefined when it cannot. The script has a syntax fault, or Node.js cannot remove its types. */
function parseScript(path: string, text: string): Script | undefined {
  const constants = new Map<string, AnyNode | undefined>();
  const inner = new Map<string, AnyNode | undefined>();
  const imports = new Map<string, { from: string; name: string }>();
  const calls: CallExpression[] = [];
  try {
    const code = /ts$/.test(path) ? nodeModule.stripTypeScriptTypes(text, { mode: "strip" }) : text;
    const program = parse(code, { ecmaVersion: "latest", sourceType: "module", locations: true, allowHashBang: true });
    const ofModule = new Set<AnyNode>();
    for (const node of program.body) {
      const declaration = node.type === "ExportNamedDeclaration" ? node.declaration : node;
      if (declaration?.type === "VariableDeclaration") for (const item of declaration.declarations) ofModule.add(item);
      if (node.type !== "ImportDeclaration") continue;
      for (const item of node.specifiers) if (item.type === "ImportSpecifier") imports.set(item.local.name, { from: String(node.source.value), name: nameOf(item.imported) });
    }
    for (const node of nodesOf(program)) {
      if (node.type === "VariableDeclarator" && node.id.type === "Identifier") {
        const names = ofModule.has(node) ? constants : inner;
        names.set(node.id.name, names.has(node.id.name) ? undefined : (node.init ?? undefined));
      } else if (node.type === "CallExpression") calls.push(node);
    }
  } catch {
    return undefined;
  }
  // A constant of the module comes before a constant of a function with the same name
  for (const [name, value] of inner) if (!constants.has(name) && !imports.has(name)) constants.set(name, value);
  return { file: posix.join(ROOT, path), constants, imports, calls };
}

/** This function gives the files that a relative import can name, in the order of the search. */
function candidatesOf(script: Script, from: string): string[] {
  const path = posix.relative(ROOT, posix.join(posix.dirname(script.file), from));
  return [path, path.replace(/\.([cm]?)js$/, ".$1ts")].filter((item, index, all) => PARSED_FILE.test(item) && all.indexOf(item) === index);
}

/**
 * This function makes the reader of the scripts of one repository. The reader gives each file that a script writes with a
 * path that it knows in full, or undefined when it cannot parse the script. The function `read` gives the text of a file
 * from its path from the root, or undefined when the file does not exist.
 */
export function createWriteReader(read: (path: string) => string | undefined): (path: string) => readonly SourceWrite[] | undefined {
  const scripts = new Map<string, Script | undefined>();
  const scriptOf = (path: string): Script | undefined => {
    if (!scripts.has(path)) {
      const text = read(path);
      scripts.set(path, text === undefined ? undefined : parseScript(path, text));
    }
    return scripts.get(path);
  };

  /** This function gives the text of an expression, or undefined when a part of it is not known. */
  const fold = (node: AnyNode | null | undefined, script: Script, depth: number): string | undefined => {
    if (!node || depth > MAX_DEPTH) return undefined;
    const next = (each: AnyNode | null | undefined): string | undefined => fold(each, script, depth + 1);
    const all = (nodes: readonly AnyNode[]): string[] | undefined => {
      const values = nodes.map(next);
      return values.every((value) => value !== undefined) ? values : undefined;
    };
    switch (node.type) {
      case "Literal":
        return typeof node.value === "string" ? node.value : undefined;
      case "TemplateLiteral": {
        const values = all(node.expressions);
        return values === undefined ? undefined : node.quasis.map((quasi, index) => (quasi.value.cooked ?? "") + (values[index] ?? "")).join("");
      }
      case "BinaryExpression":
        return node.operator === "+" ? all([node.left, node.right])?.join("") : undefined;
      case "LogicalExpression": {
        // The default of an option, for example `process.argv[2] ?? "docs/list.md"`. A library that takes the working
        // folder as a default writes in the project of its user, so that default is not a known path.
        const value = node.operator === "&&" ? undefined : (next(node.left) ?? next(node.right));
        return value === ROOT ? undefined : value;
      }
      case "Identifier": {
        if (node.name === "__dirname") return posix.dirname(script.file);
        if (node.name === "__filename") return script.file;
        const binding = script.imports.get(node.name);
        if (binding === undefined) return next(script.constants.get(node.name));
        if (!/^\.\.?\//.test(binding.from)) return undefined;
        const other = candidatesOf(script, binding.from).map(scriptOf).find((each) => each !== undefined);
        return other && fold(other.constants.get(binding.name), other, depth + 1);
      }
      case "MemberExpression": {
        const name = nameOf(node);
        if (node.object.type === "MetaProperty") return name === "url" ? `file://${script.file}` : name === "dirname" ? posix.dirname(script.file) : name === "filename" ? script.file : undefined;
        const url = name === "pathname" || name === "href" ? next(node.object) : undefined;
        return url?.startsWith("file://") ? (name === "href" ? url : url.slice("file://".length)) : undefined;
      }
      case "NewExpression": {
        const [url = "", base] = (nameOf(node.callee) === "URL" ? all(node.arguments) : undefined) ?? [];
        return URL.canParse(url, base) ? decodeURI(new URL(url, base).href) : undefined;
      }
      case "CallExpression": {
        const name = nameOf(node.callee);
        if (name === "cwd") return ROOT;
        const values = all(node.arguments);
        const [first] = values ?? [];
        if (values === undefined || first === undefined) return undefined;
        if (name === "join") return posix.join(...values);
        if (name === "resolve") return posix.resolve(ROOT, ...values);
        if (name === "dirname") return posix.dirname(first);
        return name === "fileURLToPath" && first.startsWith("file://") ? first.slice("file://".length) : undefined;
      }
      default:
        return undefined;
    }
  };

  /** This function gives the path that a call writes, from the root of the repository, or undefined. */
  const targetOf = (call: CallExpression, script: Script): string | undefined => {
    const name = nameOf(call.callee);
    // The call process.stdout.write() writes a text, not a file
    if (name === "write" && call.callee.type === "MemberExpression") return undefined;
    const target = WRITES_SECOND.has(name) ? call.arguments[1] : WRITES_FIRST.test(name) ? call.arguments[0] : undefined;
    const value = fold(target, script, 0)?.replace(/^file:\/\//, "");
    if (value === undefined || (!value.startsWith("/") && !NODE_WRITES.has(name))) return undefined;
    const path = posix.relative(ROOT, posix.resolve(ROOT, value));
    return path === "" || path.startsWith("../") ? undefined : path;
  };

  return (path) => {
    const text = PARSED_FILE.test(path) ? read(path) : undefined;
    if (text === undefined || !CAN_WRITE.test(text)) return [];
    const script = scriptOf(path);
    if (script === undefined) return undefined;
    const writes = new Map<string, SourceWrite>();
    for (const call of script.calls) {
      const target = targetOf(call, script);
      if (target !== undefined && !writes.has(target)) writes.set(target, { path: target, line: call.loc?.start.line ?? 1 });
    }
    return [...writes.values()];
  };
}
