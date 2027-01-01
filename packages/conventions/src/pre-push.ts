/**
 * The commands `conventions pre-push` and `conventions hook install`. The hook `pre-push` of git starts the first
 * command before each push. It examines the ref names and the new commits of the push with the private name list, which
 * is outside of the public repositories. It also lints the prose files of the push with the ste-lint of the repository
 * (`pre-push-ste.ts`). The second command writes that hook.
 */
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { isInside } from "@mark1russell7/files";
import { parseRuleConfig } from "./config.ts";
import { isCi, matchesAny, repositoryOfRemote, runGit, type Break, type Manifest } from "./rule.ts";
import { mergePrivateNames, parsePrivateNames, PrivateNameListError, type PrivateNameList } from "./private-names.ts";
import { pullRequestOfRun } from "./pull-request.ts";
import {
  invalidPatternBreaks,
  noLocalPaths,
  PRIVATE_NAMES_FILE_CONFIG,
  PRIVATE_NAMES_FILE_VARIABLE,
  privateNamesFiles,
  privatePatterns,
  privateTextBreaks,
  type PrivateSources,
} from "./rules/no-local-paths.ts";
import type { CliIo } from "./io.ts";

/** The line of `conventions pre-push` when no setting names a private name list and no environment variable has a pattern. */
export const NO_READ_LINE: string = `conventions pre-push: No read: no private name list. Set ${PRIVATE_NAMES_FILE_VARIABLE} or the git config ${PRIVATE_NAMES_FILE_CONFIG}.`;

/** The options of `prePush`. */
export interface PrePushOptions {
  /** The name of the remote: the first argument of the hook. */
  readonly remote: string;
  /**
   * The URL of the remote: the second argument of the hook. The list `allow` of the private name list uses its repository.
   * With no URL, the command asks `git remote get-url`.
   */
  readonly url?: string;
  /**
   * The standard input of the hook: a line `<local ref> <local sha> <remote ref> <remote sha>` for each ref of the push.
   * The command does not read it when `base` has a value.
   */
  readonly input: string;
  /**
   * The base commit of a change, for a check in CI. With a base, the command examines each commit of `base..head`, not
   * the refs of `input`. It also examines the title and the body of the pull request of the run (`pullRequestOfRun`).
   */
  readonly base?: string;
  /** The last commit of the change of `base`. The default is `HEAD`. */
  readonly head?: string;
  /**
   * A commit whose whole tree the command examines: the path and each line of each file. The command does not examine the
   * history or the text of a pull request. It finds a name that came before the check of the changes. The home folders do not count, because
   * the rule `no-local-paths` reads them in the tree. The command does not read `base`, `head` or `input` then.
   */
  readonly tree?: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  /** The root of the working tree. A relative path of the private name list starts at the root. */
  readonly root: string;
  /** This function starts git in the root, and gives its output, or undefined when git fails. */
  readonly git: (args: readonly string[]) => string | undefined;
  /** This function reads a file as text. The default reads it with `node:fs`. */
  readonly readFile?: (path: string) => string;
  /**
   * The STE step: `steLint` of `pre-push-ste.ts`, which the bin gives. With no step, the command lints no prose. The step
   * loads a package of the repository, so the bundle `private-names.mjs` of the shared actions does not have it.
   */
  readonly proseStep?: ProseStep;
}

/** The new commits of each tip of a push, or undefined on an input or a git error. The function wrote the reason of the error. */
export type TipsOfPush = () => ReadonlyMap<string, readonly string[]> | undefined;

/** The paths that a commit adds or changes, or undefined when git fails. */
export type PathsOfCommit = (sha: string) => readonly string[] | undefined;

/** A step of `prePush` that lints the prose of a push. It gives 1 when it stops the push, and 0 otherwise. */
export type ProseStep = (options: PrePushOptions, io: Pick<CliIo, "stderr">, tipsOfPush: TipsOfPush, pathsOf: PathsOfCommit) => number;

/** A sha of no commit: git gives it for a ref that the push deletes, or for a ref that the remote does not have. */
const ZERO = /^0+$/;

/** The form of a sha of a commit. */
const SHA = /^[0-9a-f]{40,64}$/;

/** The home folder settings of the rule `no-local-paths` in the root `package.json`. */
interface HomeSettings {
  readonly on: boolean;
  readonly allow: readonly string[];
  readonly ignore: readonly string[];
}

/**
 * This function reads the settings of the rule `no-local-paths` in the root `package.json`: the state, the permitted names
 * and the globs of `ignore` and `generated`. They apply only to the home folders. A private pattern always counts. The
 * function reads only the entry of `no-local-paths`, so the bundle `private-names.mjs` does not hold the other rules.
 */
function homeSettings(root: string, readFile: (path: string) => string): HomeSettings {
  try {
    const manifest = JSON.parse(readFile(join(root, "package.json"))) as Manifest;
    const config = parseRuleConfig(manifest["conventions"], noLocalPaths);
    const allow = config.options["allow"];
    return { on: config.off === undefined, allow: Array.isArray(allow) ? [...allow] : [], ignore: [...config.ignore, ...(config.generated ?? [])] };
  } catch {
    // The check of CI reports a configuration that does not parse. The hook uses the defaults
    return { on: true, allow: [], ignore: [] };
  }
}

