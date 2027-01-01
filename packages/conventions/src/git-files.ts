/**
 * The facts of git that a check reads from the files of the git folder, with no process start. The facts are the URL of
 * the remote origin, the default branch of origin and the commit of a branch of origin. Each other question goes to git.
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

/** The answer to a question to git: the output, or undefined when git fails. */
export interface GitAnswer {
  readonly out: string | undefined;
}

/** This function gives the text of a file, or undefined when it cannot read the file. */
function readIfFile(file: string): string | undefined {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return undefined;
  }
}

/** The two git folders of a checkout. They are the same folder in the main worktree. */
interface GitFolders {
  /** The folder of this worktree: its HEAD and its file `config.worktree`. */
  readonly own: string;
  /** The folder with the configuration and the refs that all worktrees share. */
  readonly common: string;
}

/**
 * This function gives the git folders of the checkout at `root`. The folder `.git` of a linked worktree is a file: it
 * names the folder of the worktree, and that folder names the common one.
 */
function gitFolders(root: string): GitFolders | undefined {
  // These variables move the git folder, so only git can tell where it is
  if (process.env["GIT_DIR"] !== undefined || process.env["GIT_COMMON_DIR"] !== undefined) return undefined;
  let dir = resolve(root);
  while (!existsSync(join(dir, ".git"))) {
    const parent = dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
  let folder = join(dir, ".git");
  if (statSync(folder).isFile()) {
    const target = /^gitdir: (.+)$/m.exec(readIfFile(folder) ?? "")?.[1]?.trim();
    if (target === undefined) return undefined;
    folder = resolve(dir, target);
  }
  const common = readIfFile(join(folder, "commondir"))?.trim();
  return { own: folder, common: common === undefined || common === "" ? folder : resolve(folder, common) };
}

/**
 * This function gives the URL of the remote origin from the text of a git configuration. It gives undefined when only git
 * can tell. This is a text that includes a different file, a rewrite rule, or a value that is not a plain URL of GitHub.
 */
export function originUrlOf(config: string): string | undefined {
  if (/^\s*\[include|insteadof\s*=/im.test(config)) return undefined;
  let inOrigin = false;
  const urls: string[] = [];
  for (const line of config.split(/\r?\n/)) {
    if (/^\s*\[/.test(line)) inOrigin = /^\s*\[remote "origin"\]\s*$/.test(line);
    else if (inOrigin) {
      const url = /^\s*url\s*=\s*(.*?)\s*$/i.exec(line)?.[1];
      if (url !== undefined) urls.push(url);
    }
  }
  const [url] = urls;
  return urls.length === 1 && url !== undefined && /^(?:https:\/\/|ssh:\/\/git@|git@)github\.com[:/][\w./-]+$/.test(url) ? url : undefined;
}

/** This function gives the commit of a branch of origin from its loose file, or from the file `packed-refs`. */
function originCommit(folder: string, branch: string): string | undefined {
  const name = `refs/remotes/origin/${branch}`;
  const loose = readIfFile(join(folder, name))?.trim();
  if (loose !== undefined) return /^[0-9a-f]{40,64}$/.test(loose) ? loose : undefined;
  const line = readIfFile(join(folder, "packed-refs"))
    ?.split("\n")
    .find((item) => item.trimEnd().endsWith(` ${name}`));
  return line === undefined ? undefined : /^([0-9a-f]{40,64}) /.exec(line)?.[1];
}

/**
 * This function answers a question to git from the files of the git folder of `root`. It gives undefined when it has no
 * sure answer: then the caller starts git. The questions are `remote get-url origin`, the `symbolic-ref` of the default
 * branch of origin and the `rev-parse` of a branch of origin.
 */
export function gitFromFiles(root: string, args: readonly string[]): GitAnswer | undefined {
  const question = args.join(" ");
  const branch = /^rev-parse --verify --quiet origin\/([\w./-]+)\^\{commit\}$/.exec(question)?.[1];
  const head = question === "symbolic-ref --quiet --short refs/remotes/origin/HEAD";
  if (question !== "remote get-url origin" && !head && branch === undefined) return undefined;
  const folders = gitFolders(root);
  if (folders === undefined) return undefined;
  const folder = folders.common;
  if (branch !== undefined) {
    const commit = originCommit(folder, branch);
    return commit === undefined ? undefined : { out: `${commit}\n` };
  }
  if (head) {
    const text = readIfFile(join(folder, "refs/remotes/origin/HEAD"));
    const target = /^ref: refs\/remotes\/(\S+)\s*$/.exec(text ?? "")?.[1];
    if (target !== undefined) return { out: `${target}\n` };
    // Git keeps a symbolic ref as a file only when it keeps refs as files. Then the folder refs/heads exists.
    const heads = join(folder, "refs/heads");
    return text === undefined && existsSync(heads) && statSync(heads).isDirectory() ? { out: undefined } : undefined;
  }
  // A worktree can have its own configuration after the shared one. A second URL there sends the question to git.
  const url = originUrlOf(`${readIfFile(join(folder, "config")) ?? ""}\n${readIfFile(join(folders.own, "config.worktree")) ?? ""}`);
  return url === undefined ? undefined : { out: `${url}\n` };
}
