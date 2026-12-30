# The docs sites take four parts from the shared kit

These patches remove the copies of the handoff, the error boundary, the promise store and the button finder from ten sites. Each site then uses the parts of `@mark1russell7/site-pages`.

## The order

1. Merge this change, and release `@mark1russell7/site-pages` 0.14.4. If the release has another version, change the range in each patch.
2. In a site, apply the patch at the commit of the table, or at a newer one: `git apply --3way <file>`.
3. Start `pnpm install`. The patches do not change the lockfile.
4. If the patch uses `button`, set the pin of the template in the workflows to a commit that has this change. The site check runs the bundle of its own commit, not the npm release. An older bundle has no `button`, and the probe then fails.
5. Start the type check, the tests and the site check of the repository.

## The patches

| Site | Commit | What the site takes from the kit | Lines added | Lines removed |
| --- | --- | --- | --- | --- |
| AsyncBrowserContext | `7b2350d` | the handoff, the error boundary, the promise store | 11 | 397 |
| lag | `ece1378` | the handoff, the error boundary, the promise store | 29 | 342 |
| page-lifecycle-tracker | `8d3f9e2` | the handoff, the error boundary, the promise store | 6 | 291 |
| client | `497ca20ab` | the handoff, the error boundary | 40 | 178 |
| desktop | `3c12196` | the button finder | 13 | 20 |
| files | `84e52d6` | the button finder | 12 | 19 |
| sqlite | `713d56a` | the button finder | 7 | 15 |
| strategy-space | `0e4feaa` | the button finder | 8 | 15 |
| text | `046a274` | the button finder | 11 | 18 |
| netdiag | `3df591b` | the button finder | 7 | 13 |

`git apply --check` accepts each patch at its commit.

One thing changes for the readers of a site. The old promise stores dropped a rejection at once. With `use()` of React, a slow load that failed then started again with no end. The store of the kit keeps a rejection for one second. A second try in that second gives the same error, but `reset` of `ErrorBoundary` ends it at once. The patch of `lag` changes one test for this.

## The proof

Each site used a local pack of this package, and the site check of this branch. The check looked at the home page and the page of the probe, at three widths, in light and dark.

| Site | Type check | Build | Site check |
| --- | --- | --- | --- |
| text | passes | passes | 6 of 6 views, probe 13 of 13 |
| desktop | passes | passes | 6 of 6 views, probe 11 of 11 |
| files | passes | passes | 6 of 6 views, probe 15 of 15 |
| sqlite | passes | passes | 6 of 6 views, probe 10 of 10 |
| strategy-space | passes | passes | 6 of 6 views, probe 18 of 18 |
| page-lifecycle-tracker | one error, in an old copy | passes | probe page: 6 of 6 views, probe 12 of 12. Home page: 2 of 6 views |
| lag | one error, in an old copy | only `vite build`, passes | probe page: 6 of 6 views, probe 8 of 8. Home page: 0 of 6 views |
| AsyncBrowserContext | one error, in an old copy | not started | not started |
| client | only the changed files | not started | not started |
| netdiag | only the probe | not started | not started |

- **Old copies.** The test folders of the three sites kept the old copies, and `prerender-handoff.ts` gives the one error. The patch removes this file, and no other file of the app imports it.
- **The home page of page-lifecycle-tracker.** A code block goes out of view at 360 and 400 pixels. The site has the same fault without the patch: 2 of 6 views.
- **The home page of lag.** It asks for `data/results/index.json`, and the reply is 404. The full build script of the site writes this file, and this proof did not use that script.
- **The browser.** The prerender of these two sites used an installed Edge, with a local change that is not in the patches.
- **client and netdiag.** `pnpm install` refused the lockfile, because the registry data gave no publish time for some packages. The CI of each site must do the full check.
