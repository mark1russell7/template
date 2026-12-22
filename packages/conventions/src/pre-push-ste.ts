/**
 * The STE step of the command `conventions pre-push`: it lints the prose files of a push with the ste-lint of the
 * repository, before CI does.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, sep } from "node:path";
import { findFiles } from "@mark1russell7/files";
import type { CliIo } from "./io.ts";
import type { PathsOfCommit, PrePushOptions, TipsOfPush } from "./pre-push.ts";

/** The configuration of ste-lint after it reads `ste.config.json`. The hook reads these fields and keeps the other fields. */
interface SteConfig {
  /** The folder that `include` and `ignore` start at: the folder of `ste.config.json`. */
  readonly root: string;
  readonly include: readonly string[];
  readonly ignore: readonly string[];
  readonly dictionaryPath: string | null;
}

/** A finding of ste-lint. Lines and columns start at 1. */
interface SteFinding {
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly ruleId: string;
  readonly severity: "error" | "warning";
  readonly message: string;
}

/** The functions of `@mark1russell7/ste-lint` that the STE step uses. Version 0.3.0 and later have them. */
interface SteLint {
  readonly loadConfig: (options: { readonly cwd: string; readonly configPath?: string; readonly env?: Readonly<Record<string, string | undefined>> }) => SteConfig;
  readonly parseArgs: (argv: readonly string[]) => { readonly patterns: readonly string[]; readonly maxWarnings: number | null; readonly configPath: string | null };
  readonly fileKind: (path: string) => string | null;
  readonly loadDictionary: (path: string) => unknown;
  readonly buildLexicon: (config: SteConfig, dictionary: unknown) => unknown;
  readonly Linter: new (config: SteConfig, lexicon?: unknown) => { lintFile(path: string, displayPath?: string): readonly SteFinding[] };
}

/** The names of the functions of `SteLint`. */
const STE_FUNCTIONS = ["loadConfig", "parseArgs", "fileKind", "loadDictionary", "buildLexicon", "Linter"] as const;

/** The npm name of ste-lint. */
const STE_LINT = "@mark1russell7/ste-lint";

/**
 * This function loads the ste-lint of the `node_modules` of `root`. Thus the hook uses the version of the script
 * `lint:ste`. It throws when the repository does not have the package.
 */
function loadRepoSteLint(root: string): unknown {
  return createRequire(join(root, "package.json"))(STE_LINT);
}

/** This function gives the line of the STE step when it cannot lint. The line does not stop the push. */
const noSteRead = (reason: string): string => `conventions pre-push: No STE read: ${reason}\n`;

/** This function gives the message of a thrown value. */
const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/**
 * This function gives the arguments of a script `ste-lint <arguments>`. It gives undefined for a script of a different
 * form: a different command, more than one command, or a shell expansion. A word in single or double quotes is one argument.
 */
