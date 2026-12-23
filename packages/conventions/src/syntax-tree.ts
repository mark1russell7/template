/** The syntax tree of a script, for the rules that read code: the parse, the child nodes and the walk. */
import * as nodeModule from "node:module";
import { parse, type AnyNode, type Program } from "acorn";

/** True when this Node.js can remove the types of a source (Node.js 22.13 and later). Without it, no rule can parse TypeScript. */
export const CAN_READ_TYPESCRIPT: boolean = typeof nodeModule.stripTypeScriptTypes === "function";

/** This function parses a source. It removes the types first, and each node keeps its line. It throws on a source with a fault. */
export function programOf(text: string, file: string): Program {
  const code = /ts$/.test(file) ? nodeModule.stripTypeScriptTypes(text, { mode: "strip" }) : text;
  return parse(code, { ecmaVersion: "latest", sourceType: "module", locations: true, allowHashBang: true });
}

/** This function tells if a value of the tree is a node. */
const isNode = (value: unknown): value is AnyNode => typeof value === "object" && value !== null && typeof (value as { type?: unknown }).type === "string";

/** This function gives the child nodes of a node, without the names that are no references: a property, a key and a label. */
export function childrenOf(node: AnyNode): AnyNode[] {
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
export function* nodesOf(root: AnyNode): Generator<AnyNode> {
  const open: AnyNode[] = [root];
  for (let node = open.pop(); node !== undefined; node = open.pop()) {
    yield node;
    open.push(...childrenOf(node).reverse());
  }
}

/** This function gives the text of a name or of a string key, or undefined for another node. */
export const nameOf = (node: AnyNode | null | undefined): string | undefined =>
  node?.type === "Identifier" ? node.name : node?.type === "Literal" && typeof node.value === "string" ? node.value : undefined;

/** This function tells if a node is a function: a declaration, an expression or an arrow function. */
export const isFunction = (node: AnyNode | null | undefined): node is FunctionNode =>
  node?.type === "FunctionDeclaration" || node?.type === "FunctionExpression" || node?.type === "ArrowFunctionExpression";

/** A function of the tree. */
export type FunctionNode = Extract<AnyNode, { type: "FunctionDeclaration" | "FunctionExpression" | "ArrowFunctionExpression" }>;
