#!/usr/bin/env node
// The query of the copies as a script: `node packages/site-pages/src/copies/main.ts <name>=<source folder> ...`.
// It writes one Markdown table for each site to the standard output. With --check, it ends with 1 when a site has a copy.
import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { copiesTable, sharedRules, siteCopies } from "./copies.ts";

const STYLES = join(import.meta.dirname, "..", "..", "styles");
/** The stylesheets of the docs parts. The other stylesheets are for pages with no React. */
const DOCS_SHEETS = ["tokens.css", "base.css", "react.css"];

const sheets = Object.fromEntries(
  readdirSync(STYLES)
    .filter((file) => DOCS_SHEETS.includes(file))
    .map((file) => [basename(file, ".css"), readFileSync(join(STYLES, file), "utf8")]),
);
const shared = sharedRules(sheets);
const sites = process.argv.slice(2).filter((argument) => argument.includes("="));
if (sites.length === 0) {
  process.stderr.write("Usage: node packages/site-pages/src/copies/main.ts [--check] <name>=<source folder> ...\n");
  process.exitCode = 2;
}
for (const site of sites) {
  const split = site.indexOf("=");
  const copies = siteCopies(site.slice(split + 1), shared);
  process.stdout.write(`${copiesTable(site.slice(0, split), copies)}\n`);
  if (process.argv.includes("--check") && copies.length > 0) process.exitCode = 1;
}
