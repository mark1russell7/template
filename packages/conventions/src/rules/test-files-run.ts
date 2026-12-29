/**
 * The rule `test-files-run`: a runner of its package reads each file that looks like a test. A file named `store.unit.ts`
 * is in no list of `vitest`. The runner does not start it. Each check stays green with no test behind it.
 *
 * The rule compares two sets with no run. The first set is the files that git keeps with a name that looks like a test.
 * The second set is what the runners of the package read. It holds the globs of `include` and `exclude` in the config
 * of Vitest, and `testMatch` of Jest and of Playwright. It holds the globs of `node --test` and the default of each runner too.
 * It also holds each file that a script of a package starts by its name (`node src/e2e/browser.e2e.ts`).
 *
 * A look-alike file in no second set breaks the rule. The rule cannot read some runners: a function in the config, or
 * a list of projects in files. Such a runner gives "no read" with the packages, and no break.
 * The field `ignore` of the configuration is the list of exceptions. Each entry needs the reason of the field `reason`.
 * An entry that matches no break fails too, so an entry that is not true does not stay.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { escapeRegExp } from "@mark1russell7/text";
import { byCode, globToRegExp } from "../workspace.ts";
import { inFolder, rootAndCodePackages, stripJsoncComments, type Break, type Manifest, type PackageInfo, type Rule, type RuleContext } from "../rule.ts";

/**
 * The words after a dot, before the extension, that make a file name look like a test (`store.unit.ts`).
 * A `-test` ending is not one, because it names a rule file too (for example `tsconfig-test.ts`).
 */
export const LOOK_ALIKE_WORDS: readonly string[] = ["test", "tests", "spec", "specs", "unit", "e2e", "integration"];

/** The source extensions of a test file. */
const SCRIPT = /\.[cm]?[jt]sx?$/;

/** A folder that holds files that look like tests as data, or output that a tool wrote. */
const DATA_FOLDER = /(?:^|\/)(?:node_modules|dist|build|coverage|fixtures?|__fixtures__|testdata)\//;

/** This function tells if the name of a file looks like a test: a word of `words` after a `.`, before the extension. */
export function looksLikeTest(path: string, words: readonly string[] = LOOK_ALIKE_WORDS): boolean {
  if (!SCRIPT.test(path) || path.endsWith(".d.ts") || path.endsWith(".d.mts") || path.endsWith(".d.cts") || DATA_FOLDER.test(path)) return false;
  const name = path.slice(path.lastIndexOf("/") + 1).replace(SCRIPT, "");
  return words.some((word) => name.length > word.length + 1 && name.endsWith(`.${word}`));
}

/** The runners that the rule reads. */
export type RunnerName = "vitest" | "jest" | "playwright" | "node";

/** What one start of a runner reads. A spec with a `reason` is a runner that the rule cannot read. */
export interface RunnerSpec {
  readonly runner: RunnerName;
  /** The folder of the globs, relative to the root of the repository with `/`. The root is `""`. */
  readonly base: string;
  /** The files that the runner takes, as tests of globs relative to `base`. */
  readonly include: readonly RegExp[];
  /** The files that the runner leaves out. */
  readonly exclude: readonly RegExp[];
  /** The globs of `include` and of `exclude` as the config has them, for a message. */
  readonly lists: { readonly include: readonly string[]; readonly exclude: readonly string[] };
  /** The text of the spec for a message: the runner and where its globs come from. */
  readonly label: string;
  /** Why the rule cannot read this runner, or undefined. */
  readonly unreadable?: string;
}