/** This function gives the text of a path in a header of a patch, without the quotes of git. */
function unquote(path: string): string {
  if (!path.startsWith('"') || !path.endsWith('"')) return path;
  const bytes: number[] = [];
  const body = path.slice(1, -1);
  const escapes: Record<string, number> = { a: 7, b: 8, t: 9, n: 10, v: 11, f: 12, r: 13, '"': 34, "\\": 92 };
  for (let index = 0; index < body.length; index++) {
    if (body.charAt(index) !== "\\") {
      // One code point, so a pair of surrogates stays one character
      const char = String.fromCodePoint(body.codePointAt(index) ?? 0);
      bytes.push(...Buffer.from(char, "utf8"));
      index += char.length - 1;
      continue;
    }
    const octal = /^[0-7]{3}/.exec(body.slice(index + 1));
    if (octal !== null) {
      bytes.push(parseInt(octal[0], 8));
      index += 3;
      continue;
    }
    const next = body.charAt(index + 1);
    bytes.push(escapes[next] ?? next.charCodeAt(0));
    index += 1;
  }
  return Buffer.from(bytes).toString("utf8");
}

/** A run of added lines of one file that follow each other in the new file. */
interface AddedRun {
  readonly file: string;
  /** The line of the first line in the new file, from 1. */
  readonly first: number;
  readonly lines: string[];
}

/**
 * This function gives the added lines of a patch of `git show --unified=0`, in runs of lines that follow each other.
 * It reads the counts of each hunk, so an added line that starts with `+++` is a line, not a header. It also reads the
 * combined patch of a merge commit, with one column of marks for each parent.
 */
