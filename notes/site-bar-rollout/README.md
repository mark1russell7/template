# The site bar on the public sites

This list is of 2026-12-28. The query `scripts/workflows/bar-sites.ts` made it from a table in the log of an older run, and two reasons were added by hand. See the limits below. The folder also has one patch for each of the first three sites, and one patch for `site-audit.yml`.

## The result

65 public sites: 1 have the bar, 0 can have it, 62 need a repair first, 2 have no read.

No site can turn on the bar with only `"site-bar": true`. The header of almost each site shows the links of the bar again, and the gate `site-pages nav --require-bar` stops such a deploy.

## How to make the list again

```sh
node scripts/workflows/bar-sites.ts --report nav.json
```

The file `nav.json` is in the artifact `site-nav` of a run of `site-audit.yml`. The run needs the crawl with the site bar: a pull request on the crawl, or the input `preview-bar`.

- `has`: the `site.json` of the repository has `"site-bar": true`.
- `can`: the crawl with the bar read each page and found no problem and no warning.
- `repair`: the crawl found a problem, the repository has no `site.json`, or a budget of the first screen does not have the bar.
- `no-read`: the run has no crawl of the site, the crawl did not read each page, or the report has no list of warnings.

The report of the audit has a list of warnings only after the patch for `site-audit.yml`. Thus no site gets the state `can` before that patch.

## The limits of this list

- The crawl is of run 52034853843, from 2026-12-27. It is older than the checks at the two widths. Thus no site has a read of the clicks at each width or of the width of the bar. A new run gives them.
- The numbers come from the table in the log of that run. The table shows the first 5 problems of a site and the count of all.
- That crawl did not know `/lag` and `/AsyncBrowserContext` as the home of the site, because the address has no `/` at its end. Their headers repeat the bar, so a reason was added by hand. The new crawl finds it.
- `site-audit.yml` skips `typeset`, so it has no read.
- The crawl stops at 60 pages. Thus `client`, `lag` and `mark1russell7.github.io` have pages with no read.

## The first three sites

| Repository | Commit | Patch | The change |
| --- | --- | --- | --- |
| `mark1russell7/algebra` | `5c162aa` | `mark1russell7-algebra.patch` | Turns the bar on. Takes the name, Releases, Status and GitHub out of the header. The links to the sections stay. |
| `mark1russell7/backup` | `d91e1c4` | `mark1russell7-backup.patch` | Turns the bar on. The header keeps only the theme button, and the build moves it into the bar. |
| `mark1russell7/board` | `73365b4` | `mark1russell7-board.patch` | The same change as `backup`. |

Each patch applies at its commit with `git apply`. With each patch, the command `site-pages bar` gives one bar, and the header of the page has no link of the bar. The page tests of `backup` and `board` pass with their patch.

No browser read these pages with the patch. The site check of each repository does that in its pull request.

The preset `site` in `packages/cli/src/presets/site` still has the old header. Thus each new site starts with this repair. The change of `backup` is the model for the preset too.

## The sites that need a decision

- `metrograph-labs/canon` has no problem in the crawl. But its first screen has an exact budget of 1 word and 0 links (`sitePages.screenBudget`). The bar adds words and links, so the site check fails. The owner of the site must choose between the budget and the bar.
- `mark1russell7/mark1russell7.github.io` is at the root of the host. The crawl takes the other sites of the owner as its own pages. The gate must know them as other sites before this site can turn on the bar.

## The patch for `site-audit.yml`

The file `site-audit.yml.patch` makes three changes:

1. The weekly run also crawls each site with the bar.
2. The table and `nav.json` show the warnings: the problems of a new check before its day.
3. The job `nav-report` adds this list to the summary of the run.

## The list

