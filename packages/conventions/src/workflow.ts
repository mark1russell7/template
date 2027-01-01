/**
 * The readers of GitHub workflow files. The rules that read workflows share them.
 *
 * - The line reader reads by the indent of the lines. It knows the block form, the inline values of keys and the block
 *   scalars (`|` and `>`) that the workflows of the template use. `readWorkflow` gives the parts of a shared workflow
 *   that the site of the template shows.
 * - `parseWorkflow` reads with the YAML parser of the package `yaml`. It gives the facts that a security gate needs: the
 *   triggers, the permissions, the secrets that each job reads, and the steps. A gate uses this reader, not the line reader.
 */
import { isMap, isScalar, isSeq, LineCounter, parseAllDocuments, type Document } from "yaml";
import { errorMessage } from "@mark1russell7/text";
import { isObject } from "./config.ts";

/** A workflow file. */
export const WORKFLOW: RegExp = /^\.github\/workflows\/[^/]+\.ya?ml$/;

export const indentOf = (line: string): number => line.length - line.trimStart().length;

/** This function gives the lines of a workflow, with each line of a comment made empty. */
export const workflowLines = (text: string): string[] => text.split(/\r?\n/).map((line) => (line.trimStart().startsWith("#") ? "" : line));

/**
 * This function gives a line of a shell script with each quoted text as `""` and with no comment. A word in a quote or a
 * comment is thus not a command. A double quote can hold `\"`. A quote that does not close stays as it is.
 *
 * The function reads the line one time. The regular expression `"(?:[^"\\]|\\.)*"` starts a new search at each `"`.
 * On a line of many `\"` with no closing quote, its time is the square of the length (CodeQL `js/polynomial-redos`).
 * Here, a failed search for the closing `"` reads the line to its end. Each later `"` then has no closing quote too.
 * Thus each kind of quote fails at most one time.
 */
