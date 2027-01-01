/**
 * The JSON value of an expression of a workflow file. The entry is `@mark1russell7/conventions/workflow-value`.
 *
 * `evaluateExpression` tells the parts of a run that an expression depends on, and if it is true. It does not follow a JSON
 * value, so it cannot decide `fromJSON(vars.RUNNERS || '{}')['ubuntu-latest'] == 'run'`. This module gives that value.
 *
 * - The reader knows the literals, the operators, the steps after a value and the functions `format`, `fromJSON`, `contains`,
 *   `startsWith` and `endsWith`. The rules are the rules of the GitHub runner.
 * - A context that the caller does not give is unknown. Each other function is unknown, as are a text that does not parse and
 *   bad JSON.
 * - An unknown part makes the result unknown, but a known part can still decide it: `false && x` is false for each `x`.
 * - `x && ''` has no known value, because GitHub gives `x` when `x` is not true. Each of the two is not true, and `conditionTruth` tells that.
 *
 * `evaluateExpression` has the parts and the truth for one event, and this module has the values. The full parser of the grammar
 * is `@mark1russell7/workflow-github` of the coeval repository. That package has imports, so a check before an install cannot load it.
 *
 * Source: https://github.com/actions/runner/tree/main/src/Sdk/DTExpressions2/Expressions2
 * The module has no I/O and no import, so a check can load it before an install.
 */

/** The value of a part that the reader cannot decide. */
export const UNKNOWN: unique symbol = Symbol("unknown");

/** A context with the fields that the caller knows. Each other field is unknown, not null. */
export class OpenContext {
  /** The known fields, by their names. */
  readonly fields: Readonly<Record<string, Value>>;
  constructor(fields: Readonly<Record<string, Value>>) {
    this.fields = fields;
  }
}

/** A value of an expression: a JSON value, a context with unknown fields, or the unknown value. */
export type Value = null | boolean | number | string | readonly Value[] | { readonly [key: string]: Value } | OpenContext | typeof UNKNOWN;

interface Token {
  readonly kind: "text" | "number" | "name" | "mark";
  readonly text: string;
}

/** The value of a part that is not true, when the reader does not know more of it. It does not leave this module. */
const FALSY: unique symbol = Symbol("falsy");

/** A value while the reader calculates an expression. */
type Part = Value | typeof FALSY;

/** This function gives the value that a caller, a function or a comparison can use. */
const known = (part: Part): Value => (part === FALSY ? UNKNOWN : part);

/** The limits of the GitHub runner: it refuses a longer expression and a deeper one. */
const MAX_LENGTH = 21_000;
const MAX_DEPTH = 50;

const TOKEN = /\s*(?:('(?:[^']|'')*')|(0x[\da-f]+|-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)|([a-z_][\w-]*)|(&&|\|\||[=!<>]=|[!<>()[\].,*]))/iy;
const LEVELS: readonly (readonly string[])[] = [["||"], ["&&"], ["==", "!="], ["<", "<=", ">", ">="]];
const LITERALS: ReadonlyMap<string, Value> = new Map<string, Value>([
  ["true", true],
  ["false", false],
  ["null", null],
]);

/** This function gives the tokens of an expression, or undefined for a text with another mark in it. */
function tokensOf(body: string): Token[] | undefined {
  const text = body.trimEnd();
  if (text.length > MAX_LENGTH) return undefined;
  const tokens: Token[] = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < text.length) {
    const [, quoted, number, name, mark] = TOKEN.exec(text) ?? [];
    if (quoted !== undefined) tokens.push({ kind: "text", text: quoted.slice(1, -1).replaceAll("''", "'") });
    else if (number !== undefined) tokens.push({ kind: "number", text: number });
    else if (name !== undefined) tokens.push({ kind: "name", text: name });
    else if (mark !== undefined) tokens.push({ kind: "mark", text: mark });
    else return undefined;
  }
  return tokens;
}

/** This function tells if a value counts as true. An unknown value gives null. */
export function truthOf(value: Value): boolean | null {
  if (value === UNKNOWN) return null;
  return typeof value === "object" ? value !== null : Boolean(value);
}

/** This function tells if a part counts as true. */
const truthOfPart = (part: Part): boolean | null => (part === FALSY ? false : truthOf(part));

/** This function gives the text of a value, as GitHub writes it in a text around the expression. */
export function expressionText(value: Value): string | typeof UNKNOWN {
  if (value === UNKNOWN || value instanceof OpenContext) return UNKNOWN;
  if (value === null) return "";
  if (Array.isArray(value)) return "Array";
  return typeof value === "object" ? "Object" : String(value);
}

type Primitive = null | boolean | number | string;

const isPrimitive = (value: Value): value is Primitive => value === null || (typeof value !== "object" && typeof value !== "symbol");