export function addedRuns(patch: string): readonly AddedRun[] {
  const runs: AddedRun[] = [];
  let file: string | undefined;
  let columns = 1;
  let parentLeft: number[] = [];
  let resultLeft = 0;
  let next = 0;
  for (const raw of patch.split("\n")) {
    const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
    if (line.startsWith("\\")) continue;
    if (resultLeft > 0 || parentLeft.some((count) => count > 0)) {
      const marks = line.slice(0, columns);
      const removed = marks.includes("-");
      for (let column = 0; column < columns; column++) {
        const mark = marks.charAt(column);
        if (mark === "-" || (!removed && mark === " ")) parentLeft[column] = (parentLeft[column] ?? 0) - 1;
      }
      if (removed) continue;
      resultLeft -= 1;
      if (marks.includes("+") && file !== undefined) {
        const text = line.slice(columns);
        const last = runs.at(-1);
        if (last !== undefined && last.file === file && last.first + last.lines.length === next) last.lines.push(text);
        else runs.push({ file, first: next, lines: [text] });
      }
      next += 1;
      continue;
    }
    if (line.startsWith("diff ")) {
      file = undefined;
      continue;
    }
    if (line.startsWith("+++ ")) {
      // Git ends a path that has a space with a tab. A path that has a tab itself is in quotes
      const path = unquote(line.slice(4).replace(/\t$/, ""));
      file = path === "/dev/null" ? undefined : path.replace(/^b\//, "");
      continue;
    }
    const hunk = /^(@{2,}) ((?:-\d+(?:,\d+)? )+)\+(\d+)(?:,(\d+))? \1/.exec(line);
    if (hunk === null) continue;
    columns = (hunk[1] ?? "@@").length - 1;
    parentLeft = (hunk[2] ?? "")
      .trim()
      .split(" ")
      .map((range) => {
        const count = /^-\d+(?:,(\d+))?$/.exec(range)?.[1];
        return count === undefined ? 1 : Number(count);
      });
    next = Number(hunk[3]);
    resultLeft = hunk[4] === undefined ? 1 : Number(hunk[4]);
  }
  return runs;
}

/** This function gives the place of a break as `file:line`. */
const placeOf = (item: Break): string => (item.line === undefined ? item.file : `${item.file}:${String(item.line)}`);

/** The result of the examination of one patch, or of one commit with its message. */
interface PatchRead {
  readonly breaks: readonly Break[];
  readonly lines: number;
  /** The number of the files of the patch. */
  readonly files: number;
}

/**
 * This function gives a function that gives the paths that a commit adds or changes, or undefined when git fails. It
 * starts git one time for each commit. The combined diff of a merge commit gives only the paths that differ from each parent.
 */
function pathsOfCommits(git: PrePushOptions["git"]): PathsOfCommit {
  const known = new Map<string, readonly string[] | undefined>();
  return (sha) => {
    if (known.has(sha)) return known.get(sha);
    const names = git(["show", "--format=", "--name-only", "--diff-filter=AMRC", "-z", "--no-ext-diff", sha]);
    // The empty format can put a line end before the first name
    const paths = names
      ?.replace(/^\n+/, "")
      .split("\0")
      .filter((path) => path !== "");
    known.set(sha, paths);
    return paths;
  };
}

/** The arguments of git for each patch: no color, no context, no converter of the configuration, and the prefixes a/ and b/. */
const PATCH_ARGS: readonly string[] = ["--no-color", "--unified=0", "--no-ext-diff", "--no-textconv", "--src-prefix=a/", "--dst-prefix=b/"];

/**
 * This function examines the paths and the added lines of a patch. `names` has the paths of the same
 * patch: it also has the files with no added line, for example a binary file. `where` starts each place, for example
 * `commit 0123456789ab`.
 */
function readPatch(where: string, names: readonly string[], patch: string, privates: PrivateSources, home: HomeSettings, repo: string | undefined): PatchRead {
  const breaks: Break[] = [];
  let lines = 0;
  const runs = addedRuns(patch);
  const paths = new Set(names);
  for (const run of runs) paths.add(run.file);
  // A break of a path does not show the path, because the path has the private text. The lines of that file do not show it either
  const shown = new Map<string, string>();
  [...paths].forEach((path, index) => {
    const homes = home.on && !matchesAny(path, home.ignore);
    const place = `${where} path ${String(index + 1)}`;
    const found = privateTextBreaks(place, path, privates, { allow: home.allow, homes, isPath: true });
    lines += 1;
    shown.set(path, found.length > 0 ? place : `${where} ${path}`);
    for (const item of found) breaks.push({ file: item.file, message: item.message.replace(/^A text /, "The path "), ...(item.fix === undefined ? {} : { fix: item.fix }) });
  });
  for (const run of runs) {
    const homes = home.on && !matchesAny(run.file, home.ignore);
    const at = { ...(repo === undefined ? {} : { repo }), path: run.file };
    for (const item of privateTextBreaks(shown.get(run.file) ?? `${where} ${run.file}`, run.lines.join("\n"), privates, { allow: home.allow, homes, firstLine: run.first, rootPackage: run.file === "package.json", ...at })) breaks.push(item);
    lines += run.lines.length;
  }
  return { breaks, lines, files: paths.size };
}

/**
 * This function examines each file of the tree of a commit. It reads the patch from the empty tree to the commit, in which
 * each line of each text file is an added line. Thus one start of git reads the whole tree.
 */
function readTree(ref: string, privates: PrivateSources, home: HomeSettings, repo: string | undefined, git: PrePushOptions["git"]): PatchRead | undefined {
  const empty = git(["hash-object", "-t", "tree", "--stdin"])?.trim();
  if (empty === undefined) return undefined;
  const names = git(["diff", "--name-only", "-z", "--no-ext-diff", empty, ref, "--"]);
  const patch = git(["-c", "core.quotePath=false", "diff", ...PATCH_ARGS, empty, ref, "--"]);
  return names === undefined || patch === undefined ? undefined : readPatch("tree", names.split("\0").filter((path) => path !== ""), patch, privates, { ...home, on: false }, repo);
}

/**
 * This function examines a text that names a person: the author or the committer of a commit, or the tagger of a tag. The
 * place of a break is `file`. A home folder does not count. `subject` starts the message in place of `A text`.
 */
function personBreaks(file: string, subject: string, person: string, fix: string, privates: PrivateSources): Break[] {
  return privateTextBreaks(file, person, privates, { homes: false }).map((item) => ({ file, message: item.message.replace(/^A text /, () => `${subject} `), fix: `${fix} The check does not show the text, because it is private.` }));
}

/** The repair of a break of the author or the committer. */
const PERSON_FIX = "Write the commit again with other values of user.name and user.email.";

/** This function examines one commit: its author, its committer, its message, the paths that it adds or changes, and each line that it adds. */
function readCommit(sha: string, privates: PrivateSources, home: HomeSettings, repo: string | undefined, git: PrePushOptions["git"], pathsOf: PathsOfCommit): PatchRead | undefined {
  const short = sha.slice(0, 12);
  // Git keeps no line break in the name or the address of a person, so the first two lines are the author and the committer
  const [author = "", committer = "", ...body] = git(["show", "-s", "--format=%an <%ae>%n%cn <%ce>%n%B", sha])?.split("\n") ?? [];
  const message = body.length === 0 ? undefined : body.join("\n");
  const names = pathsOf(sha);
  const patch = git(["-c", "core.quotePath=false", "show", "--format=", ...PATCH_ARGS, sha]);
  if (message === undefined || names === undefined || patch === undefined) return undefined;
  const text = message.replace(/\s+$/, "");
  const found = personBreaks(`commit ${short} author`, "The author", author, PERSON_FIX, privates);
  if (committer !== author) found.push(...personBreaks(`commit ${short} committer`, "The committer", committer, PERSON_FIX, privates));
  found.push(...privateTextBreaks(`commit ${short} message`, text, privates, { allow: home.allow, homes: home.on }));
  const read = readPatch(`commit ${short}`, names, patch, privates, home, repo);
  return { breaks: [...found, ...read.breaks], lines: (text === "" ? 0 : text.split(/\r?\n/).length) + read.lines, files: read.files };
}

/**
 * This function examines the name that the push gives a ref on the remote: a branch, a tag or another ref. The name is
 * public in a public repository. The place of a break is the number of the ref in the push, because the name has the
 * private text. A home folder does not count, because `feature/home/settings` is a plain name.
 */
function refNameBreaks(ref: string, at: number, privates: PrivateSources): Break[] {
  const [, kind, short] = /^refs\/(heads|tags)\/(.+)$/.exec(ref) ?? [];
  const subject = kind === "heads" ? "The branch name" : kind === "tags" ? "The tag name" : "The ref name";
  return privateTextBreaks("", short ?? ref, privates, { homes: false }).map((item) => ({
    file: `pushed ref ${String(at)}`,
    message: item.message.replace(/^A text /, () => `${subject} `),
    fix: `Push to a plain name, for example git push origin HEAD:refs/${kind ?? "heads"}/<plain name>. The check does not show the name, because it is private.`,
  }));
}

/**
 * This function examines the annotated tag of a pushed ref: the name that the tag object has, its tagger and its message.
 * A tag of a tag has more than one object, and the function examines each. A branch has no tag object. A tip that is a new
 * commit is no tag. The function then starts no git. It gives undefined when git fails.
 */
function tagBreaks(ref: PushedRef, privates: PrivateSources, home: HomeSettings, git: PrePushOptions["git"]): Break[] | undefined {
  const breaks: Break[] = [];
  if (ref.remoteRef.startsWith("refs/heads/") || ref.commits.includes(ref.tip)) return breaks;
  const where = `pushed ref ${String(ref.at)}`;
  const fix = "Make the tag again with a plain name, tagger and message.";
  let object = ref.tip;
  for (;;) {
    const type = git(["cat-file", "-t", object])?.trim();
    if (type === undefined) return undefined;
    if (type !== "tag") return breaks;
    const raw = git(["cat-file", "tag", object]);
    if (raw === undefined) return undefined;
    const end = raw.indexOf("\n\n");
    const fields = new Map((end === -1 ? raw : raw.slice(0, end)).split("\n").map((line) => [line.slice(0, line.indexOf(" ")), line.slice(line.indexOf(" ") + 1)] as const));
    breaks.push(...personBreaks(`${where} tag name`, "The tag name", fields.get("tag") ?? "", fix, privates));
    breaks.push(...personBreaks(`${where} tagger`, "The tagger", (fields.get("tagger") ?? "").replace(/ \d+ [+-]\d{4}$/, ""), fix, privates));
    const message = end === -1 ? "" : raw.slice(end + 2).replace(/\s+$/, "");
    for (const item of privateTextBreaks(`${where} tag message`, message, privates, { allow: home.allow, homes: home.on })) breaks.push({ ...item, ...(item.fix === undefined ? {} : { fix: `${fix} The check does not show the text, because it is private.` }) });
    const next = fields.get("object");
    if (next === undefined) return undefined;
    object = next;
  }
}

/** This function gives the reason of a read that failed, in words. */
function readReason(error: unknown): string {
  const code = typeof error === "object" && error !== null && "code" in error ? String((error as { code: unknown }).code) : "";
  if (code === "ENOENT") return "the file does not exist";
  if (code === "EISDIR") return "the path is a folder";
  if (code === "EACCES" || code === "EPERM") return "the file has no read permission";
  return error instanceof Error ? error.message : String(error);
}

/**
 * This function gives the repository `owner/name` of the push: from the URL of the hook, else from `git remote get-url`.
 * It gives undefined when neither URL is a URL of a GitHub repository.
 */
function repoOfPush(options: PrePushOptions): string | undefined {
  const fromHook = options.url === undefined ? undefined : repositoryOfRemote(options.url);
  return fromHook ?? repositoryOfRemote(options.git(["remote", "get-url", options.remote]) ?? "");
}

/** A ref of a push that the push does not delete. */
interface PushedRef {
  /** The name of the ref on the remote. */
  readonly remoteRef: string;
  /** The number of the ref in the push, from 1. */
  readonly at: number;
  /** The commit at the tip of the ref. */
  readonly tip: string;
  /** The commits that the remote does not have. */
  readonly commits: readonly string[];
}

/**
 * This function lists the refs and the new commits of a push from the standard input of the hook. On an input or a git
 * error, it writes the reason and gives undefined: the push stops.
 */
function pushedRefs(options: PrePushOptions, io: Pick<CliIo, "stderr">): readonly PushedRef[] | undefined {
  const refs: PushedRef[] = [];
  let at = 0;
  for (const line of options.input.split(/\r?\n/)) {
    if (line.trim() === "") continue;
    const [localRef, localSha, remoteRef, remoteSha] = line.trim().split(/\s+/);
    if (localSha === undefined || remoteRef === undefined || remoteSha === undefined || !SHA.test(localSha) || !SHA.test(remoteSha)) {
      io.stderr(`conventions pre-push: The input line "${line.trim()}" does not have the form <local ref> <local sha> <remote ref> <remote sha>. The push stops.\n`);
      return undefined;
    }
    at += 1;
    // The push deletes the ref, so it adds no commit, and it makes no name public: a delete can remove a private name
    if (ZERO.test(localSha)) continue;
    // A commit that a remote branch has is not new: a merge of main into a branch does not read main again
    const others = ["rev-list", localSha, "--not", `--remotes=${options.remote}`];
    const listed = ZERO.test(remoteSha) ? options.git(others) : (options.git(["rev-list", localSha, "--not", remoteSha, `--remotes=${options.remote}`]) ?? options.git(others));
    if (listed === undefined) {
      io.stderr(`conventions pre-push: git cannot list the new commits of ${localRef ?? localSha}. The push stops.\n`);
      return undefined;
    }
    const commits = listed.split(/\r?\n/).map((sha) => sha.trim()).filter((sha) => SHA.test(sha));
    refs.push({ remoteRef, at, tip: localSha, commits });
  }
  return refs;
}

/**
 * This function is the command `conventions pre-push`. It has two steps:
 *
 * - The private name step examines the name of each ref that the push writes on the remote. It examines the name, the
 *   tagger and the message of each annotated tag. It also examines each new commit of the push: its author, its committer
 *   and its message. It reads the paths that the commit adds or changes, and each line that the commit adds. With no
 *   private name list and no private pattern, it writes the line `NO_READ_LINE` and does not stop the push. The settings
 *   can name more than one list (`privateNamesFiles`). The step then examines the merge of the lists.
 * - The STE step lints the prose files that the new commits add or change, at the tip of the push (`proseStep`). It starts
 *   only when the root `package.json` has the script `lint:ste`.
 *
 * The command writes the breaks to `stderr`, and gives the exit code: 1 when a step stops the push, 0 on a pass.
 *
 * With the option `base`, the command is the check of a change in CI. It examines each commit of `base..head` with
 * the same rules, and the title and the body of the pull request of the run. A message then tells that the check fails,
 * not that the push stops. The check has no STE step, because CI starts the script `lint:ste`.
 *
 * With the option `tree`, the command examines each file of the tree of a commit, and no commit of the history. It has no STE step.
 */
export function prePush(options: PrePushOptions, io: Pick<CliIo, "stderr">): number {
  // The command lists the refs one time, and only when a step needs them. Thus an input error shows one time
  let pushed: { readonly refs: readonly PushedRef[] | undefined } | undefined;
  const refsOfPush = (): readonly PushedRef[] | undefined => (pushed ??= { refs: pushedRefs(options, io) }).refs;
  const pathsOf = pathsOfCommits(options.git);
  const names = privateNameStep(options, io, refsOfPush, pathsOf);
  if (options.base !== undefined || options.tree !== undefined || options.proseStep === undefined) return names;
  const tipsOfPush: TipsOfPush = () => {
    const refs = refsOfPush();
    return refs === undefined ? undefined : new Map(refs.map((ref) => [ref.tip, ref.commits]));
  };
  const ste = options.proseStep(options, io, tipsOfPush, pathsOf);
  return names === 0 && ste === 0 ? 0 : 1;
}

/**
 * This function gives the paths of the private name lists (`privateNamesFiles`). It gives undefined when the git
 * configuration names a list and git cannot read its path. Git gives no value at all when it cannot expand one path. An
 * example is the home folder of a user that does not exist. Without this check, such a setting looks like no setting. The
 * first question to git is for the plain values, so a computer with no list costs one start of git.
 */
function filesOfSettings(options: PrePushOptions): readonly string[] | undefined {
  const fromEnv = privateNamesFiles(options.env, () => undefined);
  if (fromEnv.length > 0) return fromEnv;
  if ((options.git(["config", "--get-all", PRIVATE_NAMES_FILE_CONFIG]) ?? "").trim() === "") return [];
  const files = privateNamesFiles({}, options.git);
  return files.length === 0 ? undefined : files;
}

/** This function is the private name step of `prePush`. It gives 1 when it stops the push, and 0 otherwise. */
function privateNameStep(options: PrePushOptions, io: Pick<CliIo, "stderr">, refsOfPush: () => readonly PushedRef[] | undefined, pathsOf: PathsOfCommit): number {
  const readFile = options.readFile ?? ((path: string): string => readFileSync(path, "utf8"));
  const { tree } = options;
  const change = options.base !== undefined && tree === undefined;
  const stops = change || tree !== undefined ? "The check fails." : "The push stops.";
  const files = filesOfSettings(options);
  if (files === undefined) {
    io.stderr(`conventions pre-push: git cannot read a path of the git config ${PRIVATE_NAMES_FILE_CONFIG}. Correct the setting. ${stops}\n`);
    return 1;
  }
  const patterns = privatePatterns(options.env);
  if (files.length === 0 && patterns.length === 0) {
    // A push with no read is not a pass, so the line tells it. It does not stop the push
    io.stderr(`${NO_READ_LINE}\n`);
    return 0;
  }
  let names: PrivateNameList | undefined;
  if (files.length > 0) {
    // A list that the settings name and that the gate cannot read or parse stops the push: the check fails closed
    const fromEnv = privateNamesFiles({ [PRIVATE_NAMES_FILE_VARIABLE]: options.env[PRIVATE_NAMES_FILE_VARIABLE] }, () => undefined).length > 0;
    const source = fromEnv ? PRIVATE_NAMES_FILE_VARIABLE : `the git config ${PRIVATE_NAMES_FILE_CONFIG}`;
    const lists: PrivateNameList[] = [];
    for (const [at, file] of files.entries()) {
      const which = files.length === 1 ? `the private name list that ${source} names` : `private name list ${String(at + 1)} of the ${String(files.length)} that ${source} names`;
      const path = resolve(options.root, file);
      let text: string;
      try {
        text = readFile(path);
      } catch (error) {
        io.stderr(`conventions pre-push: Cannot read ${which}: ${readReason(error)}. Correct the setting or the file. ${stops}\n`);
        return 1;
      }
      try {
        lists.push(parsePrivateNames(text));
      } catch (error) {
        const reason = error instanceof PrivateNameListError ? error.reason : "the parse failed";
        io.stderr(`conventions pre-push: ${which.charAt(0).toUpperCase()}${which.slice(1)} is not valid: ${reason}. Correct the file. ${stops}\n`);
        return 1;
      }
      // The terms are private data themselves, so one git add in this repository must not be able to take them
      if (lists.at(-1)?.terms !== undefined && isInside(options.root, path)) {
        io.stderr(`conventions pre-push: ${which.charAt(0).toUpperCase()}${which.slice(1)} has terms, and the file is in the working tree. Move the file out of the repository, and correct the setting. ${stops}\n`);
        return 1;
      }
    }
    try {
      names = mergePrivateNames(lists);
    } catch (error) {
      const reason = error instanceof PrivateNameListError ? error.reason : "the merge failed";
      io.stderr(`conventions pre-push: The private name lists that ${source} names are not valid together: ${reason}. Give each name its own id. ${stops}\n`);
      return 1;
    }
  }
  const privates: PrivateSources = { ...(names === undefined ? {} : { names }), patterns };
  const repo = names === undefined || names.allow.length === 0 ? undefined : repoOfPush(options);
  const home = homeSettings(options.root, readFile);
  const breaks: Break[] = invalidPatternBreaks(patterns);
  const commits = new Set<string>();
  let lines = 0;
  if (change) {
    const head = options.head ?? "HEAD";
    const listed = options.git(["rev-list", head, `^${options.base}`, "--"]);
    if (listed === undefined) {
      io.stderr(`conventions pre-push: git cannot list the commits of ${options.base}..${head}. ${stops}\n`);
      return 1;
    }
    for (const sha of listed.split(/\r?\n/)) if (SHA.test(sha.trim())) commits.add(sha.trim());
  }
  const refBreaks: Break[] = [];
  const refs = change || tree !== undefined ? [] : refsOfPush();
  if (refs === undefined) return 1;
  for (const ref of refs) {
    for (const item of refNameBreaks(ref.remoteRef, ref.at, privates)) refBreaks.push(item);
    const tag = tagBreaks(ref, privates, home, options.git);
    if (tag === undefined) {
      io.stderr(`conventions pre-push: git cannot show the tag of pushed ref ${String(ref.at)}. ${stops}\n`);
      return 1;
    }
    for (const item of tag) refBreaks.push(item);
    lines += 1;
    for (const sha of ref.commits) commits.add(sha);
  }
  for (const sha of commits) {
    const read = readCommit(sha, privates, home, repo, options.git, pathsOf);
    if (read === undefined) {
      io.stderr(`conventions pre-push: git cannot show the commit ${sha.slice(0, 12)}. ${stops}\n`);
      return 1;
    }
    for (const item of read.breaks) breaks.push(item);
    lines += read.lines;
  }
  let treeFiles = 0;
  if (tree !== undefined) {
    const read = readTree(tree, privates, home, repo, options.git);
    if (read === undefined) {
      io.stderr(`conventions pre-push: git cannot show the tree of ${tree}. ${stops}\n`);
      return 1;
    }
    for (const item of read.breaks) breaks.push(item);
    lines += read.lines;
    treeFiles = read.files;
  }
  // The title and the body of a pull request are public, as a commit message is
  const pullRequest = change ? pullRequestOfRun(options.env) : undefined;
  let texts = 0;
  for (const [name, text] of [["pull request title", pullRequest?.title], ["pull request body", pullRequest?.body]] as const) {
    if (text === undefined) continue;
    texts += 1;
    for (const item of privateTextBreaks(name, text, privates, { allow: home.allow, homes: home.on })) breaks.push(item);
    lines += text === "" ? 0 : text.replace(/\r?\n$/, "").split(/\r?\n/).length;
  }
  const read = `${tree === undefined ? `${String(commits.size)} commits` : `${String(treeFiles)} files of the tree`}${texts > 0 ? " and the text of the pull request" : ""}, ${String(lines)} lines read`;
  const all = [...refBreaks, ...breaks];
  if (all.length === 0) {
    io.stderr(`conventions pre-push: ${read}, 0 breaks.\n`);
    return 0;
  }
  const out = [`conventions pre-push: ${read}, ${String(all.length)} breaks. ${stops}`];
  for (const item of all) {
    out.push(`  ${placeOf(item)}  ${item.message}`);
    if (item.fix !== undefined) out.push(`    fix: ${item.fix}`);
  }
  // A break of a ref name has its own repair, and a change of the commits does not help there
  if (breaks.length > 0 && tree !== undefined) out.push("Remove each text from the files. The history keeps the old text, so tell the owner of the repository.");
  else if (breaks.length > 0) out.push(change ? "Remove each text from the commits (git commit --amend, or git rebase) and from the pull request. Then push again." : "Change the commits (git commit --amend, or git rebase), and push again.");
  io.stderr(`${out.join("\n")}\n`);
  return 1;
}

/** The arguments of the command `pre-push`. */
export interface PrePushArgs {
  /** The name of the remote. A check in CI (`base`) uses `origin`. */
  readonly remote: string;
  readonly url?: string;
  readonly base?: string;
  readonly head?: string;
  /** The commit whose whole tree the command examines (`--tree <ref>`). */
  readonly tree?: string;
}

/**
 * This function reads the arguments of the command `pre-push`. The git hook gives the name of the remote and its URL.
 * A check in CI gives `--base <ref>` and, as an option, `--head <ref>`. A check of all files gives only `--tree <ref>`.
 * The function gives undefined for other arguments.
 */
export function parsePrePushArgs(args: readonly string[]): PrePushArgs | undefined {
  const positional: string[] = [];
  const range: { base?: string; head?: string; tree?: string } = {};
  for (let index = 0; index < args.length; index++) {
    const arg = args[index] ?? "";
    if (arg === "--base" || arg === "--head" || arg === "--tree") {
      const value = args[++index];
      if (value === undefined || value === "" || value.startsWith("-")) return undefined;
      range[arg === "--base" ? "base" : arg === "--head" ? "head" : "tree"] = value;
    } else if (arg.startsWith("-")) return undefined;
    else positional.push(arg);
  }
  const { base, head, tree } = range;
  if (tree !== undefined) return positional.length > 0 || base !== undefined || head !== undefined ? undefined : { remote: "origin", tree };
  if (base !== undefined) return positional.length > 0 ? undefined : { remote: "origin", base, ...(head === undefined ? {} : { head }) };
  const [remote, url] = positional;
  if (remote === undefined || head !== undefined || positional.length > 2) return undefined;
  return { remote, ...(url === undefined ? {} : { url }) };
}

/**
 * The options of each git start of the check. With them, a git configuration starts no command: no hook, no external diff
 * and no file system monitor. A textconv driver has its own name, so each diff command also gives `--no-textconv`.
 */
const SAFE_GIT_OPTIONS: readonly string[] = ["-c", "core.hooksPath=/dev/null", "-c", "diff.external=", "-c", "core.fsmonitor=false"];

/** This function gives the git function of the check in `root`: `runGit` with the safe options before the arguments. */
export function checkGit(root: string): (args: readonly string[]) => string | undefined {
  return (args) => runGit(root, [...SAFE_GIT_OPTIONS, ...args]);
}

/**
 * This function starts the command `pre-push` in the root of the git working tree of `io.cwd`. The bin and the bundle
 * `private-names.mjs` of the shared actions use it. Only the git hook reads `io.stdin`. The bin also gives `proseStep`,
 * the STE step of `prePush`. Each git start uses `checkGit`.
 */
export function runPrePushArgs(args: PrePushArgs, io: Pick<CliIo, "cwd" | "env" | "stderr" | "stdin">, proseStep?: ProseStep): number {
  const top = checkGit(io.cwd)(["rev-parse", "--show-toplevel"])?.trim() ?? "";
  const root = top === "" ? io.cwd : top;
  const { remote, url, base, head, tree } = args;
  const where = { remote, ...(url === undefined ? {} : { url }), ...(base === undefined ? {} : { base }), ...(head === undefined ? {} : { head }), ...(tree === undefined ? {} : { tree }) };
  return prePush({ ...where, input: base === undefined && tree === undefined ? (io.stdin ?? "") : "", env: io.env, root, git: checkGit(root), ...(proseStep === undefined ? {} : { proseStep }) }, io);
}

/** The marker line of the hook that `conventions hook install` writes. The command rewrites only a hook with this line. */
export const HOOK_MARKER = "# conventions hook: pre-push";

/** The first version of the package with the command `conventions pre-push`. */
export const FIRST_PRE_PUSH_VERSION = "0.37.1";

/**
 * The first version of the package that examines the merge of all private name lists of the settings. An older version
 * reads only the last list of the git config.
 */
export const ALL_NAME_LISTS_VERSION = "0.47.2";

/**
 * The first version of the package that reads the field `terms` of a private name list. An older version refuses a list
 * with that field, so it stops each push. The hook starts a local conventions only from this version.
 */
export const PRIVATE_TERMS_VERSION = "0.74.3";

/** This function gives the version of this package, from its package.json, or PRIVATE_TERMS_VERSION when it cannot read it. */
function ownVersion(): string {
  try {
    const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version?: unknown };
    return typeof version === "string" && /^\d+\.\d+\.\d+/.test(version) ? version : PRIVATE_TERMS_VERSION;
  } catch {
    return PRIVATE_TERMS_VERSION;
  }
}