export function steLintArguments(script: string): readonly string[] | undefined {
  if (/[;&|<>`$()\\\n]/.test(script)) return undefined;
  const words: string[] = [];
  for (const match of script.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)) {
    const word = match[1] ?? match[2] ?? match[3] ?? "";
    if (match[3] !== undefined && /["']/.test(word)) return undefined;
    words.push(word);
  }
  return words[0] === "ste-lint" ? words.slice(1) : undefined;
}

/** This function reads the script `lint:ste` of the root `package.json`, or gives undefined when it has none. */
function steScript(root: string, readFile: (path: string) => string): string | undefined {
  try {
    const manifest = JSON.parse(readFile(join(root, "package.json"))) as { readonly scripts?: Readonly<Record<string, unknown>> };
    const script = manifest.scripts?.["lint:ste"];
    return typeof script === "string" ? script : undefined;
  } catch {
    // The private name step and the check of CI report a package.json that does not parse
    return undefined;
  }
}

/**
 * This function is the STE step of `prePush`. It lints the prose files that the new commits add or change, as the script `lint:ste` lints
 * them in CI. It uses the ste-lint of the repository, its `ste.config.json` and the arguments of the script. It lints the
 * text of each file at the tip of the push, not the text in the working tree.
 *
 * An error stops the push. A warning stops it only when the warnings are more than the value of `--max-warnings`. When the step cannot lint, it writes a line
 * `conventions pre-push: No STE read` and does not stop the push. The step gives 1 when it stops the push, and 0 otherwise.
 * The parameter `loadSteLint` gives a different ste-lint, for a test.
 */
export function steLint(
  options: PrePushOptions,
  io: Pick<CliIo, "stderr">,
  tipsOfPush: TipsOfPush,
  pathsOf: PathsOfCommit,
  loadSteLint: (root: string) => unknown = loadRepoSteLint,
): number {
  const readFile = options.readFile ?? ((path: string): string => readFileSync(path, "utf8"));
  const script = steScript(options.root, readFile);
  // CI lints no prose without the script, so the hook does not lint either
  if (script === undefined) return 0;
  const argv = steLintArguments(script);
  if (argv === undefined) {
    io.stderr(noSteRead(`the script lint:ste is not one command ste-lint ("${script}").`));
    return 0;
  }
  let loaded: unknown;
  try {
    loaded = loadSteLint(options.root);
  } catch (error) {
    const missing = typeof error === "object" && error !== null && "code" in error && (error as { code: unknown }).code === "MODULE_NOT_FOUND";
    io.stderr(noSteRead(missing ? `the node_modules of the repository do not have ${STE_LINT}. Install the dependencies.` : `${STE_LINT} does not load: ${messageOf(error)}`));
    return 0;
  }
  const absent = STE_FUNCTIONS.filter((name) => typeof (loaded as Record<string, unknown> | null)?.[name] !== "function");
  if (absent.length > 0) {
    io.stderr(noSteRead(`the ${STE_LINT} of the repository does not have ${absent.join(", ")}. Use version 0.3.0 or later.`));
    return 0;
  }
  const ste = loaded as SteLint;
  let cli: ReturnType<SteLint["parseArgs"]>;
  let config: SteConfig;
  let lexicon: unknown;
  try {
    cli = ste.parseArgs(argv);
  } catch (error) {
    io.stderr(noSteRead(`ste-lint refuses the arguments of the script lint:ste: ${messageOf(error)}`));
    return 0;
  }
  try {
    config = ste.loadConfig({ cwd: options.root, env: options.env, ...(cli.configPath === null ? {} : { configPath: cli.configPath }) });
    // As the CLI of ste-lint: a dictionary file that does not exist turns off the rule unknown-word
    const dictionary = config.dictionaryPath !== null && existsSync(config.dictionaryPath) ? ste.loadDictionary(config.dictionaryPath) : null;
    lexicon = ste.buildLexicon(config, dictionary);
  } catch (error) {
    io.stderr(noSteRead(`ste-lint cannot read its configuration: ${messageOf(error)}`));
    return 0;
  }
  // The copy of the repository in the temporary folder keeps the place of the root under the folder of ste.config.json
  const below = relative(config.root, options.root);
  if (below.startsWith("..") || isAbsolute(below)) {
    io.stderr(noSteRead("the ste.config.json of ste-lint is not in the root of the repository or in a folder above it."));
    return 0;
  }
  const tips = tipsOfPush();
  if (tips === undefined) return 1;
  const findings: SteFinding[] = [];
  let files = 0;
  for (const [tip, commits] of tips) {
    const paths = new Set<string>();
    for (const sha of commits) {
      const changed = pathsOf(sha);
      if (changed === undefined) {
        io.stderr(`conventions pre-push: git cannot show the commit ${sha.slice(0, 12)}. The push stops.\n`);
        return 1;
      }
      for (const path of changed) if (ste.fileKind(path) !== null) paths.add(path);
    }
    if (paths.size === 0) continue;
    // The CLI of ste-lint selects its files with findFiles: this step uses it on a copy of the changed files at the tip
    const temp = mkdtempSync(join(tmpdir(), "conventions-ste-"));
    try {
      const copy = join(temp, below);
      for (const path of paths) {
        // A later commit of the push can remove the file
        const text = options.git(["cat-file", "blob", `${tip}:${path}`]);
        if (text === undefined) continue;
        mkdirSync(dirname(join(copy, path)), { recursive: true });
        writeFileSync(join(copy, path), text);
      }
      // As the CLI of ste-lint: the patterns of the script start at the root, and the ignore patterns at the configuration
      const selected =
        cli.patterns.length > 0
          ? findFiles({ root: copy, include: cli.patterns, ignore: config.ignore, ignoreRoot: temp })
          : findFiles({ root: temp, include: config.include, ignore: config.ignore });
      const linter = new ste.Linter({ ...config, root: temp }, lexicon);
      for (const file of selected) {
        if (ste.fileKind(file) === null) continue;
        files += 1;
        for (const finding of linter.lintFile(file, relative(copy, file).split(sep).join("/"))) findings.push(finding);
      }
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  }
  const errors = findings.filter((finding) => finding.severity === "error").length;
  const warnings = findings.length - errors;
  const tooMany = cli.maxWarnings !== null && warnings > cli.maxWarnings;
  const stop = errors > 0 || tooMany;
  const limit = tooMany ? `, more than the ${String(cli.maxWarnings)} of --max-warnings` : "";
  const out = [`conventions pre-push: STE: ${String(files)} files read, ${String(errors)} errors, ${String(warnings)} warnings${limit}.${stop ? " The push stops." : ""}`];
  for (const finding of findings) out.push(`  ${finding.file}:${String(finding.line)}:${String(finding.column)}  ${finding.severity}  ${finding.message}  ${finding.ruleId}`);
  if (stop) out.push("Correct the prose in a new commit, and push again.");
  io.stderr(`${out.join("\n")}\n`);
  return stop ? 1 : 0;
}
