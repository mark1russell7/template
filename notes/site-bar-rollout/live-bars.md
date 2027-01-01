# The bars on the live sites

This list is of 2026-12-30. The command `node scripts/workflows/live-bars.ts` read the home page of each public site at 1280 and at 390 pixels. The option `--json` gives the same counts as data. The column Change is by hand.

65 public sites: 3 show only the shared bar, and 10 show two bars. 51 show only a header of their own, and 1 shows no bar. Each site has the same count at both widths.

## The state of 2027-01-01

This state comes from `.github/site.json` and `package.json` on `main` and from the HTML of each live home page. No browser opened the pages.

- 12 of the 13 sites with the freshness gate have `"site-bar": true`, and their live home page has the bar. `client` does not have it.
- No header of these 12 sites has a link to Releases, Status or GitHub outside the bar.
- `AsyncBrowserContext`, `crawler`, `ireko`, `lag` and `render` do not have `oneBar` set to `fail`.

## The state of 2026-12-31

The source of this state is the log of the newest Pages or CI run of each site, and the `package.json` on `main`. This state did not open the live sites. The table below keeps the read of 2026-12-30.

- 8 sites show one shared bar and have `oneBar` set to `fail`: `algebra`, `codeatlas`, `highways`, `layout-contract`, `packing`, `systems`, `template` and `typeset`.
- 4 sites show two bars, and their check only reports it: `AsyncBrowserContext`, `crawler`, `ireko` and `lag`.
- `render` has no line in its log, because its site config does not start the page check. Its site check starts only the navigation crawl, which does not count the bars. Its `oneBar` is not set.
- `bar-patches.ts` gives no patch for these 5 sites, because they have the bar. Each one needs the change of its row in the table.
- The other 52 sites have no shared bar.

## The read of 2026-12-30

- The patch of a site is the output of `node scripts/workflows/bar-patches.ts --out <folder>`.
- `oneBar` is a key of `sitePages` in `package.json`. The value `fail` stops a deploy that shows two bars.
- A repository changes its header and `oneBar` in one commit. Run the check on the old site first, with the new setting: it must fail.
- The bar is on in 13 repositories. The other requests of the rollout changed only the names of controls, so those sites have the state `own`.
- The count is of the home page only. The option `--pages` reads more pages.

