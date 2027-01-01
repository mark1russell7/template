/**
 * The read of the rule `test-ports` for the pick of a free port. A function starts a server on port 0, reads the port,
 * closes the server and gives the port to its caller. No process holds the port then, so another process can take it
 * before the later server listens. The later server does not start, and the test fails with ECONNREFUSED or EADDRINUSE.
 *
 * The read uses the syntax tree and no name of a helper. It follows these facts in one file:
 *
 * - The port of a server: `server.address().port`, also through a constant, a destructuring, a promise or a local function.
 * - The close of the same server: `server.close()`, also in a promise, through `promisify` or through a local function.
 * - The way out: a `return`, the `resolve` of a promise, a callback after the close, or a variable of an outer function.
 *
 * A pick needs the close and the way out in the same run of code. Thus a function that gives the port together with a
 * `close` for later is not a pick. A function that closes the server after its callback is not a pick.
 *
 * An import of a package that picks a free port is a pick too.
 */
import type { AnyNode, CallExpression } from "acorn";
import { childrenOf, isFunction, nameOf, nodesOf, programOf, type FunctionNode } from "../syntax-tree.ts";

/** The packages that give a port that nothing holds. */
const PICK_PACKAGES: ReadonlySet<string> = new Set(["detect-port", "find-free-port", "get-port", "get-port-please", "portfinder"]);

/** A quick test of the text, so that the read parses only a file that can have a pick. */
const canPick = (text: string): boolean => (/\bport\b/.test(text) && text.includes("close")) || [...PICK_PACKAGES].some((name) => text.includes(name));

/** The methods of an array that call their callback at once with each item. */
const ITEM_METHODS: ReadonlySet<string> = new Set(["flatMap", "forEach", "map"]);

/** The methods of a promise whose callback starts before the next promise settles. */
const THEN_METHODS: ReadonlySet<string> = new Set(["finally", "then"]);

/** A pick of a free port: the line of the close or of the import, from 1, and the shape for the message. */
export interface PortPick {
  readonly line: number;
  readonly shape: string;
}

/** The value of a name: the expression, and the key when a pattern takes one property of it. */
interface NameValue {
  readonly from: AnyNode;
  readonly key?: string | undefined;
}

/** A name of the file: the function that declares it, its values, and its place when it is a parameter. */
interface Binding {
  readonly owner: FunctionNode | undefined;
  readonly values: NameValue[];
  readonly parameter?: number;
  /** The array whose items the name takes: the parameter of a callback of `map`, or the variable of `for of`. */
  readonly itemOf?: AnyNode | undefined;
}

/** A close of a server that runs with a function. */
interface Close {
  readonly at: AnyNode;
  readonly server: object;
  /** The functions that run after the close. */
  readonly after: readonly FunctionNode[];
  /** True for a wait for the event `close`: the call closes nothing, so only its function starts after the close. */
  readonly waits: boolean;
}

/** A way out of a port. A `settle` keeps the port for a later reader, also when the close comes after it. */
interface Exit {
  readonly at: AnyNode;
  readonly server: object;
  readonly kind: "callback" | "return" | "settle";
}

/** This function gives the name of the called method: `close` for `server.close()`. A plain call gives undefined. */
const methodOf = (node: AnyNode): string | undefined => (node.type === "CallExpression" && node.callee.type === "MemberExpression" ? nameOf(node.callee.property) : undefined);

/** This function gives the expression in `await`, in an optional chain or in an assignment. */
function plain(node: AnyNode): AnyNode {
  if (node.type === "AwaitExpression") return plain(node.argument);
  if (node.type === "ChainExpression") return plain(node.expression);
  return node.type === "AssignmentExpression" ? plain(node.right) : node;
}

/** This function gives the same answer for the same key, and it reads each key one time. A key that asks for itself gets `circle`. */
function once<Key, Result>(circle: Result, read: (key: Key) => Result): (key: Key) => Result {
  const known = new Map<Key, Result>();
  return (key) => {
    if (!known.has(key)) {
      known.set(key, circle);
      known.set(key, read(key));
    }
    return known.get(key) ?? circle;
  };
}

