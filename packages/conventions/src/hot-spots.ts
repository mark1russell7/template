/**
 * The merge hot spots of a repository. A hot spot is a file that many pull requests change in a short time, so its merges make conflicts.
 * A split of such a file, with a place of its own for each entry, removes the conflicts. The entry is `@mark1russell7/conventions/hot-spots`.
 *
 * - The functions are pure. The caller starts git and gives its output: `git log --first-parent --format=<PULL_LOG_FORMAT> --name-only`.
 * - A pull request is a commit whose subject ends with `(#<number>)`, as the squash merge of GitHub writes it.
 * - A file in conflict between an open pull request and the main branch is a hot spot too. The caller gives these files.
 */

/** One merged pull request: its number, the time of its merge commit and the files that it changed. */
export interface PullCommit {
  readonly pull: number;
  readonly at: string;
  readonly files: readonly string[];
}

/** The files in conflict between one open pull request and the main branch. */
export interface PullConflict {
  readonly pull: number;
  readonly files: readonly string[];
}

/** One row of the rank. */
export interface HotSpot {
  readonly file: string;
  /** The count of the merged pull requests that changed the file. */
  readonly pulls: number;
  /** The open pull requests with a conflict in the file, the lowest number first. */
  readonly conflicts: readonly number[];
  /** True when `pulls` is more than the limit. */
  readonly over: boolean;
  /** The reason of a known hot spot, or undefined. */
  readonly known?: string | undefined;
}

/** The options of the rank. */
export interface HotSpotOptions {
  /** The most pull requests of a file that is no hot spot. The default is `HOT_SPOT_LIMIT`. */
  readonly limit?: number | undefined;
  /** The most rows. The default is each row. */
  readonly top?: number | undefined;
  /** The known hot spots with the reason of each one. They give no warning. */
  readonly known?: Readonly<Record<string, string>> | undefined;
  /** This function tells which files stay out, for example a folder with one file for each record. */
  readonly skip?: ((file: string) => boolean) | undefined;
}

/** The most pull requests in one week of a file that is no hot spot. */
export const HOT_SPOT_LIMIT = 15;

/** The format of `git log` that `pullCommitsOf` reads: a mark, the time of the commit, a mark and the subject. */
export const PULL_LOG_FORMAT = "%x1e%cI%x1f%s";

/** This function reads the output of `git log --format=<PULL_LOG_FORMAT> --name-only`. A commit with no number is no pull request. */
export function pullCommitsOf(log: string): PullCommit[] {
  return log.split("\x1e").flatMap((block) => {
    const [head = "", ...files] = block.split(/\r?\n/);
    const [at = "", subject = ""] = head.split("\x1f");
    const pull = /\(#(\d+)\)\s*$/.exec(subject)?.[1];
    return pull === undefined ? [] : [{ pull: Number(pull), at, files: [...new Set(files.filter((file) => file !== ""))].sort() }];
  });
}

/** This function gives the pull requests of each file. A pull request counts one time for a file. */
function pullsByFile(changes: readonly { readonly pull: number; readonly files: readonly string[] }[], skip: (file: string) => boolean): Map<string, Set<number>> {
  const out = new Map<string, Set<number>>();
  for (const { pull, files } of changes) {
    for (const file of files) if (!skip(file)) out.set(file, (out.get(file) ?? new Set()).add(pull));
  }
  return out;
}

/**
 * This function ranks the files: the most merged pull requests first, then the most conflicts, then the path. A file in conflict that no
 * merged pull request changed has a row too.
 */
export function rankHotSpots(commits: readonly PullCommit[], conflicts: readonly PullConflict[] = [], options: HotSpotOptions = {}): HotSpot[] {
  const { limit = HOT_SPOT_LIMIT, top, known = {}, skip = () => false } = options;
  const merged = pullsByFile(commits, skip);
  const open = pullsByFile(conflicts, skip);
  const rows = [...new Set([...merged.keys(), ...open.keys()])].map((file): HotSpot => {
    const pulls = merged.get(file)?.size ?? 0;
    const reason = Object.hasOwn(known, file) ? known[file] : undefined;
    return { file, pulls, conflicts: [...(open.get(file) ?? [])].sort((a, b) => a - b), over: pulls > limit, ...(reason === undefined ? {} : { known: reason }) };
  });
  rows.sort((a, b) => b.pulls - a.pulls || b.conflicts.length - a.conflicts.length || (a.file < b.file ? -1 : 1));
  return rows.slice(0, top);
}

/** This function gives the rows that need a split: each file over the limit that is no known hot spot. */
export function newHotSpots(rows: readonly HotSpot[]): HotSpot[] {
  return rows.filter((row) => row.over && row.known === undefined);
}
