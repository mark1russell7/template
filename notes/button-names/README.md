# The names of buttons on the sites

A button that shows a text must have a name that contains that text. A person who controls a page by voice says the text on the screen (WCAG 2.5.3, "Label in Name"). This page is of 2026-12-28.

## The read of 2026-12-28

The probe of the site check read the 65 public sites at 360 and 1280 px. It read at most 6 pages of each site, 478 views in total, and no view had a load error.

- 21 sites have a control whose name leaves out its text. On the home pages only, the count is 18.
- 8 of the 21 sites have the fault in a theme button or a search button. Their patches are on `main` now (refer to "The state of 2027-01-01").
- 15 of the 21 sites have the fault in a control of their own page. Two sites are in both groups.

From 2027-01-25 (`LABELS_FAILS_FROM`), the site check fails such a control. Before that day it only reports the control, unless the site sets `sitePages.labels` to `"fail"`.

## The read of 2026-12-29

A second read of the 65 live sites had at most 12 pages of each site, 350 views, and no load error. 18 sites have the fault: `TinyImages`, `alerts`, `crawler`, `cue`, `grafana-infra`, `headroom`, `mark1russell7.github.io`, `packing`, `page-lifecycle-tracker`, `pairrank`, `release-train`, `render`, `ste-lint`, `system-stack`, `systems`, `typeset`, `vex` and `visuals`. The read of 2026-12-28 also found `collections`, `highways` and `room-view`, on pages that the second read did not open.

Each of the 21 sites has a patch for its own controls. Six of them are in the patches of the site bar: `crawler`, `highways`, `packing`, `render`, `systems` and `typeset`. Each site was built with its patch, on a computer and not in CI. The probe read at most 24 pages of each build at 360 and 1280 px, and it found 0 controls with the fault. The type check and the tests of each site passed with the patch, but not one test of `highways`. That test compares the age of the results with the release, and it also fails without the patch. The browser tests of `lag` and `AsyncBrowserContext` did not start, because the computer has no Chromium of Playwright.

The patch of the other 15 sites also sets `sitePages.labels` to `"fail"`. The patches went to their own repositories.

## The state of 2027-01-01

The source of this state is `main` of each repository and the log of the newest green Pages run on `main` of each site below. This state did not open the live sites.

- `alerts` has no such control now, and its check is set to `fail`. All 54 views passed ([run 53126367626](https://github.com/metrograph-labs/alerts/actions/runs/53126367626)).
- `packing` still has the fault in `button.cover-grid-cell` ([run 53089414691](https://github.com/metrograph-labs/packing/actions/runs/53089414691)). The run only reports it until 2027-01-25.
- `render` still has no page check.
- All 18 views of `Meds` passed, and the log has no line about a label ([run 53105725291](https://github.com/mark1russell7/Meds/actions/runs/53105725291)). Its older template does not look for the fault, so this is no read.
- 18 repositories set `sitePages.labels` to `"fail"`.
- The changes of ten patches are on `main` of their repositories, so those patches are not in this folder any more. The next table gives the proof for each one.

| Repository | What `main` has | The newest page check |
| --- | --- | --- |
| `alerts` | `stepName` gives the name of each step | 54 of 54 views, a fault fails |
| `release-train` | `setupTheme`, and the name of each box starts with its three texts | 18 of 18 views, a fault fails |
| `headroom` | `setupTheme` | 18 of 18 views, a fault fails |
| `page-lifecycle-tracker` | the search button of the kit | 24 of 24 views, a fault fails |
| `systems` | the search button of the kit | 84 of 84 views, a fault fails |
| `vex` | the search button of the kit | 24 of 24 views, a fault fails |
| `AsyncBrowserContext` | the search button of the kit | 24 of 24 views, no report of a label |
| `crawler` | `setupSearchButton` | 54 of 54 views, no report of a label |
| `packing` | `setupTheme` | It reports only `button.cover-grid-cell`, which has its own patch |
| `render` | `setupSearchButton` | The site has no page check |

These patches are left. `git apply --check` accepted each one on the commit of the table, which was `main` on 2027-01-01. The patch of `ireko` needs `--3way`. Three patches write the range `^0.14.4` of `site-pages`, which was `^0.13.0` before. No site was built with the new range.

| Repository | Commit | File | The change | Necessary for the check |
| --- | --- | --- | --- | --- |
| `metrograph-labs/packing` | `fe054f3` | `metrograph-labs-packing-cells.patch` | The name of a square starts with its percent. A unit test examines this. | Yes |
| `mark1russell7/render` | `773e551` | `mark1russell7-render-site-check.patch` | `.github/site.json` gets `"site-check": true` and three pages. | Yes |
| `mark1russell7/template` | `b816f2a` | `template-site-audit.patch` | The weekly audit of the live sites counts these controls. | It gives the read of the live sites |
| `mark1russell7/splay-react` | `5cda16b` | `mark1russell7-splay-react.patch` | `themeButtonName` gives the name. | No, the name is correct |
| `mark1russell7/coeval` | `637bf64` | `mark1russell7-coeval.patch` | `setupSearchButton` replaces the local function, its test and its style. | No, the name is correct |
| `metrograph-labs/ireko` | `09b4fd7` | `metrograph-labs-ireko.patch` | `setupSearchButton` replaces the local script. The site gets the dependency. | No, the name is correct |

Start `git apply --3way <file>` in the root of the repository. No patch has a lockfile. If the patch changes a `package.json`, start `pnpm install` to write it.

The unit test of `packing` passes with the patch, and fails on the old code. No browser opened the patched page, so the CI of the site must do the site check. No page check of `render` ran yet. Its first run can find more faults, which that pull request then repairs.

The site of `mark1russell7/client` has its own theme button and its own search button. Both pass, and their themes and styles are different from the kit. This folder has no patch for them.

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