/**
 * A Node program for the hook. Argument 1 is a package.json, and argument 2 is a version. The program exits 0 when the
 * version of the package.json is the same as or later than argument 2, and 1 otherwise. A pre-release counts as its release. It has no single quote, so the shell
 * gives it as one argument.
 */
const AT_LEAST =
  'let v;try{v=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).version}catch{process.exit(1)}' +
  'const a=String(v).split("-")[0].split(".").map(Number),b=process.argv[2].split(".").map(Number);' +
  "for(let i=0;i<3;i++)if(a[i]!==b[i])process.exit(a[i]>b[i]?0:1);process.exit(0)";

/**
 * The text of the hook `pre-push` that `conventions hook install` writes: a POSIX shell script.
 *
 * Git keeps one hooks folder for all worktrees of a repository, but each worktree has its own node_modules. A worktree
 * of an older branch can have an old conventions. Before 0.37.1, it has no pre-push command. Before 0.47.2, it reads
 * only one private name list. Before 0.74.3, it refuses a list with terms, and it does not examine the author of a
 * commit. Then the hook starts the version that wrote it, with pnpm dlx. The hook stays
 * closed: when no conventions can start, the push stops.
 */
export const PRE_PUSH_HOOK: string = `#!/bin/sh
${HOOK_MARKER}
# The command "conventions hook install" wrote this file, and each install writes it again.
# The hook examines the new commits of each push with the private name list, and lints their prose with ste-lint.
# All worktrees use this file. A worktree can have a conventions older than ${PRIVATE_TERMS_VERSION}.
# It does not read each private name list, or it refuses a list with terms. Then the hook starts the version that wrote it.
root="$(git rev-parse --show-toplevel)" || exit 1
bin="$root/node_modules/.bin/conventions"
pkg="$root/node_modules/@mark1russell7/conventions/package.json"
if [ -x "$bin" ] && node -e '${AT_LEAST}' "$pkg" ${PRIVATE_TERMS_VERSION} 2>/dev/null; then
  exec "$bin" pre-push "$@"
fi
exec pnpm dlx @mark1russell7/conventions@${ownVersion()} pre-push "$@"
`;

