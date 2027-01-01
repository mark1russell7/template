# The site bar on the public sites

The newest read of the live sites is of 2026-12-30: [`live-bars.md`](live-bars.md) has the count of bars of each site and the change that is left.

The list below is of 2026-12-28. The query `scripts/workflows/bar-sites.ts` made it from a table in the log of an older run, and two reasons were added by hand. See the limits below. The folder also has the result of the patch command for each site (`patches.md`), the patches of the first three sites, and one patch for `site-audit.yml`.

## The result

65 public sites: 1 have the bar, 0 can have it, 62 need a repair first, 2 have no read.

No site can turn on the bar with only `"site-bar": true`. The header of almost each site shows the links of the bar again, and the gate `site-pages nav --require-bar` stops such a deploy.

## The 13 sites with the freshness gate, 2026-12-29

These sites have the key `data-stamps` in `.github/site.json`. Each one has a patch, made by hand. The patches go to their own repositories, thus this folder does not have them. This table replaces the rows of these sites in the older lists.

| Repository | Commit | Pages read | The change, together with `"site-bar": true` and the colors of the bar |
| --- | --- | ---: | --- |
| `mark1russell7/algebra` | `3f6845e` | 3 | The name, Releases, Status and GitHub leave the header. |
| `metrograph-labs/highways` | `e6116c7` | 10 | The links of the bar leave the header. The names of the result cells start with the text on the screen. |
| `metrograph-labs/layout-contract` | `af78f29` | 7 | The links of the bar leave the header. |
| `metrograph-labs/typeset` | `3fd2cc2` | 3 | The links of the bar leave the header. The names of the cells of the verdict table start with the text. |
| `metrograph-labs/codeatlas` | `d33d535` | 3 | Status, Releases and Source leave the navigation. |
| `metrograph-labs/packing` | `9b65636` | 9 | The links of the bar leave each page. `setupTheme` gives the theme button. |
| `mark1russell7/client` | `5a300f7` | 60 of 4336, not a pass | The name is a text. Status, Releases and GitHub leave the header. Its own two pages are in `site-bar-pages`. |
| `mark1russell7/lag` | `b76b502` | 57 | The name is a text. The main navigation has no Home. |
| `mark1russell7/AsyncBrowserContext` | `76949b9` | 31 | The same change as `lag`. The kit gives the search button. |
| `mark1russell7/crawler` | `2821d8c` | 24 | The bar goes below the fixed header. The name is a text, and the kit gives the name of the search button. |
| `mark1russell7/render` | `0897dc5` | 17 | The same change as `crawler`. |
| `metrograph-labs/ireko` | `fd71f31` | 39 | The bar goes below the fixed header. The name is a text. |
| `metrograph-labs/systems` | `ee50b4d` | 39 | The same change as `crawler`. Three links that gave HTTP 404 are correct. |

Each patch applies to the commit in the table. Each site was built with its patch, on a computer and not in CI. For `algebra`, `highways`, `typeset`, `lag` and `ireko`, the build used a commit some hours older. The later commits did not change a page.

Then `site-pages bar` wrote the bar, and `site-pages nav --require-bar` read the pages at 1280 px and 360 px. The crawl passed on 12 sites, with 0 problems and 0 warnings. On `client`, it read 60 of 4336 pages and thus failed. Those 60 pages had no problem. The Releases page and the Status page were stand-ins. Each home was also examined on screenshots at 1280 px and 390 px, in the light theme and the dark theme.

The order of the work:

1. The site takes a template commit that has the place and the colors of the bar. An older commit puts the bar behind a fixed header.
2. The site takes its patch. `packing`, `AsyncBrowserContext`, `crawler`, `render` and `systems` then start `pnpm install`, because the patch raises `@mark1russell7/site-pages` and has no lockfile.
3. The checks of the pull request read the site with the bar.

The work found these faults:

- **A fixed header covers the bar.** The four sites with Starlight have a header that is fixed to the top. The bar was behind it. The attribute `data-site-bar-place` gives the place below the header.
- **The dark bar had the wrong background.** Each site gives `--site-bar-bg` and `--site-bar-rule` from its own colors.
- **The crawl did not open a menu of the popover kind.** It then said that a page is 3 to 6 clicks from home at 360 px. The crawl of this version opens such a menu.
- **The rule for a covered control counted the links of a closed `details`.** It leaves them out in this version.

### `client`: the crawl now reads a large site

The option `--browser-pages` of `site-pages nav` gives the rule for a large site. The crawl reads the HTML of each page, and the browser opens at most 100 pages. Thus `client` can take its patch after it moves its pin of the template to this version. No run has read the real site of `client` with this rule. The first run is the check of its pull request. The text below is the state before the rule.

