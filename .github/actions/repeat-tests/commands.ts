// The pure part of the action repeat-tests: the test files of a change, and the command that runs each of them. It reads
// the scripts of package.json as the CI starts them, so a test file runs with the flags and the variables of its script.
import { matchesGlob } from "node:path";

/** The scripts of a `package.json`, by name. */
export type Scripts = Readonly<Record<string, string>>;

/** The function gives the scripts of the `package.json` of a folder, or `undefined` when the folder has none. */
export type ScriptsOf = (dir: string) => Scripts | undefined;

/** One command of a script that starts a test runner, with no test file in its arguments. */
export interface TestCommand {
  readonly runner: "vitest" | "node";
  /** The variables that the script sets in front of the command, each as `NAME=value`. */
  readonly env: readonly string[];
  /** The command and its flags. The test files go after them. */
  readonly argv: readonly string[];
  /** The test files that the script gives to `node --test`, as globs. An empty list takes each test file. */
  readonly globs: readonly string[];
}

/** The runs of one command in one folder. The files are relative to the folder. */
export interface Group {
  readonly dir: string;
  readonly command: TestCommand;
  readonly files: readonly string[];
}

const TEST_FILE = /\.(?:test|spec)\.[cm]?[jt]sx?$/u;

/**
 * This function gives the test files that a change adds or changes, from the text of `git diff --name-status -z -M`. A
 * file that only moves and a removed file are not in the list.
 */
export function changedTests(diff: string): string[] {
  const fields = diff.split("\0");
  const files: string[] = [];
  for (let index = 0; index + 1 < fields.length; ) {
    const status = fields[index] ?? "";
    const moved = /^[RC]/u.test(status);
    const path = fields[index + (moved ? 2 : 1)] ?? "";
    index += moved ? 3 : 2;
    if (/^[AM]$|^[RC](?!100$)/u.test(status) && TEST_FILE.test(path)) files.push(path);
  }
  return files.toSorted();
}

