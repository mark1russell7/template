# The sites that do not fit in a wide font

`site-pages check` measures each view a second time in a wide font (Verdana or DejaVu Sans). From 2027-01-25 (`WIDE_FONT_FAILS_FROM`), a view that does not fit there fails. Before that day, the check only reports it.

## The read of 2026-12-30

The source is the reports of the job `compare` in [run 52739785744](https://github.com/mark1russell7/template/actions/runs/52739785744). The job opened the pages of `site-check-pages` of 64 live sites. 60 sites are clean, and 4 sites have one page each that does not fit. `render` has no page check, so it has no report.

The newest site check on `main` of each of the 4 sites, of 2027-01-01, still gives the same problem.

| Repository | Page and width | The problem | The reason |
| --- | --- | --- | --- |
| `mark1russell7/client` | `/docs/` at 1280 px | The page is 1304 px wide. | A long package name in the text of a card has no place to break. |
| `mark1russell7/AsyncBrowserContext` | `/` at 360 and 400 px | The page is 405 and 404 px wide. | The word "AsyncLocalStorage" in the title has no place to break. |
| `mark1russell7/lag` | `/playground/` at 360 px | A group of a chart ends at 375 px. | The label of the x axis of the scatter chart is too long for a phone. |
| `metrograph-labs/packing` | `/explorer/` at 360 px | The page is 366 px wide. | The table of the fit errors is not in a box that scrolls. |

The reasons come from the source of each page and the measured widths. No browser examined them.

## The patches

Each site has a patch in this folder. It repairs the page, and it sets `"site-check-wide-font": "fail"` in `.github/site.json`. So the CI of that site shows in a browser that the repair is correct.

| File | Commit |
| --- | --- |
| `mark1russell7-client.patch` | `57bdf50` |
| `mark1russell7-AsyncBrowserContext.patch` | `f5fedf3` |
| `mark1russell7-lag.patch` | `3e18871` |
| `metrograph-labs-packing.patch` | `afca654` |

Each patch applies to that commit of `main`. Start `git apply <file>` in the root of the repository. No CI started with these patches yet.

The patch of `packing` also imports `scroll-cue.css` on the page. Without that style, the box has a dead cue, and the check fails the view. The style adds approximately 0.5 KiB (gzip). The page then stays below its limit of 19 KiB.

A site that cannot repair its page before the day sets `"site-check-wide-font": "report"` in `.github/site.json`.

## The workflows

`workflow.patch` has two parts. Apply it before 2027-01-25.

- `ci.yml`: the job `presets` checks the site of a stamped repository with `--wide-font fail`. That step starts in this repository, so it reads the `report` of the root `package.json`. Without the patch, the job passes a new site that fails its own check from that day. The stamped site fits in the wide font today, so the patch fails no view.
- `reusable-pages.yml`: the description of the input `site-check-wide-font` names the day. No behavior depends on it.

Remove this folder when the 4 sites and the workflow have their patches.
