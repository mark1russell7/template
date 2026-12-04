/**
 * The rule `filtered-install`: a filtered `pnpm install` of a workspace package also selects the workspace packages that
 * it uses. The filter `--filter <name>` installs only the dependencies of the package. The install links each workspace
 * package that the package uses, but it does not install the dependencies of the linked package. Then an import in the linked
 * package fails with `ERR_MODULE_NOT_FOUND`. The selector `<name>...` also installs each workspace package that the
 * package uses, with its dependencies.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { byCode } from "../workspace.ts";
import { DEPENDENCY_FIELDS, specifiersOf, type Break, type PackageInfo, type Rule } from "../rule.ts";
import { WORKFLOW, indentOf, workflowLines } from "../workflow.ts";

/** A word or an operator of a shell script, with its place in the file. */
interface Token {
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
const OPERATORS = ";&|()`";

/**
 * This function gives the words and the operators of a line of a shell script, from the place `from` to the end of the
 * text. A quote that does not close goes to the end of the text. A `#` at the start of a word starts a comment. The
 * value `continues` tells that the line ends with a `\`, so the command continues on the next line.
 */
export function shellTokens(text: string, line: number, from = 0): { readonly tokens: Token[]; readonly continues: boolean } {
  const tokens: Token[] = [];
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
    if (OPERATORS.includes(char) && two !== "&>") {
      tokens.push({ text: char, operator: true, line, start: at, end: at + 1 });
      at += 1;
      continue;
    }
    const start = at;
    let word = "";
    while (at < text.length) {
      const next = text.charAt(at);
      if (next === " " || next === "\t" || (next === "$" && text.charAt(at + 1) === "(")) break;
      if (OPERATORS.includes(next) && !(next === "&" && (at === start || /[<>]/.test(text.charAt(at - 1))))) break;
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

/** A key at the start of a line of YAML, also after the `- ` of a list item. Group 1 is the name of the key. */
const KEY = /^\s*(?:-\s+)?["']?([A-Za-z_][\w.-]*)["']?:(?:\s+|$)/;

/** The keys whose value is a text for a person or for GitHub, not a command of the shell. */
const TEXT_KEYS: ReadonlySet<string> = new Set(["name", "description", "id", "if", "uses", "shell", "working-directory", "runs-on", "needs"]);

/** The words before a command that start the command or wait for it: `timeout 10m pnpm install`. */
const LAUNCHERS: ReadonlySet<string> = new Set(["!", "{", "if", "then", "elif", "else", "while", "until", "do", "time", "command", "exec", "env", "sudo", "nice", "nohup", "timeout", "xvfb-run", "corepack", "npx"]);

/** A word after a launcher: an option, a time or a count, or a variable of the environment (`CI=1`). */
const LAUNCHER_ARGUMENT = /^(?:-\S*|\d+(?:\.\d+)?[smhd]?|[A-Za-z_]\w*=.*)$/;

/** The command `pnpm`, also with a folder or a version: `./node_modules/.bin/pnpm`, `pnpm@11`. */
const PNPM = /^(?:\S*\/)?pnpm(?:@\S+)?$/;

/** The options of pnpm that take the next word as their value. A word after them is not the command of pnpm. */
const VALUE_OPTIONS: ReadonlySet<string> = new Set([
  "--filter", "-F", "--filter-prod", "--dir", "-C", "--reporter", "--loglevel", "--workspace-concurrency", "--test-pattern",
  "--changed-files-ignore-pattern", "--store-dir", "--virtual-store-dir", "--modules-dir", "--lockfile-dir",
]);

/** The commands of pnpm that install the dependencies of a workspace. */
const INSTALL_COMMANDS: ReadonlySet<string> = new Set(["install", "i"]);

/** The option `--filter=` before the selector in one word. */
const FILTER_EQUALS = "--filter=";

/** A selector of a filtered `pnpm install` in a workflow. */
export interface FilteredInstall {
  /** The line of the selector, from 1. */
  readonly line: number;
  /** The selector with no quotes, for example `@x/app` or `@x/app...`. */
  readonly selector: string;
  /** The place of the first character of the selector in its line, from 0, with its quotes. */
  readonly start: number;
  /** The place after the last character of the selector, with its quotes. */
  readonly end: number;
  /** The value `false` tells that a change of the selector needs a person. The selector is in a quoted YAML value, or in a word with other quotes. */
  readonly editable: boolean;
}

/** This function gives the selectors of the command `words` when it is a `pnpm install` with filters. */
function selectorsOf(words: readonly Token[], editable: boolean): FilteredInstall[] {
  let at = 0;
  while (at < words.length && !PNPM.test(words[at]?.text ?? "")) {
    const text = words[at]?.text ?? "";
    if (!LAUNCHERS.has(text) && !(at > 0 && LAUNCHER_ARGUMENT.test(text)) && !/^[A-Za-z_]\w*=/.test(text)) return [];
    at += 1;
  }
  const args = words.slice(at + 1);
  let command: string | undefined;
  const found: FilteredInstall[] = [];
  for (let index = 0; index < args.length; index++) {
    const word = args[index];
    if (word === undefined || word.text === "--") break;
    if (word.text === "--filter" || word.text === "-F") {
      const value = args[index + 1];
      if (value !== undefined) found.push({ line: value.line + 1, selector: value.text, start: value.start, end: value.end, editable });
      index += 1;
    } else if (word.text.startsWith(FILTER_EQUALS)) {
      found.push({ line: word.line + 1, selector: word.text.slice(FILTER_EQUALS.length), start: word.start + FILTER_EQUALS.length, end: word.end, editable });
    } else if (word.text.startsWith("-")) {
      if (command === undefined && VALUE_OPTIONS.has(word.text)) index += 1;
    } else command ??= word.text;
  }
  return command !== undefined && INSTALL_COMMANDS.has(command) ? found : [];
}

/** This function gives the selectors of each `pnpm install` with filters in the tokens of one command line. */
function installsOf(tokens: readonly Token[], editable: boolean): FilteredInstall[] {
  const found: FilteredInstall[] = [];
  let words: Token[] = [];
  for (const token of [...tokens, undefined]) {
    if (token !== undefined && !token.operator) {
      words.push(token);
      continue;
    }
    found.push(...selectorsOf(words, editable));
    words = [];
  }
  return found;
}

/** This function gives the end of the block of text under the key at the line `index`. The indent of a key after `- ` is the place of the key. */
function textEnd(lines: readonly string[], index: number): number {
  const line = lines[index] ?? "";
  const indent = line.length - line.trimStart().replace(/^-\s+/, "").length;
  let end = index + 1;
  while (end < lines.length && ((lines[end] ?? "").trim() === "" || indentOf(lines[end] ?? "") > indent)) end += 1;
  return end;
}

/**
 * This function gives the selector of each filtered `pnpm install` of a workflow (also `pnpm i` and
 * `pnpm --filter <selector> install`). It reads the value of each key, the lines of a block of text, and the commands
 * after `&&`, `;`, `|` and in `( )`. It reads a command that continues after a `\`. It does not read comments, or the
 * value of a key for a person or for GitHub (`name`, `if`).
 */
export function filteredInstalls(text: string): FilteredInstall[] {
  const lines = workflowLines(text);
  const found: FilteredInstall[] = [];
  let pending: Token[] = [];
  let editable = true;
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index] ?? "";
    let from = 0;
    let to = line.length;
    let quoted = false;
    if (pending.length === 0) {
      const key = KEY.exec(line);
      const value = key === null ? "" : line.slice(key[0].length).trimEnd();
      if (key !== null && TEXT_KEYS.has(key[1] ?? "")) {
        if (/^[|>]/.test(value)) index = textEnd(lines, index) - 1;
        continue;
      }
      if (key !== null) {
        from = key[0].length;
        const quote = value.charAt(0);
        if ((quote === '"' || quote === "'") && value.length > 1 && value.endsWith(quote)) {
          // A quoted YAML value: the command is between the quotes
          from += 1;
          to = from + value.length - 2;
          quoted = true;
        }
      } else from = /^\s*-\s+/.exec(line)?.[0].length ?? 0;
    }
    const { tokens, continues } = shellTokens(line.slice(0, to), index, from);
    pending.push(...tokens);
    editable &&= !quoted;
    if (continues) continue;
    found.push(...installsOf(pending, editable));
    pending = [];
    editable = true;
  }
  found.push(...installsOf(pending, editable));
  return found;
}

/** This function gives the selector `<name>...` in the quotes of the old selector, or in double quotes. It gives undefined for a selector in another form. */
export function dependencySelector(raw: string, name: string): string | undefined {
  if (raw === name) return `"${name}..."`;
  for (const quote of ['"', "'"]) if (raw === `${quote}${name}${quote}`) return `${quote}${name}...${quote}`;
  return undefined;
}

/** This function gives `text` with the selector `<name>...` in place of each selector of `installs` that a script can change. */
export function withDependencySelectors(text: string, installs: readonly FilteredInstall[]): string {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.split(/\r?\n/);
  // From the end of the file to its start, so each place stays correct
  for (const install of [...installs].sort((a, b) => b.line - a.line || b.start - a.start)) {
    const line = lines[install.line - 1] ?? "";
    const next = install.editable ? dependencySelector(line.slice(install.start, install.end), install.selector) : undefined;
    if (next !== undefined) lines[install.line - 1] = line.slice(0, install.start) + next + line.slice(install.end);
  }
  return lines.join(eol);
}

/** This function gives the workspace packages that each package of the workspace uses (a `workspace:` specifier), by the name of the package. */
export function workspaceUses(packages: readonly PackageInfo[]): Map<string, string[]> {
  const uses = new Map<string, string[]>();
  for (const pkg of packages) {
    const name = pkg.manifest["name"];
    if (typeof name !== "string" || uses.has(name)) continue;
    // pnpm also links a peer with a `workspace:` specifier, and the selector `<name>...` also follows peers
    const used = DEPENDENCY_FIELDS.flatMap((field) => specifiersOf(pkg.manifest, field).filter(([, spec]) => spec.startsWith("workspace:")).map(([dependency]) => dependency));
    uses.set(name, [...new Set(used)].sort(byCode));
  }
  return uses;
}

export const filteredInstall: Rule = {
  id: "filtered-install",
  title: 'A filtered `pnpm install` of a package that uses workspace packages selects them too: `--filter "<name>..."`, not `--filter <name>`.',
  reason:
    "The filter `--filter <name>` installs only the dependencies of the package. The install links each workspace package that the package uses, but does not install their dependencies. On 2026-12-03 a CI job of metrograph-labs/canon failed with `ERR_MODULE_NOT_FOUND` for this reason.",
  fix: 'Write the selector `"<name>..."`. It also installs each workspace package that the package uses, with its dependencies. `conventions fix` writes it.',
  sources: [
    {
      repo: "metrograph-labs/canon",
      rule: "ci",
      doc: "commit 14370f5 (2026-12-03): a job with a filter of one package failed with ERR_MODULE_NOT_FOUND in a linked workspace package. Two more workflows had the same filter.",
    },
    { repo: "client", rule: "event-fan-out", doc: 'commit 06088f9 (2026-11-04): each filtered install of the job selects "@procedures/client...", with the workspace packages that it uses' },
    { repo: "template", rule: "ci", doc: 'commit b73368d (2026-11-16): the install of the rules selects "@mark1russell7/conventions...", and the release build selects "<name>..." for each package' },
  ],
  options: {},
  failsFrom: "2026-12-21",
  check(context) {
    const files = context.gitFiles();
    if (files === undefined) return { skipped: "the root is not in a git repository" };
    const uses = workspaceUses([context.rootPackage, ...context.packages]);
    const breaks: Break[] = [];
    for (const file of files.filter((path) => WORKFLOW.test(path)).sort(byCode)) {
      let text: string;
      try {
        text = readFileSync(join(context.root, file), "utf8");
      } catch {
        continue;
      }
      const found = filteredInstalls(text).filter((install) => (uses.get(install.selector) ?? []).length > 0);
      if (found.length === 0) continue;
      const after = withDependencySelectors(text, found);
      const lines = text.split(/\r?\n/);
      for (const install of found) {
        const name = install.selector;
        const used = (uses.get(name) ?? []).join(", ");
        const raw = (lines[install.line - 1] ?? "").slice(install.start, install.end);
        const fixable = install.editable && dependencySelector(raw, name) !== undefined;
        breaks.push({
          file,
          line: install.line,
          message: `A pnpm install of ${file} has the filter ${name}, and ${name} uses the workspace packages ${used}. The install links them, but does not install their dependencies. Write "${name}...".`,
          ...(fixable ? { edits: [{ file, before: text, after }] } : {}),
        });
      }
    }
    return breaks;
  },
};