/** This function compares two values. A comparison of a list or an object is unknown: GitHub compares their identity. */
function compare(mark: string, left: Value, right: Value): Value {
  if (!isPrimitive(left) || !isPrimitive(right)) return UNKNOWN;
  const texts = typeof left === "string" && typeof right === "string";
  const a = texts ? left.toUpperCase() : Number(left);
  const b = texts ? right.toUpperCase() : Number(right);
  switch (mark) {
    case "==":
      return a === b;
    case "!=":
      return a !== b;
    case "<":
      return a < b;
    case "<=":
      return a <= b;
    case ">":
      return a > b;
    default:
      return a >= b;
  }
}

/** This function reads one field or one item. A field that a known object does not have is null, as GitHub reads it. */
function stepInto(value: Value, key: Value): Value {
  if (value === UNKNOWN || key === UNKNOWN) return UNKNOWN;
  if (isPrimitive(value)) return null;
  // GitHub takes no list and no object as a key
  if (!isPrimitive(key)) return key instanceof OpenContext || value instanceof OpenContext ? UNKNOWN : null;
  if (Array.isArray(value)) return (value as readonly Value[])[Math.floor(Number(key))] ?? null;
  const open = value instanceof OpenContext;
  const fields = open ? value.fields : (value as Readonly<Record<string, Value>>);
  const name = String(key ?? "").toUpperCase();
  const found = Object.keys(fields).find((field) => field.toUpperCase() === name);
  if (found === undefined) return open ? UNKNOWN : null;
  return fields[found] ?? null;
}

/** This function puts the values into the places of a format text. GitHub refuses a place with no value and a single bracket. */
function formatOf(form: string, values: readonly string[]): Value {
  let lost = false;
  const text = form.replaceAll(/\{\{|\}\}|\{(\d+)\}|[{}]/g, (all: string, place: string | undefined) => {
    lost ||= all.length === 1;
    if (place === undefined) return all.slice(1);
    const value = values[Number(place)];
    lost ||= value === undefined;
    return value ?? "";
  });
  return lost ? UNKNOWN : text;
}

/** This function tells if a list has a value. An item that is not known makes the answer no unknown. */
function listHas(list: readonly Value[], value: Value): Value {
  if (list.some((item) => compare("==", item, value) === true)) return true;
  return list.some((item) => item === UNKNOWN || item instanceof OpenContext) ? UNKNOWN : false;
}

/** This function gives the value of a function call. The name is in lower case. */
function callOf(name: string, args: readonly Value[]): Value {
  const texts = args.map(expressionText).filter((text) => text !== UNKNOWN);
  const [first, second] = args;
  const [head, ...rest] = texts;
  if (first === undefined || head === undefined || texts.length !== args.length) return UNKNOWN;
  if (name === "format") return formatOf(head, rest);
  if (name === "fromjson") {
    try {
      return JSON.parse(head) as Value;
    } catch {
      return UNKNOWN;
    }
  }
  if (second === undefined || (name !== "contains" && name !== "startswith" && name !== "endswith")) return UNKNOWN;
  if (name === "contains" && Array.isArray(first)) return listHas(first as readonly Value[], second);
  // GitHub looks for a text only in a text, and an object has none
  if (!isPrimitive(first) || !isPrimitive(second)) return false;
  const [text, part] = [head.toUpperCase(), (rest[0] ?? "").toUpperCase()];
  if (name === "contains") return text.includes(part);
  return name === "startswith" ? text.startsWith(part) : text.endsWith(part);
}

/** This function gives the value of `&&` or `||`. With an unknown left side, `&&` gives one of two sides that are not true. */
function choice(mark: string, left: Part, right: Part): Part {
  const truth = truthOfPart(left);
  if (truth === null) return mark === "&&" && truthOfPart(right) === false ? FALSY : UNKNOWN;
  return truth === (mark === "&&") ? right : left;
}

/**
 * This function reads the tokens and gives their value, or undefined for tokens that do not parse. Each part has no effect, so
 * the reader calculates a part when it reads it, and it keeps no tree.
 */
