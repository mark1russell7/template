/**
 * A small reader of the expressions of GitHub Actions (`${{ ... }}`) for one event. It answers two questions of the runner
 * budget. The first question: which parts of a run does a concurrency group depend on (the branch, the commit or the run)?
 * The second question: can a job run on an event (its `if`)? The reader knows the literals, the contexts, the operators
 * (`!`, `==`, `!=`, `<`, `<=`, `>`, `>=`, `&&`, `||`), the brackets and the calls of the functions of GitHub. It also knows
 * the steps after a value (`.name`, `.*`, `[index]`). It does not know the value of a context, except `github.event_name`, and if
 * `github.head_ref` is empty. With the repository `owner/name`, it also knows `github.repository` and `github.repository_owner`.
 * A caller can tell more values with {@link KnownContext}.
 *
 * The add-on `@mark1russell7/workflow-github` of the coeval repository has the full parser of this grammar. This reader
 * stays here until the grammar is a light profile of the syntax kit of coeval (its roadmap row W8). Until then, a parity test
 * of the add-on runs the two readers on one corpus, and they take the same texts.
 */

/**
 * A part of a run that a value depends on. `ref` is the branch or the pull request, and `commit` is the commit. `run` is
 * the run (`github.run_id`), `input` is an input of the run, and `other` is another context.
 */
export type RunPart = "ref" | "commit" | "run" | "input" | "other";

/** A value of an expression: its parts, and if it is truthy (true, false, or unknown). */
export interface ExpressionValue {
  readonly parts: ReadonlySet<RunPart>;
  readonly truthy: boolean | undefined;
  /** The text of a value that the reader knows, for `==` and `!=`. */
  readonly text?: string;
}

/**
 * The values that the caller knows, for example the draft state of the pull request. The function takes the path of a
 * context in lower case with dots (`github.event.pull_request.draft`). It gives undefined for a path that the caller does not know.
 */
export type KnownContext = (path: string) => string | boolean | undefined;

/** The events of a pull request: `github.head_ref` is not empty only on these. */
const PULL_REQUEST_EVENTS: ReadonlySet<string> = new Set(["pull_request", "pull_request_target", "pull_request_review", "pull_request_review_comment"]);

/** The functions of GitHub, by their names in lower case. A call of another name does not parse. */
const GITHUB_FUNCTIONS: ReadonlySet<string> = new Set(["contains", "startswith", "endswith", "format", "join", "tojson", "fromjson", "hashfiles", "success", "always", "cancelled", "failure"]);

const literal = (text: string, truthy: boolean): ExpressionValue => ({ parts: new Set(), truthy, text });
const unknownBool: ExpressionValue = { parts: new Set(), truthy: undefined };
const union = (a: ExpressionValue, b: ExpressionValue): ExpressionValue => ({ parts: new Set([...a.parts, ...b.parts]), truthy: a.truthy === b.truthy ? a.truthy : undefined });

/** This function gives the part of a context path (lower case, with dots), or undefined for `github.event_name`. */
function partOf(path: string): RunPart {
  if (/^github\.(ref|ref_name|head_ref|base_ref)$/.test(path) || /^github\.event\.(number|pull_request\.(number|head\.ref))$/.test(path)) return "ref";
  if (/^github\.(sha|event\.after|event\.pull_request\.head\.sha)$/.test(path)) return "commit";
  if (/^github\.run_(id|number|attempt)$/.test(path)) return "run";
  if (/^(inputs|github\.event\.inputs)(\.|$)/.test(path)) return "input";
  return "other";
}

/** This function gives the value of a context path on the event, in the repository `owner/name` when the caller knows it. */
function contextValue(path: string, event: string, repository: string | undefined, known: KnownContext | undefined): ExpressionValue {
  const name = path.toLowerCase();
  const told = known?.(name);
  if (told !== undefined) return literal(String(told), told !== false && told !== "");
  if (name === "github.event_name") return literal(event, event !== "");
  if (repository !== undefined && name === "github.repository") return literal(repository, repository !== "");
  if (repository !== undefined && name === "github.repository_owner") return literal(repository.split("/")[0] ?? "", repository !== "");
  // The workflow, the repository and the actor are the same for each run of a burst: they split no group.
  if (/^github\.(workflow|repository|repository_owner|event\.repository\.\w+)$/.test(name)) return { parts: new Set(), truthy: true };
  if (name === "github.head_ref") return { parts: new Set(["ref"]), truthy: PULL_REQUEST_EVENTS.has(event) };
  const part = partOf(name);
  return { parts: new Set([part]), truthy: part === "ref" || part === "commit" || part === "run" ? true : undefined };
}