/** This class holds the names of one file and answers the questions about its ports. */
class PortReader {
  readonly #root: AnyNode;
  readonly #parents = new Map<AnyNode, AnyNode>();
  readonly #scopes = new Map<AnyNode, Map<string, Binding>>();

  constructor(root: AnyNode) {
    this.#root = root;
    const nodes = [...nodesOf(root)];
    for (const node of nodes) for (const child of childrenOf(node)) this.#parents.set(child, node);
    for (const node of nodes) this.#declare(node);
    for (const node of nodes) {
      if (node.type === "AssignmentExpression" && node.left.type === "Identifier") this.#binding(node.left)?.values.push({ from: node.right });
    }
  }

  /** This gives the line of each pick of a free port. */
  picks(): number[] {
    const lines = new Set<number>();
    for (const node of nodesOf(this.#root)) {
      if (!isFunction(node)) continue;
      const closes = this.#closes(node);
      if (closes.length === 0) continue;
      const exits = this.#exits(node);
      for (const close of closes) {
        const { at, server } = close;
        if (this.#isGiven(server)) continue;
        const inOrder = !close.waits && exits.some((exit) => exit.server === server && this.#meets(at, exit));
        const inCallback = close.after.some((after) => this.#exits(after).some((exit) => exit.server === server && exit.kind !== "return"));
        if (inOrder || inCallback) lines.add(at.loc?.start.line ?? 1);
      }
    }
    return [...lines];
  }

  /** This gives the function around a node, or undefined at the top of the file. */
  #functionOf(node: AnyNode): FunctionNode | undefined {
    for (let at = this.#parents.get(node); at !== undefined; at = this.#parents.get(at)) if (isFunction(at)) return at;
    return undefined;
  }

  #scope(node: AnyNode): Map<string, Binding> {
    let scope = this.#scopes.get(node);
    if (scope === undefined) this.#scopes.set(node, (scope = new Map()));
    return scope;
  }

  /** This records the names that a node declares, each in its function, its loop or its block. */
  #declare(node: AnyNode): void {
    const parent = this.#parents.get(node);
    if (isFunction(node)) {
      if (node.type === "FunctionDeclaration" && node.id && parent) this.#scope(parent).set(node.id.name, { owner: this.#functionOf(node), values: [{ from: node }] });
      node.params.forEach((pattern, parameter) => {
        const itemOf = parameter === 0 && parent?.type === "CallExpression" && parent.callee.type === "MemberExpression" && ITEM_METHODS.has(methodOf(parent) ?? "") ? parent.callee.object : undefined;
        this.#name(pattern, this.#scope(node), { owner: node, values: [], parameter, itemOf });
      });
    } else if (node.type === "VariableDeclaration" && parent) {
      const loop = parent.type === "ForOfStatement" && parent.left === node ? parent.right : undefined;
      const scope = this.#scope(parent.type === "ExportNamedDeclaration" ? this.#root : parent);
      for (const item of node.declarations) this.#name(item.id, scope, { owner: this.#functionOf(node), values: item.init ? [{ from: item.init }] : [], itemOf: loop });
    }
  }

  /** This records each name of a pattern. A name in an object pattern takes one key of the value. */
  #name(pattern: AnyNode, scope: Map<string, Binding>, binding: Binding): void {
    if (pattern.type === "Identifier") scope.set(pattern.name, binding);
    else if (pattern.type === "AssignmentPattern") this.#name(pattern.left, scope, binding);
    else if (pattern.type === "ObjectPattern") {
      for (const property of pattern.properties) {
        if (property.type === "Property") this.#name(property.value, scope, { owner: binding.owner, values: binding.values.map(({ from }) => ({ from, key: nameOf(property.key) })) });
      }
    } else if (pattern.type === "ArrayPattern") for (const item of pattern.elements) if (item) this.#name(item, scope, { owner: binding.owner, values: binding.values });
  }

  /** This gives the declaration of a name at its place, or undefined for a global name or an import. */
  #binding(name: AnyNode): Binding | undefined {
    if (name.type !== "Identifier") return undefined;
    for (let at: AnyNode | undefined = name; at !== undefined; at = this.#parents.get(at)) {
      const found = this.#scopes.get(at)?.get(name.name);
      if (found !== undefined) return found;
    }
    return undefined;
  }

