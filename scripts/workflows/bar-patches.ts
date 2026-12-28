// The patches that turn the shared site bar on. For each public site, this command reads the files of the site at one commit
// of the default branch, repairs the old header (bar-repair.ts), and writes one patch file. `git apply` applies the patch in a
// checkout of that commit. The command changes no repository and opens no pull request.
//
//   GH_TOKEN=... node scripts/workflows/bar-patches.ts --out <folder> [--site <owner>/<name>]... [--json]
//
// It prints a Markdown table, or JSON with --json: the commit and the result of each site. A site with no patch has the reason
// and needs a person. A wrong option gives exit code 2. A site that the command cannot read gives exit code 1, after the patches
// of the other sites. The script needs no install, so it can start in a checkout only.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { OWNERS } from "../../packages/conventions/src/owners.ts";
import { cell } from "../../packages/site-pages/src/check/check.ts";
import { repairSite, SITE_FILE, siteFolder, type SiteRepair, type SiteSource } from "./bar-repair.ts";
import { siteList, siteUrl, sitesOf, type Site } from "./site-list.ts";

/** One site of the result: its commit, the state, and the path of its patch. */
export interface BarPatch extends Site {
  readonly commit: string;
  readonly state: SiteRepair["state"] | "no-read";
  readonly reasons: readonly string[];
  readonly notes: readonly string[];
  /** The file of the patch, or undefined for a site with no patch. */
  readonly patch?: string | undefined;
}

/** The files that a repair can read or change. A longer file than the limit is data, and GitHub cuts its text. */
const SOURCE = /\.(?:html|css|astro|[cm]?[jt]sx?)$/;
const TEXT_LIMIT = 500_000;
const BLOBS = 60;

const gh = (...args: string[]): unknown => JSON.parse(execFileSync("gh", ["api", ...args], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 }));

/** The text of one file in an answer of GitHub, or null for no file. */
type Text = { readonly text?: string | null } | null | undefined;