type Token = { readonly kind: "string" | "number" | "name" | "op"; readonly text: string };

/** This function gives the tokens of an expression, or undefined when it has a character that GitHub does not take. */
function tokensOf(body: string): Token[] | undefined {
  const tokens: Token[] = [];
  let at = 0;
  while (at < body.length) {
    const rest = body.slice(at);
    const space = /^\s+/.exec(rest);
    if (space) {
      at += space[0].length;
      continue;
    }
    const string = /^'((?:[^']|'')*)'/.exec(rest);
    // A number of GitHub has the forms of JSON, and also a hexadecimal form and an exponent.
    const number = /^(?:0x[0-9a-fA-F]+|-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/.exec(rest);
    // A name takes its steps with a name, the filter `.*` and a quoted key. A step after a call is an operator.
    const name = /^[A-Za-z_][\w-]*(?:\s*(?:\.\s*(?:[A-Za-z_][\w-]*|\*)|\[\s*'(?:[^']|'')*'\s*\]))*/.exec(rest);
    const op = /^(?:&&|\|\||==|!=|<=|>=|[!<>(),[\].*])/.exec(rest);
    const [kind, match] = string ? (["string", string] as const) : number ? (["number", number] as const) : name ? (["name", name] as const) : op ? (["op", op] as const) : [undefined, undefined];
    if (kind === undefined) return undefined;
    const text = match[0];
    tokens.push({ kind, text: kind === "string" ? (match[1] ?? "").replaceAll("''", "'") : text });
    at += text.length;
  }
  return tokens;
}

/** This function gives the path of a context name: lower case, with dots, and `['x']` as `.x`. */
const pathOf = (name: string): string =>
  name
    .replace(/\s+/g, "")
    .replace(/\['((?:[^']|'')*)'\]/g, (_, key: string) => `.${key.replaceAll("''", "'")}`)
    .toLowerCase();

/**
 * This function reads an expression on the event. It gives undefined when the expression does not parse. With `repository`
 * (`owner/name`), a comparison with `github.repository` or `github.repository_owner` has a known value. With `known`, the
 * reader also uses the values that the caller knows.
 */
