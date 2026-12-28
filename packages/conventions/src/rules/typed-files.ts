/**
 * The rule `typed-files`: each TypeScript file that git keeps is in a tsconfig that a `typecheck`
 * script examines.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, join, relative, resolve } from "node:path";
import { byCode } from "../workspace.ts";
import { inheritedOption, optionPath } from "../tsconfig.ts";
import {
  codePackages,
  inFolder,
  lineOf,
  readJsonc,
  type Break,
  type Edit,
  type PackageInfo,
  type Rule,
} from "../rule.ts";

/** A TypeScript source: `.ts`, `.tsx`, `.mts` or `.cts`, and not a declaration file. */
const TYPESCRIPT = /\.(?:[cm]?ts|tsx)$/;
const DECLARATION = /\.d\.(?:[cm]?ts|tsx)$/;

/** The compilers that read `-p <config>` (or `tsconfig.json` without it). */
const COMPILERS = new Set(["tsc", "tsgo", "vue-tsc"]);

/** This function gives the commands of a script: its parts between `&&`, `||`, `;`, `|` and parentheses, each as words. */
function commandsOf(script: string): string[][] {
  return script
    .split(/&&|\|\||[;|()]/)
    .map((part) =>
      part
        .trim()
        .split(/\s+/)
        .filter((word) => word !== ""),
    )
    .filter((words) => words.length > 0);
}

/** The last part of a path of a command (`node_modules/.bin/tsc` gives `tsc`). */
const commandName = (word: string): string =>
  word.slice(word.lastIndexOf("/") + 1);

/** This function gives the configs that one `tsc` command examines, from the words after the command. */
function compilerConfigs(words: readonly string[]): string[] {
  const configs: string[] = [];
  let named = false;
  for (let index = 0; index < words.length; index++) {
    const word = words[index] as string;
    if (word === "-p" || word === "--project") {
      const next = words[index + 1];
      if (next !== undefined) configs.push(next);
      named = true;
      index++;
    } else if (word.startsWith("-p=") || word.startsWith("--project=")) {
      configs.push(word.slice(word.indexOf("=") + 1));
      named = true;
    } else if (word === "-b" || word === "--build") {
      named = true;
      let more = 0;
      while (
        words[index + 1] !== undefined &&
        !(words[index + 1] as string).startsWith("-")
      ) {
        configs.push(words[index + 1] as string);
        index++;
        more++;
      }
      if (more === 0) configs.push("tsconfig.json");
    }
  }
  if (!named) configs.push("tsconfig.json");
  return configs;
}

