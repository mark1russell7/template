/**
 * The rule `job-install`: a job that starts a script of the repository with `node` installs the dependencies first,
 * when the script imports a package. A job starts at a clean checkout with no `node_modules` folder. The script then
 * fails with `ERR_MODULE_NOT_FOUND` at its first import of a package. The job is red.
 *
 * The rule reads each `run` step in the order of the steps. It finds a `node` command with a file that git keeps. The
 * file has the type `.js`, `.mjs`, `.cjs`, `.ts`, `.mts` or `.cts`. The rule reads the imports of that file, and of the
 * files that it imports with a relative path. An import of a package has a specifier that is not a relative path, not
 * `node:` and not a module of Node.js. A flag that loads a module, for example `--import`, counts as an import too.
 *
 * An earlier step in the job can install. It starts `pnpm install`, `npm ci`, `yarn install` or `bun install`. It can
 * also use an action that the rule does not know. Such an action can install, so the rule does not read inside it.
 */
import { readFileSync } from "node:fs";
import { builtinModules } from "node:module";
import { join, normalize, posix } from "node:path";
import { byCode } from "../workspace.ts";
import type { Break, Rule } from "../rule.ts";
import { WORKFLOW, parseWorkflow, shellTokens, type ParsedJob, type ParsedStep } from "../workflow.ts";
import { maskText } from "./no-raw-loop.ts";

/** The most files that the rule reads from one script and its relative imports. */
const MAX_FILES = 100;

/** The file types that Node.js starts. */
const SCRIPT = /\.(?:[cm]?[jt]s)$/;

/** The actions that do not install the dependencies of the repository, with no pin. Any other action can install. */
const NO_INSTALL: ReadonlySet<string> = new Set([
  "actions/checkout",
  "actions/setup-node",
  "actions/upload-artifact",
  "actions/github-script",
  "pnpm/action-setup",
  "mark1russell7/template/.github/actions/setup-pnpm",
  "mark1russell7/template/.github/actions/env-json",
  "mark1russell7/template/.github/actions/setup-cue",
]);

/** The words before a command that start the command or wait for it. */
const LAUNCHERS: ReadonlySet<string> = new Set(["!", "{", "if", "then", "elif", "else", "while", "until", "do", "time", "command", "exec", "env", "sudo", "nice", "nohup", "timeout"]);

/** The options of `node` that take the next word as their value. */
const VALUE_OPTIONS: ReadonlySet<string> = new Set([
  "--import", "-r", "--require", "--loader", "--experimental-loader", "--env-file", "--conditions", "-C", "--title", "--stack-size", "--max-old-space-size",
  "--test-reporter", "--test-reporter-destination", "--test-name-pattern", "--test-concurrency", "--test-timeout",
]);

/** The options of `node` that take a script of their own: the command has no file. */
const INLINE_OPTIONS: ReadonlySet<string> = new Set(["-e", "--eval", "-p", "--print", "-c", "--check", "-i", "--interactive"]);

/** The options of `node` that load a module. The value of the option is an import of the script. */
const LOAD_OPTIONS: ReadonlySet<string> = new Set(["--import", "-r", "--require", "--loader", "--experimental-loader"]);

/** The package managers whose install command the rule knows. */
const MANAGER = /^(?:\S*\/)?(pnpm|npm|yarn|bun)(?:@\S+)?$/;

/** The commands of a package manager that install the dependencies. A word of `yarn` with no command also installs. */
const INSTALL_COMMANDS: ReadonlySet<string> = new Set(["install", "i", "ci", "add"]);

/** The options of a package manager, before its command, that take the next word as their value. */
const MANAGER_VALUE_OPTIONS: ReadonlySet<string> = new Set(["--filter", "-F", "--dir", "-C", "--prefix", "--cwd"]);

/** One command of a `run` step, as its words. */
interface Command {
  readonly words: readonly string[];
}

/** This function gives the commands of a shell script: a new line, `;`, `&`, `|`, `&&`, `||`, `(`, `)` and `$(` end a command. */
export function commandsOf(script: string): Command[] {
  const commands: Command[] = [];
  let words: string[] = [];
  const end = (): void => {
    if (words.length > 0) commands.push({ words });
    words = [];
  };
  const joined = script.replace(/\\\r?\n/g, " ");
  joined.split(/\r?\n/).forEach((line, index) => {
    for (const token of shellTokens(line, index).tokens) {
      if (token.operator) end();
      else words.push(token.text);
    }
    end();
  });
  return commands;
}

/** This function gives the words of a command after the launchers and the assignments (`CI=1`) at its start. */
function afterLaunchers(words: readonly string[]): readonly string[] {
  let at = 0;
  while (at < words.length) {
    const word = words[at] ?? "";
    if (LAUNCHERS.has(word) || /^[A-Za-z_]\w*=/.test(word)) {
      at += 1;
      // A time or an option after `timeout`, `nice` or `env`
      while (at < words.length && /^(?:-\S*|\d+(?:\.\d+)?[smhd]?)$/.test(words[at] ?? "") && word !== "env") at += 1;
    } else break;
  }
  return words.slice(at);
}