The step `Site navigation` of the action `site-check` crawls each built page. `client` has 4336 pages, and 60 of them took 134 seconds on a busy computer. At that speed, the full crawl takes more than 2 hours. The read of the 60 pages found no problem, but 4276 pages have no read. Thus the command failed, and this is not a pass.

`client` must wait with its patch until the crawl has a rule for a large site. [Issue 943](https://github.com/mark1russell7/template/issues/943) has the two options for this rule. It also has the open part of the procedure and the telemetry of the crawl.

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
- `site-audit.yml` skipped `typeset` with no written reason, so it has no read. The section on the patch for `site-audit.yml` tells more.
- The crawl stops at 60 pages. Thus `client`, `lag` and `mark1russell7.github.io` have pages with no read.

## The patches

A command makes the patch of each site. Do not write such a patch by hand.

```sh
node scripts/workflows/bar-patches.ts --out <folder> [--site <owner>/<name>]
```

The command reads the files of each site at one commit of its default branch. It changes no repository. For each site it does these steps:

1. It writes `"site-bar": true` into `.github/site.json`.
2. It takes the links of the bar out of each header and each menu: the home, Releases, Status and the repository. Each other link stays.
3. It gives a header with only the theme button the mark `data-site-bar-tool`. The build then moves the button into the bar.
4. It takes the styles with no use away.
5. It repairs the page test, and adds a test that holds the bar.

The file `patches.md` has the result of 2026-12-28: 48 sites have a patch, 16 sites need a person, and 1 site has the bar.

- The patch of `algebra` in this folder is of 2026-12-28 and has no colors. Do not use it.
- A patch is for the commit in the table. After a change of the site, start the command again.
- The template commit of the repository must have the changes of the bar. Raise it first. An older commit has no bar, or a bar before the skip link.
- The repair reads only HTML files. A header that a program writes needs a person: Astro, React or a build script.
- The command does not read the live site. The gate `site-pages nav --require-bar` finds a link that a script adds to the header.

In 18 of the 48 sites, each repaired header holds only the theme button, so the page has one bar. The other 30 sites keep a header with other content: links to the parts of the page, or a title. The probe `one-bar` of the site check then reports two bars on such a page. Its default is a report, so the check does not fail. To pass this probe, a person moves the content of the header into the main part of the page.

The checks of the 48 patches on 2026-12-28:

- Each patch applies to a copy of its site at its commit.
- 27 of these copies have a file `page.test.ts`. In 25 of them the tests pass with the patch, 158 tests in all. The other two did not start, because the copy has no packages: `collections` and `TinyImages`.
- No browser read these pages with the patch. The site check of each repository does that in its pull request.

## The first three sites

| Repository | Commit | Patch | The change |
| --- | --- | --- | --- |
| `mark1russell7/algebra` | `26c6df2` | `mark1russell7-algebra.patch` | Turns the bar on. Takes the name, Releases, Status and GitHub out of the header. The links to the sections stay. |
| `mark1russell7/backup` | `d91e1c4` | `mark1russell7-backup.patch` | Turns the bar on. The header keeps only the theme button, and the build moves it into the bar. |
| `mark1russell7/board` | `73365b4` | `mark1russell7-board.patch` | The same change as `backup`. |

The command made these three files. The preset `site` has the same header, so a new site starts with the bar.

## The sites that need a decision

`metrograph-labs/canon` has a first screen with an exact budget of 1 word and 0 links (`sitePages.screenBudget` of its `package.json`). The bar adds words and links, so the site check fails. The owner of the site has two choices:

| Choice | The change | The cost |
| --- | --- | --- |
| Keep the budget | The site stays without the bar, and a written rule names it as the one exception. | One public site has no shared bar. A reader has no link from it to the other sites. |
| Take the bar | `sitePages.screenBudget` goes up to the words and links of the bar. | The first screen is no longer one word. The design of that page changes. |

`mark1russell7/mark1russell7.github.io` is at the root of the host, so the other sites of the owner are folders of it. The bar and the gate now know them as other sites. The home page names their paths in the meta tag `site-check-other-paths`. A folder of the built site is always a page of the site. A crawl of the live address has no built site, so it has only the pattern of the tag. That pattern also takes the pages of the site with one folder, for example `/sms/`. A program writes the header of this site, so its change is by hand.

## The weekly run of `site-audit.yml`

1. The run skips no site. The input `skip` has an empty default, and each entry needs a reason: `name=reason`. The test `site-list.test.ts` holds this.
2. The weekly run also crawls each site with the bar.
3. The table and `nav.json` show the warnings: the problems of a new check before its day.
4. The job `nav-report` adds this list to the summary of the run.
5. A change of `other-sites.ts` starts the crawl of the pull request.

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