function valueOfTokens(tokens: readonly Token[], contexts: Readonly<Record<string, Value>>): Part | undefined {
  let at = 0;
  let depth = 0;
  const isMark = (text: string): boolean => tokens[at]?.kind === "mark" && tokens[at]?.text === text;
  const take = (text: string): boolean => {
    if (!isMark(text)) return false;
    at++;
    return true;
  };
  /** This function reads one full expression in brackets, and refuses one that is too deep. */
  const inner = (): Part | undefined => {
    if (depth >= MAX_DEPTH) return undefined;
    depth++;
    const value = level(0);
    depth--;
    return value;
  };
  const argsOf = (): Value[] | undefined => {
    const args: Value[] = [];
    if (take(")")) return args;
    for (;;) {
      const arg = inner();
      if (arg === undefined) return undefined;
      args.push(known(arg));
      if (take(")")) return args;
      if (!take(",")) return undefined;
    }
  };
  const start = (): Part | undefined => {
    const token = tokens[at++];
    if (token === undefined) return undefined;
    if (token.kind === "text") return token.text;
    if (token.kind === "number") return Number(token.text);
    if (token.kind === "mark") {
      if (token.text !== "(") return undefined;
      const value = inner();
      return take(")") ? value : undefined;
    }
    const name = token.text.toLowerCase();
    if (take("(")) {
      const args = argsOf();
      return args === undefined ? undefined : callOf(name, args);
    }
    const literal = LITERALS.get(name);
    if (literal !== undefined) return literal;
    return Object.hasOwn(contexts, name) ? (contexts[name] ?? null) : UNKNOWN;
  };
  const one = (): Part | undefined => {
    let nots = 0;
    while (take("!")) nots++;
    // GitHub refuses a step after a literal
    const from = tokens[at];
    const fixed = from?.kind === "text" || from?.kind === "number" || (from?.kind === "name" && LITERALS.has(from.text.toLowerCase()));
    let value = start();
    if (fixed && (isMark(".") || isMark("["))) return undefined;
    while (value !== undefined && (isMark(".") || isMark("["))) {
      const dot = tokens[at++]?.text === ".";
      // The reader does not follow the filter `.*` or `[*]`
      if (take("*")) value = UNKNOWN;
      else if (dot) {
        const name = tokens[at++];
        value = name?.kind === "name" ? stepInto(known(value), name.text) : undefined;
      } else {
        const key = inner();
        value = key === undefined ? undefined : stepInto(known(value), known(key));
      }
      if (!dot && !take("]")) return undefined;
    }
    if (value === undefined || nots === 0) return value;
    const truth = truthOfPart(value);
    return truth === null ? UNKNOWN : truth === (nots % 2 === 0);
  };
  const level = (index: number): Part | undefined => {
    const marks = LEVELS[index];
    if (marks === undefined) return one();
    let left = level(index + 1);
    for (let mark = marks.find(isMark); left !== undefined && mark !== undefined; mark = marks.find(isMark)) {
      at++;
      const right = level(index + 1);
      if (right === undefined) return undefined;
      left = index < 2 ? choice(mark, left, right) : compare(mark, known(left), known(right));
    }
    return left;
  };
  const value = inner();
  return at === tokens.length ? value : undefined;
}

function partOf(body: string, contexts: Readonly<Record<string, Value>>): Part {
  const tokens = tokensOf(body);
  const part = tokens === undefined ? undefined : valueOfTokens(tokens, contexts);
  // The value null is a known value
  return part === undefined ? UNKNOWN : part;
}

/** This function gives the value of the text between `${{` and `}}`. The names of the contexts are in lower case. */
export function expressionValue(body: string, contexts: Readonly<Record<string, Value>>): Value {
  return known(partOf(body, contexts));
}

/** This function gives the place of the `}}` that ends an expression, or -1. A `}}` in a quoted text ends nothing. */
function endOfBody(text: string, from: number): number {
  let quoted = false;
  for (let at = from; at < text.length; at++) {
    if (text[at] === "'") quoted = !quoted;
    else if (!quoted && text.startsWith("}}", at)) return at;
  }
  return -1;
}

/**
 * This function gives the value of a field of a workflow file. A field that is one expression keeps its JSON value. A field
 * with text around its expressions is a text. A field with no expression is its text.
 */
export function fieldValue(text: string, contexts: Readonly<Record<string, Value>>): Value {
  return known(fieldPart(text, contexts));
}

/**
 * This function tells if a field `if` of a job or a step is true, or null when the contexts do not decide it. The field can have
 * `${{ }}` or not. It can be false where the value is unknown: `needs.a.outputs.x && false` is not true for each `x`. GitHub adds
 * `success()` to an `if` with no status function, and this function does not.
 */
export function conditionTruth(text: string, contexts: Readonly<Record<string, Value>>): boolean | null {
  return truthOfPart(text.includes("${{") ? fieldPart(text, contexts) : partOf(text, contexts));
}

function fieldPart(text: string, contexts: Readonly<Record<string, Value>>): Part {
  const whole = text.trim();
  let made = "";
  let at = 0;
  for (let open = text.indexOf("${{"); open >= 0; open = text.indexOf("${{", at)) {
    const end = endOfBody(text, open + 3);
    if (end < 0) return UNKNOWN;
    const value = partOf(text.slice(open + 3, end), contexts);
    if (end + 2 - open === whole.length) return value;
    const part = expressionText(known(value));
    if (part === UNKNOWN) return UNKNOWN;
    made += text.slice(at, open) + part;
    at = end + 2;
  }
  return made + text.slice(at);
}