/** This function gives the simple commands of a shell text, each as its words. It reads quotes, and it expands nothing. */
export function shellCommands(text: string): string[][] {
  const commands: string[][] = [[]];
  for (const match of text.matchAll(/(?<end>&&|\|\||[;|&\n])|(?<word>(?:"(?:\\.|[^"\\])*"|'[^']*'|\\.|[^\s;|&"'\\])+)/gu)) {
    const { end, word } = match.groups ?? {};
    if (end !== undefined) commands.push([]);
    else if (word !== undefined) commands.at(-1)?.push(word.replace(/"((?:\\.|[^"\\])*)"|'([^']*)'|\\(.)/gu, (_, double?: string, single?: string, escaped?: string) => double?.replace(/\\(["\\$`])/gu, "$1") ?? single ?? escaped ?? ""));
  }
  return commands.filter((words) => words.length > 0);
}

/** A script that a command starts: in the same package, or in the packages of the workspace. */
interface Call {
  readonly name: string;
  readonly recursive: boolean;
}

/** The script that a command of a package manager starts, for example `pnpm -r run test` or `node --run test`. */
function callOf(words: readonly string[]): Call | undefined {
  const [program = "", ...rest] = words;
  if (program === "node") {
    const at = rest.indexOf("--run");
    const name = at < 0 ? undefined : rest[at + 1];
    return name === undefined ? undefined : { name, recursive: false };
  }
  if (!/^(?:pnpm|npm|yarn)$/u.test(program)) return undefined;
  let recursive = false;
  for (let index = 0; index < rest.length; index += 1) {
    const word = rest[index] ?? "";
    if (/^(?:-r|--recursive|--workspaces|-ws|--filter=.*)$/u.test(word)) recursive = true;
    else if (/^(?:--filter|-F|--workspace|-w)$/u.test(word) && !(program === "pnpm" && word === "-w")) {
      recursive = true;
      index += 1;
    } else if (word !== "run" && word !== "run-script" && !word.startsWith("-")) return { name: word, recursive };
  }
  return undefined;
}

const VARIABLE = /^[A-Za-z_]\w*=/u;
/** The flags of coverage. A floor of the coverage does not hold for the run of a few files. */
const COVERAGE = /^--(?:coverage|experimental-test-coverage|test-coverage)/u;

/** The test command of the words of a command, or `undefined` when they start no test runner that the action knows. */
function testCommandOf(words: readonly string[]): TestCommand | undefined {
  let start = 0;
  while (/^(?:cross-env|env)$/u.test(words[start] ?? "") || VARIABLE.test(words[start] ?? "")) start += 1;
  const env = words.slice(0, start).filter((word) => VARIABLE.test(word));
  let rest = words.slice(start);
  if (/^(?:pnpm|npm)$/u.test(rest[0] ?? "") && rest[1] === "exec") rest = rest.slice(rest[2] === "--" ? 3 : 2);
  else if (rest[0] === "npx") rest = rest.slice(1);

  const vitest = rest.findIndex((word) => /(?:^|\/)vitest(?:\.mjs)?$/u.test(word));
  if (vitest >= 0) {
    const args = rest.slice(vitest + 1);
    if (/^(?:bench|list|init|typecheck)$/u.test(args[0] ?? "")) return undefined;
    const flags = args.filter((word, index) => {
      if (/^(?:run|watch|dev|--run|--watch|-w)$/u.test(word) || COVERAGE.test(word)) return false;
      // A word after a flag can be its value, so only a word that is a test file or a glob of them goes
      return (args[index - 1] ?? "").startsWith("-") || !/[*]|\.(?:test|spec)\./u.test(word);
    });
    return { runner: "vitest", env, argv: [...rest.slice(0, vitest + 1), "run", ...flags], globs: [] };
  }
  if (/^(?:node|tsx)$/u.test(rest[0] ?? "") && rest.includes("--test")) {
    const isGlob = (word: string): boolean => !word.startsWith("-") && /[*]|\.(?:test|spec)\./u.test(word);
    return {
      runner: "node",
      env,
      argv: rest.filter((word) => !isGlob(word) && !COVERAGE.test(word)),
      globs: rest.filter(isGlob).map((word) => word.replace(/^\.\//u, "")),
    };
  }
  return undefined;
}

/** The test commands that some scripts of a package start, and the scripts that they start in the other packages. */
export interface Reach {
  readonly commands: readonly TestCommand[];
  readonly recursive: readonly string[];
}

/** This function follows the scripts `names` of a package through each script that they start. */
export function reachOf(scripts: Scripts, names: readonly string[]): Reach {
  const commands: TestCommand[] = [];
  const recursive = new Set<string>();
  const seen = new Set<string>();
  const follow = (name: string): void => {
    const text = scripts[name];
    if (text === undefined || seen.has(name)) return;
    seen.add(name);
    for (const words of shellCommands(text)) {
      const command = testCommandOf(words);
      const call = callOf(words);
      if (command !== undefined) commands.push(command);
      else if (call?.recursive === true) recursive.add(call.name);
      else if (call !== undefined) follow(call.name);
    }
  };
  for (const name of names) follow(name);
  return { commands, recursive: [...recursive] };
}

/** The folders of a file, from its own folder up to the folder below the root. The root is ".". */
function foldersOf(file: string): string[] {
  const parts = file.split("/").slice(0, -1);
  return parts.map((_, index) => parts.slice(0, parts.length - index).join("/"));
}

/**
 * This function gives the groups of the test files: for each file, the first package up the folders whose scripts run it
 * in the CI. `names` has the scripts of the root that the CI starts. `recursive` has the scripts that run in each package
 * when the root does not have them. `rest` has the files that no script runs.
 */
export function planRuns(files: readonly string[], scriptsOf: ScriptsOf, names: readonly string[], recursive: readonly string[]): { groups: Group[]; rest: string[] } {
  const rootScripts = scriptsOf(".") ?? {};
  const root = reachOf(rootScripts, names);
  const inPackages = [...new Set([...root.recursive, ...names.filter((name) => rootScripts[name] === undefined && recursive.includes(name))])];
  const groups = new Map<string, { dir: string; command: TestCommand; files: string[] }>();
  const rest: string[] = [];
  for (const file of files) {
    const places = [...foldersOf(file).map((dir) => ({ dir, commands: reachOf(scriptsOf(dir) ?? {}, inPackages).commands })), { dir: ".", commands: root.commands }];
    let found = false;
    for (const { dir, commands } of places) {
      const local = dir === "." ? file : file.slice(dir.length + 1);
      const matches = commands.filter(({ globs }) => globs.length === 0 || globs.some((glob) => matchesGlob(local, glob)));
      for (const command of matches) {
        const key = JSON.stringify([dir, command]);
        const group = groups.get(key) ?? { dir, command, files: [] };
        group.files.push(local);
        groups.set(key, group);
      }
      found = matches.length > 0;
      if (found) break;
    }
    if (!found) rest.push(file);
  }
  return { groups: [...groups.values()], rest };
}
