// The issue of the dated rules: one open issue of this repository has the items of the last audit.
//
//   node scripts/conventions-audit/issue.ts --items <dated-items.json> --repo <owner/name> [--run <address>] [--dry-run]
//
// The script finds the open issue with the label `dated-rules` that the workflow opened. It writes the text of that issue
// again, or it opens the issue when there is none. With no item and no gap in the read, it closes the issue. With no item
// and a gap in the read, it changes nothing: a no-read is not a pass. --dry-run writes the title and the text to the
// log, and it starts only the read. Exit code 2 tells a wrong command or a file of another format.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { type GhOptions, errorText, gh } from "../lib/gh.ts";
import { type DatedItems, ITEMS_FORMAT, issueText } from "./items.ts";

/** The label of the issue. Only an issue with this label counts, because a person can open one with the same title. */
export const ISSUE_LABEL = "dated-rules";

/** What the script did. */
export type IssueChange = "opened" | "updated" | "closed" | "kept" | "none";

/** The parts of a start of the script. */
export interface IssueOptions extends GhOptions {
  /** The repository of the issue, as owner/name. */
  readonly repo: string;
  /** The address of the run of the audit. */
  readonly run?: string;
  /** The value `true` starts no command that changes GitHub. */
  readonly dryRun?: boolean;
}

/** This function makes the issue agree with the items, and it tells what it did. */
export async function keepIssue(list: DatedItems, options: IssueOptions): Promise<{ readonly change: IssueChange; readonly number: number | null }> {
  const open = JSON.parse(await gh(["issue", "list", "-R", options.repo, "--label", ISSUE_LABEL, "--state", "open", "--limit", "100", "--json", "number,author"], options)) as readonly { readonly number: number; readonly author: { readonly login: string } }[];
  const number = open.filter((each) => /(^|\/)github-actions$/.test(each.author.login)).reduce<number | null>((first, each) => (first === null ? each.number : Math.min(first, each.number)), null);
  const write = async (args: readonly string[]): Promise<void> => {
    if (options.dryRun !== true) await gh(args, options);
  };
  if (list.items.length === 0) {
    if (number === null) return { change: "none", number };
    if (list.notRead.length > 0) return { change: "kept", number };
    await write(["issue", "close", String(number), "-R", options.repo, "--comment", `No repository turns red in the ${String(list.windowDays)} days after ${list.today}.`]);
    return { change: "closed", number };
  }
  const { title, body } = issueText(list, options.run);
  const folder = mkdtempSync(join(tmpdir(), "dated-rules-issue-"));
  try {
    const file = join(folder, "body.md");
    writeFileSync(file, body);
    if (number !== null) {
      await write(["issue", "edit", String(number), "-R", options.repo, "--title", title, "--body-file", file]);
      return { change: "updated", number };
    }
    await write(["label", "create", ISSUE_LABEL, "-R", options.repo, "--force", "--description", "Repositories that a dated rule turns red soon", "--color", "D93F0B"]);
    await write(["issue", "create", "-R", options.repo, "--label", ISSUE_LABEL, "--title", title, "--body-file", file]);
    return { change: "opened", number };
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/** This function reads the file `dated-items.json`. It throws when the file has another format. */
export function readItems(text: string): DatedItems {
  const value = JSON.parse(text) as Partial<DatedItems> | null;
  if (value?.format !== ITEMS_FORMAT || !Array.isArray(value.items) || !Array.isArray(value.notRead)) throw new Error(`the file has not the format ${ITEMS_FORMAT}`);
  return value as DatedItems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { items: { type: "string", default: "" }, repo: { type: "string", default: "" }, run: { type: "string", default: "" }, "dry-run": { type: "boolean", default: false } } });
  let list: DatedItems;
  try {
    if (!/^[\w.-]+\/[\w.-]+$/.test(values.repo)) throw new Error("--repo must be owner/name");
    list = readItems(readFileSync(values.items, "utf8"));
  } catch (error) {
    console.error(`Usage: --items <dated-items.json> --repo <owner/name>: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(2);
  }
  try {
    const { change, number } = await keepIssue(list, { repo: values.repo, run: values.run, dryRun: values["dry-run"] });
    if (values["dry-run"]) {
      const { title, body } = issueText(list, values.run);
      console.log(`${title}\n\n${body}`);
    }
    console.log(`The issue of the dated rules${number === null ? "" : ` (${String(number)})`}: ${change}${values["dry-run"] ? ", a dry run" : ""}. ${String(list.items.length)} items.`);
  } catch (error) {
    console.log(`::error title=The issue of the dated rules::The issue did not change: ${errorText(error).split("\n")[0] ?? ""}`);
    process.exit(1);
  }
}
