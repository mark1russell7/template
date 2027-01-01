// The public sites and the state of the site bar on each one: which site has the bar, which site can turn it on with no other
// change, which site needs a repair first, and which site has no read. The list of the sites is the list of the audit
// (site-list.ts). The site.json of each repository tells if the bar is on. The crawl of the audit tells the rest: the job
// nav-report of site-audit.yml writes nav.json (the artifact site-nav), and its crawl "with the site bar" reads each live
// site as it is after the change. A pull request on the crawl, or the input preview-bar, starts that crawl.
// A site can also hold a budget of the words and links of its first screen (sitePages.screenBudget of its package.json).
// The site check counts the bar too, so the bar breaks such a budget. The crawl does not see it, so this query reads it.
//
//   GH_TOKEN=... node scripts/workflows/bar-sites.ts --report nav.json [--json]
//
// It prints a Markdown table, or JSON with --json. A wrong option or a report that it cannot read gives exit code 2.
// A name that two owners have gives exit code 1. The script needs no install, so it can start in a job with a checkout only.
import { execFileSync } from "node:child_process";
import { readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { OWNERS } from "../../packages/conventions/src/owners.ts";
import { cell } from "../../packages/site-pages/src/check/audit-parts.ts";
import { siteList, siteUrl, sitesOf, type Site } from "./site-list.ts";

/** The state of the site bar on one site. */
export type BarState = "has" | "can" | "repair" | "no-read";

/** The part of one site in nav.json that this query reads. */
export interface NavRow {
  readonly repo: string;
  readonly pages: number;
  /** The crawl with the site bar, or null when the run had no such crawl. */
  readonly bar: {
    readonly problems: readonly string[];
    /**
     * The problems of a new check before its day (check-days.ts). A site that turns the bar on fails by them from that day.
     * It is undefined for a report with no list of warnings: such a report cannot tell that a site has none.
     */
    readonly warnings: readonly string[] | undefined;
    readonly unread: readonly string[];
  } | null;
}

/** One site of the result. */
export interface BarSite extends Site {
  readonly url: string;
  readonly state: BarState;
  /** The number of pages that the crawl read, or 0 with no crawl. */
  readonly pages: number;
  /** The reasons of the state. A site that has the bar or can have it has none. */
  readonly reasons: readonly string[];
}

/** The two files of a repository that this query reads. A file that is not there is null. */
export interface SiteFiles {
  readonly site: string | null;
  readonly manifest: string | null;
}

/** The order of the states in the result: first the sites that the next change can take. */
const ORDER: readonly BarState[] = ["can", "repair", "no-read", "has"];

/** This function gives a value that is an object and not a list. Each other value gives undefined. */
export function objectOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
}

/** This function gives the object of a JSON text. A text that is not a JSON object, or no text, gives undefined. */
export function parsed(text: string | null | undefined): Record<string, unknown> | undefined {
  if (text === null || text === undefined) return undefined;
  try {
    return objectOf(JSON.parse(text));
  } catch {
    return undefined;
  }
}

/** This function tells if a site.json turns the site bar on. A text that is not a JSON object, or no file, gives undefined. */
export function barOn(text: string | null | undefined): boolean | undefined {
  const config = parsed(text);
  return config === undefined ? undefined : config["site-bar"] === true;
}

/** This function gives the pages with a budget of the words, the links or the labels of the first screen. The bar adds to each of the three. */
export function budgetPages(manifest: string | null | undefined): string[] {
  const budgets = objectOf(objectOf(parsed(manifest)?.["sitePages"])?.["screenBudget"]);
  return Object.entries(budgets ?? {})
    .filter(([, limits]) => ["words", "links", "labels"].some((kind) => typeof objectOf(limits)?.[kind] === "number"))
    .map(([page]) => page);
}

const budgetReason = (page: string): string => `the budget of the first screen of ${page} does not have the words and links of the bar`;

/** This function gives the state of one site from its files and its row of the crawl. */
export function barState(files: SiteFiles | undefined, row: NavRow | undefined): Pick<BarSite, "state" | "pages" | "reasons"> {
  const pages = row?.pages ?? 0;
  if (files === undefined) return { state: "no-read", pages, reasons: ["GitHub gave no files of the repository"] };
  const on = barOn(files.site);
  if (on === true) return { state: "has", pages, reasons: [] };
  const reasons = [
    ...budgetPages(files.manifest).map(budgetReason),
    ...(on === undefined ? ["the repository has no .github/site.json that the query can read"] : []),
    ...(row?.bar?.problems ?? []),
    ...(row?.bar?.warnings ?? []),
  ];
  if (reasons.length > 0) return { state: "repair", pages, reasons };
  // A crawl that did not read each page is not a pass
  if (row === undefined) return { state: "no-read", pages, reasons: ["the site is not in the report of the crawl"] };
  if (row.bar === null) return { state: "no-read", pages, reasons: ["the report has no crawl with the site bar"] };
  if (row.bar.unread.length > 0) return { state: "no-read", pages, reasons: [`the crawl with the site bar did not read ${String(row.bar.unread.length)} pages`] };
  if (row.bar.warnings === undefined) return { state: "no-read", pages, reasons: ["the report has no list of the warnings of the new checks"] };
  return { state: "can", pages, reasons: [] };
}

/**
 * This function gives the state of each site, with the sites of the next change first. The sites that can have the bar are
 * first. The sites to repair follow, with the fewest reasons first, then the fewest pages, then the name. A site with a
 * budget of its first screen is the last of its state, because a person must first decide on that budget.
 */
