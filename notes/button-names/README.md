# The names of buttons on the sites

A button that shows a text must have a name that contains that text. A person who controls a page by voice says the text on the screen (WCAG 2.5.3, "Label in Name"). This page is of 2026-12-28.

## The read of 2026-12-28

The probe of the site check read the 65 public sites at 360 and 1280 px. It read at most 6 pages of each site, 478 views in total, and no view had a load error.

- 21 sites have a control whose name leaves out its text. On the home pages only, the count is 18.
- 8 of the 21 sites have the fault in a theme button or a search button. Their patches are in this folder.
- 15 of the 21 sites have the fault in a control of their own page. Two sites are in both groups.

From 2027-01-25 (`LABELS_FAILS_FROM`), the site check fails such a control. Before that day it only reports the control, unless the site sets `sitePages.labels` to `"fail"`.

## The read of 2026-12-29

A second read of the 65 live sites had at most 12 pages of each site, 350 views, and no load error. 18 sites have the fault: `TinyImages`, `alerts`, `crawler`, `cue`, `grafana-infra`, `headroom`, `mark1russell7.github.io`, `packing`, `page-lifecycle-tracker`, `pairrank`, `release-train`, `render`, `ste-lint`, `system-stack`, `systems`, `typeset`, `vex` and `visuals`. The read of 2026-12-28 also found `collections`, `highways` and `room-view`, on pages that the second read did not open.

Each of the 21 sites has a patch for its own controls. Six of them are in the patches of the site bar: `crawler`, `highways`, `packing`, `render`, `systems` and `typeset`. Each site was built with its patch, on a computer and not in CI. The probe read at most 24 pages of each build at 360 and 1280 px, and it found 0 controls with the fault. The type check and the tests of each site passed with the patch, but not one test of `highways`. That test compares the age of the results with the release, and it also fails without the patch. The browser tests of `lag` and `AsyncBrowserContext` did not start, because the computer has no Chromium of Playwright.

The patch of the other 15 sites also sets `sitePages.labels` to `"fail"`. The patches go to their own repositories. On 2026-12-29 this folder had only the ones for a button of the kit. Since 2026-12-31 it also has two patches for the own controls of `alerts` and `packing`.

## The state of 2026-12-31

The source of this state is the log of the newest green Pages run on `main` of each site. For `mark1russell7.github.io`, `packing` and `template`, it is the log of a CI run. Such a run opens the pages of `site-check-pages` at three widths. This state did not open the live sites.