/** This function makes the glob of a runner into a regular expression. It reads `?(a|b)` and `@(a|b)` of extended globs. */
export function runnerGlob(glob: string): RegExp {
  let text = glob.replace(/^\.\//, "");
  let before: string;
  do {
    before = text;
    text = text
      .replace(/\?\(([^()]*)\)/g, (_all, parts: string) => `{,${parts.split("|").join(",")}}`)
      .replace(/@\(([^()]*)\)/g, (_all, parts: string) => `{${parts.split("|").join(",")}}`);
  } while (text !== before);
  return globToRegExp(text);
}

/** The extensions of the code that a runner reads, as one group of a glob. */
const EXT = "{js,mjs,cjs,jsx,ts,mts,cts,tsx}";

/** The default `include` of Vitest. */
const VITEST_INCLUDE = [`**/*.{test,spec}.${EXT}`];
/** The default `exclude` of Vitest, without the folders of the cache and of the version control. */
const VITEST_EXCLUDE = ["**/node_modules/**", "**/dist/**", "**/cypress/**", "**/.{idea,git,cache,output,temp}/**"];
/** The default `testMatch` of Jest. */
const JEST_INCLUDE = [`**/__tests__/**/*.${EXT}`, `**/*.{test,spec}.${EXT}`];
/** The default `testMatch` of Playwright. */
const PLAYWRIGHT_INCLUDE = [`**/*.{spec,test}.${EXT}`];
/** The default patterns of `node --test`. */
const NODE_INCLUDE = [`**/*.test.${EXT}`, `**/*-test.${EXT}`, `**/*_test.${EXT}`, `**/test-*.${EXT}`, `**/test.${EXT}`, `**/test/**/*.${EXT}`];

const makeSpec = (runner: RunnerName, base: string, include: readonly string[], exclude: readonly string[], label: string): RunnerSpec => ({
  runner,
  base,
  include: include.map(runnerGlob),
  exclude: exclude.map(runnerGlob),
  lists: { include, exclude },
  label,
});

const unreadable = (runner: RunnerName, base: string, label: string, reason: string): RunnerSpec => ({ runner, base, include: [], exclude: [], lists: { include: [], exclude: [] }, label, unreadable: reason });

/** The result of a read of one key of a config. */
type ListRead = { readonly kind: "absent" } | { readonly kind: "list"; readonly items: readonly string[] } | { readonly kind: "unreadable" };

const QUOTED = /"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|`([^`$\\]*)`/g;

/** This function gives the text of `text` from `open` (an opening bracket) to its closing bracket, with the strings kept. It gives undefined when the bracket does not close. */
function balanced(text: string, open: number): string | undefined {
  const pairs: Record<string, string> = { "[": "]", "{": "}" };
  const start = text.charAt(open);
  const end = pairs[start];
  if (end === undefined) return undefined;
  let depth = 0;
  let quote = "";
  for (let at = open; at < text.length; at++) {
    const char = text.charAt(at);
    if (quote !== "") {
      if (char === "\\") at++;
      else if (char === quote) quote = "";
    } else if (char === '"' || char === "'" || char === "`") quote = char;
    else if (char === start) depth++;
    else if (char === end && --depth === 0) return text.slice(open, at + 1);
  }
  return undefined;
}

/** This function removes the blocks `key: { ... }` from a config. The block `coverage` has its own `include`. The runner does not use it to find tests. */
function withoutBlocks(text: string, keys: readonly string[]): string {
  let result = text;
  for (const key of keys) {
    const pattern = new RegExp(`\\b${key}\\s*:\\s*\\{`, "g");
    let match = pattern.exec(result);
    while (match !== null) {
      const open = match.index + match[0].length - 1;
      const block = balanced(result, open);
      if (block === undefined) break;
      result = `${result.slice(0, match.index)}${result.slice(open + block.length)}`;
      pattern.lastIndex = match.index;
      match = pattern.exec(result);
    }
  }
  return result;
}

/** The blocks of a Vitest config that have an `include` or an `exclude` of their own. No one of them finds tests. */
const OTHER_BLOCKS = ["coverage", "typecheck", "benchmark", "browser", "css", "optimizeDeps", "optimizer", "esbuild", "oxc", "forceRerunTriggers"];

/** This function reads each list of strings under `key` in a config, with one value as a list too. A list with something else than strings is unreadable. */
function readLists(source: string, key: string): ListRead {
  // `...configDefaults.exclude` is the default list of Vitest
  const text = source.replace(/\.\.\.\s*configDefaults\.(include|exclude)\b/g, (_all, name: string) => (name === "include" ? VITEST_INCLUDE : VITEST_EXCLUDE).map((glob) => JSON.stringify(glob)).join(", "));
  const pattern = new RegExp(`\\b${key}\\s*:\\s*`, "g");
  const items: string[] = [];
  let found = false;
  let match = pattern.exec(text);
  while (match !== null) {
    found = true;
    const at = match.index + match[0].length;
    const char = text.charAt(at);
    let literals: string;
    if (char === "[") {
      const list = balanced(text, at);
      if (list === undefined) return { kind: "unreadable" };
      literals = list.slice(1, -1);
    } else literals = /^(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`[^`$\\]*`)/.exec(text.slice(at))?.[0] ?? "";
    if (literals === "") return { kind: "unreadable" };
    // Nothing but strings, commas and white space may stay in the list
    if (literals.replace(QUOTED, "").replace(/[\s,]/g, "") !== "") return { kind: "unreadable" };
    for (const quoted of literals.matchAll(QUOTED)) items.push(quoted[1] ?? quoted[2] ?? quoted[3] ?? "");
    match = pattern.exec(text);
  }
  return found ? { kind: "list", items } : { kind: "absent" };
}

/** The names of the config files of each runner, in the order that the runner looks for them. */
const CONFIG_NAMES: Readonly<Record<"vitest" | "jest" | "playwright", readonly string[]>> = {
  vitest: ["vitest.config", "vite.config"],
  jest: ["jest.config"],
  playwright: ["playwright.config"],
};
const CONFIG_EXTENSIONS = ["ts", "mts", "cts", "js", "mjs", "cjs"] as const;

/** This function gives the path of the config of a runner in `base`, or undefined. The set `files` tells which files exist. */
function configIn(runner: keyof typeof CONFIG_NAMES, base: string, files: ReadonlySet<string>): string | undefined {
  for (const name of CONFIG_NAMES[runner]) for (const ext of CONFIG_EXTENSIONS) if (files.has(inFolder(base, `${name}.${ext}`))) return inFolder(base, `${name}.${ext}`);
  return undefined;
}

/** The words of a command that can stand before the runner: a package runner, an option of it, or an environment variable. */
const LAUNCHERS = new Set(["pnpm", "npm", "npx", "yarn", "bunx", "exec", "run", "dlx", "x", "cross-env", "env", "time", "node", "tsx"]);

/** This function gives the words of one command of a script, without quotes. */
function words(command: string): string[] {
  return command.split(/\s+/).filter((word) => word !== "").map((word) => word.replace(/^(["'])(.*)\1$/, "$2"));
}

/** This function gives the commands of a script, split at `&&`, `||`, `;` and `|`. */
function commandsOf(script: string): string[][] {
  return script.split(/&&|\|\||;|\|/).map(words).filter((list) => list.length > 0);
}

/** This function gives the index of the runner word in a command, or -1. Only a launcher or an environment variable can stand before it. */
function runnerAt(command: readonly string[], nameAt: (word: string) => boolean): number {
  const at = command.findIndex(nameAt);
  if (at < 0) return -1;
  return command.slice(0, at).every((word) => LAUNCHERS.has(word) || word.startsWith("-") || /^[A-Za-z_][A-Za-z0-9_]*=/.test(word)) ? at : -1;
}

/** This function gives the value of the option `names` of a command (`--config x`, `--config=x`, `-c x`), or undefined. */
function optionValue(command: readonly string[], names: readonly string[]): string | undefined {
  for (let at = 0; at < command.length; at++) {
    const word = command[at] ?? "";
    for (const name of names) {
      if (word === name) return command[at + 1];
      if (word.startsWith(`${name}=`)) return word.slice(name.length + 1);
    }
  }
  return undefined;
}

/** This function tells if a command has one of the options. */
const hasOption = (command: readonly string[], names: readonly string[]): boolean => command.some((word) => names.some((name) => word === name || word.startsWith(`${name}=`)));

/** This function gives the folder part of a path relative to a base: the config folder for a config file. */
const dirOf = (path: string): string => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");

/** This function joins and cleans a relative path against a base folder. A path that leaves the root gives undefined. */
function joinPath(base: string, path: string): string | undefined {
  const parts = (base === "" ? [] : base.split("/")).slice();
  for (const part of path.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      if (parts.length === 0) return undefined;
      parts.pop();
    } else parts.push(part);
  }
  return parts.join("/");
}

/** The facts that the reading of the runners needs. */
interface Reading {
  readonly files: ReadonlySet<string>;
  /** This function gives the text of a file of the repository, or undefined. */
  text(path: string): string | undefined;
}

/** This function splits the text of a list at the commas of its first level. */
function topLevelItems(list: string): string[] {
  const items: string[] = [];
  let depth = 0;
  let quote = "";
  let from = 0;
  for (let at = 0; at < list.length; at++) {
    const char = list.charAt(at);
    if (quote !== "") {
      if (char === "\\") at++;
      else if (char === quote) quote = "";
    } else if (char === '"' || char === "'" || char === "`") quote = char;
    else if (char === "[" || char === "{" || char === "(") depth++;
    else if (char === "]" || char === "}" || char === ")") depth--;
    else if (char === "," && depth === 0) {
      items.push(list.slice(from, at).trim());
      from = at + 1;
    }
  }
  items.push(list.slice(from).trim());
  return items.filter((item) => item !== "");
}

/** This function reads the `include` and the `exclude` of one config text (a config, or one inline project) into a spec. */
function vitestTextSpec(base: string, text: string, where: string): RunnerSpec {
  if (ROOT.test(text) || /\bmergeConfig\s*\(/.test(text)) return unreadable("vitest", base, where, "the config sets a root, a dir, or a merge");
  const include = readLists(text, "include");
  const exclude = readLists(text, "exclude");
  if (include.kind === "unreadable" || exclude.kind === "unreadable") return unreadable("vitest", base, where, "the include or the exclude of the config is not a list of strings");
  return makeSpec("vitest", base, include.kind === "list" ? include.items : VITEST_INCLUDE, exclude.kind === "list" ? exclude.items : VITEST_EXCLUDE, where);
}

/** The setting that moves the root of a runner. */
const ROOT = /\b(?:dir|root)\s*:/;

/**
 * This function takes the call `mergeConfig(base, defineConfig({ ... }))` out of a config when the base has no key for the tests.
 * The base is a file of the repository, for example `vite.config.ts`. The lists of the config are then the lists of the runner.
 */
function withoutPlainMerge(reading: Reading, config: string, text: string): string {
  const call = /\bmergeConfig\s*\(\s*([A-Za-z_$][\w$]*)\s*,\s*(?=defineConfig\s*\(\s*\{|\{)/.exec(text);
  if (call === null) return text;
  const from = new RegExp(`\\bimport\\s+${escapeRegExp(call[1] ?? "")}\\s*(?:,\\s*\\{[^}]*\\}\\s*)?from\\s+["'](\\.{1,2}/[^"']+)["']`).exec(text)?.[1];
  const path = from === undefined ? undefined : joinPath(dirOf(config), from);
  const file = path === undefined ? undefined : [path, ...CONFIG_EXTENSIONS.map((ext) => `${path}.${ext}`)].find((name) => reading.files.has(name));
  const base = file === undefined ? undefined : reading.text(file);
  if (base === undefined) return text;
  const plain = stripJsoncComments(base);
  if (/\btest\s*:|\bmergeConfig\b/.test(plain) || ROOT.test(withoutBlocks(plain, OTHER_BLOCKS))) return text;
  return `${text.slice(0, call.index)}(${text.slice(call.index + call[0].length)}`;
}

/** This function reads the config of Vitest into the specs of its projects, or one spec for a config with no projects. */
function vitestSpecs(reading: Reading, base: string, command: readonly string[], at: number): RunnerSpec[] {
  const rest = command.slice(at + 1);
  const sub = rest.find((word) => !word.startsWith("-"));
  const label = `vitest in ${base === "" ? "the root" : base}`;
  if (sub === "bench" || sub === "typecheck") return [unreadable("vitest", base, label, "a command that does not run the tests")];
  if (hasOption(rest, ["--dir", "--root", "-r", "--project", "--workspace", "--config-root"])) return [unreadable("vitest", base, label, "the command changes the root or the project of the runner")];
  const given = optionValue(rest, ["--config", "-c"]);
  const config = given === undefined ? configIn("vitest", base, reading.files) : joinPath(base, given);
  if (config === undefined) return [makeSpec("vitest", base, VITEST_INCLUDE, VITEST_EXCLUDE, `${label}, with the default globs`)];
  const raw = reading.text(config);
  if (raw === undefined) return [unreadable("vitest", base, label, `the config ${config} has no text`)];
  const text = withoutPlainMerge(reading, config, withoutBlocks(stripJsoncComments(raw), OTHER_BLOCKS));
  const where = `${label}, config ${config}`;
  const projects = /\b(?:projects|workspace)\s*:\s*\[/.exec(text);
  // The globs start in the folder of the command, also with --config <folder>/<file>
  if (projects === null) return [vitestTextSpec(base, text, where)];
  // A project is an object with its own include and exclude, or a glob of folders that each have a config
  const open = projects.index + projects[0].length - 1;
  const list = balanced(text, open);
  const items = list === undefined ? [] : topLevelItems(list.slice(1, -1));
  const isFolder = (item: string): boolean => /^(["'])[^"'\\]+\1$/.test(item) && !/\.[cm]?[jt]s.$/.test(item);
  if (list === undefined || items.length === 0 || items.some((item) => !item.startsWith("{") && !isFolder(item))) return [unreadable("vitest", base, where, "the config sets projects by a file or by a name")];
  const shared = `${text.slice(0, projects.index)}${text.slice(open + list.length)}`;
  const inline = items.flatMap((item, index) => (item.startsWith("{") ? [vitestTextSpec(base, /\bextends\s*:\s*true\b/.test(item) ? `${item} ${shared}` : item, `${where}, project ${index + 1}`)] : []));
  const globs = items.filter(isFolder).map((item) => item.slice(1, -1).replace(/^(!?)\.\//, "$1"));
  // A string that matches no folder is the root itself, or a name. Its files are not known, so the rule has no read of them.
  const lost = globs.find((glob) => !glob.startsWith("!") && projectFolders(reading, base, [glob]).length === 0);
  const folders = projectFolders(reading, base, globs).flatMap((folder) => vitestSpecs(reading, folder, ["vitest"], 0));
  const specs = [...inline, ...folders, ...(lost === undefined ? [] : [unreadable("vitest", base, where, `the project "${lost}" of the config matches no folder`)])];
  return specs.length > 0 ? specs : [unreadable("vitest", base, where, "the projects of the config match no folder")];
}

/** This function gives the folders of the projects that the globs of a config name. A glob with `!` takes folders out. */
function projectFolders(reading: Reading, base: string, globs: readonly string[]): string[] {
  const clean = (glob: string): RegExp => runnerGlob(glob.replace(/\/$/, ""));
  const take = globs.filter((glob) => !glob.startsWith("!")).map(clean);
  const leave = globs.filter((glob) => glob.startsWith("!")).map((glob) => clean(glob.slice(1)));
  const folders = new Set<string>();
  for (const file of reading.files) for (let folder = dirOf(file); folder !== base && folder !== ""; folder = dirOf(folder)) folders.add(folder);
  return [...folders].filter((folder) => {
    if (base !== "" && !folder.startsWith(`${base}/`)) return false;
    const relative = base === "" ? folder : folder.slice(base.length + 1);
    return take.some((glob) => glob.test(relative)) && !leave.some((glob) => glob.test(relative));
  }).sort(byCode);
}

/** This function reads the config of Jest, or the field `jest` of a package, into a spec. */
function jestSpec(reading: Reading, base: string, command: readonly string[], manifest: Manifest): RunnerSpec {
  const label = `jest in ${base === "" ? "the root" : base}`;
  const given = optionValue(command, ["--config", "-c"]);
  const config = given === undefined ? configIn("jest", base, reading.files) : joinPath(base, given);
  let text: string | undefined;
  if (config !== undefined) text = reading.text(config);
  else if (typeof manifest["jest"] === "object" && manifest["jest"] !== null) text = JSON.stringify(manifest["jest"]);
  if (text === undefined) return makeSpec("jest", base, JEST_INCLUDE, [], `${label}, with the default globs`);
  if (/\b(?:testRegex|projects|roots|rootDir|testPathIgnorePatterns|testPathPattern)\b/.test(text)) return unreadable("jest", base, label, "the config sets a regular expression, projects, roots or ignore patterns");
  const match = readLists(stripJsoncComments(text), "testMatch");
  if (match.kind === "unreadable") return unreadable("jest", base, label, "the testMatch of the config is not a list of strings");
  return makeSpec("jest", config === undefined ? base : dirOf(config), match.kind === "list" ? match.items : JEST_INCLUDE, [], `${label}, config ${config ?? "package.json"}`);
}

/** This function reads the config of Playwright into a spec. */
function playwrightSpec(reading: Reading, base: string, command: readonly string[]): RunnerSpec {
  const label = `playwright in ${base === "" ? "the root" : base}`;
  const given = optionValue(command, ["--config", "-c"]);
  const config = given === undefined ? configIn("playwright", base, reading.files) : joinPath(base, given);
  const raw = config === undefined ? undefined : reading.text(config);
  if (raw === undefined) return makeSpec("playwright", base, PLAYWRIGHT_INCLUDE, [], `${label}, with the default globs`);
  const text = stripJsoncComments(raw);
  const where = `${label}, config ${config ?? ""}`;
  if (/\btestIgnore\b|\btestMatch\s*:\s*\//.test(text)) return unreadable("playwright", base, where, "the config sets testIgnore or a regular expression");
  const match = readLists(text, "testMatch");
  if (match.kind === "unreadable") return unreadable("playwright", base, where, "the testMatch of the config is not a list of strings");
  const dir = /\btestDir\s*:\s*(?:"([^"]*)"|'([^']*)')/.exec(text);
  if (/\btestDir\s*:/.test(text) && dir === undefined) return unreadable("playwright", base, where, "the testDir of the config is not a string");
  const testDir = joinPath(dirOf(config ?? ""), dir?.[1] ?? dir?.[2] ?? ".");
  if (testDir === undefined) return unreadable("playwright", base, where, "the testDir leaves the repository");
  return makeSpec("playwright", testDir, match.kind === "list" ? match.items : PLAYWRIGHT_INCLUDE, [], where);
}

/** The options of `node --test` that take the next word as their value. */
const NODE_VALUE_OPTIONS = new Set(["--import", "--require", "-r", "--loader", "--experimental-loader", "--test-reporter", "--test-reporter-destination", "--test-name-pattern", "--test-skip-pattern", "--test-concurrency", "--test-timeout", "--test-shard", "--conditions", "-C", "--env-file", "--test-isolation"]);

/** This function reads the globs of one `node --test` command into a spec. */
function nodeSpec(base: string, command: readonly string[]): RunnerSpec {
  const label = `node --test in ${base === "" ? "the root" : base}`;
  const start = command.indexOf("--test");
  const patterns: string[] = [];
  for (let at = start + 1; at < command.length; at++) {
    const word = command[at] ?? "";
    if (NODE_VALUE_OPTIONS.has(word)) at++;
    else if (!word.startsWith("-")) patterns.push(word);
  }
  if (patterns.some((pattern) => /[$`()]/.test(pattern))) return unreadable("node", base, label, "a pattern with a shell expansion");
  if (patterns.length === 0) return makeSpec("node", base, NODE_INCLUDE, ["**/node_modules/**"], `${label}, with the default patterns`);
  // A word with no glob character and no extension is a folder: node reads each file under it
  const globs = patterns.map((pattern) => (/[*?{[]/.test(pattern) || /\.[cm]?[jt]sx?$/.test(pattern) ? pattern : `${pattern.replace(/\/$/, "")}/**/*`));
  return makeSpec("node", base, globs.map((glob) => (glob.startsWith("/") ? glob.slice(1) : glob)), ["**/node_modules/**"], label);
}

/** This function gives the specs of the runners that the scripts of a package start. */
export function specsOfPackage(reading: Reading, info: Pick<PackageInfo, "folder" | "manifest">): RunnerSpec[] {
  const scripts = info.manifest["scripts"];
  if (typeof scripts !== "object" || scripts === null) return [];
  const specs: RunnerSpec[] = [];
  for (const script of Object.values(scripts as Record<string, unknown>)) {
    if (typeof script !== "string") continue;
    for (const command of commandsOf(script)) {
      const vitest = runnerAt(command, (word) => word === "vitest" || /\/vitest(?:\.m?js)?$/.test(word));
      if (vitest >= 0) {
        specs.push(...vitestSpecs(reading, info.folder, command, vitest));
        continue;
      }
      if (runnerAt(command, (word) => word === "jest" || /\/jest(?:\.js)?$/.test(word)) >= 0) {
        specs.push(jestSpec(reading, info.folder, command, info.manifest));
        continue;
      }
      const playwright = runnerAt(command, (word) => word === "playwright");
      if (playwright >= 0 && command[playwright + 1] === "test") {
        specs.push(playwrightSpec(reading, info.folder, command));
        continue;
      }
      if (command.includes("--test") && command.some((word) => word === "node" || word === "tsx" || word.endsWith("/node"))) specs.push(nodeSpec(info.folder, command));
    }
  }
  return specs;
}

/** The programs that start one file of code. */
const PROGRAMS = new Set(["node", "tsx", "ts-node", "bun", "deno", "electron"]);
/** The words of a program that stand before the name of the file, for example `deno run`. The word `watch` is not one: see `WATCH`. */
const PROGRAM_WORDS = new Set(["run"]);
/** The options that start a file again after each change. A person uses such a command at work, so it runs no test. */
const WATCH = /^--watch(?:-path)?(?:=|$)/;
/** The names of the scripts that a person uses at work, for example `dev` and `dev:store`. */
const WORK_SCRIPT = /^(?:dev|debug|watch)(?:[:._-]|$)/;
/** The keys of a build config that name the files to build. */
const ENTRY_KEY = /\b(?:entry|entryPoints|input)\s*:\s*(?=(.))/g;
/** The programs that build files from the entries of a config, each with the name of its config. */
const BUILDERS: ReadonlyMap<string, string> = new Map(["tsdown", "tsup", "rollup", "vite", "esbuild", "webpack"].map((name) => [name, `${name}.config`]));

/** This function gives the file that a command starts with a program, as the command names it, or undefined. */
function programFile(command: readonly string[]): string | undefined {
  if (command.includes("--test") || command.some((word) => WATCH.test(word))) return undefined;
  // A launcher such as xvfb-run has options of its own, so the program is the first word of the list at any place
  let at = command.findIndex((word) => PROGRAMS.has(word)) + 1;
  if (at === 0) return undefined;
  for (; at < command.length; at++) {
    const word = command[at] ?? "";
    if (NODE_VALUE_OPTIONS.has(word)) at++;
    else if (!word.startsWith("-") && !PROGRAM_WORDS.has(word)) return SCRIPT.test(word) ? word : undefined;
  }
  return undefined;
}

/** This function gives the config of a build command, or undefined for a different command. */
function buildConfig(reading: Reading, base: string, command: readonly string[]): string | undefined {
  const at = runnerAt(command, (word) => BUILDERS.has(word));
  if (at < 0) return undefined;
  const given = optionValue(command.slice(at + 1), ["--config", "-c"]);
  if (given !== undefined) return joinPath(base, given);
  const name = BUILDERS.get(command[at] ?? "") ?? "";
  return CONFIG_EXTENSIONS.map((ext) => inFolder(base, `${name}.${ext}`)).find((path) => reading.files.has(path));
}

/** This function gives the strings of the entries of a build config. A string of a different key, for example `exclude`, is no entry. */
function buildEntries(config: string): string[] {
  const text = stripJsoncComments(config);
  return [...text.matchAll(ENTRY_KEY)].flatMap((key) => {
    const at = key.index + key[0].length;
    const value = key[1] === "[" || key[1] === "{" ? balanced(text, at) : /^(?:"[^"]*"|'[^']*')/.exec(text.slice(at))?.[0];
    return [...(value ?? "").matchAll(QUOTED)].map((quoted) => quoted[1] ?? quoted[2] ?? quoted[3] ?? "");
  });
}

/**
 * This function gives the files that the scripts of a package start by their names. A script can also build a file first
 * and then start the output (`tsdown -c e2e.config.ts && electron build/capture.js`). The entries of that config count too.
 * A script for work (`dev`, `debug`, `watch`) and a command with `--watch` do not count.
 */
export function startedFiles(reading: Reading, info: Pick<PackageInfo, "folder" | "manifest">): string[] {
  const scripts = info.manifest["scripts"];
  if (typeof scripts !== "object" || scripts === null) return [];
  const started: string[] = [];
  for (const [name, script] of Object.entries(scripts as Record<string, unknown>)) {
    if (typeof script !== "string" || WORK_SCRIPT.test(name)) continue;
    const commands = commandsOf(script);
    const paths = commands.map(programFile).flatMap((file) => (file === undefined ? [] : [joinPath(info.folder, file)])).filter((path) => path !== undefined);
    started.push(...paths.filter((path) => reading.files.has(path)));
    // A file that git does not keep is the output of a build
    if (paths.every((path) => reading.files.has(path))) continue;
    for (const command of commands) {
      const config = buildConfig(reading, info.folder, command);
      const text = config === undefined ? undefined : reading.text(config);
      if (config === undefined || text === undefined) continue;
      for (const path of buildEntries(text)) {
        const entry = joinPath(dirOf(config), path);
        if (entry !== undefined && reading.files.has(entry)) started.push(entry);
      }
    }
  }
  return started;
}

/** This function tells if the file is in the folder of the runner. */
const covers = (spec: RunnerSpec, file: string): boolean => spec.base === "" || file.startsWith(`${spec.base}/`);

/** This function tells why a runner in the folder of the file does not read it. An `exclude` takes the file out, or no glob of `include` takes it. */
function missOf(spec: RunnerSpec, file: string): string {
  const relative = spec.base === "" ? file : file.slice(spec.base.length + 1);
  const taken = spec.include.some((test) => test.test(relative)) ? spec.exclude.findIndex((test) => test.test(relative)) : -1;
  if (taken >= 0) return `${spec.label}, whose exclude \`${spec.lists.exclude[taken] ?? ""}\` takes the file out`;
  return `${spec.label}, whose list is ${spec.lists.include.map((glob) => `\`${glob}\``).join(", ")}`;
}

/** This function tells if a spec reads the file: a glob of `include` matches the path, and no glob of `exclude` does. Each path is relative to the base. */
export function specReads(spec: RunnerSpec, file: string): boolean {
  if (spec.unreadable !== undefined) return false;
  let relative = file;
  if (spec.base !== "") {
    if (!file.startsWith(`${spec.base}/`)) return false;
    relative = file.slice(spec.base.length + 1);
  }
  return spec.include.some((test) => test.test(relative)) && !spec.exclude.some((test) => test.test(relative));
}

/** The result of the read of a repository. */
export interface Scan {
  readonly breaks: readonly Break[];
  /** The packages whose look-alike files the rule could not compare, each with its reason. */
  readonly unread: readonly string[];
}

/** This function compares the files that look like tests with the specs of the runners, for each package. */
export function scanTestFiles(context: RuleContext, words: readonly string[]): Scan | { readonly skipped: string } {
  const tracked = context.gitFiles();
  if (tracked === undefined) return { skipped: "the root is not in a git repository" };
  const reading: Reading = {
    files: new Set(tracked),
    text(path) {
      try {
        return readFileSync(join(context.root, path), "utf8");
      } catch {
        return undefined;
      }
    },
  };
  const packages = rootAndCodePackages(context);
  const specsOf = new Map<string, RunnerSpec[]>(packages.map((info) => [info.folder, specsOfPackage(reading, info)]));
  const started = new Set(packages.flatMap((info) => startedFiles(reading, info)));
  const breaks: Break[] = [];
  const unread = new Map<string, string>();
  for (const file of tracked.filter((path) => looksLikeTest(path, words)).sort(byCode)) {
    // The owner is the package with the longest folder; each runner of a package above it also starts in its folders
    const owners = packages.filter((info) => info.folder === "" || file.startsWith(`${info.folder}/`)).sort((a, b) => b.folder.length - a.folder.length);
    const owner = owners[0];
    if (owner === undefined || started.has(file)) continue;
    const chain = owners.flatMap((info) => specsOf.get(info.folder) ?? []);
    if (chain.some((spec) => specReads(spec, file))) continue;
    // A runner that starts in a different folder, for example a project of another package, tells nothing of this file
    const bad = chain.find((spec) => spec.unreadable !== undefined && covers(spec, file));
    const where = owner.folder === "" ? "the root" : owner.folder;
    if (chain.length === 0) {
      unread.set(where, "no script of the package or of a package above it starts a runner that the rule knows (vitest, jest, playwright, node --test)");
    } else if (bad !== undefined) {
      unread.set(where, `${bad.label}: ${bad.unreadable ?? ""}`);
    } else {
      const elsewhere = new Set(chain.filter((spec) => !covers(spec, file)).map((spec) => spec.base)).size;
      const readers = [...new Set(chain.filter((spec) => covers(spec, file)).map((spec) => missOf(spec, file))), ...(elsewhere === 0 ? [] : [`the runners of ${elsewhere} other folder${elsewhere === 1 ? "" : "s"}`])].join("; ");
      breaks.push({ file, message: `${file} looks like a test, and no runner reads it. The runners are: ${readers}.` });
    }
  }
  return { breaks, unread: [...unread].map(([where, why]) => `${where} (${why})`) };
}

export const testFilesRun: Rule = {
  id: "test-files-run",
  title: "Each file that looks like a test is read by a test runner of its package.",
  reason:
    "A file for example `store.unit.ts` is in no list of the runner of its package, which reads `*.test.ts` only. The runner never starts the file, and each check stays green with no test behind it. A false green stays for days, because no run shows the gap.",
  fix: "Rename the file to the form that the runner reads (`*.test.ts`), or add its glob to `include` of the runner. A file that a script of the package starts by its name is read too. A file that no runner must read goes in `ignore` of the rule, with its reason in `reason`: an entry that matches no break fails too.",
  sources: [
    { repo: "vex", rule: "lane-test-files-read", doc: "tools/mutation/load-check.ts: each test file on the disk that the selection of Vitest leaves out fails the check, unless an allow list states why, and a stale entry fails too" },
    { repo: "client", rule: "e2e-files-read-by-a-job", doc: "packages/server/vitest.config.ts: the files of e2e/ are in no list of the script test, and only a CI job starts them with a second config" },
    { repo: "rigor", rule: "fixture-tests-read-by-no-runner", doc: "packages/mutation/test/stryker: sample projects with *.test.ts files that the runner of the package does not read" },
  ],
  options: {
    words: { type: "strings", default: LOOK_ALIKE_WORDS, description: "The words before the extension that make a file name look like a test." },
  },
  failsFrom: "2027-01-05",
  check(context, options) {
    const result = scanTestFiles(context, options["words"] as readonly string[]);
    return "skipped" in result ? result : result.breaks;
  },
  noRead(context, options) {
    const result = scanTestFiles(context, options["words"] as readonly string[]);
    if ("skipped" in result || result.unread.length === 0) return undefined;
    return `the runner of ${result.unread.length} package${result.unread.length === 1 ? "" : "s"} is not readable with no run: ${result.unread.join("; ")}`;
  },
};