/** This function gives the patch of a site, from the text of each file before and after the change. */
export function patchOf(files: ReadonlyMap<string, { readonly before: string; readonly after: string }>): string {
  const temp = mkdtempSync(join(tmpdir(), "bar-patch-"));
  try {
    for (const [file, { before, after }] of files) {
      for (const [side, text] of [["a", before], ["b", after]] as const) {
        const path = join(temp, side, file);
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, text);
      }
    }
    // The settings of the person who starts the command do not change the patch
    const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
    const run = spawnSync("git", ["diff", "--no-index", "--no-prefix", "--no-color", "--no-ext-diff", "--abbrev=7", "a", "b"], { cwd: temp, encoding: "utf8", env, maxBuffer: 64 * 1024 * 1024 });
    // The exit code 1 of this command is "the two folders are different"
    if (run.status !== 1) throw new Error(run.stderr || `git diff gave the exit code ${String(run.status)}.`);
    return run.stdout;
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

/** This function reads the files of one site at the commit of its default branch. */
function sourceOf({ owner, name }: Site): { readonly commit: string; readonly source: SiteSource; readonly large: readonly string[] } {
  const repository = `repository(owner: ${JSON.stringify(owner)}, name: ${JSON.stringify(name)})`;
  const query = (fields: string): Record<string, unknown> => {
    const { data } = gh("graphql", "-f", `query={ ${repository} { ${fields} } }`) as { data: { repository: Record<string, unknown> | null } };
    if (data.repository === null) throw new Error("GitHub gave no files of the repository");
    return data.repository;
  };
  const branch = query("defaultBranchRef { target { oid } }")["defaultBranchRef"] as { target: { oid: string } } | null;
  if (branch === null) throw new Error("the repository has no default branch");
  const commit = branch.target.oid;
  const blob = (expression: string): string => `object(expression: ${JSON.stringify(expression)}) { ... on Blob { text } }`;
  const root = query(`site: ${blob(`${commit}:${SITE_FILE}`)} manifest: ${blob(`${commit}:package.json`)}`) as { site: Text; manifest: Text };
  const site = root.site?.text ?? null;
  const folder = siteFolder(site);
  const files = new Map<string, string>();
  const large: string[] = [];
  if (folder !== undefined) {
    const tree = gh(`repos/${owner}/${name}/git/trees/${commit}:${folder}?recursive=1`) as { truncated?: boolean; tree: { path: string; type: string; size?: number; sha: string }[] };
    if (tree.truncated === true) throw new Error(`GitHub gave only a part of the files of ${folder}`);
    const sources = tree.tree.filter((entry) => entry.type === "blob" && SOURCE.test(entry.path));
    large.push(...sources.filter((entry) => (entry.size ?? 0) >= TEXT_LIMIT).map((entry) => entry.path));
    const read = sources.filter((entry) => !large.includes(entry.path));
    for (let start = 0; start < read.length; start += BLOBS) {
      const part = read.slice(start, start + BLOBS);
      const texts = query(part.map((entry, at) => `f${String(at)}: object(oid: ${JSON.stringify(entry.sha)}) { ... on Blob { text } }`).join(" ")) as Record<string, Text>;
      for (const [at, { path }] of part.entries()) {
        const text = texts[`f${String(at)}`]?.text;
        if (typeof text !== "string") throw new Error(`GitHub gave no text of ${path}`);
        files.set(path, text);
      }
    }
  }
  return { commit, large, source: { owner, name, site, manifest: root.manifest?.text ?? null, folder, files } };
}

/** This function gives the repair of one site and its patch. A site that GitHub does not give has the state `no-read`. */
function sitePatch(site: Site, out: string): BarPatch {
  let read: ReturnType<typeof sourceOf>;
  try {
    read = sourceOf(site);
  } catch (error) {
    // The first line has the cause. The rest is the command with its long query.
    return { ...site, commit: "", state: "no-read", reasons: [(error instanceof Error ? error.message : String(error)).split("\n")[0] ?? ""], notes: [] };
  }
  const { commit, source, large } = read;
  const { state, reasons, notes, files } = repairSite(source);
  const result = { owner: site.owner, name: site.name, commit, state, reasons, notes: [...notes, ...large.map((file) => `the repair did not read ${file}, which is too long`)] };
  if (state !== "patch") return result;
  const before = (file: string): string => (file === SITE_FILE ? source.site : source.files.get(file.slice((source.folder ?? "").length + 1))) ?? "";
  const patch = join(out, `${site.owner}-${site.name}.patch`);
  writeFileSync(patch, patchOf(new Map([...files].map(([file, after]) => [file, { before: before(file), after }]))));
  return { ...result, patch };
}

/** This function gives the Markdown of the result: the count of each state, and one row for each site. */
export function patchTable(sites: readonly BarPatch[]): string {
  const count = (state: BarPatch["state"]): string => String(sites.filter((site) => site.state === state).length);
  const lines = [
    `${String(sites.length)} public sites: ${count("patch")} have a patch, ${count("by-hand")} need a person, ${count("has")} have the bar, ${count("no-read")} have no read.`,
    "",
    "| Site | Commit | Result | Notes |",
    "| --- | --- | --- | --- |",
    ...sites.map((site) => `| [${site.owner}/${site.name}](${siteUrl(site.owner, site.name)}) | ${site.commit === "" ? "none" : `\`${site.commit.slice(0, 7)}\``} | ${site.state} | ${cell([...site.reasons, ...site.notes].join(". ") || "none")} |`),
  ];
  return `${lines.join("\n")}\n`;
}

function main(): number {
  let out: string;
  let json: boolean;
  let named: string[];
  try {
    const { values } = parseArgs({ options: { out: { type: "string" }, site: { type: "string", multiple: true, default: [] }, json: { type: "boolean", default: false } } });
    if (values.out === undefined) throw new Error("The option --out needs a folder for the patches.");
    const wrong = values.site.find((name) => !/^[\w.-]+\/[\w.-]+$/.test(name));
    if (wrong !== undefined) throw new Error(`The option --site needs <owner>/<name>, and not ${JSON.stringify(wrong)}.`);
    ({ out, json, site: named } = values as { out: string; json: boolean; site: string[] });
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    return 2;
  }
  const all = OWNERS.flatMap((owner) => sitesOf(owner.login));
  const { errors } = siteList(all, [], []);
  const has = (name: string): boolean => all.some((site) => `${site.owner}/${site.name}`.toLowerCase() === name.toLowerCase());
  errors.push(...named.filter((name) => !has(name)).map((name) => `${name} is not a public site.`));
  if (errors.length > 0) {
    process.stderr.write(`${errors.join("\n")}\n`);
    return 1;
  }
  const chosen = named.length === 0 ? all : all.filter((site) => named.some((name) => name.toLowerCase() === `${site.owner}/${site.name}`.toLowerCase()));
  mkdirSync(out, { recursive: true });
  const result = chosen.map((site) => sitePatch(site, out));
  process.stdout.write(json ? `${JSON.stringify(result, null, 2)}\n` : patchTable(result));
  return result.some((site) => site.state === "no-read") ? 1 : 0;
}

if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  process.exitCode = main();
}
