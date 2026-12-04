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
import { WORKFLOW, indentOf, shellTokens, workflowLines, type ShellToken } from "../workflow.ts";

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

/** One `pnpm install` of a workflow or an action: a command of the shell, or the input `args` of the action `pnpm-install`. */
export interface InstallCommand {
  /** The line of the word `pnpm`, or of the key `args`, from 1. */
  readonly line: number;
  /** The words of the command from `pnpm`, with no quotes. */
  readonly words: readonly string[];
  /** The value `true` marks the input `args` of a step that uses the action `pnpm-install`. */
  readonly action: boolean;
  /** The selector of each filter of the install. */
  readonly selectors: readonly FilteredInstall[];
}

/** This function gives the install of the command `words`, or undefined when the command is not a `pnpm install`. */
function installOf(words: readonly ShellToken[], editable: boolean, action: boolean): InstallCommand | undefined {
  let at = 0;
  while (at < words.length && !PNPM.test(words[at]?.text ?? "")) {
    const text = words[at]?.text ?? "";
    if (!LAUNCHERS.has(text) && !(at > 0 && LAUNCHER_ARGUMENT.test(text)) && !/^[A-Za-z_]\w*=/.test(text)) return undefined;
    at += 1;
  }
  const pnpm = words[at];
  if (pnpm === undefined) return undefined;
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
  if (command === undefined || !INSTALL_COMMANDS.has(command)) return undefined;
  return { line: pnpm.line + 1, words: words.slice(at).map((word) => word.text), action, selectors: found };
}

/** This function gives each `pnpm install` in the tokens of one command line. */
function installsOf(tokens: readonly ShellToken[], editable: boolean): InstallCommand[] {
  const found: InstallCommand[] = [];
  let words: ShellToken[] = [];
  for (const token of [...tokens, undefined]) {
    if (token !== undefined && !token.operator) {
      words.push(token);
      continue;
    }
    const install = installOf(words, editable, false);
    if (install !== undefined) found.push(install);
    words = [];
  }
  return found;
}

/** The value of `uses` of a step with the action `pnpm-install` of the template, pinned or in a local folder. */
const PNPM_INSTALL_ACTION = /(?:^|\/)\.github\/actions\/pnpm-install(?:@|\/?\s*$|\/?\s+#)/;

/** The place of the key of a line: its indent, also after the `- ` of a list item. */
const keyPlace = (line: string): number => line.length - line.trimStart().replace(/^-\s+/, "").length;

/**
 * This function gives true when the key under `with` at the line `index` is an input of the action `pnpm-install`.
 * It reads the keys of the step before and after `with`.
 */
function inPnpmInstallStep(lines: readonly string[], index: number): boolean {
  const own = indentOf(lines[index] ?? "");
  let at = index - 1;
  while (at >= 0 && ((lines[at] ?? "").trim() === "" || indentOf(lines[at] ?? "") >= own)) at -= 1;
  const withLine = lines[at] ?? "";
  if (at < 0 || KEY.exec(withLine)?.[1] !== "with") return false;
  const step = keyPlace(withLine);
  const usesAction = (line: string): boolean => {
    const key = KEY.exec(line);
    return key?.[1] === "uses" && PNPM_INSTALL_ACTION.test(line.slice(key[0].length).replace(/^["']|["']\s*$/g, ""));
  };
  // The keys of the step before `with`, up to the `- ` of the step
  for (let back = at; back >= 0; back -= 1) {
    const line = lines[back] ?? "";
    if (line.trim() === "" || indentOf(line) > step) continue;
    if (keyPlace(line) !== step) break;
    if (usesAction(line)) return true;
    if (/^\s*-\s/.test(line)) break;
  }
  // The keys of the step after `with`, up to the next step
  for (let next = at + 1; next < lines.length; next += 1) {
    const line = lines[next] ?? "";
    if (line.trim() === "" || indentOf(line) > step) continue;
    if (indentOf(line) !== step || /^\s*-\s/.test(line)) break;
    if (usesAction(line)) return true;
  }
  return false;
}

/**
 * This function gives the install of the input `args` at the line `index`, or undefined for another key or step. The
 * action `pnpm-install` starts `pnpm install` with the words of the input.
 */
function actionInstall(lines: readonly string[], index: number, key: RegExpExecArray): InstallCommand | undefined {
  if (key[1] !== "args" || !inPnpmInstallStep(lines, index)) return undefined;
  const line = lines[index] ?? "";
  let from = key[0].length;
  let to = line.length;
  const value = line.slice(from).trimEnd();
  const quote = value.charAt(0);
  const quoted = (quote === '"' || quote === "'") && value.length > 1 && value.endsWith(quote);
  if (quoted) {
    from += 1;
    to = from + value.length - 2;
  }
  const at = { line: index, start: key[0].length, end: key[0].length, operator: false };
  const words = [{ ...at, text: "pnpm" }, { ...at, text: "install" }, ...shellTokens(line.slice(0, to), index, from).tokens.filter((token) => !token.operator)];
  return installOf(words, !quoted, true);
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
 * This function gives each `pnpm install` of a workflow or a composite action, also `pnpm i` and
 * `pnpm --filter <selector> install`. It also gives the input `args` of each step with the action `pnpm-install`. It
 * reads the value of each key, the lines of a block of text, and the commands after `&&`, `;`, `|` and in `( )`. It reads a command
 * that continues after a `\`. It does not read comments, or the value of a key for a person or for GitHub (`name`, `if`).
 */
export function pnpmInstallCommands(text: string): InstallCommand[] {
  const lines = workflowLines(text);
  const found: InstallCommand[] = [];
  let pending: ShellToken[] = [];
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
      const action = key === null ? undefined : actionInstall(lines, index, key);
      if (action !== undefined) {
        found.push(action);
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

/** This function gives the selector of each filtered `pnpm install` of a workflow, from {@link pnpmInstallCommands}. */
export function filteredInstalls(text: string): FilteredInstall[] {
  return pnpmInstallCommands(text).flatMap((install) => install.selectors);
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