| Site | State | Pages | Reasons |
| --- | --- | ---: | --- |
| [mark1russell7/algebra](https://mark1russell7.github.io/algebra/) | repair | 3 | the header of the home page shows 4 links of the site bar again: "algebra", "Releases", "Status", "GitHub". Remove them from the header of the site |
| [mark1russell7/backup](https://mark1russell7.github.io/backup/) | repair | 3 | the header of the home page shows 4 links of the site bar again: "backup", "Releases", "Status", "GitHub". Remove them from the header of the site |
| [mark1russell7/board](https://mark1russell7.github.io/board/) | repair | 3 | the header of the home page shows 4 links of the site bar again: "board", "Releases", "Status", "GitHub". Remove them from the header of the site |
| [metrograph-labs/capacity](https://metrograph-labs.github.io/capacity/) | repair | 3 | the header of the home page shows 4 links of the site bar again: "capacity", "Releases", "Status", "GitHub". Remove them from the header of the site |
| [mark1russell7/cartography](https://mark1russell7.github.io/cartography/) | repair | 3 | the header of the home page shows 4 links of the site bar again: "cartography", "Releases", "Status", "GitHub". Remove them from the header of the site |
| [mark1russell7/cluster-design](https://mark1russell7.github.io/cluster-design/) | repair | 3 | the header of the home page shows 4 links of the site bar again: "cluster-design", "Releases", "Status", "GitHub". Remove them from the header of the site |
| [metrograph-labs/codeatlas](https://metrograph-labs.github.io/codeatlas/) | repair | 3 | the header of the home page shows 3 links of the site bar again: "Status", "Releases", "Source". Remove them from the header of the site |
| [mark1russell7/concat-src](https://mark1russell7.github.io/concat-src/) | repair | 3 | the header of the home page shows 3 links of the site bar again: "Releases", "Status", "GitHub". Remove them from the header of the site |
| [mark1russell7/cue](https://mark1russell7.github.io/cue/) | repair | 3 | the header of the home page shows 3 links of the site bar again: "Releases", "Status", "GitHub". Remove them from the header of the site |
| [mark1russell7/desktop](https://mark1russell7.github.io/desktop/) | repair | 3 | the header of the home page shows 4 links of the site bar again: "desktop", "Releases", "Status", "GitHub". Remove them from the header of the site |
| [mark1russell7/docker-mongo](https://mark1russell7.github.io/docker-mongo/) | repair | 3 | the header of the home page shows 3 links of the site bar again: "Releases", "Status", "GitHub". Remove them from the header of the site |
| [mark1russell7/docker-sqlite](https://mark1russell7.github.io/docker-sqlite/) | repair | 3 | the header of the home page shows 3 links of the site bar again: "Releases", "Status", "GitHub". Remove them from the header of the site |
| [mark1russell7/files](https://mark1russell7.github.io/files/) | repair | 3 | the header of the home page shows 4 links of the site bar again: "files", "Releases", "Status", "GitHub". Remove them from the header of the site |
| [mark1russell7/Funk](https://mark1russell7.github.io/Funk/) | repair | 3 | the header of the home page shows 3 links of the site bar again: "Releases", "Status", "GitHub". Remove them from the header of the site |
| [mark1russell7/geo](https://mark1russell7.github.io/geo/) | repair | 3 | the header of the home page shows 4 links of the site bar again: "geo", "Releases", "Status", "GitHub". Remove them from the header of the site |
| [mark1russell7/grafana-infra](https://mark1russell7.github.io/grafana-infra/) | repair | 3 | the header of the home page shows 3 links of the site bar again: "Releases", "Status", "GitHub". Remove them from the header of the site |
| [mark1russell7/guidebook](https://mark1russell7.github.io/guidebook/) | repair | 3 | the header of the home page shows 4 links of the site bar again: "guidebook", "Releases", "Status", "GitHub". Remove them from the header of the site |
| [mark1russell7/headroom](https://mark1russell7.github.io/headroom/) | repair | 3 | the header of the home page shows 4 links of the site bar again: "headroom", "Releases", "Status", "GitHub". Remove them from the header of the site |
| [mark1russell7/lag-hud](https://mark1russell7.github.io/lag-hud/) | repair | 3 | the header of the home page shows 4 links of the site bar again: "lag-hud", "Releases", "Status", "GitHub". Remove them from the header of the site |
| [mark1russell7/Logger](https://mark1russell7.github.io/Logger/) | repair | 3 | the header of the home page shows 3 links of the site bar again: "Releases", "Status", "GitHub". Remove them from the header of the site |
| [mark1russell7/market](https://mark1russell7.github.io/market/) | repair | 3 | the header of the home page shows 4 links of the site bar again: "market", "Releases", "Status", "GitHub". Remove them from the header of the site |
| [mark1russell7/Meds](https://mark1russell7.github.io/Meds/) | repair | 3 | the header of the home page shows 3 links of the site bar again: "Releases", "Status", "GitHub". Remove them from the header of the site |
| [metrograph-labs/netdiag](https://metrograph-labs.github.io/netdiag/) | repair | 3 | the header of the home page shows 4 links of the site bar again: "netdiag", "Releases", "Status", "GitHub". Remove them from the header of the site |
| [metrograph-labs/ontology](https://metrograph-labs.github.io/ontology/) | repair | 3 | the header of the home page shows 4 links of the site bar again: "ontology", "Releases", "Status", "GitHub". Remove them from the header of the site |
| [mark1russell7/otel-ts](https://mark1russell7.github.io/otel-ts/) | repair | 3 | the header of the home page shows 3 links of the site bar again: "Releases", "Status", "GitHub". Remove them from the header of the site |
| [mark1russell7/package-id](https://mark1russell7.github.io/package-id/) | repair | 3 | the header of the home page shows 4 links of the site bar again: "package-id", "Releases", "Status", "GitHub". Remove them from the header of the site |
| [mark1russell7/pairrank](https://mark1russell7.github.io/pairrank/) | repair | 3 | the header of the home page shows 4 links of the site bar again: "pairrank", "Releases", "Status", "GitHub". Remove them from the header of the site |
| [mark1russell7/pr-opener](https://mark1russell7.github.io/pr-opener/) | repair | 3 | the header of the home page shows 3 links of the site bar again: "Releases", "Status", "GitHub". Remove them from the header of the site |
| [mark1russell7/release-train](https://mark1russell7.github.io/release-train/) | repair | 3 | the header of the home page shows 4 links of the site bar again: "release-train", "Releases", "Status", "GitHub". Remove them from the header of the site |
| [mark1russell7/rigor](https://mark1russell7.github.io/rigor/) | repair | 3 | the header of the home page shows 3 links of the site bar again: "Status", "Releases", "Source". Remove them from the header of the site |
| [mark1russell7/runner-dispatch](https://mark1russell7.github.io/runner-dispatch/) | repair | 3 | the header of the home page shows 4 links of the site bar again: "runner-dispatch", "Releases", "Status", "GitHub". Remove them from the header of the site |
| [mark1russell7/scheduler](https://mark1russell7.github.io/scheduler/) | repair | 3 | the header of the home page shows 4 links of the site bar again: "scheduler", "Releases", "Status", "GitHub". Remove them from the header of the site |
| [mark1russell7/splay](https://mark1russell7.github.io/splay/) | repair | 3 | the header of the home page shows 3 links of the site bar again: "Releases", "Status", "GitHub". Remove them from the header of the site |
| [mark1russell7/splay-react](https://mark1russell7.github.io/splay-react/) | repair | 3 | the header of the home page shows 3 links of the site bar again: "Releases", "Status", "GitHub". Remove them from the header of the site |
| [mark1russell7/sqlite](https://mark1russell7.github.io/sqlite/) | repair | 3 | the header of the home page shows 4 links of the site bar again: "sqlite", "Releases", "Status", "GitHub". Remove them from the header of the site |
| [mark1russell7/ste-lint](https://mark1russell7.github.io/ste-lint/) | repair | 3 | the header of the home page shows 3 links of the site bar again: "Releases", "Status", "Source on GitHub". Remove them from the header of the site |
| [mark1russell7/stock](https://mark1russell7.github.io/stock/) | repair | 3 | the header of the home page shows 4 links of the site bar again: "stock", "Releases", "Status", "GitHub". Remove them from the header of the site |
| [mark1russell7/strategy-space](https://mark1russell7.github.io/strategy-space/) | repair | 3 | the header of the home page shows 4 links of the site bar again: "strategy-space", "Releases", "Status", "GitHub". Remove them from the header of the site |
| [mark1russell7/system-stack](https://mark1russell7.github.io/system-stack/) | repair | 3 | the header of the home page shows 4 links of the site bar again: "system-stack", "Releases", "Status", "GitHub". Remove them from the header of the site |
| [mark1russell7/text](https://mark1russell7.github.io/text/) | repair | 3 | the header of the home page shows 4 links of the site bar again: "text", "Releases", "Status", "GitHub". Remove them from the header of the site |
| [mark1russell7/TinyImages](https://mark1russell7.github.io/TinyImages/) | repair | 3 | the header of the home page shows 3 links of the site bar again: "Releases", "Status", "GitHub". Remove them from the header of the site |
| [mark1russell7/ts-base](https://mark1russell7.github.io/ts-base/) | repair | 3 | the header of the home page shows 3 links of the site bar again: "Releases", "Status", "GitHub". Remove them from the header of the site |
| [mark1russell7/wirelab](https://mark1russell7.github.io/wirelab/) | repair | 3 | the header of the home page shows 4 links of the site bar again: "wirelab", "Releases", "Status", "GitHub". Remove them from the header of the site |
| [mark1russell7/AsyncBrowserContext](https://mark1russell7.github.io/AsyncBrowserContext/) | repair | 29 | the header shows a link to the home again: /AsyncBrowserContext (added by hand: the crawl of the run did not know this address as the home) |
| [mark1russell7/lag](https://mark1russell7.github.io/lag/) | repair | 60 | the header shows a link to the home again: /lag (added by hand: the crawl of the run did not know this address as the home) |
| [mark1russell7/optional](https://mark1russell7.github.io/optional/) | repair | 4 | the header of the home page shows 3 links of the site bar again: "Releases", "Status", "GitHub". Remove them from the header of the site (and 1 more) |
| [mark1russell7/room-view](https://mark1russell7.github.io/room-view/) | repair | 4 | the header of the home page shows 4 links of the site bar again: "room-view", "Releases", "Status", "GitHub". Remove them from the header of the site (and 1 more) |
| [mark1russell7/visuals](https://mark1russell7.github.io/visuals/) | repair | 4 | the header of the home page shows 4 links of the site bar again: "visuals", "Releases", "Status", "GitHub". Remove them from the header of the site (and 1 more) |
| [mark1russell7/collections](https://mark1russell7.github.io/collections/) | repair | 5 | the header of the home page shows 4 links of the site bar again: "collections", "Releases", "Status", "GitHub". Remove them from the header of the site (and 2 more) |
| [metrograph-labs/alerts](https://metrograph-labs.github.io/alerts/) | repair | 6 | the header of the home page shows 4 links of the site bar again: "alerts", "Releases", "Status", "GitHub". Remove them from the header of the site (and 3 more) |
| [metrograph-labs/layout-contract](https://metrograph-labs.github.io/layout-contract/) | repair | 7 | the header of the home page shows 3 links of the site bar again: "GitHub", "Releases", "Status". Remove them from the header of the site (and 4 more) |
| [metrograph-labs/highways](https://metrograph-labs.github.io/highways/) | repair | 9 | the header of the home page shows 3 links of the site bar again: "Source", "Status", "Releases". Remove them from the header of the site (and 6 more) |
| [metrograph-labs/packing](https://metrograph-labs.github.io/packing/) | repair | 9 | the header of the home page shows 4 links of the site bar again: "Demo", "Status", "Releases", "Source on GitHub". Remove them from the header of the site (and 6 more) |
| [mark1russell7/page-lifecycle-tracker](https://mark1russell7.github.io/page-lifecycle-tracker/) | repair | 16 | the header of the home page shows a link of the site bar again: "page-lifecycle-tracker on GitHub". Remove it from the header of the site (and 14 more) |
| [mark1russell7/render](https://mark1russell7.github.io/render/) | repair | 17 | the header of the home page shows 2 links of the site bar again: "render", "GitHub". Remove them from the header of the site (and 14 more) |
| [mark1russell7/crawler](https://mark1russell7.github.io/crawler/) | repair | 24 | the header of the home page shows 2 links of the site bar again: "polite-crawler", "GitHub". Remove them from the header of the site (and 21 more) |
| [mark1russell7/coeval](https://mark1russell7.github.io/coeval/) | repair | 27 | the header of the home page shows 2 links of the site bar again: "coeval", "GitHub". Remove them from the header of the site (and 24 more) |
| [metrograph-labs/vex](https://metrograph-labs.github.io/vex/) | repair | 37 | the header of the home page shows 2 links of the site bar again: "Vex", "GitHub". Remove them from the header of the site (and 34 more) |
| [metrograph-labs/ireko](https://metrograph-labs.github.io/ireko/) | repair | 39 | the header of the home page shows 2 links of the site bar again: "ireko", "GitHub". Remove them from the header of the site (and 36 more) |
| [metrograph-labs/systems](https://metrograph-labs.github.io/systems/) | repair | 39 | the header of the home page shows 2 links of the site bar again: "systems", "GitHub". Remove them from the header of the site (and 36 more) |
| [mark1russell7/client](https://mark1russell7.github.io/client/) | repair | 60 | the header of the home page shows 4 links of the site bar again: "⟨⟩client", "Status", "Releases", "GitHub". Remove them from the header of the site (and 59 more) |
| [metrograph-labs/canon](https://metrograph-labs.github.io/canon/) | repair | 1 | the budget of the first screen of / does not have the words and links of the bar |
| [metrograph-labs/typeset](https://metrograph-labs.github.io/typeset/) | no-read | 0 | the site is not in the report of the crawl |
| [mark1russell7/mark1russell7.github.io](https://mark1russell7.github.io/) | no-read | 60 | the crawl with the site bar did not read 110 pages |
| [mark1russell7/template](https://mark1russell7.github.io/template/) | has | 3 | none |