/** The options of `installHook`. */
export interface HookOptions {
  /** The folder of the command. A relative hooks folder of git starts here. */
  readonly cwd: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  /** This function starts git in `cwd`, and gives its output, or undefined when git fails. */
  readonly git: (args: readonly string[]) => string | undefined;
}

/**
 * This function is the command `conventions hook install`. It writes the hook `pre-push` into the hooks folder of git,
 * so it uses the folder of `core.hooksPath` and works in a worktree. It keeps a hook that does not have `HOOK_MARKER`, and writes a warning.
 * In CI or outside a git repository, it writes one line and does nothing.
 */
export function installHook(options: HookOptions, io: Pick<CliIo, "stdout" | "stderr">): number {
  if (isCi(options.env)) {
    io.stdout("conventions hook install: CI has no push hook, so the command does nothing.\n");
    return 0;
  }
  const hooks = options.git(["rev-parse", "--git-path", "hooks"])?.trim() ?? "";
  if (hooks === "") {
    io.stdout("conventions hook install: The folder is not in a git repository, so the command does nothing.\n");
    return 0;
  }
  const dir = resolve(options.cwd, hooks);
  const file = join(dir, "pre-push");
  const shown = `${hooks.replace(/[\\/]+$/, "")}/pre-push`;
  const before = existsSync(file) ? readFileSync(file, "utf8") : undefined;
  if (before !== undefined && !before.includes(HOOK_MARKER)) {
    io.stderr(`conventions hook install: warning: ${shown} exists and conventions did not write it. The command keeps it. Add the line 'conventions pre-push "$@"' to it, or remove it and install again.\n`);
    return 0;
  }
  if (before === PRE_PUSH_HOOK) {
    io.stdout(`conventions hook install: ${shown} is current.\n`);
    return 0;
  }
  try {
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, PRE_PUSH_HOOK, { mode: 0o755 });
    chmodSync(file, 0o755);
  } catch (error) {
    io.stderr(`conventions hook install: Cannot write ${shown}: ${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  }
  io.stdout(`conventions hook install: ${before === undefined ? "wrote" : "updated"} ${shown}.\n`);
  return 0;
}