/** This function gives the configs that one `typecheck` script examines, relative to the folder of the package. */
export function configsOfScript(script: string): string[] {
  const configs: string[] = [];
  for (const words of commandsOf(script)) {
    const at = words.findIndex(
      (word) =>
        COMPILERS.has(commandName(word)) ||
        commandName(word) === "svelte-check",
    );
    if (at < 0) continue;
    const rest = words.slice(at + 1);
    if (commandName(words[at] as string) !== "svelte-check") {
      configs.push(...compilerConfigs(rest));
      continue;
    }
    for (let index = 0; index < rest.length; index++) {
      const word = rest[index] as string;
      if (word === "--tsconfig" && rest[index + 1] !== undefined)
        configs.push(rest[index + 1] as string);
      else if (word.startsWith("--tsconfig="))
        configs.push(word.slice("--tsconfig=".length));
    }
  }
  return configs.map((config) => config.replace(/^["']|["']$/g, ""));
}

/** The package managers whose `run <script>` (or `<script>`) starts another script of the same package. */
const MANAGERS = new Set(["pnpm", "npm", "yarn", "bun"]);
/** The options that start the script in other packages: the rule reads those packages on their own. */
const OTHER_PACKAGES =
  /^(?:-r|--recursive|-F|--filter(?:=.*)?|--workspaces?|-w|-ws)$/;

/**
 * This function gives the text of the script `name` and of each script of the same package that it
 * starts (`pnpm run typecheck:scripts`), once each.
 */
export function scriptsOf(
  scripts: Readonly<Record<string, unknown>>,
  name: string,
  seen: Set<string> = new Set(),
): string[] {
  const text = scripts[name];
  if (typeof text !== "string" || seen.has(name)) return [];
  seen.add(name);
  const texts = [text];
  for (const part of text.split(/&&|\|\||[;|]/)) {
    const words = part.trim().split(/\s+/);
    if (
      !MANAGERS.has(words[0] ?? "") ||
      words.some((word) => OTHER_PACKAGES.test(word))
    )
      continue;
    const rest = words.slice(1).filter((word) => !word.startsWith("-"));
    const next =
      rest[0] === "run" || rest[0] === "run-script" ? rest[1] : rest[0];
    if (next !== undefined) texts.push(...scriptsOf(scripts, next, seen));
  }
  return texts;
}

/** The compiler of the repository or of this package: the path of `bin/tsc`, and the `require` of its place. */
export interface Compiler {
  readonly tsc: string;
  readonly require: NodeJS.Require;
}

/** This function finds `typescript` of the repository, or of this package. */
export function findCompiler(root: string): Compiler | undefined {
  for (const from of [join(root, "package.json"), import.meta.url]) {
    try {
      const require = createRequire(from);
      const tsc = join(
        dirname(require.resolve("typescript/package.json")),
        "bin",
        "tsc",
      );
      if (existsSync(tsc)) return { tsc, require };
    } catch {
      // Try the next place
    }
  }
  return undefined;
}

/** This function gives the files of the program of one config (`tsc --listFilesOnly`), or the error of tsc. The paths of an error start at `root`. */
export function listFiles(
  tsc: string,
  config: string,
  root?: string,
): { readonly files: readonly string[] } | { readonly error: string } {
  const result = spawnSync(
    process.execPath,
    [tsc, "-p", config, "--listFilesOnly"],
    { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, ...(root === undefined ? {} : { cwd: root }) },
  );
  const lines = (result.stdout ?? "")
    .split(/\r?\n/)
    .filter((line) => line.trim() !== "");
  if (result.status !== 0)
    return {
      error:
        (result.stderr || result.stdout || `exit ${String(result.status)}`)
          .trim()
          .split(/\r?\n/)[0] ?? "",
    };
  return { files: lines.map((line) => line.trim()) };
}

/** A fault that the compiler tells for a config or for a source file of its program. */
interface CompilerDiagnostic {
  readonly fileName?: string | undefined;
  /** The place in the file, in UTF-16 units from 0. It is -1 for a fault with no file. */
  readonly pos: number;
  readonly code: number;
  /** The value 0 is a warning, and 1 is an error. */
  readonly category: number;
  readonly text: string;
}

/** The part of a program of TypeScript 7 that the rule uses. */
interface CompilerProgram {
  getSourceFileNames(): readonly string[];
  getConfigFileParsingDiagnostics(): readonly CompilerDiagnostic[];
  getSyntacticDiagnostics(): readonly CompilerDiagnostic[];
  getProgramDiagnostics(): readonly CompilerDiagnostic[];
}

/** The projects to open and to close in a snapshot of the compiler. */
interface SnapshotChange {
  readonly openProjects: readonly string[];
  readonly closeProjects?: readonly string[];
}

/** A snapshot of `typescript/unstable/sync`, the entry of TypeScript 7.0. */
interface UnstableSnapshot {
  getProject(config: string): { readonly program: CompilerProgram } | undefined;
  dispose(): void;
}

/** A snapshot of `typescript/sync`, the entry from TypeScript 7.1. */
interface StableSnapshot {
  getConfiguredProject(config: string): { readonly program: CompilerProgram } | undefined;
  update(change: SnapshotChange): StableSnapshot;
  dispose(): void;
}

/** One process of the compiler. It keeps one project open at a time, so its memory is the memory of one program. */
interface CompilerSession {
  /**
   * When true, a program whose only faults are parse errors gives its files. The rule always read TypeScript 7.0 in this
   * way. With each other version, it gives the parse error of `tsc`.
   */
  readonly takesParseErrors: boolean;
  /** This function closes the last project, opens the project of a config, and gives its program. */
  open(config: string): CompilerProgram | undefined;
  close(): void;
}

/** This function gives the change that opens the project of `config` in place of the project of `last`. */
const changeTo = (config: string, last: string | undefined): SnapshotChange => ({
  openProjects: [config],
  ...(last === undefined ? {} : { closeProjects: [last] }),
});

/** This function opens a session with the entry of TypeScript 7.1 and later. It throws when the compiler has no such entry. */
function stableSession(compiler: Compiler, root: string): CompilerSession {
  const { API } = compiler.require("typescript/sync") as {
    API: new (options: { cwd: string }) => { createSnapshot(change: SnapshotChange): StableSnapshot; close(): void };
  };
  const api = new API({ cwd: root });
  let last: string | undefined;
  let snapshot: StableSnapshot | undefined;
  return {
    takesParseErrors: false,
    open(config) {
      const before = snapshot;
      const change = changeTo(config, last);
      snapshot = before === undefined ? api.createSnapshot(change) : before.update(change);
      last = config;
      before?.dispose();
      return snapshot.getConfiguredProject(config)?.program;
    },
    close: () => api.close(),
  };
}

/** This function opens a session with the entry of TypeScript 7.0. It throws when the compiler has no such entry. */
function unstableSession(compiler: Compiler, root: string): CompilerSession {
  const { API } = compiler.require("typescript/unstable/sync") as {
    API: new (options: { cwd: string }) => { updateSnapshot(change: SnapshotChange): UnstableSnapshot; close(): void };
  };
  const api = new API({ cwd: root });
  let last: string | undefined;
  let snapshot: UnstableSnapshot | undefined;
  return {
    takesParseErrors: true,
    open(config) {
      const before = snapshot;
      snapshot = api.updateSnapshot(changeTo(config, last));
      last = config;
      before?.dispose();
      return snapshot.getProject(config)?.program;
    },
    close: () => api.close(),
  };
}

/**
 * This function starts the compiler one time for all the configs, or gives undefined when it cannot. TypeScript before 7
 * has no such entry, and Node.js before 22.12 cannot load it with `require`. TypeScript 7.1 changed the name of the
 * entry, so the function tries the two names. The compiler collects its garbage more often (`GOGC`), because it reads
 * many programs in turn. With 24 configs, the peak was 1.3 GB in place of 1.8 GB. One start of `tsc` for the largest of
 * them has a peak of 1.1 GB.
 */
function openSession(compiler: Compiler, root: string): CompilerSession | undefined {
  const before = process.env["GOGC"];
  process.env["GOGC"] = before ?? "50";
  try {
    for (const session of [stableSession, unstableSession]) {
      try {
        return session(compiler, root);
      } catch {
        // The compiler does not have this entry: try the next one
      }
    }
    return undefined;
  } finally {
    if (before === undefined) delete process.env["GOGC"];
    else process.env["GOGC"] = before;
  }
}

/**
 * This function gives the text of a fault in the form of the first line of `tsc`. A fault with a file starts with the
 * file from `root`, the line and the column. The code and the text come after them.
 */
function diagnosticLine(root: string, diagnostic: CompilerDiagnostic): string {
  const text = `${diagnostic.category === 0 ? "warning" : "error"} TS${String(diagnostic.code)}: ${diagnostic.text.split(/\r?\n/)[0] ?? ""}`;
  if (diagnostic.fileName === undefined || diagnostic.fileName === "" || diagnostic.pos < 0) return text;
  const lines = readFileSync(diagnostic.fileName, "utf8").slice(0, diagnostic.pos).split("\n");
  return `${fromRoot(root, diagnostic.fileName)}(${String(lines.length)},${String((lines.at(-1) ?? "").length + 1)}): ${text}`;
}

/**
 * This function gives the fault that `tsc --listFilesOnly` tells first, or undefined for a program with no fault. Like
 * `tsc`, it reads the faults of the options only when each file parses. The faults with no file come first, and then the
 * faults in the order of their files and places. A session can take a program that has only parse errors.
 */
function firstFault(program: CompilerProgram, takesParseErrors: boolean): CompilerDiagnostic | undefined {
  const ofConfig = program.getConfigFileParsingDiagnostics();
  if (takesParseErrors && ofConfig.length === 0 && program.getProgramDiagnostics().length === 0) return undefined;
  const syntax = program.getSyntacticDiagnostics();
  const faults = [...ofConfig, ...(syntax.length > 0 ? syntax : program.getProgramDiagnostics())];
  return faults.sort((a, b) => byCode(a.fileName ?? "", b.fileName ?? "") || a.pos - b.pos || a.code - b.code)[0];
}

/**
 * This function gives the files of the program of each config, or the first fault of the config. One process of the
 * compiler reads all the configs. A config goes to `tsc` alone only when the compiler has no interface for this use, or
 * when the interface throws.
 */
export function listPrograms(
  compiler: Compiler,
  root: string,
  configs: readonly string[],
): Map<string, ReturnType<typeof listFiles>> {
  const listed = new Map<string, ReturnType<typeof listFiles>>();
  const session = configs.length === 0 ? undefined : openSession(compiler, root);
  try {
    for (const config of session === undefined ? [] : configs) {
      const program = session?.open(config);
      if (program === undefined) continue;
      const fault = firstFault(program, session?.takesParseErrors ?? false);
      listed.set(
        config,
        fault === undefined
          ? { files: program.getSourceFileNames() }
          : { error: diagnosticLine(root, fault) },
      );
    }
  } catch {
    // The interface can change between versions of TypeScript: tsc reads the configs that are left
  } finally {
    session?.close();
  }
  return new Map(
    configs.map((config) => [
      config,
      listed.get(config) ?? listFiles(compiler.tsc, config, root),
    ]),
  );
}

/** This function gives the paths of the `references` of a config, as absolute paths. */
function referencesOf(config: string): string[] {
  const json = readJsonc(config);
  const references =
    typeof json === "object" && json !== null
      ? (json as { references?: unknown }).references
      : undefined;
  if (!Array.isArray(references)) return [];
  return references.flatMap((item: unknown) =>
    typeof item === "object" &&
    item !== null &&
    typeof (item as { path?: unknown }).path === "string"
      ? [resolve(dirname(config), (item as { path: string }).path)]
      : [],
  );
}

/** A config file of a tool (`vitest.config.ts`), with its extension. */
const CONFIG_FILE = /\.config(\.[cm]?ts)$/;

/** A `rootDir` that is the folder of the tsconfig, so that the config files at the root are in it. */
const ROOT_DIRS = new Set([".", "./", "${configDir}", "${configDir}/"]);

/**
 * This function tells if a tsconfig gets a `rootDir` other than its folder from a config that it extends. It also says
 * yes when it cannot read that config. A `${configDir}` is the folder of the tsconfig, the other paths are relative to
 * the config that sets them.
 */
function inheritsSubfolder(tsconfig: string): boolean {
  const inherited = inheritedOption(tsconfig, "rootDir");
  if (inherited === null) return false;
  if (inherited === undefined || typeof inherited.value !== "string")
    return true;
  const rootDir = optionPath(tsconfig, { file: inherited.file, value: inherited.value });
  return rootDir !== resolve(dirname(tsconfig));
}

/**
 * This function gives the edit that adds the config files at the root of a package to its `tsconfig.test.json`. It adds
 * the include `*.config.ts`. When the `rootDir` is a subfolder, it sets `rootDir: "."`. It also does this when the file
 * gets the `rootDir` from a config that it extends, or when it cannot read that config. A `rootDir` of the folder does
 * no harm to a test config that does not emit. The edit changes only these values and keeps the format of the file. It
 * gives no edit for a tsconfig with comments, so that no comment goes. It also gives no edit when the changed text does
 * not parse as the intended config.
 */
function configEdit(root: string, tsconfig: string, extension: string): Edit[] {
  const text = readFileSync(tsconfig, "utf8");
  let json: { include?: unknown; compilerOptions?: Record<string, unknown> };
  try {
    json = JSON.parse(text) as typeof json;
  } catch {
    return [];
  }
  const globs = json.include;
  if (!Array.isArray(globs)) return [];
  const prefix =
    globs.length > 0 &&
    globs.every(
      (glob) => typeof glob === "string" && glob.startsWith("${configDir}/"),
    )
      ? "${configDir}/"
      : "";
  const glob = `${prefix}*.config${extension}`;
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  let after = text;
  if (!globs.includes(glob)) {
    after = after.replace(
      /("include"\s*:\s*\[)([^\]]*)\]/,
      (_all, start: string, items: string) => {
        const kept = items.replace(/\s+$/, "");
        const end = items.slice(kept.length);
        if (kept.trim() === "") return `${start}${JSON.stringify(glob)}]`;
        const indent = kept.includes("\n")
          ? (/\n([ \t]*)[^\n]*$/.exec(kept)?.[1] ?? "")
          : undefined;
        return `${start}${kept},${indent === undefined ? " " : `${eol}${indent}`}${JSON.stringify(glob)}${end}]`;
      },
    );
  }
  const options = json.compilerOptions;
  const rootDir = options?.["rootDir"];
  const moveRoot = typeof rootDir === "string" && !ROOT_DIRS.has(rootDir);
  if (moveRoot)
    after = after.replace(/("rootDir"\s*:\s*)"(?:[^"\\]|\\.)*"/, '$1"."');
  // The options that the file gets from a config that it extends can break the check of the config files: a rootDir
  // of a subfolder (`src`) leaves them out, and isolatedDeclarations refuses their `export default`. A test config does
  // not emit, so the fix sets both, also when it cannot read the config that the file extends.
  const added: Record<string, unknown> = {};
  if (after !== text) {
    if (rootDir === undefined && inheritsSubfolder(tsconfig))
      added["rootDir"] = ".";
    const isolated =
      options?.["isolatedDeclarations"] === undefined
        ? inheritedOption(tsconfig, "isolatedDeclarations")
        : null;
    if (
      isolated === undefined ||
      (isolated !== null && isolated.value !== false)
    )
      added["isolatedDeclarations"] = false;
  }
  const entries = Object.entries(added).map(
    ([key, value]) => `${JSON.stringify(key)}: ${JSON.stringify(value)}`,
  );
  if (entries.length > 0 && options !== undefined) {
    after =
      Object.keys(options).length === 0
        ? after.replace(
            /("compilerOptions"\s*:\s*\{)\s*\}/,
            (_all, start: string) => `${start} ${entries.join(", ")} }`,
          )
        : after.replace(
            /("compilerOptions"\s*:\s*\{)(\s*)/,
            (_all, start: string, space: string) =>
              `${start}${space}${entries.join(`,${space}`)},${space}`,
          );
  } else if (entries.length > 0) {
    after = after.replace(
      /^(\s*\{)(\s*)/,
      (_all, start: string, space: string) =>
        `${start}${space}"compilerOptions": { ${entries.join(", ")} },${space}`,
    );
  }
  const include = globs.includes(glob) ? globs : [...globs, glob];
  const intended =
    entries.length > 0
      ? options === undefined
        ? { compilerOptions: added, ...json, include }
        : {
            ...json,
            compilerOptions: {
              ...added,
              ...(moveRoot ? { ...options, rootDir: "." } : options),
            },
            include,
          }
      : {
          ...json,
          ...(moveRoot
            ? { compilerOptions: { ...options, rootDir: "." } }
            : {}),
          include,
        };
  let parsed: unknown;
  try {
    parsed = JSON.parse(after);
  } catch {
    return [];
  }
  if (JSON.stringify(parsed) !== JSON.stringify(intended)) return [];
  return after === text
    ? []
    : [{ file: fromRoot(root, tsconfig), before: text, after }];
}

/** The path of `file` relative to `root`, with `/`. */
const fromRoot = (root: string, file: string): string =>
  relative(root, file).split("\\").join("/");

export const typedFiles: Rule = {
  id: "typed-files",
  title:
    "Each TypeScript file that git keeps is in a tsconfig that a `typecheck` script examines: the tests, the e2e specs, the scripts, the benches and the configs too.",
  reason:
    "A file that no tsconfig of a typecheck holds has no type check. Its type errors hide until it runs, and a broken test or script can pass a gate. A test runner such as vitest strips the types, so it does not examine them. In an audit of 2026-10-30, every repository had such files (in one, 90 of 612 files, its e2e specs among them), and the new checks found real defects.",
  fix: 'Add the file to the `include` of a tsconfig that the `typecheck` script names (for example `tsconfig.test.json`, with `*.config.ts`, `scripts/**`, `bench/**` and `e2e/**`). A config file at the root of a package needs `rootDir: "."` there. For the files at the root of the repository, add a `tsconfig.repo.json` and name it in the root `typecheck`. A file that cannot be in a typecheck (it imports a module that only a tool makes) goes in `ignore` with its reason.',
  sources: [
    {
      repo: "private",
      rule: "fail-closed",
      doc: "a decision of 2026-10-30: gates and probes fail closed",
    },
  ],
  options: {
    configs: {
      type: "strings",
      default: [],
      description:
        "More tsconfig files, relative to the root, that CI examines with another command (for example a script that the typecheck starts).",
    },
  },
  check(context, options) {
    const tracked = context.gitFiles();
    if (tracked === undefined)
      return { skipped: "the root is not in a git repository" };
    const files = tracked
      .filter((file) => TYPESCRIPT.test(file) && !DECLARATION.test(file))
      .sort(byCode);
    if (files.length === 0) return [];
    const compiler = findCompiler(context.root);
    if (compiler === undefined)
      return [
        {
          file: "package.json",
          message:
            "The rule cannot find typescript, so it cannot read the tsconfig files.",
          fix: "Add typescript to the devDependencies of the root package.",
        },
      ];
    const breaks: Break[] = [];
    // The configs that a typecheck examines, as absolute paths
    const queue: string[] = [];
    // The tsconfig.test.json of each package folder that its typecheck names, for the edits
    const testConfigs = new Map<string, string>();
    const packages: PackageInfo[] = [
      context.rootPackage,
      ...codePackages(context).filter((info) => info !== context.rootPackage),
    ];
    for (const info of packages) {
      const scripts = info.manifest["scripts"];
      const table =
        typeof scripts === "object" && scripts !== null
          ? (scripts as Record<string, unknown>)
          : {};
      const typecheck = table["typecheck"];
      if (typeof typecheck !== "string") continue;
      for (const config of scriptsOf(table, "typecheck").flatMap(
        configsOfScript,
      )) {
        const path = resolve(info.dir, config);
        if (!existsSync(path)) {
          const line = lineOf(info.text, '"typecheck"');
          breaks.push({
            file: info.file,
            ...(line === undefined ? {} : { line }),
            message: `The script typecheck names ${inFolder(info.folder, config)}, and that file does not exist.`,
          });
          continue;
        }
        queue.push(path);
        if (
          basename(path) === "tsconfig.test.json" &&
          resolve(dirname(path)) === resolve(info.dir)
        )
          testConfigs.set(info.folder, path);
      }
    }
    const extra = Array.isArray(options["configs"]) ? options["configs"] : [];
    for (const config of extra) {
      const path = resolve(context.root, config);
      if (!existsSync(path))
        breaks.push({
          file: "package.json",
          message: `The option configs names ${config}, and that file does not exist.`,
        });
      else queue.push(path);
    }
    // Find each config and its references, once
    const covered = new Set<string>();
    const seen = new Set<string>();
    while (queue.length > 0) {
      let path = queue.shift() as string;
      if (existsSync(path) && statSync(path).isDirectory())
        path = join(path, "tsconfig.json");
      if (seen.has(path)) continue;
      seen.add(path);
      queue.push(...referencesOf(path));
    }
    for (const [path, listed] of listPrograms(compiler, context.root, [...seen])) {
      if ("error" in listed) {
        breaks.push({
          file: fromRoot(context.root, path),
          message: `tsc cannot list the files of ${fromRoot(context.root, path)}: ${listed.error}`,
        });
        continue;
      }
      for (const name of listed.files)
        covered.add(fromRoot(context.root, resolve(name)));
    }
    if (seen.size === 0) {
      breaks.push({
        file: "package.json",
        message:
          "No typecheck script names a tsconfig, so no TypeScript file has a type check.",
        fix: "Add a script typecheck (`tsc -p tsconfig.json`) to each package.",
      });
    }
    for (const file of files) {
      if (covered.has(file)) continue;
      const folder = file.includes("/")
        ? file.slice(0, file.lastIndexOf("/"))
        : "";
      const extension = CONFIG_FILE.exec(file)?.[1];
      const tsconfig = testConfigs.get(folder);
      const edits =
        extension === undefined || tsconfig === undefined
          ? []
          : configEdit(context.root, tsconfig, extension);
      breaks.push({
        file,
        message: `${file} is in no tsconfig that a typecheck script examines.`,
        edits,
      });
    }
    return breaks;
  },
};