export function evaluateExpression(body: string, event: string, repository?: string, known?: KnownContext): ExpressionValue | undefined {
  const tokens = tokensOf(body);
  if (tokens === undefined || tokens.length === 0) return undefined;
  let at = 0;
  const peek = (): Token | undefined => tokens[at];
  const take = (text: string): boolean => {
    if (peek()?.kind === "op" && peek()?.text === text) {
      at++;
      return true;
    }
    return false;
  };
  // A step after a value: `.name`, the filter `.*` or `[index]`. The reader does not know the value of a step.
  const postfix = (start: ExpressionValue | undefined): ExpressionValue | undefined => {
    let value = start;
    while (value !== undefined) {
      if (take(".")) {
        const step = tokens[at++];
        if (step?.kind !== "name" && !(step?.kind === "op" && step.text === "*")) return undefined;
        value = { parts: value.parts, truthy: undefined };
      } else if (take("[")) {
        const index = or();
        if (index === undefined || !take("]")) return undefined;
        value = { parts: new Set([...value.parts, ...index.parts]), truthy: undefined };
      } else return value;
    }
    return value;
  };
  const primary = (): ExpressionValue | undefined => postfix(term());
  const term = (): ExpressionValue | undefined => {
    const token = tokens[at++];
    if (token === undefined) return undefined;
    if (token.kind === "string") return literal(token.text, token.text !== "");
    if (token.kind === "number") return literal(String(Number(token.text)), Number(token.text) !== 0);
    if (token.kind === "op") {
      if (token.text !== "(") return undefined;
      const inner = or();
      return inner !== undefined && take(")") ? inner : undefined;
    }
    const name = token.text.toLowerCase();
    if (name === "true" || name === "false") return literal(name, name === "true");
    if (name === "null") return literal("", false);
    if (!take("(")) return contextValue(pathOf(token.text), event, repository, known);
    if (!GITHUB_FUNCTIONS.has(name)) return undefined;
    const args: ExpressionValue[] = [];
    if (!take(")")) {
      do {
        const arg = or();
        if (arg === undefined) return undefined;
        args.push(arg);
      } while (take(","));
      if (!take(")")) return undefined;
    }
    const parts = new Set(args.flatMap((arg) => [...arg.parts]));
    if (name === "format" || name === "join" || name === "tojson") return { parts, truthy: name === "format" ? undefined : true };
    const [first, second] = [args[0]?.text?.toLowerCase(), args[1]?.text?.toLowerCase()];
    // GitHub compares two texts with no case. A list from fromJSON has no text here, so its result is not known
    if (first !== undefined && second !== undefined && (name === "contains" || name === "startswith" || name === "endswith")) {
      const holds = name === "contains" ? first.includes(second) : name === "startswith" ? first.startsWith(second) : first.endsWith(second);
      return literal(String(holds), holds);
    }
    if (name === "contains" || name === "startswith" || name === "endswith" || name === "always" || name === "success" || name === "failure" || name === "cancelled") return unknownBool;
    return { parts, truthy: undefined };
  };
  const not = (): ExpressionValue | undefined => {
    if (!take("!")) return primary();
    const value = not();
    return value === undefined ? undefined : { parts: new Set(), truthy: value.truthy === undefined ? undefined : !value.truthy };
  };
  const compare = (): ExpressionValue | undefined => {
    const left = not();
    if (left === undefined) return undefined;
    const op = peek();
    if (op?.kind !== "op" || !["==", "!=", "<", "<=", ">", ">="].includes(op.text)) return left;
    at++;
    const right = not();
    if (right === undefined) return undefined;
    // GitHub compares texts with no case.
    if ((op.text === "==" || op.text === "!=") && left.text !== undefined && right.text !== undefined) {
      const same = left.text.toLowerCase() === right.text.toLowerCase();
      return literal(String(same === (op.text === "==")), same === (op.text === "=="));
    }
    return unknownBool;
  };
  const and = (): ExpressionValue | undefined => {
    let left = compare();
    while (left !== undefined && take("&&")) {
      const right = compare();
      if (right === undefined) return undefined;
      // A false right side makes the value false, also with an unknown left side
      left = left.truthy === false ? left : left.truthy === true ? right : { ...union(left, right), truthy: right.truthy === false ? false : undefined };
    }
    return left;
  };
  const or = (): ExpressionValue | undefined => {
    let left = and();
    while (left !== undefined && take("||")) {
      const right = and();
      if (right === undefined) return undefined;
      left = left.truthy === true ? left : left.truthy === false ? right : { ...union(left, right), truthy: right.truthy === true ? true : undefined };
    }
    return left;
  };
  const value = or();
  return value !== undefined && at === tokens.length ? value : undefined;
}

/** This function gives the bodies of the expressions of a text (the parts between `${{` and `}}`). */
function bodiesOf(text: string): string[] {
  // A scan with indexOf takes linear time. A lazy regular expression can take polynomial time on a text such as "${{${{${{".
  const bodies: string[] = [];
  let at = text.indexOf("${{");
  while (at >= 0) {
    const end = text.indexOf("}}", at + 3);
    if (end < 0) break;
    bodies.push(text.slice(at + 3, end));
    at = text.indexOf("${{", end + 2);
  }
  return bodies;
}

/**
 * This function gives the parts of a run that a concurrency group depends on, on the event. A group with no expression
 * depends on no part: all runs share it. An expression that does not parse depends on the run, so each run has its own group.
 * With `repository` (`owner/name`), a condition on the repository selects its one side. With `known`, a condition on a
 * value that the caller knows also selects one side, for example `github.workflow`.
 */
export function groupParts(group: string, event: string, repository?: string, known?: KnownContext): ReadonlySet<RunPart> {
  const parts = new Set<RunPart>();
  for (const body of bodiesOf(group)) {
    const value = evaluateExpression(body, event, repository, known);
    if (value === undefined) parts.add("run");
    else for (const part of value.parts) parts.add(part);
  }
  return parts;
}

/**
 * This function tells if a job with the condition `condition` (an `if`, with or with no `${{ }}`) can run on the event.
 * It is false only when the condition is false on each run of the event. With `repository` (`owner/name`), a job that runs
 * only in a different repository cannot run. With `known`, the function also uses the values that the caller knows.
 */
export function mayRun(condition: string, event: string, repository?: string, known?: KnownContext): boolean {
  const text = condition.trim();
  if (text === "") return true;
  const whole = /^\$\{\{([\s\S]*)\}\}$/.exec(text);
  const value = evaluateExpression(whole ? (whole[1] ?? "") : text, event, repository, known);
  return value?.truthy !== false;
}
