/**
 * The rule `test-files-run`: a runner of its package reads each file that looks like a test. A file named `store.unit.ts`
 * is in no list of `vitest`. The runner does not start it. Each check stays green with no test behind it.
 *
 * The rule compares two sets with no run. The first set is the files that git keeps with a name that looks like a test.
 * The second set is what the runners of the package read. It holds the globs of `include` and `exclude` in the config
 * of Vitest, and `testMatch` of Jest and of Playwright. It holds the globs of `node --test` and the default of each runner too.
 *
 * A look-alike file in no second set breaks the rule. The rule cannot read some runners: a function in the config, or
 * a list of projects in files. Such a runner gives "no read" with the packages, and no break.
 * The field `ignore` of the configuration is the list of exceptions. Each entry needs the reason of the field `reason`.
 * An entry that matches no break fails too, so an entry that is not true does not stay.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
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
  label,
});

const unreadable = (runner: RunnerName, base: string, label: string, reason: string): RunnerSpec => ({ runner, base, include: [], exclude: [], label, unreadable: reason });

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
  if (/\b(?:dir|root)\s*:/.test(text) || /\bmergeConfig\s*\(/.test(text)) return unreadable("vitest", base, where, "the config sets a root, a dir, or a merge");
  const include = readLists(text, "include");
  const exclude = readLists(text, "exclude");
  if (include.kind === "unreadable" || exclude.kind === "unreadable") return unreadable("vitest", base, where, "the include or the exclude of the config is not a list of strings");
  return makeSpec("vitest", base, include.kind === "list" ? include.items : VITEST_INCLUDE, exclude.kind === "list" ? exclude.items : VITEST_EXCLUDE, where);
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
  const text = withoutBlocks(stripJsoncComments(raw), ["coverage", "typecheck", "benchmark", "browser", "forceRerunTriggers"]);
  const where = `${label}, config ${config}`;
  const folder = dirOf(config);
  const projects = /\b(?:projects|workspace)\s*:\s*\[/.exec(text);
  if (projects === null) return [vitestTextSpec(folder, text, where)];
  // Each project is an object with its own include and exclude. A project by path or by name is not readable here.
  const list = balanced(text, projects.index + projects[0].length - 1);
  const items = list === undefined ? [] : topLevelItems(list.slice(1, -1));
  if (items.length === 0 || items.some((item) => !item.startsWith("{"))) return [unreadable("vitest", folder, where, "the config sets projects by path or by name")];
  return items.map((item, index) => vitestTextSpec(folder, item, `${where}, project ${index + 1}`));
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
  return makeSpec("node", base, globs.map((glob) => (glob.startsWith("/") ? glob.slice(1) : glob)), ["**/node_modules/**"], `${label}, patterns ${patterns.join(" ")}`);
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
  const breaks: Break[] = [];
  const unread = new Map<string, string>();
  for (const file of tracked.filter((path) => looksLikeTest(path, words)).sort(byCode)) {
    // The owner is the package with the longest folder; each runner of a package above it also starts in its folders
    const owners = packages.filter((info) => info.folder === "" || file.startsWith(`${info.folder}/`)).sort((a, b) => b.folder.length - a.folder.length);
    const owner = owners[0];
    if (owner === undefined) continue;
    const chain = owners.flatMap((info) => specsOf.get(info.folder) ?? []);
    if (chain.some((spec) => specReads(spec, file))) continue;
    const bad = chain.find((spec) => spec.unreadable !== undefined);
    const where = owner.folder === "" ? "the root" : owner.folder;
    if (chain.length === 0) {
      unread.set(where, "no script of the package or of a package above it starts a runner that the rule knows (vitest, jest, playwright, node --test)");
    } else if (bad !== undefined) {
      unread.set(where, `${bad.label}: ${bad.unreadable ?? ""}`);
    } else {
      const readers = [...new Set(chain.map((spec) => spec.label))].join("; ");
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
  fix: "Rename the file to the form that the runner reads (`*.test.ts`), or add its glob to `include` of the runner. A file that no runner must read goes in `ignore` of the rule, with its reason in `reason`: an entry that matches no break fails too.",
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
