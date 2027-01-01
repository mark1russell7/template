// The sites of the audit of the live sites (site-audit.yml, the job sites). They are the public repositories with a Pages
// site that are not archived, of each owner of the package conventions. The input sites names some of them, and the input
// skip takes some out, each with its written reason. It needs no install: it imports only node: modules and the list of the owners, which has no import.
//
//   SITES=a,b SKIP="c=the site has no page yet" GH_TOKEN=... node scripts/workflows/site-list.ts
//
// It writes three outputs into GITHUB_OUTPUT: list, the names of the sites in order (JSON), owners, the owner of each
// name (a JSON object), and shards, the shards of the job nav (JSON). A named site that no owner has, or a name that two
// owners have, gives exit code 1. A site to skip with no written reason also gives exit code 1. The log and the summary of
// the job name each site that the audit skips, with its reason. Thus no site stays out of the audit in silence.
import { execFileSync } from "node:child_process";
import { appendFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { OWNERS, sharedNames } from "../../packages/conventions/src/owners.ts";

/** A public repository with a Pages site. */
export interface Site {
  readonly owner: string;
  readonly name: string;
}

/** A site that the audit does not read, with the written reason. */
export interface SkippedSite {
  readonly name: string;
  readonly reason: string;
}

/** The sites of the audit: their names in order, the owner of each name, the sites that it skips, and the errors. */
export interface SiteList {
  readonly list: string[];
  readonly skipped: SkippedSite[];
  readonly owners: Record<string, string>;
  readonly errors: string[];
}

/**
 * The most sites in one shard of the job nav. Each job waits for a runner of the account and sets up the browser once, so
 * fewer jobs wait less. On 2026-11-18, the two crawls of one site took 105 s (mean), so 8 sites take approximately 15 minutes.
 */
export const NAV_SHARD_SIZE = 8;

/** One shard of the job nav: the name of its job, its number from 0, its sites, and the address of each site. */
export interface Shard {
  readonly name: string;
  readonly index: number;
  readonly sites: string[];
  readonly urls: string[];
}

/** This function gives the address of the Pages site of a repository: the root for `<owner>.github.io`, else a folder. */
export function siteUrl(owner: string, name: string): string {
  const host = `${owner.toLowerCase()}.github.io`;
  return name.toLowerCase() === host ? `https://${host}/` : `https://${host}/${name}/`;
}

/** This function gives the sites of one shard: the sites at the places `shard`, `shard + shards`, and on, of the sorted list. */
export const shardOf = (sites: readonly string[], shard: number, shards: number): string[] => [...sites].sort((a, b) => a.localeCompare(b)).filter((_, at) => at % shards === shard);

/**
 * This function divides the sites into the fewest shards of at most `size` sites. Each site is in exactly one shard, and
 * the counts of two shards differ by one or less. An empty list gives no shard. Each site needs an owner in `owners`.
 */
export function shardsOf(sites: readonly string[], owners: Readonly<Record<string, string>>, size: number): Shard[] {
  if (!Number.isInteger(size) || size < 1) throw new RangeError(`The size of a shard must be a positive integer, not ${String(size)}.`);
  const url = (name: string): string => {
    const owner = owners[name];
    if (owner === undefined) throw new Error(`The site ${name} has no owner.`);
    return siteUrl(owner, name);
  };
  const count = Math.ceil(sites.length / size);
  return [...Array(count).keys()].map((index) => {
    const part = shardOf(sites, index, count);
    return { name: `${String(index + 1)} of ${String(count)}`, index, sites: part, urls: part.map(url) };
  });
}

/** This function reads a list with commas, with no space around a part and no empty part. */
export function listOf(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
}

/**
 * This function gives the sites of the audit from the sites of the owners. With names, it gives only the named sites, in
 * the order of the names. A name has no regard to case, as on GitHub.
 *
 * An entry of `skip` is a name and a reason, for example `vex=the site moves this week`. The function takes that site out. An
 * entry with no reason is an error, and its site stays in the list. An entry that names no site of an owner is an error too.
 */
export function siteList(found: readonly Site[], named: readonly string[], skip: readonly string[]): SiteList {
  const errors = sharedNames(found).map((name) => `More than one owner has a site with the name ${name}.`);
  const byName = new Map(found.map((site) => [site.name.toLowerCase(), site]));
  const chosen: Site[] = [];
  if (named.length > 0) {
    for (const name of named) {
      const site = byName.get(name.toLowerCase());
      if (site === undefined) errors.push(`No owner has a public site with the name ${name}.`);
      else chosen.push(site);
    }
  } else {
    chosen.push(...[...found].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)));
  }
  const reasons = new Map<string, string>();
  for (const entry of skip) {
    const [name = "", ...rest] = entry.split("=");
    const reason = rest.join("=").trim();
    const site = byName.get(name.trim().toLowerCase());
    if (reason === "") errors.push(`The audit cannot skip the site ${name.trim()} with no written reason. Write ${name.trim()}=<reason>, with no comma in the reason, or remove the entry.`);
    else if (site === undefined) errors.push(`No owner has a public site with the name ${name.trim()}, so the audit cannot skip it. Remove the entry.`);
    else reasons.set(site.name, reason);
  }
  const once = chosen.filter((site, at) => chosen.indexOf(site) === at);
  const sites = once.filter((site) => !reasons.has(site.name));
  const skipped = once.flatMap((site) => {
    const reason = reasons.get(site.name);
    return reason === undefined ? [] : [{ name: site.name, reason }];
  });
  return { list: sites.map((site) => site.name), skipped, owners: Object.fromEntries(sites.map((site) => [site.name, site.owner])), errors };
}

/** This function reads the public sites of an owner that are not archived, with `gh api`. */
export function sitesOf(owner: string): Site[] {
  const text = execFileSync(
    "gh",
    ["api", "--paginate", `users/${owner}/repos?per_page=100`, "--jq", ".[] | select(.has_pages and (.private | not) and (.archived | not)) | {owner: .owner.login, name} | tojson"],
    { encoding: "utf8", maxBuffer: 16 * 1024 * 1024, env: { ...process.env, MSYS_NO_PATHCONV: "1" } },
  );
  return text
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as Site);
}

function main(): number {
  const result = siteList(
    OWNERS.flatMap((owner) => sitesOf(owner.login)),
    listOf(process.env["SITES"]),
    listOf(process.env["SKIP"]),
  );
  for (const error of result.errors) process.stdout.write(`::error title=Site audit%3A the sites::${error}\n`);
  const summary = process.env["GITHUB_STEP_SUMMARY"];
  for (const { name, reason } of result.skipped) {
    const line = `The audit skips the site ${name}: ${reason}`;
    process.stdout.write(`::warning title=Site audit%3A a site with no read::${line}\n`);
    if (summary !== undefined && summary !== "") appendFileSync(summary, `- ${line}\n`);
  }
  const shards = shardsOf(result.list, result.owners, NAV_SHARD_SIZE);
  process.stdout.write(`${String(result.list.length)} sites in ${String(shards.length)} shards of the job nav: ${result.list.join(" ")}\n`);
  const output = process.env["GITHUB_OUTPUT"];
  if (output !== undefined && output !== "") appendFileSync(output, `list=${JSON.stringify(result.list)}\nowners=${JSON.stringify(result.owners)}\nshards=${JSON.stringify(shards)}\n`);
  return result.errors.length > 0 ? 1 : 0;
}

if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  process.exitCode = main();
}