export function barSites(sites: readonly Site[], files: ReadonlyMap<string, SiteFiles>, rows: readonly NavRow[]): BarSite[] {
  const byRepo = new Map(rows.map((row) => [row.repo.toLowerCase(), row]));
  return sites
    .map(({ owner, name }) => {
      const own = files.get(`${owner}/${name}`);
      return { budget: budgetPages(own?.manifest).length > 0, site: { owner, name, url: siteUrl(owner, name), ...barState(own, byRepo.get(name.toLowerCase())) } };
    })
    .sort(({ budget: x, site: a }, { budget: y, site: b }) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || Number(x) - Number(y) || a.reasons.length - b.reasons.length || a.pages - b.pages || a.name.toLowerCase().localeCompare(b.name.toLowerCase(), "en"))
    .map(({ site }) => site);
}

/** This function gives the Markdown of the result: the count of each state, and a table with the first reason of each site. */
export function barTable(sites: readonly BarSite[]): string {
  const count = (state: BarState): string => String(sites.filter((site) => site.state === state).length);
  const lines = [
    `${String(sites.length)} public sites: ${count("has")} have the bar, ${count("can")} can have it, ${count("repair")} need a repair first, ${count("no-read")} have no read.`,
    "",
    "| Site | State | Pages | Reasons |",
    "| --- | --- | ---: | --- |",
    ...sites.map((site) => {
      const [first, ...rest] = site.reasons;
      const text = first === undefined ? "none" : `${cell(first)}${rest.length > 0 ? ` (and ${String(rest.length)} more)` : ""}`;
      return `| [${site.owner}/${site.name}](${site.url}) | ${site.state} | ${String(site.pages)} | ${text} |`;
    }),
  ];
  return `${lines.join("\n")}\n`;
}

/** This function reads the rows of nav.json. A file with a different shape is an error, because no row is not a pass. */
export function navRows(text: string): NavRow[] {
  const report: unknown = JSON.parse(text);
  const sites = typeof report === "object" && report !== null ? (report as Record<string, unknown>)["sites"] : undefined;
  const texts = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === "string");
  if (!Array.isArray(sites)) throw new TypeError("The report has no list \"sites\".");
  return sites.map((site: unknown, at) => {
    const row = (typeof site === "object" && site !== null ? site : {}) as Record<string, unknown>;
    const bar = row["bar"] as Record<string, unknown> | null | undefined;
    if (typeof row["repo"] !== "string" || typeof row["pages"] !== "number") throw new TypeError(`The site at place ${String(at)} of the report has no name or no count of pages.`);
    if (bar === null || bar === undefined) return { repo: row["repo"], pages: row["pages"], bar: null };
    const warnings = bar["warnings"];
    if (!texts(bar["problems"]) || (warnings !== undefined && !texts(warnings)) || !texts(bar["unread"])) throw new TypeError(`The crawl with the site bar of ${row["repo"]} has no list of problems, of warnings or of unread pages.`);
    return { repo: row["repo"], pages: row["pages"], bar: { problems: bar["problems"], warnings, unread: bar["unread"] } };
  });
}

/** This function reads the two files of each repository, with one GraphQL query for each 50 repositories. */
export function filesOf(sites: readonly Site[]): Map<string, SiteFiles> {
  const files = new Map<string, SiteFiles>();
  for (let start = 0; start < sites.length; start += 50) {
    const part = sites.slice(start, start + 50);
    const fields = part.map(({ owner, name }, at) => `r${String(at)}: repository(owner: ${JSON.stringify(owner)}, name: ${JSON.stringify(name)}) { site: object(expression: "HEAD:.github/site.json") { ... on Blob { text } } manifest: object(expression: "HEAD:package.json") { ... on Blob { text } } }`);
    const text = execFileSync("gh", ["api", "graphql", "-f", `query={ ${fields.join(" ")} }`], { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
    const { data } = JSON.parse(text) as { data: Record<string, Partial<Record<keyof SiteFiles, { text?: string } | null>> | null> };
    for (const [at, { owner, name }] of part.entries()) {
      const own = data[`r${String(at)}`];
      // A repository that GitHub does not give has no entry, so its state is a no-read and not a repair
      if (own !== null && own !== undefined) files.set(`${owner}/${name}`, { site: own.site?.text ?? null, manifest: own.manifest?.text ?? null });
    }
  }
  return files;
}

function main(): number {
  let json: boolean;
  let rows: NavRow[];
  try {
    const { values } = parseArgs({ options: { report: { type: "string" }, json: { type: "boolean", default: false } } });
    if (values.report === undefined) throw new Error("The option --report needs the file nav.json of the audit.");
    json = values.json;
    rows = navRows(readFileSync(values.report, "utf8"));
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    return 2;
  }
  const sites = OWNERS.flatMap((owner) => sitesOf(owner.login));
  // A row of the report has only the name of its repository, so a name that two owners have gives a wrong row
  const { errors } = siteList(sites, [], []);
  if (errors.length > 0) {
    process.stderr.write(`${errors.join("\n")}\n`);
    return 1;
  }
  const result = barSites(sites, filesOf(sites), rows);
  process.stdout.write(json ? `${JSON.stringify(result, null, 2)}\n` : barTable(result));
  return 0;
}

if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  process.exitCode = main();
}
