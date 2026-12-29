/**
 * Edits of a JSON text that keep the rest of the text as it is. `JSON.stringify` of the whole file changes the layout of
 * lines that the edit does not concern, and a format check of the repository then fails.
 */
import { parseExpressionAt, type Expression, type ObjectExpression, type Property } from "acorn";

/** This function gives the member `key` of an object of the JSON text, or undefined. */
function memberOf(node: ObjectExpression, key: string): Property | undefined {
  return node.properties.find((item): item is Property => item.type === "Property" && item.key.type === "Literal" && item.key.value === key);
}

/** This function gives the white space at the start of the line of the place `at`. */
const indentAt = (text: string, at: number): string => /^[ \t]*/.exec(text.slice(text.lastIndexOf("\n", at - 1) + 1))?.[0] ?? "";

/**
 * This function gives the JSON text with `value` at the end of `path`. It replaces a value that is there. It adds a member
 * that is not there after the last member of its object, with the indent of the text. It gives undefined for a text that
 * is not a JSON object, and for a path through a value that is not an object.
 */
export function withJsonValue(text: string, path: readonly [string, ...string[]], value: unknown): string | undefined {
  let node: Expression;
  try {
    JSON.parse(text);
    node = parseExpressionAt(text, 0, { ecmaVersion: "latest" });
  } catch {
    return undefined;
  }
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  // The first line with an indent is a member of the outer object, so it has one step of the indent
  const step = /\n([ \t]+)\S/.exec(text)?.[1] ?? "  ";
  for (const [index, key] of path.entries()) {
    if (node.type !== "ObjectExpression") return undefined;
    const member = memberOf(node, key);
    const rest = path.slice(index + 1);
    if (member !== undefined && rest.length > 0) {
      node = member.value;
      continue;
    }
    const last = node.properties.at(-1);
    // An object on one line stays on one line
    const flat = last !== undefined && !text.slice(node.start, last.start).includes("\n");
    const outer = indentAt(text, node.start);
    const own = last === undefined || flat ? `${outer}${step}` : indentAt(text, last.start);
    const unit = own.startsWith(outer) && own.length > outer.length ? own.slice(outer.length) : step;
    const print = (item: unknown): string => (flat ? JSON.stringify(item) : JSON.stringify(item, null, unit).replaceAll("\n", `${eol}${own}`));
    if (member !== undefined) return `${text.slice(0, member.value.start)}${print(value)}${text.slice(member.value.end)}`;
    const added = `${JSON.stringify(key)}: ${print(rest.reduceRight<unknown>((inner, name) => ({ [name]: inner }), value))}`;
    if (last === undefined) return `${text.slice(0, node.start)}{${eol}${own}${added}${eol}${outer}}${text.slice(node.end)}`;
    return `${text.slice(0, last.end)},${flat ? " " : `${eol}${own}`}${added}${text.slice(last.end)}`;
  }
  return undefined;
}