/** This function tells if the command installs the dependencies of the repository with a package manager. */
export function installs(words: readonly string[]): boolean {
  let rest = afterLaunchers(words);
  if (rest[0] === "corepack") rest = rest.slice(1);
  const manager = MANAGER.exec(rest[0] ?? "")?.[1];
  if (manager === undefined) return false;
  const args = rest.slice(1);
  let command: string | undefined;
  for (let at = 0; at < args.length && command === undefined; at++) {
    const word = args[at] ?? "";
    if (!word.startsWith("-")) command = word;
    else if (MANAGER_VALUE_OPTIONS.has(word)) at += 1;
  }
  if (command === undefined) return manager === "yarn";
  return INSTALL_COMMANDS.has(command) && !(manager === "npm" && command === "add");
}

/** A `node` command that starts a file of the repository. */
export interface NodeScript {
  /** The file, as the command gives it. */
  readonly file: string;
  /** The modules that the options `--import` and `-r` load. */
  readonly loads: readonly string[];
}

/** This function gives the file of a `node` command, or undefined for another command, for an inline script or for a file with an expression. */
export function nodeScript(words: readonly string[]): NodeScript | undefined {
  const rest = afterLaunchers(words);
  if (!/^(?:\S*\/)?node$/.test(rest[0] ?? "")) return undefined;
  const loads: string[] = [];
  for (let at = 1; at < rest.length; at++) {
    const word = rest[at] ?? "";
    if (word === "--") continue;
    if (INLINE_OPTIONS.has(word)) return undefined;
    if (word.startsWith("-")) {
      const [name = "", inline] = word.split("=", 2);
      if (LOAD_OPTIONS.has(name)) {
        const value = inline ?? rest[at + 1];
        if (value !== undefined) loads.push(value);
      }
      if (inline === undefined && VALUE_OPTIONS.has(name)) at += 1;
      continue;
    }
    if (!SCRIPT.test(word) || /[$*{}]/.test(word)) return undefined;
    return { file: word, loads };
  }
  return undefined;
}

