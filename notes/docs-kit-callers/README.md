# The docs sites take four parts from the shared kit

These patches remove the copies of the handoff, the error boundary, the promise store and the button finder from nine sites. Each site then uses the parts of `@mark1russell7/site-pages`.

## The state of 2027-01-01

- `AsyncBrowserContext` uses the kit and has no copy ([request 201](https://github.com/mark1russell7/AsyncBrowserContext/pull/201)). Its patch is not in this folder any more.
- The other nine sites still have their copies on `main`. `git apply --check` accepts each of the nine patches on `main` of that day.
- The first site showed two faults of its patch. A data test expected a new load immediately after a failure. The search dialog showed an old failure again. The one second of the last paragraph of "The patches" is the cause of each fault.
- `lag` is the only other site that uses the promise store on a page. Its patch already has the corrected data test. Its home page reads the store with its own `useAsync`, so look there for an old failure that shows again.
- In `page-lifecycle-tracker`, only a test calls the promise store. Its search had a second store in `Search.tsx`, which keeps a failed load with no end. The patch now replaces that store with `memoizePromise` of the kit. The open dialog loads the index one more time after a failure, as in `AsyncBrowserContext`.
- `client` has no promise store.

## The order

1. `@mark1russell7/site-pages` 0.14.4 is on npm, and it has the four parts.
2. In a site, apply the patch at the commit of the table, or at a newer one: `git apply --3way <file>`.
3. Start `pnpm install`. The patches do not change the lockfile.
4. If the patch uses `button`, the pin of the template in the workflows must be `ca945514` or newer. On 2027-01-01 each of the six sites of the button finder has such a pin. The site check runs the bundle of its own commit, not the npm release. An older bundle has no `button`, and the probe then fails.
5. Start the type check, the tests and the site check of the repository.

## The patches

| Site | Commit | What the site takes from the kit | Lines added | Lines removed |
| --- | --- | --- | --- | --- |
| lag | `42dbcff` | the handoff, the error boundary, the promise store | 29 | 342 |
| page-lifecycle-tracker | `9779950` | the handoff, the error boundary, the two promise stores | 64 | 300 |
| client | `5463ed429` | the handoff, the error boundary | 40 | 178 |
| desktop | `c1b011c` | the button finder | 13 | 20 |
| files | `be6b43d` | the button finder | 12 | 19 |
| sqlite | `18af7f6` | the button finder | 7 | 15 |
| strategy-space | `70854d4` | the button finder | 8 | 15 |
| text | `5f57e74` | the button finder | 11 | 18 |
| netdiag | `280ee0a` | the button finder | 7 | 13 |

`git apply --check` accepts each patch at its commit. These are the commits of `main` on 2026-12-31, and of 2027-01-01 for `page-lifecycle-tracker`. Six patches changed only in the lines around the range of `site-pages`.

One thing changes for the readers of a site. The old promise stores dropped a rejection at once. With `use()` of React, a slow load that failed then started again with no end. The store of the kit keeps a rejection for one second. A second try in that second gives the same error, but `reset` of `ErrorBoundary` ends it at once. The patch of `lag` changes one test for this.

## The proof

This proof is of the first commits of the patches. The new commits have no new proof, with one exception. The two tests of the second try in `page-lifecycle-tracker` pass with the source of the kit, and they fail without the second try. The type check of that site did not run with the new `Search.tsx`.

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
| client | only the changed files | not started | not started |
| netdiag | only the probe | not started | not started |

- **Old copies.** The test folders of the two sites kept the old copies, and `prerender-handoff.ts` gives the one error. The patch removes this file, and no other file of the app imports it.
- **The home page of page-lifecycle-tracker.** A code block goes out of view at 360 and 400 pixels. The site has the same fault without the patch: 2 of 6 views.
- **The home page of lag.** It asks for `data/results/index.json`, and the reply is 404. The full build script of the site writes this file, and this proof did not use that script.
- **The browser.** The prerender of these two sites used an installed Edge, with a local change that is not in the patches.
- **client and netdiag.** `pnpm install` refused the lockfile, because the registry data gave no publish time for some packages. The CI of each site must do the full check.
