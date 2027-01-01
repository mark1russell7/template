/**
 * The rule `shared-docs`: each shared block of a document agrees with its lock, and each linked block points to its
 * home at a pinned commit. The home is on a server of others, so a fault of that server is a no read and not a break.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fetchTexts, type TextAnswer } from "../fetch-texts.ts";
import { NO_READ_DAYS, noteRead, readReads, readsFile, staleRead, writeReads, type ReadDays } from "../reads-record.ts";
import { serverFault } from "../text-load.ts";
import { byCode } from "../workspace.ts";
import { cleanPath, type Break, type Rule, type RuleContext } from "../rule.ts";

/**
 * The answer for one URL: the text of the file, or the reason why there is no text. `noRead` tells that the server or the
 * connection is the cause (a 5xx, a time-out or a lost connection), so the answer tells nothing about the file.
 */
export type HomeAnswer = { readonly text: string } | { readonly error: string; readonly noRead?: true };

/** A function that downloads each URL, and gives the answer for each URL. */
export type HomeFetch = (urls: readonly string[]) => ReadonlyMap<string, HomeAnswer>;

/** The time in milliseconds that the rule waits for one home, with its new tries. A home that does not answer in this time is a no read. */
export const HOME_TIMEOUT_MS = 30_000;

/** This function makes the answer of a home from a download. Each status that is not a 2xx is an error. */
export function homeAnswer(answer: TextAnswer): HomeAnswer {
  if ("error" in answer) return answer;
  if (answer.status >= 200 && answer.status < 300) return { text: answer.text };
  const error = `HTTP ${String(answer.status)}`;
  return serverFault(answer.status) ? { error, noRead: true } : { error };
}

/** This function downloads each URL, with no child process and with new tries. Each download stops after `HOME_TIMEOUT_MS`. */
export const githubFetch: HomeFetch = (urls) => new Map([...fetchTexts(urls, { timeoutMs: HOME_TIMEOUT_MS })].map(([url, answer]) => [url, homeAnswer(answer)]));

/** This function gives the SHA-256 of the lines of a block: the lines with LF line ends, and a last LF. */
export const blockHash = (body: readonly string[]): string => createHash("sha256").update(`${body.join("\n")}\n`).digest("hex");

/** A block of a document: its lines without the two marker lines, and the line of its start marker (from 1). */
interface Block {
  readonly body: readonly string[];
  readonly line: number;
}

/** A problem in the markers of a document, with its line when the rule knows it. */
interface MarkerProblem {
  readonly line?: number;
  readonly message: string;
}

/**
 * This function reads the blocks of one kind (`shared` or `linked`) of a text. A block is the text between
 * `<!-- <kind>:<id> -->` and `<!-- /<kind>:<id> -->`, each alone on its line.
 */
export function blocksOf(text: string, kind: "shared" | "linked", problems: MarkerProblem[]): Map<string, Block> {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const blocks = new Map<string, Block>();
  const start = new RegExp(`^<!-- ${kind}:([a-z0-9-]+) -->$`);
  const end = new RegExp(`^<!-- /${kind}:([a-z0-9-]+) -->$`);
  const loose = new RegExp(`^\\s*<!-- /?${kind}:`);
  let open: { id: string; line: number } | undefined;
  let body: string[] = [];
  lines.forEach((line, index) => {
    const s = start.exec(line);
    const e = end.exec(line);
    if (s) {
      if (open !== undefined) problems.push({ line: index + 1, message: `the ${kind} block "${s[1] ?? ""}" starts inside the block "${open.id}".` });
      open = { id: s[1] ?? "", line: index + 1 };
      body = [];
    } else if (e) {
      if (open === undefined || open.id !== e[1]) problems.push({ line: index + 1, message: `the end of "${e[1] ?? ""}" does not close the open block "${open?.id ?? "(none)"}".` });
      else if (blocks.has(open.id)) problems.push({ line: index + 1, message: `the ${kind} block "${open.id}" occurs two times.` });
      else blocks.set(open.id, { body, line: open.line });
      open = undefined;
    } else if (open !== undefined) {
      body.push(line);
    } else if (loose.test(line)) {
      problems.push({ line: index + 1, message: `a ${kind} marker must be alone on its line.` });
    }
  });
  if (open !== undefined) problems.push({ line: open.line, message: `the ${kind} block "${open.id}" has no end marker.` });
  return blocks;
}