| Site | At 1280 | At 390 | State | `oneBar` | Change |
| --- | ---: | ---: | --- | --- | --- |
| [mark1russell7/AsyncBrowserContext](https://mark1russell7.github.io/AsyncBrowserContext/) | 2 | 2 | two | report | `SiteHeader.tsx` draws the header, and `RootLayout.tsx` renders it. Remove the header there. Its links to the sections go into the first section of `main`. Set `oneBar` to `fail`. |
| [mark1russell7/algebra](https://mark1russell7.github.io/algebra/) | 2 | 2 | two | report | Its links to the sections went into the first section of `main`: [draft request 333](https://github.com/mark1russell7/algebra/pull/333). |
| [metrograph-labs/codeatlas](https://metrograph-labs.github.io/codeatlas/) | 2 | 2 | two | report | `packages/site/src/build.ts` writes the `header`. Its navigation goes into the first section of `main`. Set `oneBar` to `fail`. |
| [mark1russell7/crawler](https://mark1russell7.github.io/crawler/) | 2 | 2 | two | report | Put `data-site-bar-place` in the header of Starlight, in the place of its title, as `metrograph-labs/systems` does. Remove the override of the banner. Set `oneBar` to `fail`. |
| [metrograph-labs/ireko](https://metrograph-labs.github.io/ireko/) | 2 | 2 | two | report | Put `data-site-bar-place` in the header of Starlight, in the place of its title, as `metrograph-labs/systems` does. Remove the override of the banner. Set `oneBar` to `fail`. |
| [mark1russell7/lag](https://mark1russell7.github.io/lag/) | 2 | 2 | two | report | `SiteHeader.tsx` draws the header, and `RootLayout.tsx` renders it. Remove the header there. Its links to the sections go into the first section of `main`. Set `oneBar` to `fail`. |
| [metrograph-labs/packing](https://metrograph-labs.github.io/packing/) | 2 | 2 | two | report | Remove `header.top` from each HTML page. Its links to the sections go into the first section of `main`. Set `oneBar` to `fail`. |
| [mark1russell7/render](https://mark1russell7.github.io/render/) | 2 | 2 | two | report | Put `data-site-bar-place` in the header of Starlight, in the place of its title, as `metrograph-labs/systems` does. Remove the override of the banner. Set `oneBar` to `fail`. |
| [metrograph-labs/systems](https://metrograph-labs.github.io/systems/) | 2 | 2 | two | report | The bar went into the header of Starlight: [draft request 917](https://github.com/metrograph-labs/systems/pull/917). |
| [metrograph-labs/typeset](https://metrograph-labs.github.io/typeset/) | 2 | 2 | two | report | Remove `header.top` from each HTML page. Its links to the sections go into the first section of `main`. Set `oneBar` to `fail`. |
| [metrograph-labs/canon](https://metrograph-labs.github.io/canon/) | 0 | 0 | none | report | The budget of the first screen has no space for the words and links of the bar. The owner of the site must choose. |
| [mark1russell7/Funk](https://mark1russell7.github.io/Funk/) | 1 | 1 | own | report | The patch, then move the content that stays in the header into `main`, and set `oneBar` to `fail`. |
| [mark1russell7/Logger](https://mark1russell7.github.io/Logger/) | 1 | 1 | own | report | The patch, then move the content that stays in the header into `main`, and set `oneBar` to `fail`. |
| [mark1russell7/Meds](https://mark1russell7.github.io/Meds/) | 1 | 1 | own | report | Raise the pin of the template first: the present one has no site bar. Then the patch, with the content of the header moved into `main`, and `oneBar` as `fail`. |
| [mark1russell7/TinyImages](https://mark1russell7.github.io/TinyImages/) | 1 | 1 | own | report | The patch, then move the content that stays in the header into `main`, and set `oneBar` to `fail`. |
| [metrograph-labs/alerts](https://metrograph-labs.github.io/alerts/) | 1 | 1 | own | report | The patch, then move the content that stays in the header into `main`, and set `oneBar` to `fail`. |
| [mark1russell7/backup](https://mark1russell7.github.io/backup/) | 1 | 1 | own | report | The patch, and `oneBar` as `fail`. |
| [mark1russell7/board](https://mark1russell7.github.io/board/) | 1 | 1 | own | report | The patch, and `oneBar` as `fail`. |
| [metrograph-labs/capacity](https://metrograph-labs.github.io/capacity/) | 1 | 1 | own | report | The patch, and `oneBar` as `fail`. |
| [mark1russell7/cartography](https://mark1russell7.github.io/cartography/) | 1 | 1 | own | report | The patch, and `oneBar` as `fail`. |
| [mark1russell7/client](https://mark1russell7.github.io/client/) | 1 | 1 | own | report | Held: the site has 4,336 pages, and the crawl of the deploy needs a rule for a large site first. |
| [mark1russell7/cluster-design](https://mark1russell7.github.io/cluster-design/) | 1 | 1 | own | report | The patch, and `oneBar` as `fail`. |
| [mark1russell7/coeval](https://mark1russell7.github.io/coeval/) | 1 | 1 | own | report | By hand: a program writes the header, or its links. Remove that header, turn on `site-bar`, and set `oneBar` to `fail`. |
| [mark1russell7/collections](https://mark1russell7.github.io/collections/) | 1 | 1 | own | report | The patch, then move the content that stays in the header into `main`, and set `oneBar` to `fail`. |
| [mark1russell7/concat-src](https://mark1russell7.github.io/concat-src/) | 1 | 1 | own | report | The patch, then move the content that stays in the header into `main`, and set `oneBar` to `fail`. |
| [mark1russell7/cue](https://mark1russell7.github.io/cue/) | 1 | 1 | own | report | The patch, then move the content that stays in the header into `main`, and set `oneBar` to `fail`. |
| [mark1russell7/desktop](https://mark1russell7.github.io/desktop/) | 1 | 1 | own | report | The patch, then move the content that stays in the header into `main`, and set `oneBar` to `fail`. |
| [mark1russell7/docker-mongo](https://mark1russell7.github.io/docker-mongo/) | 1 | 1 | own | report | The patch, then move the content that stays in the header into `main`, and set `oneBar` to `fail`. |
| [mark1russell7/docker-sqlite](https://mark1russell7.github.io/docker-sqlite/) | 1 | 1 | own | report | The patch, then move the content that stays in the header into `main`, and set `oneBar` to `fail`. |
| [mark1russell7/files](https://mark1russell7.github.io/files/) | 1 | 1 | own | report | The patch, then move the content that stays in the header into `main`, and set `oneBar` to `fail`. |
| [mark1russell7/geo](https://mark1russell7.github.io/geo/) | 1 | 1 | own | report | The patch, and `oneBar` as `fail`. |
| [mark1russell7/grafana-infra](https://mark1russell7.github.io/grafana-infra/) | 1 | 1 | own | report | The patch, then move the content that stays in the header into `main`, and set `oneBar` to `fail`. |
| [mark1russell7/guidebook](https://mark1russell7.github.io/guidebook/) | 1 | 1 | own | report | The patch, and `oneBar` as `fail`. |
| [mark1russell7/headroom](https://mark1russell7.github.io/headroom/) | 1 | 1 | own | report | The patch, then move the content that stays in the header into `main`, and set `oneBar` to `fail`. |
| [mark1russell7/lag-hud](https://mark1russell7.github.io/lag-hud/) | 1 | 1 | own | report | The patch, then move the content that stays in the header into `main`, and set `oneBar` to `fail`. |
| [mark1russell7/mark1russell7.github.io](https://mark1russell7.github.io/) | 1 | 1 | own | report | By hand: a program writes the header, or its links. Remove that header, turn on `site-bar`, and set `oneBar` to `fail`. |
| [mark1russell7/market](https://mark1russell7.github.io/market/) | 1 | 1 | own | report | The patch, then repair `src/index.ts`, which selects an element of the old header. Set `oneBar` to `fail`. |
| [metrograph-labs/netdiag](https://metrograph-labs.github.io/netdiag/) | 1 | 1 | own | report | The patch, and `oneBar` as `fail`. |
| [metrograph-labs/ontology](https://metrograph-labs.github.io/ontology/) | 1 | 1 | own | report | The patch, and `oneBar` as `fail`. |
| [mark1russell7/optional](https://mark1russell7.github.io/optional/) | 1 | 1 | own | report | The patch, then move the content that stays in the header into `main`, and set `oneBar` to `fail`. |
| [mark1russell7/otel-ts](https://mark1russell7.github.io/otel-ts/) | 1 | 1 | own | report | The patch, then move the content that stays in the header into `main`, and set `oneBar` to `fail`. |
| [mark1russell7/package-id](https://mark1russell7.github.io/package-id/) | 1 | 1 | own | report | The patch, and `oneBar` as `fail`. |
| [mark1russell7/page-lifecycle-tracker](https://mark1russell7.github.io/page-lifecycle-tracker/) | 1 | 1 | own | report | By hand: a program writes the header, or its links. Remove that header, turn on `site-bar`, and set `oneBar` to `fail`. |
| [mark1russell7/pairrank](https://mark1russell7.github.io/pairrank/) | 1 | 1 | own | report | The patch, and `oneBar` as `fail`. |
| [mark1russell7/pr-opener](https://mark1russell7.github.io/pr-opener/) | 1 | 1 | own | report | The patch, then move the content that stays in the header into `main`, and set `oneBar` to `fail`. |
| [mark1russell7/release-train](https://mark1russell7.github.io/release-train/) | 1 | 1 | own | report | The patch, then move the content that stays in the header into `main`, and set `oneBar` to `fail`. |
| [mark1russell7/rigor](https://mark1russell7.github.io/rigor/) | 1 | 1 | own | report | By hand: a program writes the header, or its links. Remove that header, turn on `site-bar`, and set `oneBar` to `fail`. |
| [mark1russell7/room-view](https://mark1russell7.github.io/room-view/) | 1 | 1 | own | report | The patch, then move the content that stays in the header into `main`, and set `oneBar` to `fail`. |
| [mark1russell7/runner-dispatch](https://mark1russell7.github.io/runner-dispatch/) | 1 | 1 | own | report | The patch, and `oneBar` as `fail`. |
| [mark1russell7/scheduler](https://mark1russell7.github.io/scheduler/) | 1 | 1 | own | report | The patch, and `oneBar` as `fail`. |
| [mark1russell7/splay](https://mark1russell7.github.io/splay/) | 1 | 1 | own | report | The patch, then move the content that stays in the header into `main`, and set `oneBar` to `fail`. |
| [mark1russell7/splay-react](https://mark1russell7.github.io/splay-react/) | 1 | 1 | own | report | By hand: a program writes the header, or its links. Remove that header, turn on `site-bar`, and set `oneBar` to `fail`. |
| [mark1russell7/sqlite](https://mark1russell7.github.io/sqlite/) | 1 | 1 | own | report | The patch, and `oneBar` as `fail`. |
| [mark1russell7/ste-lint](https://mark1russell7.github.io/ste-lint/) | 1 | 1 | own | report | The patch, then move the content that stays in the header into `main`, and set `oneBar` to `fail`. |
| [mark1russell7/stock](https://mark1russell7.github.io/stock/) | 1 | 1 | own | report | The patch, and `oneBar` as `fail`. |
| [mark1russell7/strategy-space](https://mark1russell7.github.io/strategy-space/) | 1 | 1 | own | report | The patch, then move the content that stays in the header into `main`, and set `oneBar` to `fail`. |
| [mark1russell7/system-stack](https://mark1russell7.github.io/system-stack/) | 1 | 1 | own | report | The patch, and `oneBar` as `fail`. |
| [mark1russell7/text](https://mark1russell7.github.io/text/) | 1 | 1 | own | report | The patch, then move the content that stays in the header into `main`, and set `oneBar` to `fail`. |
| [mark1russell7/ts-base](https://mark1russell7.github.io/ts-base/) | 1 | 1 | own | report | The patch, then move the content that stays in the header into `main`, and set `oneBar` to `fail`. |
| [metrograph-labs/vex](https://metrograph-labs.github.io/vex/) | 1 | 1 | own | report | By hand: a program writes the header, or its links. Remove that header, turn on `site-bar`, and set `oneBar` to `fail`. |
| [mark1russell7/visuals](https://mark1russell7.github.io/visuals/) | 1 | 1 | own | report | The patch, then move the content that stays in the header into `main`, and set `oneBar` to `fail`. |
| [mark1russell7/wirelab](https://mark1russell7.github.io/wirelab/) | 1 | 1 | own | report | The patch, and `oneBar` as `fail`. |
| [metrograph-labs/highways](https://metrograph-labs.github.io/highways/) | 1 | 1 | shared | fail | None. |
| [metrograph-labs/layout-contract](https://metrograph-labs.github.io/layout-contract/) | 1 | 1 | shared | fail | None. |
| [mark1russell7/template](https://mark1russell7.github.io/template/) | 1 | 1 | shared | report | None. The repository set `oneBar` to `fail` after the read. |