export function shellCode(line: string): string {
  let out = "";
  let open: { readonly double: boolean; readonly single: boolean } = { double: true, single: true };
  let i = 0;
  while (i < line.length) {
    const char = line.charAt(i);
    const double = char === '"' && open.double;
    if (double || (char === "'" && open.single)) {
      let end = i + 1;
      while (end < line.length && line.charAt(end) !== char) end += double && line.charAt(end) === "\\" ? 2 : 1;
      if (end < line.length) {
        out += '""';
        i = end + 1;
        continue;
      }
      open = double ? { ...open, double: false } : { ...open, single: false };
    }
    out += char;
    i += 1;
  }
  const comment = out.search(/(?:^|\s)#/);
  return comment >= 0 ? out.slice(0, comment) : out;
}

/** A word or an operator of a shell script, with its place in the file. */
export interface ShellToken {
  /** The word with no quotes, or the operator. */
  readonly text: string;
  /** The value `true` marks an operator: `;`, `&`, `|`, `&&`, `||`, `(`, `)`, `$(` or a backquote. */
  readonly operator: boolean;
  /** The index of the line, from 0. */
  readonly line: number;
  /** The place of the first character in the line, from 0. */
  readonly start: number;
  /** The place after the last character in the line. */
  readonly end: number;
}

/** The characters that end a word and start an operator of the shell. */
const SHELL_OPERATORS = ";&|()`";

/**
 * This function gives the words and the operators of a line of a shell script, from the place `from` to the end of the
 * text. A quote that does not close goes to the end of the text. A `#` at the start of a word starts a comment. The
 * value `continues` tells that the line ends with a `\`, so the command continues on the next line.
 */
export function shellTokens(text: string, line: number, from = 0): { readonly tokens: ShellToken[]; readonly continues: boolean } {
  const tokens: ShellToken[] = [];
  let at = from;
  while (at < text.length) {
    const char = text.charAt(at);
    if (char === " " || char === "\t") {
      at += 1;
      continue;
    }
    if (char === "#") break;
    if (char === "\\" && at === text.length - 1) return { tokens, continues: true };
    const two = text.slice(at, at + 2);
    if (two === "&&" || two === "||" || two === "$(") {
      tokens.push({ text: two, operator: true, line, start: at, end: at + 2 });
      at += 2;
      continue;
    }
    // `&>file` and `>&2` are redirections, not operators
    if (SHELL_OPERATORS.includes(char) && two !== "&>") {
      tokens.push({ text: char, operator: true, line, start: at, end: at + 1 });
      at += 1;
      continue;
    }
    const start = at;
    let word = "";
    while (at < text.length) {
      const next = text.charAt(at);
      if (next === " " || next === "\t" || (next === "$" && text.charAt(at + 1) === "(")) break;
      if (SHELL_OPERATORS.includes(next) && !(next === "&" && (at === start || /[<>]/.test(text.charAt(at - 1))))) break;
      if (next === "\\") {
        if (at === text.length - 1) return { tokens: [...tokens, { text: word, operator: false, line, start, end: at }], continues: true };
        word += text.charAt(at + 1);
        at += 2;
      } else if (next === "'" || next === '"') {
        let close = at + 1;
        while (close < text.length && text.charAt(close) !== next) {
          if (next === '"' && text.charAt(close) === "\\" && close + 1 < text.length) close += 1;
          word += text.charAt(close);
          close += 1;
        }
        at = Math.min(close + 1, text.length);
      } else {
        word += next;
        at += 1;
      }
    }
    tokens.push({ text: word, operator: false, line, start, end: at });
  }
  return { tokens, continues: false };
}

/** This function removes a comment at the end of a value, and the quotes around it. */
export function valueOf(raw: string): string {
  // YAML starts a comment at a "#" after a space or a tab.
  const comment = raw.search(/\s#/);
  let value = (comment >= 0 ? raw.slice(0, comment) : raw).trim();
  const quote = value.charAt(0);
  if (value.length >= 2 && (quote === '"' || quote === "'") && value.endsWith(quote)) value = value.slice(1, -1).trim();
  return value;
}

/** This function gives the value of the key `key` on a line, or undefined when the line has another key. A quoted key ("on") counts too. */
export function keyValue(line: string, key: string): string | undefined {
  let text = line.trimStart();
  if (text.startsWith("- ")) text = text.slice(2).trimStart();
  for (const form of [key, `"${key}"`, `'${key}'`]) if (text.startsWith(`${form}:`)) return valueOf(text.slice(form.length + 1));
  return undefined;
}

/** This function gives the end of the block under the line `index`. The end is the next line with the same indent or a smaller one. */
export function blockEnd(lines: readonly string[], index: number): number {
  const indent = indentOf(lines[index] ?? "");
  let end = index + 1;
  while (end < lines.length) {
    const line = lines[end] ?? "";
    if (line.trim() !== "" && indentOf(line) <= indent) break;
    end += 1;
  }
  return end;
}

/** This function gives the indent of the first key of the block under the line `index`, or undefined for an empty block. */
export function childIndent(lines: readonly string[], index: number): number | undefined {
  const end = blockEnd(lines, index);
  for (let i = index + 1; i < end; i++) if ((lines[i] ?? "").trim() !== "") return indentOf(lines[i] ?? "");
  return undefined;
}

/** This function gives the indexes of the keys of the block under the line `index`: the lines at the indent of its first key. */
export function childKeys(lines: readonly string[], index: number): number[] {
  const indent = childIndent(lines, index);
  if (indent === undefined) return [];
  const keys: number[] = [];
  for (let i = index + 1; i < blockEnd(lines, index); i++) if ((lines[i] ?? "").trim() !== "" && indentOf(lines[i] ?? "") === indent) keys.push(i);
  return keys;
}

/** This function gives the end of the list under the key at the line `key`, for example `steps`. A list can have the same indent as its key. */
export function listEnd(lines: readonly string[], key: number): number {
  const indent = indentOf(lines[key] ?? "");
  for (let at = key + 1; at < lines.length; at++) {
    const line = lines[at] ?? "";
    if (line.trim() === "") continue;
    if (indentOf(line) < indent || (indentOf(line) === indent && !line.trimStart().startsWith("- "))) return at;
  }
  return lines.length;
}

/** This function gives the lines of the items (`- `) of the list under the key at the line `key`. */
export function listItems(lines: readonly string[], key: number): number[] {
  const end = listEnd(lines, key);
  let indent: number | undefined;
  const starts: number[] = [];
  for (let at = key + 1; at < end; at++) {
    const line = lines[at] ?? "";
    if (line.trim() === "") continue;
    indent ??= indentOf(line);
    if (indentOf(line) === indent && line.trimStart().startsWith("- ")) starts.push(at);
  }
  return starts;
}

/** A change of the lines: at the index `at`, remove `remove` lines and put `insert` in their place. */
export interface Splice {
  readonly at: number;
  readonly remove: number;
  readonly insert: readonly string[];
}

/**
 * This function applies changes to the lines of `text`, and keeps its line ends. The changes go from the end to the
 * start, so each index stays correct. At one index, a splice that removes lines goes first, so it removes only the old
 * lines. Then the inserts go in, the later one first, so they keep their order.
 */
export function applySplices(text: string, splices: readonly Splice[]): string {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const out = text.split(/\r?\n/);
  for (const item of splices.map((value, order) => ({ ...value, order })).sort((a, b) => b.at - a.at || b.remove - a.remove || b.order - a.order)) out.splice(item.at, item.remove, ...item.insert);
  return out.join(eol);
}

export interface WorkflowInput {
  readonly name: string;
  readonly type: string;
  readonly description: string;
  /** The default value, as YAML text. An empty text is no default. */
  readonly default: string;
  readonly required: boolean;
}

/** A step of a job. */
export interface WorkflowStep {
  /** The name of the step, or else its action, its id or its first command. */
  readonly label: string;
  /** The condition of the step (`if`), or an empty text. */
  readonly if: string;
  /** The action of the step (`uses`), with no pin, or an empty text. */
  readonly uses: string;
}

/** A job of a workflow. */
export interface WorkflowJob {
  readonly id: string;
  readonly if: string;
  readonly needs: readonly string[];
  readonly steps: readonly WorkflowStep[];
}

/** A shared workflow of the repository, or a composite action in the same form. */
export interface Workflow {
  /** The file name, for example `reusable-pages.yml`. */
  readonly file: string;
  /** The value `action` marks a composite action of {@link readAction}. A workflow has no value here. */
  readonly kind?: "action";
  /** The value of `name`. */
  readonly name: string;
  /** The first lines of the comment at the top of the file. */
  readonly summary: string;
  readonly inputs: readonly WorkflowInput[];
  readonly jobs: readonly WorkflowJob[];
}


/** A key of a block: its line and its value. A block scalar gives its text. A nested block gives an empty text. */
interface Entry {
  readonly line: number;
  readonly value: string;
}

/** This function gives the text of a block scalar (`|`, `|-`, `>`, `>-`) under the line `index`. */
function scalar(lines: readonly string[], index: number, style: string): string {
  const body = lines.slice(index + 1, blockEnd(lines, index));
  const indent = Math.min(...body.filter((l) => l.trim() !== "").map(indentOf));
  const text = body.map((l) => l.slice(indent).trimEnd());
  return (style.startsWith(">") ? text.join(" ").replace(/\s+/g, " ") : text.join("\n")).trim();
}

/** This function gives the keys of the lines `start` to `end` at the indent `indent`. A first line can start with `- `. */
function entries(lines: readonly string[], start: number, end: number, indent: number): Map<string, Entry> {
  const map = new Map<string, Entry>();
  for (let i = start; i < end; i++) {
    const line = lines[i] ?? "";
    if (line.trim() === "") continue;
    let text = line;
    if (i === start && line.trimStart().startsWith("- ")) text = " ".repeat(indentOf(line) + 2) + line.trimStart().slice(2);
    if (indentOf(text) !== indent) continue;
    const match = /^\s*("[^"]+"|'[^']+'|[^\s:][^:]*):(?:\s(.*))?$/.exec(text);
    if (!match?.[1]) continue;
    const key = match[1].replace(/^["']|["']$/g, "");
    const raw = valueOf((match[2] ?? "").trim());
    map.set(key, { line: i, value: /^[|>][-+]?$/.test(raw) ? scalar(lines, i, raw) : raw });
  }
  return map;
}

/** This function gives the keys of the block under the line `index`. */
function childrenOf(lines: readonly string[], index: number): Map<string, Entry> {
  const end = blockEnd(lines, index);
  const first = lines.slice(index + 1, end).find((l) => l.trim() !== "");
  return first === undefined ? new Map() : entries(lines, index + 1, end, indentOf(first));
}

/** This function gives the first line of each item of the list under the line `index`. */
function itemsOf(lines: readonly string[], index: number): number[] {
  const end = blockEnd(lines, index);
  const items: number[] = [];
  let indent: number | undefined;
  for (let i = index + 1; i < end; i++) {
    const line = lines[i] ?? "";
    if (!line.trimStart().startsWith("- ") && line.trim() !== "-") continue;
    indent ??= indentOf(line);
    if (indentOf(line) === indent) items.push(i);
  }
  return items;
}

/** This function gives the values of a list: an inline list (`[a, b]`), one value, or a block list. */
function listOf(lines: readonly string[], entry: Entry | undefined): string[] {
  if (entry === undefined) return [];
  const inline = entry.value.trim();
  if (inline.startsWith("[")) return inline.slice(1, -1).split(",").map(valueOf).filter(Boolean);
  if (inline !== "") return [inline];
  return itemsOf(lines, entry.line).map((i) => valueOf((lines[i] ?? "").trimStart().slice(2)));
}

/** This function gives an action of a `uses` value with no pin: `actions/checkout@<sha> # v7` gives `actions/checkout`. */
const actionOf = (uses: string): string => uses.split("@", 1)[0] ?? uses;

/** This function gives the label of a step: its name, else its action, its id or its first command. */
function stepLabel(step: Map<string, Entry>): string {
  const name = step.get("name")?.value;
  if (name) return name;
  const uses = step.get("uses")?.value;
  if (uses) return actionOf(uses);
  const run = step.get("run")?.value.split("\n")[0];
  if (run) return run;
  return step.get("id")?.value ?? "step";
}

/** This function gives the summary of a workflow: the first paragraph of the comment at the top of the file. */
function summaryOf(lines: readonly string[]): string {
  const words: string[] = [];
  for (const line of lines) {
    if (!line.startsWith("#")) break;
    const text = line.replace(/^#\s?/, "").trim();
    if (text === "") {
      if (words.length > 0) break;
      continue;
    }
    words.push(text);
  }
  return words.join(" ");
}

/** This function reads a shared workflow file. The file name goes into the result. */
export function readWorkflow(file: string, text: string): Workflow {
  const raw = text.split(/\r?\n/);
  const lines = raw.map((line) => (line.trimStart().startsWith("#") ? "" : line));
  const top = entries(lines, 0, lines.length, 0);
  const on = top.get("on");
  const call = on ? childrenOf(lines, on.line).get("workflow_call") : undefined;
  const inputsEntry = call ? childrenOf(lines, call.line).get("inputs") : undefined;
  const inputs: WorkflowInput[] = [];
  if (inputsEntry) {
    for (const [name, entry] of childrenOf(lines, inputsEntry.line)) {
      const keys = childrenOf(lines, entry.line);
      inputs.push({
        name,
        type: keys.get("type")?.value ?? "string",
        description: keys.get("description")?.value ?? "",
        default: keys.get("default")?.value ?? "",
        required: keys.get("required")?.value === "true",
      });
    }
  }
  const jobs: WorkflowJob[] = [];
  const jobsEntry = top.get("jobs");
  if (jobsEntry) {
    for (const [id, entry] of childrenOf(lines, jobsEntry.line)) {
      const keys = childrenOf(lines, entry.line);
      const stepsEntry = keys.get("steps");
      const steps: WorkflowStep[] = stepsEntry ? stepsOf(lines, stepsEntry.line) : [];
      const uses = keys.get("uses")?.value;
      if (steps.length === 0 && uses) steps.push({ label: `calls ${actionOf(uses)}`, if: "", uses: actionOf(uses) });
      jobs.push({ id, if: keys.get("if")?.value ?? "", needs: listOf(lines, keys.get("needs")), steps });
    }
  }
  return { file, name: top.get("name")?.value ?? file, summary: summaryOf(raw), inputs, jobs };
}

/** This function gives the steps of the list under the line `index`. */
function stepsOf(lines: readonly string[], index: number): WorkflowStep[] {
  const items = itemsOf(lines, index);
  const last = blockEnd(lines, index);
  return items.map((start, n) => {
    const step = entries(lines, start, items[n + 1] ?? last, indentOf(lines[start] ?? "") + 2);
    return { label: stepLabel(step), if: step.get("if")?.value ?? "", uses: actionOf(step.get("uses")?.value ?? "") };
  });
}

/**
 * This function reads a composite action (`action.yml`) in the form of a workflow. The steps of `runs` are the steps of
 * one job `steps`. An input of a composite action has no type, so an input with the default `true` or `false` gets the
 * type `boolean`. The value of such an input is still a string for the runner. The description of the action is the
 * summary. An action that is not composite gives no job.
 */
export function readAction(file: string, text: string): Workflow {
  const lines = workflowLines(text);
  const top = entries(lines, 0, lines.length, 0);
  const inputs: WorkflowInput[] = [];
  const inputsEntry = top.get("inputs");
  if (inputsEntry) {
    for (const [name, entry] of childrenOf(lines, inputsEntry.line)) {
      const keys = childrenOf(lines, entry.line);
      const value = keys.get("default")?.value ?? "";
      inputs.push({
        name,
        type: value === "true" || value === "false" ? "boolean" : "string",
        description: keys.get("description")?.value ?? "",
        default: value,
        required: keys.get("required")?.value === "true",
      });
    }
  }
  const runs = top.get("runs");
  const keys = runs ? childrenOf(lines, runs.line) : new Map<string, Entry>();
  const stepsEntry = keys.get("using")?.value === "composite" ? keys.get("steps") : undefined;
  const jobs: WorkflowJob[] = stepsEntry ? [{ id: "steps", if: "", needs: [], steps: stepsOf(lines, stepsEntry.line) }] : [];
  return { file, kind: "action", name: top.get("name")?.value ?? file, summary: top.get("description")?.value ?? "", inputs, jobs };
}

/** A fault of the YAML of a file: its line and column (from 1), and the first line of the message of the parser. */
export interface YamlFault {
  readonly line: number;
  readonly column: number;
  readonly message: string;
}

/** This constant is the options of the parser. With `prettyErrors`, each error has its line and its column. */
const PARSE = { prettyErrors: true } as const;

/** This function gives the errors of the parser for each document of a text. */
function faultsOf(documents: readonly Document.Parsed[]): YamlFault[] {
  const faults: YamlFault[] = [];
  for (const document of documents) {
    for (const error of document.errors) {
      const at = error.linePos?.[0];
      // The pretty message repeats the lines of the file after its first line
      faults.push({ line: at?.line ?? 1, column: at?.col ?? 1, message: (error.message.split("\n")[0] ?? error.code).replace(/:$/, "") });
    }
  }
  return faults;
}

/** This function gives the faults of a YAML text. A text with no fault gives an empty list. */
export function yamlFaults(text: string): YamlFault[] {
  return faultsOf(parseAllDocuments(text, PARSE));
}

/** A step value of an action: `owner/repo@ref` or `owner/repo/path@ref`. A ref has no character that git refuses. */
const ACTION_USES = /^[\w.-]+\/[\w.-]+(?:\/[\w.-]+)*@[^\s\\`~^:?*[\]{}"'$]+$/;

/** A path in the same repository, for example `./.github/actions/setup-cue`. */
const LOCAL_USES = /^\.\/[^\s\\`"'$@]*$/;

/** An image, for example `docker://alpine:3.22` or an image with a digest. */
const IMAGE_USES = /^docker:\/\/[\w.-]+(?:[/:@][\w.-]+)*$/;

/** The file of a reusable workflow, before the ref. */
const REUSABLE_FILE = /\/\.github\/workflows\/[^/@]+\.ya?ml(?:@|$)/;

/** A subscript of a shell array that is one backquote, for example `${args[\`]}`. The shell gives "bad substitution". */
const BROKEN_SUBSCRIPT = /\$\{[#!]?[A-Za-z_]\w*\[\\?`\]/;

/** This function gives the form that a `uses` value breaks, or undefined for a good value. */
export function usesFault(uses: unknown, of: "job" | "step"): string | undefined {
  if (typeof uses !== "string" || uses === "") return "the value is not a text";
  if (of === "job") {
    if ((LOCAL_USES.test(uses) || ACTION_USES.test(uses)) && REUSABLE_FILE.test(uses)) return undefined;
    return "a job uses owner/repo/.github/workflows/file.yml@ref or ./.github/workflows/file.yml";
  }
  if (REUSABLE_FILE.test(uses)) return "a step cannot start a reusable workflow, only a job can";
  if (ACTION_USES.test(uses) || LOCAL_USES.test(uses) || IMAGE_USES.test(uses)) return undefined;
  return "a step uses owner/repo@ref, owner/repo/path@ref, ./path or docker://image";
}

/**
 * This function gives the faults of the `uses` values and the `run` blocks of a workflow file or an action file. The
 * file parses as YAML, but GitHub refuses the value, or the shell refuses the block. A text that does not parse gives
 * an empty list: {@link yamlFaults} gives its faults.
 */
export function stepFaults(text: string): YamlFault[] {
  const lineCounter = new LineCounter();
  const document = parseAllDocuments(text, { ...PARSE, lineCounter })[0];
  if (document === undefined || document.errors.length > 0) return [];
  const faults: YamlFault[] = [];
  const place = (node: unknown): { line: number; column: number } => {
    const at = isScalar(node) ? node.range?.[0] : undefined;
    const { line, col } = lineCounter.linePos(at ?? 0);
    return { line, column: col };
  };
  const usesOf = (map: unknown, of: "job" | "step"): void => {
    if (!isMap(map) || !map.has("uses")) return;
    const node = map.get("uses", true);
    const value = isScalar(node) ? node.value : undefined;
    const why = usesFault(value, of);
    if (why !== undefined) faults.push({ ...place(node), message: `the value ${JSON.stringify(value ?? null)} of \`uses\` is not valid: ${why}` });
  };
  const runOf = (step: unknown): void => {
    const node = isMap(step) ? step.get("run", true) : undefined;
    if (!isScalar(node) || !node.range) return;
    const [start, end] = node.range;
    const first = lineCounter.linePos(start).line;
    text.slice(start, end).split("\n").forEach((line, index) => {
      const match = BROKEN_SUBSCRIPT.exec(line);
      if (match !== null) faults.push({ line: first + index, column: match.index + 1, message: `the shell refuses \`${match[0]}\` in a \`run\` block: a subscript is an index, a name, \`@\` or \`*\`` });
    });
  };
  const stepsOfNode = (parent: unknown): void => {
    const steps = isMap(parent) ? parent.get("steps") : undefined;
    if (!isSeq(steps)) return;
    for (const step of steps.items) {
      usesOf(step, "step");
      runOf(step);
    }
  };
  const root = document.contents;
  if (!isMap(root)) return [];
  const jobs = root.get("jobs");
  if (isMap(jobs)) {
    for (const { value } of jobs.items) {
      usesOf(value, "job");
      stepsOfNode(value);
    }
  }
  stepsOfNode(root.get("runs"));
  return faults;
}

/**
 * The permissions of a workflow or a job (`permissions`).
 *
 * - `null`: the key is not there. A job then gets the permissions of its workflow, and a workflow gets the default of the
 *   repository.
 * - A text: `read-all`, `write-all`, or another value as JSON text (`permissions:` with no value gives `null` as text).
 * - A record: the level of each scope, for example `{ contents: "read" }`. The record `{}` gives no scope to the token.
 */
export type WorkflowPermissions = string | Readonly<Record<string, string>> | null;

/** A step of a job, as the YAML parser reads it. */
export interface ParsedStep {
  /** The name of the step, or else its action, its first command or its id, as in {@link WorkflowStep}. */
  readonly label: string;
  /** The condition of the step (`if`), or an empty text. */
  readonly if: string;
  /** The action of the step (`uses`), with no pin, or an empty text. */
  readonly uses: string;
  /** The secrets that the expressions of the step read. The name `*` is the whole context, as in `toJSON(secrets)`. */
  readonly secrets: readonly string[];
  /** The inputs of the action of the step (`with`), each as text. An expression stays as it is. A step with no inputs has an empty map. */
  readonly with: Readonly<Record<string, string>>;
  /** The shell script of the step (`run`), or an empty text. */
  readonly run: string;
  /** The folder of the script (`working-directory` of the step), or an empty text. {@link ParsedJob.defaultDirectory} has the folder of the job. */
  readonly directory: string;
  /** The id of the step (`id`), or an empty text. */
  readonly id: string;
  /** The variables of the step (`env`), each as text. An expression stays as it is. A step with no variables has an empty map. */
  readonly env: Readonly<Record<string, string>>;
  /** The line (from 1) of the first key of the step. A rule gives the line of a break of the step from it. */
  readonly line: number;
  /** The time limit of the step in minutes (`timeout-minutes`), as text, or an empty text. An expression stays as it is. The reader always gives it. The field is optional, so an object that a caller made before stays valid. */
  readonly timeoutMinutes?: string;
}

/** The `concurrency` of a workflow or of a job. GitHub runs at most one run of a group, and one more run of it waits. */
export interface ParsedConcurrency {
  /** The group, as text. An expression stays as it is, so two runs share the group when it gives the same text for both. */
  readonly group: string;
  /** The value of `cancel-in-progress`: true, false, or the text of an expression. No key is false, as GitHub reads it. */
  readonly cancelInProgress: boolean | string;
}

/** The runner that a job asks for with `runs-on`. */
export interface ParsedRunner {
  /**
   * The labels, in the order of the file. A runner takes the job only when it has each one. An expression stays as it
   * is, and it tells no runner. A gate that reads the labels refuses it, or reads the matrix of the job.
   */
  readonly labels: readonly string[];
  /** The runner group (`runs-on.group`), or an empty text. */
  readonly group: string;
}

/**
 * The line (from 1) of each key of a map, by its path of keys: `strategy` and `strategy.max-parallel`. The path goes two
 * keys deep. A rule gives the line of a break, and the line that an edit changes, from it.
 */
export type KeyLines = Readonly<Record<string, number>>;

/** An input of a called workflow (`on.workflow_call.inputs`) or of an action (`inputs`), as the YAML parser reads it. */
export interface ParsedInput {
  /** The value of `type`, or `string` when the input has none. An input of an action has no type. */
  readonly type: string;
  /** The value of `description`, or an empty text. */
  readonly description: string;
  /** The value of `required`. No key is false. */
  readonly required: boolean;
  /** The value of `default` as the parser reads it: a text, a number or a boolean. No default is null. */
  readonly default: string | number | boolean | null;
  /** The texts of `options` of an input of the type `choice`, in the order of the file. Another input has no such key. */
  readonly options?: readonly string[];
}

/** A job of a workflow, as the YAML parser reads it. */
export interface ParsedJob {
  readonly id: string;
  /** The line (from 1) of the id of the job. */
  readonly line: number;
  /** The line of each key of the job, two keys deep. */
  readonly lines: KeyLines;
  /** The value of `name`, or the id. The Actions API names each run of a matrix job by this text and its matrix values. */
  readonly name: string;
  /** The `strategy.max-parallel` of the job: a number, or null when the job has none or an expression gives it. GitHub then runs the jobs of the matrix with no limit of the file. */
  readonly maxParallel: number | null;
  /**
   * True when an expression gives `strategy.max-parallel` or the full `strategy`. The limit is then not known from the file. With
   * the value null of {@link maxParallel}, it tells an unknown limit apart from no limit.
   */
  readonly maxParallelExpression: boolean;
  /**
   * The count of the jobs of `strategy.matrix`, as GitHub expands it. It is the product of the lists, less the
   * combinations of `exclude`. Each entry of `include` that adds to no combination adds one job. A job with no matrix gives 1. The value is null
   * when an expression gives the matrix or a part of it, or the product is above {@link MATRIX_EXPAND_MAX}.
   */
  readonly matrixJobs: number | null;
  /** The `concurrency` of the job, or null when the job has none. */
  readonly concurrency: ParsedConcurrency | null;
  /** The runner of the job (`runs-on`), or null when the job has none. A job that calls a workflow has none: the called workflow gives its runners. */
  readonly runsOn: ParsedRunner | null;
  /** The condition of the job (`if`), or an empty text. */
  readonly if: string;
  readonly needs: readonly string[];
  /** The variables of the job itself (`env`), each as text. An expression stays as it is. The variables of the workflow and of the steps are not in it. The reader always gives it. The field is optional, so an object that a caller made before stays valid. */
  readonly env?: Readonly<Record<string, string>>;
  /** The workflow that the job calls (`uses`), with no pin, or an empty text. */
  readonly uses: string;
  /** The inputs of the workflow that the job calls (`with`), each as text. An expression stays as it is. A job with no inputs has an empty map. */
  readonly with: Readonly<Record<string, string>>;
  readonly permissions: WorkflowPermissions;
  /** The secrets that the job and its steps read. The name `inherit` is `secrets: inherit`, and `*` is the whole context. */
  readonly secrets: readonly string[];
  readonly steps: readonly ParsedStep[];
  /**
   * The folder of `defaults.run.working-directory` of the job, else of the workflow, or an empty text. The steps `run`
   * start in it. A step `uses` does not: an action takes its folder from its own input.
   */
  readonly defaultDirectory: string;
}

/** The facts of a workflow file from the YAML parser. */
export interface ParsedWorkflow {
  /** The file name, for example `ci.yml`. */
  readonly file: string;
  /** The value of `name`, or the file name. */
  readonly name: string;
  /** The events of `on`, in the order of the file. */
  readonly triggers: readonly string[];
  /** The inputs of `on.workflow_call`, by name, in the order of the file. A file with no `workflow_call` has none. */
  readonly inputs: Readonly<Record<string, ParsedInput>>;
  /** The inputs of `on.workflow_dispatch`, by name, in the order of the file. A file with no `workflow_dispatch` has none. */
  readonly dispatchInputs: Readonly<Record<string, ParsedInput>>;
  /**
   * The filters of each event that has one. The keys are `paths`, `paths-ignore`, `branches`, `branches-ignore`, `tags`
   * and `tags-ignore`, each with its patterns in the order of the file. An event with no filter is not a key.
   */
  readonly filters: Readonly<Record<string, TriggerFilters>>;
  readonly permissions: WorkflowPermissions;
  /** The variables at the top of the file (`env`), each as text. An expression stays as it is. The reader always gives it, as for a job. */
  readonly env?: Readonly<Record<string, string>>;
  /** The `concurrency` at the top of the file, or null when the file has none. */
  readonly concurrency: ParsedConcurrency | null;
  /** The secrets that each part of the file reads, with each job. */
  readonly secrets: readonly string[];
  readonly jobs: readonly ParsedJob[];
  /** The line of each key at the top of the file, two keys deep: `jobs`, `on.push`. A file with a fault gives none. */
  readonly lines: KeyLines;
  /**
   * The faults of the file. GitHub starts no job of a file that does not parse, so a file with a fault gives no trigger
   * and no job. A gate fails on each fault. The reader also refuses two documents in one file. It refuses a version of
   * YAML that is not 1.2, because YAML 1.1 reads the key `on` as `true`.
   */
  readonly faults: readonly YamlFault[];
}

/** This function gives the text of a value of the parser: a string as it is, and another value as JSON text. */
const textOf = (value: unknown): string => (typeof value === "string" ? value : (JSON.stringify(value) ?? ""));

/** This function gives the text of a key that can be absent, with no space at its ends. No value gives an empty text. */
const optionalText = (value: unknown): string => (value === undefined || value === null ? "" : textOf(value).trim());

/** This function gives the values of a key that holds one value or a list of values. */
const listValues = (value: unknown): string[] => (value === undefined || value === null ? [] : Array.isArray(value) ? value.map(textOf) : [textOf(value)]);

/** This function gives the permissions of a workflow or of a job. */
function permissionsOf(owner: Readonly<Record<string, unknown>>): WorkflowPermissions {
  if (!Object.hasOwn(owner, "permissions")) return null;
  const value = owner["permissions"];
  if (!isObject(value)) return textOf(value);
  return Object.fromEntries(Object.entries(value).map(([scope, level]) => [scope, textOf(level)]));
}

/** The filter keys of an event of `on`. Each key holds patterns of files, branches or tags. */
export const FILTER_KEYS = ["paths", "paths-ignore", "branches", "branches-ignore", "tags", "tags-ignore"] as const;

/** The filters of one event: the patterns of each filter key that the event has. */
export type TriggerFilters = Readonly<Partial<Record<(typeof FILTER_KEYS)[number], readonly string[]>>>;

/** This function gives the filters of each event of the key `on` that has a filter key. */
function filtersOf(on: unknown): Record<string, TriggerFilters> {
  if (!isObject(on)) return {};
  const found: Record<string, TriggerFilters> = {};
  for (const [event, value] of Object.entries(on)) {
    if (!isObject(value)) continue;
    const keys = FILTER_KEYS.filter((key) => Object.hasOwn(value, key));
    if (keys.length > 0) found[event] = Object.fromEntries(keys.map((key) => [key, listValues(value[key])]));
  }
  return found;
}

/** This function gives the events of the key `on`: one event, a list of events, or a map with an event as each key. */
function triggersOf(on: unknown): string[] {
  if (isObject(on)) return Object.keys(on);
  return listValues(on);
}

/**
 * This regular expression finds a reference to a secret in an expression: `secrets.NAME`, `secrets['NAME']`, or the
 * context `secrets` with no name. The names of the contexts of GitHub are not case-sensitive.
 */
const SECRET = /(?<![\w.-])secrets(?![\w-])\s*(?:\.\s*([A-Za-z_][\w-]*)|\[\s*'([^']*)'\s*\])?/gi;

/**
 * This function gives the expressions of a text: the parts between `${{` and `}}`. An expression with no `}}` goes to
 * the end of the text, so a reference in it still counts.
 */
function expressionsOf(text: string): string[] {
  const out: string[] = [];
  let at = text.indexOf("${{");
  while (at >= 0) {
    const end = text.indexOf("}}", at + 3);
    out.push(text.slice(at + 3, end < 0 ? undefined : end));
    if (end < 0) break;
    at = text.indexOf("${{", end + 2);
  }
  return out;
}

/**
 * This function adds the secrets that a value of the parser reads: each string in it, and in its lists and maps. The
 * value of a key `if` is an expression also with no `${{ }}`, as GitHub reads it. The keys of a map are not expressions.
 */
function addSecrets(value: unknown, key: string, into: Set<string>, seen: Set<object>): void {
  if (typeof value === "string") {
    for (const body of key === "if" ? [value] : expressionsOf(value)) for (const match of body.matchAll(SECRET)) into.add(match[1] ?? match[2] ?? "*");
    return;
  }
  if (typeof value !== "object" || value === null || seen.has(value)) return;
  // An alias of YAML gives the same object at two places of the value, so each object counts one time
  seen.add(value);
  if (Array.isArray(value)) for (const item of value) addSecrets(item, "", into, seen);
  else for (const [name, item] of Object.entries(value)) addSecrets(item, name, into, seen);
}

/** This function gives the secrets that a value of the parser reads. */
function secretsOf(value: unknown): Set<string> {
  const secrets = new Set<string>();
  addSecrets(value, "", secrets, new Set());
  return secrets;
}

/** This function gives the inputs (`with`) of a step, or of a job that calls a workflow, each as text. */
function inputsOf(owner: Readonly<Record<string, unknown>>): Record<string, string> {
  const inputs = isObject(owner["with"]) ? owner["with"] : {};
  return Object.fromEntries(Object.entries(inputs).map(([key, value]) => [key, optionalText(value)]));
}

/** This function gives the variables (`env`) of a step, a job or a workflow, each as text. */
function envOf(owner: Readonly<Record<string, unknown>>): Record<string, string> {
  const env = isObject(owner["env"]) ? owner["env"] : {};
  return Object.fromEntries(Object.entries(env).map(([key, value]) => [key, optionalText(value)]));
}

/** This function gives the default of an input: a text, a number or a boolean as the parser reads it, or null. */
function defaultOf(value: unknown): string | number | boolean | null {
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
  return value === undefined || value === null ? null : textOf(value);
}

/** This function gives the inputs of a map `inputs` of a called workflow or of an action. */
function declaredInputs(value: unknown): Record<string, ParsedInput> {
  if (!isObject(value)) return {};
  const inputs: Record<string, ParsedInput> = {};
  for (const [name, spec] of Object.entries(value)) {
    const keys = isObject(spec) ? spec : {};
    const type = optionalText(keys["type"]) || "string";
    const options = keys["options"];
    inputs[name] = {
      type,
      description: optionalText(keys["description"]),
      required: keys["required"] === true,
      default: defaultOf(keys["default"]),
      ...(type === "choice" && Array.isArray(options) ? { options: options.map(optionalText) } : {}),
    };
  }
  return inputs;
}

/** This function gives the inputs of a trigger of a workflow: `workflow_call` or `workflow_dispatch`. */
function triggerInputsOf(on: unknown, trigger: "workflow_call" | "workflow_dispatch"): Record<string, ParsedInput> {
  const spec = isObject(on) ? on[trigger] : undefined;
  return declaredInputs(isObject(spec) ? spec["inputs"] : undefined);
}

/** This function reads a step: the same label as the line reader gives, its condition, its action and its secrets. */
function parsedStep(value: unknown, line: number): ParsedStep {
  const step = isObject(value) ? value : {};
  const uses = actionOf(optionalText(step["uses"]));
  const label = optionalText(step["name"]) || uses || (optionalText(step["run"]).split("\n")[0] ?? "") || optionalText(step["id"]) || "step";
  return { label, if: optionalText(step["if"]), uses, secrets: [...secretsOf(step)], with: inputsOf(step), run: optionalText(step["run"]), directory: optionalText(step["working-directory"]), id: optionalText(step["id"]), env: envOf(step), line, timeoutMinutes: optionalText(step["timeout-minutes"]) };
}

/** This function gives the `concurrency` of a workflow or of a job: a group as one text, or a map with `group`. */
function concurrencyOf(owner: Readonly<Record<string, unknown>>): ParsedConcurrency | null {
  const value = owner["concurrency"];
  if (value === undefined || value === null) return null;
  if (!isObject(value)) return { group: textOf(value).trim(), cancelInProgress: false };
  const cancel = value["cancel-in-progress"];
  return { group: optionalText(value["group"]), cancelInProgress: typeof cancel === "boolean" ? cancel : cancel === undefined || cancel === null ? false : textOf(cancel).trim() };
}

/** The largest product of the lists of a matrix that the reader expands. GitHub refuses a matrix of more than 256 jobs. */
export const MATRIX_EXPAND_MAX: number = 65_536;

/** This function tells if a value of the parser is an expression or holds one at its top. GitHub then gives the value at run time. */
const isExpression = (value: unknown): boolean => typeof value === "string" && value.includes("${{");

/** This function tells if two values of the parser are the same: the same scalar, or lists and maps with the same items. */
function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((item, i) => sameValue(item, b[i]));
  if (!isObject(a) || !isObject(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => Object.hasOwn(b, key) && sameValue(a[key], b[key]));
}

/** This function tells if an entry of `exclude` or `include` agrees with a combination on each key of `keys` that the entry has. */
const agrees = (entry: Readonly<Record<string, unknown>>, combination: Readonly<Record<string, unknown>>, keys: ReadonlySet<string>): boolean =>
  Object.keys(entry).every((key) => !keys.has(key) || sameValue(entry[key], combination[key]));

/**
 * This function gives the count of the jobs of a matrix, as GitHub expands it. First the product of the lists, then
 * `exclude` takes away each combination that agrees with an entry on each key of the entry. Then each entry of `include`
 * adds to each combination that it agrees with on the keys of the lists. It changes no value of a list. An entry that adds
 * to no combination is a new job. A job that `include` made is no target of a later entry, so a matrix of only `include`
 * gives one job for each entry.
 */
function matrixJobsOf(strategy: Readonly<Record<string, unknown>>): number | null {
  const matrix = strategy["matrix"];
  if (matrix === undefined || matrix === null) return 1;
  if (!isObject(matrix)) return null;
  const { include, exclude, ...lists } = matrix;
  const entries = (value: unknown): Readonly<Record<string, unknown>>[] | null =>
    value === undefined || value === null ? [] : Array.isArray(value) && value.every(isObject) ? value : null;
  const included = entries(include);
  const excluded = entries(exclude);
  if (included === null || excluded === null) return null;
  const dimensions = Object.entries(lists);
  if (dimensions.some(([, values]) => !Array.isArray(values))) return null;
  const keys = new Set(dimensions.map(([key]) => key));
  let combinations: Readonly<Record<string, unknown>>[] = [];
  if (dimensions.length > 0) {
    const product = dimensions.reduce((size, [, values]) => size * (values as unknown[]).length, 1);
    if (product > MATRIX_EXPAND_MAX) return null;
    combinations = [{}];
    for (const [key, values] of dimensions) combinations = combinations.flatMap((combination) => (values as unknown[]).map((value) => ({ ...combination, [key]: value })));
    combinations = combinations.filter((combination) => !excluded.some((entry) => agrees(entry, combination, new Set(Object.keys(entry)))));
  }
  const added = included.filter((entry) => !combinations.some((combination) => agrees(entry, combination, keys))).length;
  return combinations.length + added;
}

/** This function gives the folder of `defaults.run.working-directory` of a workflow or of a job, or an empty text. */
function defaultDirectoryOf(owner: Readonly<Record<string, unknown>>): string {
  const defaults = owner["defaults"];
  const run = isObject(defaults) ? defaults["run"] : undefined;
  return isObject(run) ? optionalText(run["working-directory"]) : "";
}

/** This function gives the runner of a job from `runs-on`: one label, a list of labels, or a map with `group` and `labels`. */
function runnerOf(job: Readonly<Record<string, unknown>>): ParsedRunner | null {
  const value = job["runs-on"];
  if (value === undefined || value === null) return null;
  const labels = (given: unknown): string[] => listValues(given).map((label) => label.trim());
  return isObject(value) ? { labels: labels(value["labels"]), group: optionalText(value["group"]) } : { labels: labels(value), group: "" };
}

/** The lines of a job in its file: the line of its id, of each key two keys deep, and of each step. */
interface JobLines {
  readonly line: number;
  readonly lines: KeyLines;
  readonly steps: readonly number[];
}

/** This function reads a job. The folder `workflowDirectory` is the default folder of the workflow. */
function parsedJob(id: string, value: unknown, at: JobLines, workflowDirectory: string): ParsedJob {
  const job = isObject(value) ? value : {};
  const secrets = secretsOf(job);
  if (job["secrets"] === "inherit") secrets.add("inherit");
  const strategy = isObject(job["strategy"]) ? job["strategy"] : {};
  const limit = strategy["max-parallel"];
  return {
    id,
    line: at.line,
    lines: at.lines,
    name: optionalText(job["name"]) || id,
    maxParallel: typeof limit === "number" && Number.isInteger(limit) && limit > 0 ? limit : null,
    maxParallelExpression: isExpression(job["strategy"]) || isExpression(limit),
    matrixJobs: isExpression(job["strategy"]) || isExpression(strategy["matrix"]) ? null : matrixJobsOf(strategy),
    concurrency: concurrencyOf(job),
    runsOn: runnerOf(job),
    if: optionalText(job["if"]),
    needs: listValues(job["needs"]),
    env: envOf(job),
    uses: actionOf(optionalText(job["uses"])),
    with: inputsOf(job),
    permissions: permissionsOf(job),
    secrets: [...secrets],
    steps: Array.isArray(job["steps"]) ? job["steps"].map((step, index) => parsedStep(step, at.steps[index] ?? at.line)) : [],
    defaultDirectory: defaultDirectoryOf(job) || workflowDirectory,
  };
}

/** This function gives the line of each key of a map node of the parser, two keys deep. A key that is not a scalar has no line. */
function keyLinesOf(node: unknown, lineOf: (offset: number) => number, prefix = "", depth = 2, into: Record<string, number> = {}): Record<string, number> {
  if (!isMap(node)) return into;
  for (const pair of node.items) {
    if (!isScalar(pair.key) || pair.key.range === undefined || pair.key.range === null) continue;
    const path = prefix + String(pair.key.value);
    into[path] ??= lineOf(pair.key.range[0]);
    if (depth > 1) keyLinesOf(pair.value, lineOf, `${path}.`, depth - 1, into);
  }
  return into;
}

/** This function gives the line (from 1) of the offset `at` of a text. */
const lineAt = (text: string, at: number): number => text.slice(0, at).split("\n").length;

/** One YAML document of a file, the faults of the file, and the line of each offset. */
interface OneDocument {
  readonly document: Document.Parsed | undefined;
  readonly faults: YamlFault[];
  readonly lineOf: (offset: number) => number;
}

/**
 * This function reads a text as one YAML document. Each fault of the parser is a fault of the result. A second document
 * and a version of YAML that is not 1.2 are faults too, because YAML 1.1 reads the key `on` as `true`.
 */
function oneDocument(text: string, kind: string): OneDocument {
  const lineCounter = new LineCounter();
  const documents = parseAllDocuments(text, { ...PARSE, lineCounter });
  const faults = faultsOf(documents);
  const [first, second] = documents;
  if (second !== undefined) faults.push({ line: lineAt(text, second.range[0]), column: 1, message: `The file has ${documents.length} YAML documents, and ${kind} is one document` });
  const version = first?.directives?.yaml.version ?? "1.2";
  if (version !== "1.2") faults.push({ line: 1, column: 1, message: `The file asks for YAML ${version}, and the reader takes only YAML 1.2` });
  return { document: first, faults, lineOf: (offset) => lineCounter.linePos(offset).line };
}

/** This function gives the line (from 1) of each item of a list node of the parser. An item with no range gets the line `fallback`. */
function itemLinesOf(node: unknown, lineOf: (offset: number) => number, fallback: number): number[] {
  if (!isSeq(node)) return [];
  return node.items.map((item) => (item !== null && typeof item === "object" && "range" in item && Array.isArray(item.range) ? lineOf(item.range[0] as number) : fallback));
}

/**
 * This function reads a workflow file with the YAML parser. The file name goes into the result. It does not throw: each
 * problem is a fault of the result. A file with a fault gives no trigger and no job.
 */
export function parseWorkflow(file: string, text: string): ParsedWorkflow {
  const { document: first, faults, lineOf } = oneDocument(text, "a workflow");
  const none: ParsedWorkflow = { file, name: file, triggers: [], inputs: {}, dispatchInputs: {}, filters: {}, permissions: null, env: {}, concurrency: null, secrets: [], jobs: [], lines: {}, faults };
  if (first === undefined || faults.length > 0) return none;
  try {
    const top: unknown = first.toJS();
    if (!isObject(top)) return none;
    const jobNodes = new Map<string, JobLines>();
    const jobsNode = first.get("jobs");
    if (isMap(jobsNode)) {
      for (const pair of jobsNode.items) {
        const at = isScalar(pair.key) ? pair.key.range?.[0] : undefined;
        if (at === undefined) continue;
        const steps = itemLinesOf(isMap(pair.value) ? pair.value.get("steps", true) : undefined, lineOf, lineOf(at));
        jobNodes.set(String((pair.key as { value: unknown }).value), { line: lineOf(at), lines: keyLinesOf(pair.value, lineOf), steps });
      }
    }
    const jobs = isObject(top["jobs"]) ? Object.entries(top["jobs"]).map(([id, job]) => parsedJob(id, job, jobNodes.get(id) ?? { line: 1, lines: {}, steps: [] }, defaultDirectoryOf(top))) : [];
    const secrets = secretsOf(top);
    if (jobs.some((job) => job.secrets.includes("inherit"))) secrets.add("inherit");
    const lines = keyLinesOf(first.contents, lineOf);
    return { file, name: optionalText(top["name"]) || file, triggers: triggersOf(top["on"]), inputs: triggerInputsOf(top["on"], "workflow_call"), dispatchInputs: triggerInputsOf(top["on"], "workflow_dispatch"), filters: filtersOf(top["on"]), permissions: permissionsOf(top), env: envOf(top), concurrency: concurrencyOf(top), secrets: [...secrets], jobs, lines, faults };
  } catch (error) {
    // The parser throws for too many aliases, and a deep value can stop the stack
    return { ...none, faults: [{ line: 1, column: 1, message: errorMessage(error) }] };
  }
}

/** The facts of an action file (`action.yml`) from the YAML parser. */
export interface ParsedAction {
  /** The file name, for example `.github/actions/pnpm-install/action.yml`. */
  readonly file: string;
  /** The value of `name`, or the file name. */
  readonly name: string;
  /** The value of `description`, or an empty text. */
  readonly description: string;
  /** The value of `runs.using`, for example `composite` or `node24`, or an empty text. */
  readonly using: string;
  /** The inputs of the action, by name, in the order of the file. */
  readonly inputs: Readonly<Record<string, ParsedInput>>;
  /** The steps of `runs.steps` of a composite action, in the order of the file. Another action has no steps. */
  readonly steps: readonly ParsedStep[];
  /** The faults of the file, as in {@link ParsedWorkflow}. A file with a fault gives no input and no step. */
  readonly faults: readonly YamlFault[];
}

/**
 * This function reads an action file with the YAML parser. The file name goes into the result. It does not throw: each
 * problem is a fault of the result. A composite action gives its steps in the same form as the steps of a workflow job.
 */
export function parseAction(file: string, text: string): ParsedAction {
  const { document, faults, lineOf } = oneDocument(text, "an action");
  const none: ParsedAction = { file, name: file, description: "", using: "", inputs: {}, steps: [], faults };
  if (document === undefined || faults.length > 0) return none;
  try {
    const top: unknown = document.toJS();
    if (!isObject(top)) return none;
    const runs = isObject(top["runs"]) ? top["runs"] : {};
    const using = optionalText(runs["using"]);
    const runsNode = document.get("runs", true);
    const stepLines = itemLinesOf(isMap(runsNode) ? runsNode.get("steps", true) : undefined, lineOf, 1);
    const steps = using === "composite" && Array.isArray(runs["steps"]) ? runs["steps"].map((step, index) => parsedStep(step, stepLines[index] ?? 1)) : [];
    return { file, name: optionalText(top["name"]) || file, description: optionalText(top["description"]), using, inputs: declaredInputs(top["inputs"]), steps, faults };
  } catch (error) {
    return { ...none, faults: [{ line: 1, column: 1, message: errorMessage(error) }] };
  }
}
