// Opens or updates the pull request of the refresh of the home indexes, after the job exports of homes-npm.yml wrote a new
// index of the exports (packages/conventions/src/home-exports.ts).
//
//   node scripts/homes/refresh-pr.ts
//
// Before this script, each release of a home with new names made the index old, and a person had to download the
// artifact home-exports and commit it. When nobody did that in the grace of exports.ts, the job on main went red.
// Now the job gives the token of the version App to this script. The script commits the new index (and the new index of
// the shapes, when it changed too) with a patch changeset of conventions on the branch BRANCH, from the commit of the run.
// It pushes the branch with force, opens the pull request or updates the open one, and turns on auto-merge. The token of
// an App starts the checks of the pull request with no approval, so the pull request merges itself when the checks pass.
//
// The script does nothing when the index of the exports did not change. A new index of the shapes alone opens no pull
// request: the shapes index has the version of each package, so it changes at each release of a home. A failure of
// auto-merge gives a warning, not a failure: the pull request stays open for a person.
//
// The environment:
//   GH_TOKEN      The token of the version App (actions/create-github-app-token)
//   APP_SLUG      The slug of the App, for the name and the email of the commit
//   REPOSITORY    owner/name of the repository
//   RUN_ID        The run of the job, for the link in the text of the pull request
//   GITHUB_STEP_SUMMARY  The summary file of the step (optional)
import { execFileSync } from "node:child_process";
import { appendFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { errorText, gh } from "../lib/gh.ts";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

/** The branch of the pull request of the refresh. Each run writes it again from the commit of the run. */
export const BRANCH = "homes-index-refresh";

/** The index of the exports. Only a change of this file opens the pull request. */
export const EXPORTS_FILE = "packages/conventions/src/home-exports.ts";

/** The index of the shapes. The pull request takes it when it changed too. */
export const SHAPES_FILE = "packages/conventions/src/home-shapes.ts";

/** The title of the pull request, and the message of its commit. */
export const TITLE = "fix(conventions): the indexes of the homes follow npm";

/** This function gives the changed index files from the output of `git status --porcelain`, in a fixed order. */
export function changedIndexFiles(porcelain: string): string[] {
  const paths = new Set(
    porcelain
      .split("\n")
      .filter((line) => line.length > 3)
      .map((line) => line.slice(3).trim()),
  );
  return [EXPORTS_FILE, SHAPES_FILE].filter((file) => paths.has(file));
}

/** This function gives the path of the changeset of a refresh on a day (YYYY-MM-DD), from the root of the repository. */
export function changesetPath(day: string): string {
  return `.changeset/homes-index-${day}.md`;
}

/** This function gives the text of the patch changeset of conventions for the changed index files. */
export function changesetText(files: readonly string[]): string {
  const names = files.map((file) => `\`${file.slice(file.lastIndexOf("/") + 1)}\``).join(" and ");
  return `---\n"@mark1russell7/conventions": patch\n---\n\nThe job of the home indexes wrote ${names} again from the latest version of each home on npm.\n`;
}

/** This function gives the text of the pull request: the changed files and the link to the run. */
export function pullRequestBody(files: readonly string[], runUrl: string): string {
  return [
    "The job exports of the workflow Homes npm found new names of the homes on npm. It wrote these files again from the latest version of each home package:",
    "",
    ...files.map((file) => `- \`${file}\``),
    "",
    `The run: ${runUrl}`,
    "",
    "The token of the version App opened this pull request, so its checks start with no approval. Auto-merge merges it when the checks pass. The next run of the job writes the branch again from main, with the newest names.",
  ].join("\n");
}

/** What the script did. */
export interface RefreshOutcome {
  readonly action: "none" | "opened" | "updated";
  readonly files: readonly string[];
  readonly number?: number | undefined;
  readonly autoMerge?: boolean | undefined;
  readonly lines: readonly string[];
}

/** The parts of the script that a test changes. */
export interface RefreshTools {
  /** One start of git in the root of the repository, which gives its standard output. */
  readonly git: (args: readonly string[]) => string;
  /** One start of gh, which gives its standard output. */
  readonly gh: (args: readonly string[]) => Promise<string>;
  /** The write of a file, with a path from the root of the repository. */
  readonly write: (path: string, text: string) => void;
}

/** The inputs of the script, from the environment of the step. */
export interface RefreshInputs {
  readonly repository: string;
  readonly runId: string;
  readonly appSlug: string;
  readonly day: string;
}

/** This function gives the number of a pull request from its URL, the output of `gh pr create`. */
export function pullNumber(url: string): number {
  const match = /\/pull\/(\d+)\s*$/u.exec(url.trim());
  if (match?.[1] === undefined) throw new Error(`gh pr create gave no pull request URL: ${url.trim()}`);
  return Number(match[1]);
}

/**
 * This function commits the changed index files on BRANCH, pushes the branch with force, opens or updates the pull
 * request and turns on auto-merge. It does nothing when the index of the exports did not change.
 */
export async function refresh(inputs: RefreshInputs, tools: RefreshTools): Promise<RefreshOutcome> {
  const files = changedIndexFiles(tools.git(["status", "--porcelain", "--", EXPORTS_FILE, SHAPES_FILE]));
  if (!files.includes(EXPORTS_FILE)) {
    return { action: "none", files, lines: ["The index of the exports did not change, so the job opens no pull request."] };
  }
  const changeset = changesetPath(inputs.day);
  tools.write(changeset, changesetText(files));
  const bot = `${inputs.appSlug}[bot]`;
  const userId = (await tools.gh(["api", `users/${bot}`, "--jq", ".id"])).trim();
  tools.git(["config", "user.name", bot]);
  tools.git(["config", "user.email", `${userId}+${bot}@users.noreply.github.com`]);
  tools.git(["switch", "-C", BRANCH]);
  tools.git(["add", "--", ...files, changeset]);
  tools.git(["commit", "-m", TITLE]);
  // The checkout keeps no credentials. gh gives git the token of GH_TOKEN.
  await tools.gh(["auth", "setup-git"]);
  tools.git(["push", "--force", "origin", `HEAD:refs/heads/${BRANCH}`]);
  const body = pullRequestBody(files, `https://github.com/${inputs.repository}/actions/runs/${inputs.runId}`);
  const open = (await tools.gh(["pr", "list", "-R", inputs.repository, "--head", BRANCH, "--state", "open", "--json", "number", "--jq", ".[0].number // empty"])).trim();
  let number: number;
  let action: "opened" | "updated";
  if (open === "") {
    number = pullNumber(await tools.gh(["pr", "create", "-R", inputs.repository, "--base", "main", "--head", BRANCH, "--title", TITLE, "--body", body]));
    action = "opened";
  } else {
    number = Number(open);
    await tools.gh(["pr", "edit", String(number), "-R", inputs.repository, "--body", body]);
    action = "updated";
  }
  const lines = [`The job ${action} pull request #${number} with ${files.map((file) => `\`${file}\``).join(" and ")}.`];
  let autoMerge = true;
  try {
    await tools.gh(["pr", "merge", String(number), "-R", inputs.repository, "--auto", "--squash"]);
    lines.push("Auto-merge merges it when its checks pass.");
  } catch (error) {
    autoMerge = false;
    lines.push(`::warning title=Home indexes::Auto-merge of pull request #${number} failed. Merge it when its checks pass. ${errorText(error).trim()}`);
  }
  return { action, files, number, autoMerge, lines };
}

function required(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === "") throw new Error(`The environment has no ${name}`);
  return value;
}

async function main(): Promise<number> {
  const inputs: RefreshInputs = {
    repository: required("REPOSITORY"),
    runId: required("RUN_ID"),
    appSlug: required("APP_SLUG"),
    day: new Date().toISOString().slice(0, 10),
  };
  const outcome = await refresh(inputs, {
    git: (args) => execFileSync("git", [...args], { cwd: ROOT, encoding: "utf8" }),
    gh: (args) => gh(args),
    write: (path, text) => writeFileSync(join(ROOT, path), text),
  });
  for (const line of outcome.lines) process.stdout.write(`${line}\n`);
  const summary = process.env["GITHUB_STEP_SUMMARY"];
  if (summary !== undefined && summary !== "") appendFileSync(summary, `${outcome.lines.filter((line) => !line.startsWith("::")).join("\n")}\n`);
  return 0;
}

if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  process.exitCode = await main();
}