/** This function gives the name of the package of an import specifier, or undefined for a relative path or a module of Node.js. */
export function packageOf(specifier: string): string | undefined {
  if (specifier === "" || /^(?:\.|\/|#|node:|data:|file:|https?:|npm:|jsr:)/.test(specifier)) return undefined;
  const parts = specifier.split("/");
  const name = specifier.startsWith("@") ? parts.slice(0, 2).join("/") : (parts[0] ?? "");
  if (builtinModules.includes(specifier) || builtinModules.includes(name)) return undefined;
  return name;
}

/**
 * The forms of an import, up to the first quote of the specifier: `import x from "p"`, `import "p"`, `export * from "p"`, `import("p")`
 * and `require("p")`. A form matches the text of `maskText`, so an import in a string or in a comment does not match.
 */
const IMPORTS: readonly { readonly form: RegExp; readonly call: boolean }[] = [
  { form: /\b(?:import|export)\s+(?!type\b)[^;"'`]*?\bfrom\s*["']/g, call: false },
  { form: /\bimport\s*["']/g, call: false },
  { form: /\b(?:import|require)\s*\(\s*["']/g, call: true },
];

/** This function gives the specifier of each import in the text of a file. It does not read a comment or the text of a string, and it skips `import type`. */
export function importsOf(text: string): string[] {
  // The mask keeps each quote at its place, so an offset in the mask is the same offset in the text.
  const mask = maskText(text, { expressions: true });
  const found: string[] = [];
  for (const { form, call } of IMPORTS) {
    for (const match of mask.matchAll(form)) {
      const start = match.index + match[0].length;
      const end = mask.indexOf(mask[start - 1] ?? "", start);
      // A specifier with more than one part, for example `import("a" + name)`, names no package that the rule can read.
      if (end < 0 || (call && !/^\s*[,)]/.test(mask.slice(end + 1)))) continue;
      found.push(text.slice(start, end));
    }
  }
  return found;
}

/** The extensions that a relative import can name, for the import `./a.js` of a file `a.ts` too. */
const EXTENSIONS: readonly string[] = [".ts", ".mts", ".cts", ".js", ".mjs", ".cjs"];

/** This function gives the file that a relative import names, or undefined when git keeps none. */
export function resolveImport(from: string, specifier: string, files: ReadonlySet<string>): string | undefined {
  const base = posix.normalize(posix.join(posix.dirname(from), specifier));
  const stem = base.replace(/\.(?:[cm]?[jt]s)$/, "");
  const candidates = [base, ...EXTENSIONS.map((extension) => `${stem}${extension}`), ...EXTENSIONS.map((extension) => `${base}/index${extension}`)];
  return candidates.find((candidate) => files.has(candidate));
}

/**
 * This function gives the first package that a script needs. It gives undefined when the script imports no package,
 * and the files that it imports with a relative path import none. The text of a file comes from `read`.
 */
export function neededPackage(file: string, loads: readonly string[], files: ReadonlySet<string>, read: (path: string) => string | undefined): string | undefined {
  for (const load of loads) {
    const name = packageOf(load);
    if (name !== undefined) return name;
  }
  const seen = new Set<string>();
  const queue = [file];
  while (queue.length > 0 && seen.size < MAX_FILES) {
    const current = queue.shift() as string;
    if (seen.has(current)) continue;
    seen.add(current);
    const text = read(current);
    if (text === undefined) continue;
    for (const specifier of importsOf(text)) {
      const name = packageOf(specifier);
      if (name !== undefined) return name;
      if (specifier.startsWith(".")) {
        const next = resolveImport(current, specifier, files);
        if (next !== undefined) queue.push(next);
      }
    }
  }
  return undefined;
}

/** A job step that starts a script with an import of a package and has no install before it. */
export interface MissingInstall {
  /** The line of the step, from 1. */
  readonly line: number;
  /** The id of the job. */
  readonly job: string;
  /** The script file in the repository. */
  readonly script: string;
  /** The package that the script imports. */
  readonly package: string;
}

/** This function tells if a step can install the dependencies: an action that the rule does not know. */
function mayInstall(step: ParsedStep): boolean {
  return step.uses !== "" && !NO_INSTALL.has(step.uses.replace(/@.*$/, "").trim());
}

/** This function finds the file of the path of a command. It tries the folder of the job, the folder of each `cd`, and the root. */
function locate(path: string, folders: readonly string[], files: ReadonlySet<string>): string | undefined {
  for (const folder of folders) {
    const candidate = posix.normalize(posix.join(folder, path.replace(/^\.\//, "")));
    if (files.has(candidate)) return candidate;
  }
  return undefined;
}

/**
 * This function gives each `run` step of the job that starts a script with an import of a package, when no earlier step
 * installs. A step that installs before the `node` command in its own script counts. `files` is the set of the files that git
 * keeps, and `read` gives the text of one of them.
 */
export function missingInstalls(job: ParsedJob, files: ReadonlySet<string>, read: (path: string) => string | undefined): MissingInstall[] {
  const found: MissingInstall[] = [];
  let installed = false;
  for (const step of job.steps) {
    if (mayInstall(step)) installed = true;
    if (step.run === "") continue;
    const base = job.defaultDirectory === "" ? "." : job.defaultDirectory;
    const folders = [base, "."];
    for (const command of commandsOf(step.run)) {
      const words = afterLaunchers(command.words);
      if (words[0] === "cd" && words[1] !== undefined) {
        folders.unshift(posix.normalize(posix.join(base, words[1])));
        continue;
      }
      if (installs(command.words)) {
        installed = true;
        continue;
      }
      const script = nodeScript(command.words);
      if (script === undefined || installed) continue;
      const file = locate(script.file, folders, files);
      if (file === undefined) continue;
      const name = neededPackage(file, script.loads, files, read);
      if (name !== undefined) found.push({ line: step.line, job: job.id, script: file, package: name });
    }
  }
  return found;
}

export const jobInstall: Rule = {
  id: "job-install",
  title: "A job that starts a script with an import of a package installs the dependencies before the script.",
  reason:
    "A job starts at a clean checkout with no node_modules folder. A script that imports a package then fails with ERR_MODULE_NOT_FOUND. On 2026-11-26 the summary job of a pull request of grafana-infra ran a script that imports a package of the template, with no install step, and failed in CI.",
  fix: "Add a step `uses: mark1russell7/template/.github/actions/pnpm-install@<commit>` before the step that starts the script, or use a script that imports only modules of Node.js.",
  sources: [
    { repo: "grafana-infra", rule: "ci", doc: "pull request 109 (2026-11-26): the summary job ran a TypeScript script that imports @mark1russell7/text, with no install step, and failed" },
    { repo: "private", rule: "bug-leaves-class-probe", doc: "a decision of direction: each fault leaves a probe of its class. The case is the summary job of 2026-11-26." },
  ],
  options: {},
  failsFrom: "2027-01-05",
  check(context) {
    const files = context.gitFiles();
    if (files === undefined) return { skipped: "the root is not in a git repository" };
    const kept = new Set(files.map((path) => normalize(path).split("\\").join("/")));
    const read = (path: string): string | undefined => {
      try {
        return readFileSync(join(context.root, path), "utf8");
      } catch {
        return undefined;
      }
    };
    const breaks: Break[] = [];
    for (const file of files.filter((path) => WORKFLOW.test(path)).sort(byCode)) {
      const text = read(file);
      if (text === undefined) continue;
      for (const job of parseWorkflow(file, text).jobs) {
        for (const miss of missingInstalls(job, kept, read)) {
          breaks.push({
            file,
            line: miss.line,
            message: `${file} starts ${miss.script} in the job ${miss.job}, and the script imports the package ${miss.package}, but no step before it installs the dependencies. The job has no node_modules folder, so the import fails. Add the action pnpm-install of the template before the step.`,
          });
        }
      }
    }
    return breaks;
  },
};