- 64 of the 65 sites ran the page check. Two of them have the fault, and 61 have no such control.
- `Meds` has a template of 2026-12-20, which does not look for the fault.
- `alerts` has the fault in `button.step` ([run 52927545395](https://github.com/metrograph-labs/alerts/actions/runs/52927545395)).
- `packing` has the fault in `button.cover-grid-cell` ([run 52882500053](https://github.com/metrograph-labs/packing/actions/runs/52882500053), a pull request).
- `render` has no page check, because its `.github/site.json` has no `"site-check": true`. Its site check starts only the navigation crawl.
- 17 repositories set `sitePages.labels` to `"fail"`.

Each of the two sites with the fault has a new patch, and `render` has a patch that starts the page check:

| Repository | Commit | File | The change |
| --- | --- | --- | --- |
| `metrograph-labs/alerts` | `d090229` | `metrograph-labs-alerts.patch` | The name of a step starts with its number and its title. The probe of the site examines this. |
| `metrograph-labs/packing` | `f68ed2a` | `metrograph-labs-packing-cells.patch` | The name of a square starts with its percent. A unit test examines this. |
| `mark1russell7/render` | `3cdaa67` | `mark1russell7-render-site-check.patch` | `.github/site.json` gets `"site-check": true` and three pages. |

The unit test of `packing` passes with the patch, and fails on the old code. No browser opened the two patched pages, so the CI of each site must do the site check. No page check of `render` ran yet. Its first run can find more faults, which that pull request then repairs.

## The order of the work

1. This change of `@mark1russell7/site-pages` goes to npm as 0.13.0.
2. Each site takes its patch, then `pnpm install` writes the new lockfile. The range `^0.12.0` or older does not take 0.13.0, so each patch raises the range.
3. Each site repairs the controls of its own page.
4. A site that has no such control can set `sitePages.labels` to `"fail"` before the day.

Start `git apply <file>` in the root of the repository. Each patch applies to the commit in the table. No patch has a lockfile, so `pnpm install` must write it. The patches of `headroom`, `release-train`, `vex` and `page-lifecycle-tracker` are of 2026-12-29. For `packing`, `crawler`, `render`, `systems` and `AsyncBrowserContext`, use the patch of the site bar, because it has this change too. The maintainer has those five patches, and this repository does not. They replace the older files of the same sites in this folder. `notes/site-bar-rollout/README.md` lists the change and the result of each one.

## The theme button

| Repository | Commit | Today | The change |
| --- | --- | --- | --- |
| `mark1russell7/headroom` | `25a22ff` | Fails | `setupTheme` replaces the local theme code. |
| `metrograph-labs/packing` | `53383cb` | Fails | `setupTheme` replaces the local theme code. The saved theme still applies first. |
| `mark1russell7/release-train` | `cd02df3` | Fails | `setupTheme` replaces the local theme code. The site gets the dependency. |
| `mark1russell7/splay-react` | `87ae2d7` | Passes | `themeButtonName` gives the name. |

## The search button

| Repository | Commit | Today | The change |
| --- | --- | --- | --- |
| `mark1russell7/crawler` | `8a9aa77` | Fails | The copy of the Starlight search calls `setupSearchButton`. |
| `mark1russell7/render` | `65957d0` | Fails | A new `Search.astro` calls `setupSearchButton`. The site gets the dependency. |
| `metrograph-labs/systems` | `2efd205` | Fails | A new `Search.astro` calls `setupSearchButton`. |
| `metrograph-labs/vex` | `dd96af2` | Fails | A new `Search.astro` calls `setupSearchButton`. The accessibility test no longer accepts the fault. |
| `mark1russell7/page-lifecycle-tracker` | `6e4ed85` | Fails | `SearchButton` of the React kit replaces the local button. |
| `mark1russell7/AsyncBrowserContext` | `c6eeb32` | Passes | `SearchButton` of the React kit replaces the local button. The button then has a name on a phone. |
| `mark1russell7/coeval` | `ab41599` | Passes | `setupSearchButton` replaces the local function, its test and its style. |
| `metrograph-labs/ireko` | `aeba3b8` | Passes | `setupSearchButton` replaces the local script. The site gets the dependency. |

The site of `mark1russell7/client` has its own theme button and its own search button. Both pass today, and their themes and styles are different from the kit. This folder has no patch for them.

The functions of this change also ran on the 11 live home pages of the sites above, without `splay-react`, at both widths. The theme button had its text in its name in each state. No theme button and no search button had the fault.

## The controls that each site repairs itself

This table is of 2026-12-28. Each of these sites has a patch since 2026-12-29.

| Site | Control | Name today | Text on the screen |
| --- | --- | --- | --- |
| `TinyImages` | `button.tile` | "Byte 0, value 47. Header, Signature." | "47", "G" |
| `alerts` | `button.step` | "Step 1 of 10: Before the storm, 11:55 UTC" | "1", "Before the storm" |
| `collections` | the operations of `/structures/` | "push, cost O(1)" | "push", "O(1)" |
| `cue` | `button.feature` | "git: included, included: ts, cue, vitest needs it" | "git", "included: ts, cue, vitest needs it" |
| `grafana-infra` | `button.node`, `button.tile` | "Browser, OpenTelemetry JS SDK" | "Browser", "localhost:4318" |
| `highways` | `button.res-cell` | "keys, R1: worse, better on 0 of 15 (12 ties)" | "▼ worse", "better on 0 of 15 (12 ties)" |
| `mark1russell7.github.io` | `a.card` | "systems: How long until a client knows that its peer is gone" | "systems", "Time to detect a dead peer" |
| `pairrank` | `button.card` | "One is better: Rain radar" | "1", "rain-radar.example", "Rain radar" |
| `release-train` | `g` of the drawing | "Wave 1, New package of kit" | "kit", "New package", "kit-react 0.1.0" |
| `room-view` | `button.swap` | "Measure door 1 from the other corner of its wall" | "Use the other corner" |
| `ste-lint` | `button.jump`, `button.try` | "Try the bad example of sentence-length in the playground" | "Try in the playground" |
| `system-stack` | `g` of the drawing | "Payment card: Works" | "Payment", "card" |
| `systems` | `g` of `/lab/request/` | "Connection tracking: has room" | "conntrack" |
| `typeset` | `button.heat-cell` | "latin-han, covered texts, on Linux (linux-1). pass: 144 of 1…" | "144/144 pass" |
| `visuals` | `button.capacity-card`, "Select all" | "Select each job of the step Build" | "Select all" |

Start the name with the text on the screen, then add the other words: "Select all, the jobs of the step Build". Remove the `aria-label` when the text is a good name without it. The probe joins two elements with no space, as axe-core does. So put a space between the elements when the name has a space there.

## The count in the site audit

`template-site-audit.patch` changes `.github/workflows/site-audit.yml` of this repository. The audit reads each site at 360 and 1280 px. The patch adds these controls to each row of `audit.json`, and it adds one line and one column to the summary. It also gives the audit the option `--labels report`. The audit does not read the `package.json` of a site, so it does not know the accepted controls of that site. Without the option, the audit fails such a site from 2027-01-25. The patch starts no more runs. The step ran on three sample reports with the patch.