/** A linked block in a lock: the home repository, the path of the file in it, the pinned commit and the SHA-256 of the block. */
interface LinkedEntry {
  readonly repo: string;
  readonly path: string;
  readonly commit: string;
  readonly sha256: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const linkOf = (l: LinkedEntry): string => `https://github.com/${l.repo}/blob/${l.commit}/${l.path}`;

/** This function gives the URL of the text of a home at its commit. */
export const homeUrl = (home: { readonly repo: string; readonly path: string; readonly commit: string }): string => `https://raw.githubusercontent.com/${home.repo}/${home.commit}/${home.path}`;

/** The result of the compare of a linked block with its home: the same text, a difference that is a break, or no read. */
export type LinkedResult = { readonly kind: "equal" } | { readonly kind: "different"; readonly message: string } | { readonly kind: "no read"; readonly message: string };

/**
 * This function compares a linked block with the answer of its home. A fault of the server is a no read. These are a
 * difference: a file or a block that does not exist, a text with another hash, and each other error.
 */
export function compareLinked(id: string, sha256: string, url: string, answer: HomeAnswer): LinkedResult {
  if ("error" in answer) {
    return { kind: answer.noRead === true ? "no read" : "different", message: `the home of the linked block "${id}" did not answer at ${url}: ${answer.error}.` };
  }
  const home = blocksOf(answer.text, "shared", []).get(id);
  if (home === undefined) return { kind: "different", message: `the home ${url} has no shared block "${id}".` };
  const hash = blockHash(home.body);
  return hash === sha256 ? { kind: "equal" } : { kind: "different", message: `the linked block "${id}" at ${url} has the hash ${hash}, not the hash of its lock.` };
}

/** A linked block with its lock file. */
interface LinkedBlock {
  readonly lock: string;
  readonly id: string;
  readonly entry: LinkedEntry;
}

/**
 * This function downloads the homes of the linked blocks, and gives the breaks and the no reads. A no read is a break only
 * when the record of the reads has no good read of the same link for `NO_READ_DAYS` days.
 */
function compareHomes(blocks: readonly LinkedBlock[], fetchHomes: HomeFetch, context: RuleContext): { readonly breaks: Break[]; readonly noReads: string[] } {
  const answers = fetchHomes([...new Set(blocks.map(({ entry }) => homeUrl(entry)))]);
  const today = context.today ?? new Date().toISOString().slice(0, 10);
  const file = readsFile(context.root);
  const before = file === undefined ? undefined : readReads(file);
  const reads: Record<string, ReadDays> = {};
  const breaks: Break[] = [];
  const noReads: { readonly message: string; readonly days: ReadDays | undefined }[] = [];
  for (const { lock, id, entry } of blocks) {
    const url = homeUrl(entry);
    // A home with no answer at all in the map has no reason, so it stays a break: a gate fails closed
    const answer = answers.get(url) ?? { error: "no answer" };
    const result = compareLinked(id, entry.sha256, url, answer);
    const days = "text" in answer || result.kind === "no read" ? noteRead(before?.[url], "text" in answer, today) : before?.[url];
    if (days !== undefined) reads[url] = days;
    if (result.kind === "different") breaks.push({ file: lock, message: result.message });
    if (result.kind !== "no read") continue;
    if (days !== undefined && staleRead(days, today)) {
      breaks.push({
        file: lock,
        message: `${result.message} The link has no good read since ${days.noReadSince ?? today}, ${String(NO_READ_DAYS)} days or more.`,
        fix: "Open the link. Is the home gone? Then point the lock to a new home, or put the text of the block back. Does the link answer? Then start the check again.",
      });
      continue;
    }
    noReads.push({ message: result.message, days });
  }
  const kept = file !== undefined && writeReads(file, reads);
  const daysText = (days: ReadDays | undefined): string =>
    kept
      ? `${before === undefined ? "The check has no earlier record. " : ""}The first no read is of ${days?.noReadSince ?? today}${days?.good === undefined ? "" : `, and the last good read is of ${days.good}`}. The check fails after ${String(NO_READ_DAYS)} days with no good read.`
      : "The check cannot keep a record of the day, because it cannot write into the folder node_modules.";
  return { breaks, noReads: noReads.map(({ message, days }) => `${message} This is a fault of the server or of the connection, not of the change. ${daysText(days)}`) };
}

/** This function tells if the rule downloads the homes, from the option `remote` and the environment. */
function downloads(remote: string, env: Readonly<Record<string, string | undefined>>): boolean {
  if (remote === "always") return true;
  if (remote === "never") return false;
  return env["CI"] === "true";
}

/** This function makes the rule with the download function `fetchHomes`. The tests give a fake function. */
export function sharedDocsRule(fetchHomes: HomeFetch = githubFetch): Rule {
  // The check downloads the homes, and `noRead` tells what it did not read: one download for each context
  const noReads = new WeakMap<RuleContext, string>();
  return {
    id: "shared-docs",
    title: "Each shared block of a document agrees with its lock file, and each linked block has the link to its home at the pinned commit, with the hash of the home block.",
    reason:
      "Three repositories kept copies of the same blocks of docs/PROMOTION.md, each with its own copy of a check script. A change in one copy did not get to the others: on 2026-11-03 the block win-test of three repositories had a hash that the home in rigor did not have. A linked block keeps one copy, in its home, and pins the commit, so a change of the home is a deliberate update of the lock.",
    fix: 'Make the block agree with the lock, or update the lock in each repository that keeps a copy. For a block with a home in another repository, remove the copy, write `<!-- linked:<id> -->` with the link https://github.com/<repo>/blob/<commit>/<path>, and give `{repo, path, commit, sha256}` in the field "linked" of the lock.',
    sources: [
      { repo: "layout-contract", rule: "check-shared", doc: "scripts/check-shared.mjs (#155, the linked form of a shared block)" },
      { repo: "packing", rule: "check-shared", doc: "scripts/check-shared.mjs (the same script)" },
      { repo: "highways", rule: "check-shared", doc: "scripts/check-shared.mjs (the same script)" },
    ],
    options: {
      locks: { type: "strings", default: [], description: "The lock files to check. With no value, the rule checks each tracked file with the name `shared.lock.json`." },
      remote: { type: "string", default: "ci", description: 'When the rule downloads the home of each linked block and compares its hash: "ci" (only when the variable CI is "true"), "always" or "never".' },
    },
    check(context, options) {
      const named = options["locks"] as readonly string[];
      let locks: readonly string[];
      if (named.length > 0) {
        locks = named.map(cleanPath);
      } else {
        const files = context.gitFiles();
        if (files === undefined) return { skipped: "the root is not in a git repository" };
        locks = files.filter((file) => file === "shared.lock.json" || file.endsWith("/shared.lock.json")).sort(byCode);
      }
      if (locks.length === 0) return { skipped: "the repository has no file shared.lock.json" };
      const breaks: Break[] = [];
      const remote: LinkedBlock[] = [];
      for (const lockPath of locks) {
        if (!existsSync(join(context.root, lockPath))) {
          breaks.push({ file: lockPath, message: `the option locks names ${lockPath}, and the file does not exist.` });
          continue;
        }
        let lockFile: unknown;
        try {
          lockFile = JSON.parse(readFileSync(join(context.root, lockPath), "utf8"));
        } catch (error) {
          breaks.push({ file: lockPath, message: `${lockPath} is not JSON: ${error instanceof Error ? error.message : String(error)}` });
          continue;
        }
        if (!isRecord(lockFile)) {
          breaks.push({ file: lockPath, message: `${lockPath} is not a JSON object.` });
          continue;
        }
        if (typeof lockFile["file"] !== "string") {
          breaks.push({ file: lockPath, message: `${lockPath} has no field "file": the document of its blocks.` });
          continue;
        }
        if (!isRecord(lockFile["blocks"]) && !isRecord(lockFile["linked"])) {
          breaks.push({ file: lockPath, message: `${lockPath} has no field "blocks" and no field "linked", so it locks nothing.` });
          continue;
        }
        const lock = isRecord(lockFile["blocks"]) ? lockFile["blocks"] : {};
        const links = isRecord(lockFile["linked"]) ? lockFile["linked"] : {};
        const doc = cleanPath(lockFile["file"]);
        if (!existsSync(join(context.root, doc))) {
          breaks.push({ file: lockPath, message: `${lockPath} locks the blocks of ${doc}, and the file does not exist.` });
          continue;
        }
        const problems: MarkerProblem[] = [];
        const text = readFileSync(join(context.root, doc), "utf8");
        const shared = blocksOf(text, "shared", problems);
        const linked = blocksOf(text, "linked", problems);
        for (const p of problems) breaks.push({ file: doc, ...(p.line !== undefined ? { line: p.line } : {}), message: p.message });

        for (const [id, hash] of Object.entries(lock).sort(([a], [b]) => byCode(a, b))) {
          const block = shared.get(id);
          if (block === undefined) breaks.push({ file: doc, message: `the shared block "${id}" of ${lockPath} is missing in ${doc}.` });
          else if (blockHash(block.body) !== hash) breaks.push({ file: doc, line: block.line, message: `the shared block "${id}" differs from ${lockPath}: its hash is ${blockHash(block.body)}.` });
        }
        for (const [id, block] of shared) if (!(id in lock)) breaks.push({ file: doc, line: block.line, message: `the shared block "${id}" is not in ${lockPath}.` });

        for (const [id, value] of Object.entries(links).sort(([a], [b]) => byCode(a, b))) {
          if (!isRecord(value)) {
            breaks.push({ file: lockPath, message: `the linked block "${id}" of ${lockPath} is not an object {repo, path, commit, sha256}.` });
            continue;
          }
          const entry: LinkedEntry = { repo: String(value["repo"] ?? ""), path: String(value["path"] ?? ""), commit: String(value["commit"] ?? ""), sha256: String(value["sha256"] ?? "") };
          const before = breaks.length;
          if (!/^[\w.-]+\/[\w.-]+$/.test(entry.repo)) breaks.push({ file: lockPath, message: `the linked block "${id}" needs a repository "<owner>/<name>", not "${entry.repo}".` });
          if (entry.path === "") breaks.push({ file: lockPath, message: `the linked block "${id}" needs the path of its file in the home.` });
          if (!/^[0-9a-f]{40}$/.test(entry.commit)) breaks.push({ file: lockPath, message: `the linked block "${id}" needs a full commit of 40 hex digits, not "${entry.commit}".` });
          if (!/^[0-9a-f]{64}$/.test(entry.sha256)) breaks.push({ file: lockPath, message: `the linked block "${id}" needs a SHA-256 of 64 hex digits.` });
          const copy = shared.get(id);
          if (copy !== undefined) breaks.push({ file: doc, line: copy.line, message: `the linked block "${id}" also has a copy in ${doc}. Remove the copy.` });
          const block = linked.get(id);
          if (block === undefined) breaks.push({ file: doc, message: `the linked block "${id}" of ${lockPath} has no "<!-- linked:${id} -->" block in ${doc}.` });
          else if (!block.body.join("\n").includes(linkOf(entry))) breaks.push({ file: doc, line: block.line, message: `the linked block "${id}" does not contain the link ${linkOf(entry)}.` });
          if (breaks.length === before) remote.push({ lock: lockPath, id, entry });
        }
        for (const [id, block] of linked) if (!(id in links)) breaks.push({ file: doc, line: block.line, message: `the linked block "${id}" is not in the field "linked" of ${lockPath}.` });
      }

      if (remote.length > 0 && downloads(String(options["remote"]), context.env)) {
        const homes = compareHomes(remote, fetchHomes, context);
        breaks.push(...homes.breaks);
        if (homes.noReads.length > 0) noReads.set(context, homes.noReads.join(" "));
      }
      return breaks;
    },
    noRead: (context) => noReads.get(context),
  };
}

export const sharedDocs: Rule = sharedDocsRule();