  /** This gives the identity of a server: its declaration, the array that has it, or the function of `this`. */
  #server(node: AnyNode): object | undefined {
    if (node.type === "ThisExpression") {
      let at = this.#functionOf(node);
      while (at?.type === "ArrowFunctionExpression") at = this.#functionOf(at);
      return at;
    }
    const binding = this.#binding(node);
    return binding?.itemOf === undefined ? binding : (this.#server(binding.itemOf) ?? binding);
  }

  /** This tells if a server is a parameter of a function: its caller made it, so the read of the caller examines it. */
  #isGiven(server: object): boolean {
    return "parameter" in server && !("itemOf" in server && server.itemOf !== undefined);
  }

  /** This gives the function that a call starts, when the file declares it. */
  #called(call: CallExpression): FunctionNode | undefined {
    const value = this.#binding(call.callee)?.values[0]?.from;
    return isFunction(value) ? value : undefined;
  }

  /** This gives the expressions that a function gives back. */
  readonly #returned = once<FunctionNode, readonly AnyNode[]>([], (node) => {
    if (node.body.type !== "BlockStatement") return [node.body];
    return [...nodesOf(node.body)].flatMap((each) => (each.type === "ReturnStatement" && each.argument && this.#functionOf(each) === node ? [each.argument] : []));
  });

  /** This gives the server whose address an expression holds. */
  readonly #address: (expression: AnyNode) => object | undefined = once<AnyNode, object | undefined>(undefined, (expression) => {
    const node = plain(expression);
    if (node.type === "CallExpression" && node.callee.type === "MemberExpression" && methodOf(node) === "address") return this.#server(node.callee.object);
    if (node.type === "Identifier") return first(this.#binding(node)?.values ?? [], ({ from, key }) => (key === undefined ? this.#address(from) : undefined));
    return first(branchesOf(node), (each) => this.#address(each));
  });

  /** This gives the server whose port an expression holds: the port itself, its text or a list of ports. */
  readonly #port: (expression: AnyNode) => object | undefined = once<AnyNode, object | undefined>(undefined, (expression) => {
    const node = plain(expression);
    const next = (each: AnyNode): object | undefined => this.#port(each);
    if (node.type === "MemberExpression") {
      if (node.computed && node.property.type === "Literal" && typeof node.property.value === "number") return next(node.object);
      return nameOf(node.property) === "port" ? (this.#address(node.object) ?? this.#server(node.object)) : undefined;
    }
    if (node.type === "Identifier") return first(this.#binding(node)?.values ?? [], ({ from, key }) => (key === undefined ? next(from) : key === "port" ? (this.#address(from) ?? this.#server(plain(from))) : undefined));
    if (node.type === "TemplateLiteral") return node.expressions.length === 1 && node.quasis.every((quasi) => quasi.value.raw === "") ? first(node.expressions, next) : undefined;
    if (node.type === "ArrayExpression") return first(node.elements, (each) => (each ? next(each) : undefined));
    if (node.type === "NewExpression") {
      const [executor] = node.arguments;
      return isFunction(executor) && this.#isExecutor(executor) ? first(nodesOf(executor), (each) => (each.type === "CallExpression" && this.#settles(each, executor) ? first(each.arguments, next) : undefined)) : undefined;
    }
    if (node.type === "CallExpression") return this.#portOfCall(node);
    return first(branchesOf(node), next);
  });

  #portOfCall(node: CallExpression): object | undefined {
    const next = (each: AnyNode): object | undefined => this.#port(each);
    const [argument] = node.arguments;
    const callee = nameOf(node.callee);
    if ((callee === "String" || callee === "Number") && argument) return next(argument);
    if (node.callee.type === "MemberExpression") {
      const method = methodOf(node) ?? "";
      if (method === "toString") return next(node.callee.object);
      if (method === "all" && nameOf(node.callee.object) === "Promise" && argument) return next(argument);
      return isFunction(argument) && (ITEM_METHODS.has(method) || THEN_METHODS.has(method)) ? first(this.#returned(argument), next) : undefined;
    }
    const called = this.#called(node);
    if (called === undefined) return undefined;
    const server = first(this.#returned(called), next);
    return this.#given(server, called, node) ?? server;
  }

  /** This gives the server of the caller when `server` is a parameter of the function that the call starts. */
  #given(server: object | undefined, called: FunctionNode, call: CallExpression): object | undefined {
    const index = called.params.findIndex((each) => server !== undefined && this.#scopes.get(called)?.get(nameOf(each) ?? "") === server);
    const argument = call.arguments[index];
    return argument && this.#server(argument);
  }

  /** This tells if a function is the executor of `new Promise()`. */
  #isExecutor(node: AnyNode): boolean {
    const parent = this.#parents.get(node);
    return parent?.type === "NewExpression" && nameOf(parent.callee) === "Promise";
  }

  /** This tells if a call settles a promise with a value: the first parameter of an executor, or `Promise.withResolvers()`. */
  #settles(call: CallExpression, executor?: FunctionNode): boolean {
    const isResolvers = (value: NameValue | undefined): boolean => value !== undefined && methodOf(value.from) === "withResolvers";
    if (call.callee.type === "MemberExpression") return methodOf(call) === "resolve" && isResolvers(this.#binding(call.callee.object)?.values[0]);
    const binding = this.#binding(call.callee);
    if (binding === undefined) return false;
    if (binding.values[0]?.key === "resolve") return isResolvers(binding.values[0]);
    return binding.parameter === 0 && binding.owner !== undefined && (executor === undefined ? this.#isExecutor(binding.owner) : binding.owner === executor);
  }

  /** This gives the nodes that run with a function: its own code, and each function that starts at once. */
  *#runs(root: FunctionNode): Generator<AnyNode> {
    const open: AnyNode[] = [root.body];
    for (let node = open.pop(); node !== undefined; node = open.pop()) {
      yield node;
      open.push(...childrenOf(node).filter((each) => !isFunction(each) || this.#startsAtOnce(each)).reverse());
    }
  }

  #startsAtOnce(node: FunctionNode): boolean {
    const parent = this.#parents.get(node);
    if (parent?.type !== "CallExpression") return this.#isExecutor(node);
    const method = methodOf(parent) ?? "";
    return parent.callee === node || ITEM_METHODS.has(method) || THEN_METHODS.has(method);
  }

  /** This gives each close of a server that runs with a function. */
  readonly #closes: (root: FunctionNode) => readonly Close[] = once<FunctionNode, readonly Close[]>([], (root) => {
    const closes: Close[] = [];
    for (const at of this.#runs(root)) {
      if (at.type !== "CallExpression") continue;
      const after = at.arguments.flatMap((each) => (isFunction(each) ? [each] : []));
      const waits = (methodOf(at) === "once" || methodOf(at) === "on") && nameOf(at.arguments[0]) === "close";
      const server = waits && at.callee.type === "MemberExpression" ? this.#server(at.callee.object) : this.#closedBy(at.callee);
      if (server !== undefined) closes.push({ at, server, after, waits });
      const called = this.#called(at);
      if (called === undefined) continue;
      for (const inner of this.#closes(called)) {
        const given = this.#given(inner.server, called, at);
        if (given !== undefined) closes.push({ ...inner, at, server: given });
      }
    }
    return closes;
  });

  /** This gives the server of `server.close` in the callee of a call: a plain call, `bind` or `promisify`. */
  #closedBy(callee: AnyNode): object | undefined {
    if (callee.type === "MemberExpression" && nameOf(callee.property) === "close") return this.#server(callee.object);
    return isFunction(callee) ? undefined : first(childrenOf(callee), (each) => this.#closedBy(each));
  }

  /** This gives each way out of a port that runs with a function. */
  #exits(root: FunctionNode): Exit[] {
    const exits: Exit[] = [];
    const add = (at: AnyNode, kind: Exit["kind"], server: object | undefined): void => {
      if (server !== undefined) exits.push({ at, kind, server });
    };
    for (const value of this.#returned(root)) add(value, "return", this.#port(value));
    for (const at of this.#runs(root)) {
      if (at.type === "CallExpression" && at.arguments.length > 0) {
        if (this.#settles(at)) add(at, "settle", first(at.arguments, (each) => this.#port(each)));
        else if (this.#binding(at.callee)?.parameter !== undefined) add(at, "callback", first(at.arguments, (each) => this.#port(each)));
      } else if (at.type === "AssignmentExpression" && at.left.type === "Identifier") {
        const binding = this.#binding(at.left);
        if (binding !== undefined && !this.#isIn(binding.owner, root)) add(at, "settle", this.#port(at.right));
      }
    }
    return exits;
  }

  /** This tells if `node` is `root` or a node in it. */
  #isIn(node: AnyNode | undefined, root: AnyNode): boolean {
    for (let at = node; at !== undefined; at = this.#parents.get(at)) if (at === root) return true;
    return false;
  }

  /** This tells if one run of the code has the close and the way out. The port is then free when a later reader gets it. */
  #meets(close: AnyNode, exit: Exit): boolean {
    if (this.#isIn(close, exit.at) || this.#leadsTo(close, exit.at)) return true;
    if (exit.kind === "settle") return this.#leadsTo(exit.at, close);
    if (exit.kind === "callback") return false;
    for (let at: AnyNode = exit.at, parent = this.#parents.get(at); parent !== undefined; at = parent, parent = this.#parents.get(at)) {
      if (parent.type === "TryStatement" && parent.finalizer && at !== parent.finalizer && this.#isIn(close, parent.finalizer)) return true;
    }
    return false;
  }

  /** This tells if the code can go from `from` to the later node `to`. No `return` or `throw` is between them. They are not in two branches. */
  #leadsTo(from: AnyNode, to: AnyNode): boolean {
    if (from.start >= to.start) return false;
    for (let at = from, parent = this.#parents.get(at); parent !== undefined; at = parent, parent = this.#parents.get(at)) {
      const inside = this.#isIn(to, parent);
      if (inside) return !((parent.type === "IfStatement" || parent.type === "ConditionalExpression") && at !== parent.test);
      if (isJump(at)) return false;
      if (parent.type === "BlockStatement" && parent.body.some((each) => each.start > at.start && isJump(each))) return false;
    }
    return false;
  }
}

/** This function tells if a statement leaves its block. */
const isJump = (node: AnyNode): boolean => node.type === "ReturnStatement" || node.type === "ThrowStatement" || node.type === "BreakStatement" || node.type === "ContinueStatement";

/** This function gives the expressions of which one is the value: the branches of a condition and the sides of a logical operator. */
function branchesOf(node: AnyNode): AnyNode[] {
  if (node.type === "ConditionalExpression") return [node.consequent, node.alternate];
  return node.type === "LogicalExpression" ? [node.left, node.right] : [];
}

/** This function gives the first result that is not undefined. */
function first<Item, Result>(items: Iterable<Item>, read: (item: Item) => Result | undefined): Result | undefined {
  for (const item of items) {
    const result = read(item);
    if (result !== undefined) return result;
  }
  return undefined;
}

/** This function gives the package of an import or of a `require`, or undefined for another node. */
function packageOf(node: AnyNode): string | undefined {
  const source = node.type === "ImportDeclaration" || node.type === "ImportExpression" ? node.source : node.type === "CallExpression" && nameOf(node.callee) === "require" ? node.arguments[0] : undefined;
  return nameOf(source)?.split("/", 1)[0];
}

/**
 * This function gives each pick of a free port in a script, in the order of the lines. It gives undefined when it cannot
 * parse the script: the script has JSX or a syntax fault, or Node.js cannot remove its types.
 */
export function portPicks(text: string, file: string): PortPick[] | undefined {
  if (!canPick(text)) return [];
  let program: AnyNode;
  try {
    program = programOf(text, file);
  } catch {
    return undefined;
  }
  const picks: PortPick[] = new PortReader(program).picks().map((line) => ({ line, shape: "a port that goes out after its server closes" }));
  for (const node of nodesOf(program)) {
    const from = packageOf(node);
    if (from !== undefined && PICK_PACKAGES.has(from)) picks.push({ line: node.loc?.start.line ?? 1, shape: `the package ${from}, which gives a port that nothing holds` });
  }
  return picks.sort((a, b) => a.line - b.line);
}
