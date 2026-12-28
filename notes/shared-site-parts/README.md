# The copies of the shared parts in four docs sites

The query `packages/site-pages/src/copies/main.ts` made the tables of this note on 2026-12-28, from the main branch of each site. It reads the styles and the components of a site, and compares them with `tokens.css`, `base.css` and `react.css`. To start it again:

```sh
node packages/site-pages/src/copies/main.ts <name>=<source folder of the site>
```

The column "Found by" gives the reason. `name` is a copy of a part by its role. `declarations` is a rule with three or more declarations that are equal to a rule of the kit. Look at each rule of the second kind first: a rule of a chart or a tool can stay.

## The update of a site

Do these steps in the pull request that updates the package:

1. Import `tokens.css`, `base.css`, `scroll-cue.css` and `react.css` of `@mark1russell7/site-pages`, in this order, before the styles of the site.
2. Give `CodeBlock` as `pre` and `MarkdownTable` as `table` to the MDX pages. Remove the plugin `rehypeScrollCue` when the site has it, because the two parts have the cue.
3. Delete the lines of the site below. Keep a color of the site as one line for each theme.
4. Set `"contrast": "fail"` and `"oneBar": "fail"` in `sitePages` of `package.json`, and start the check of the built site.
5. Start the query with `--check`. It fails when a copy stays. A component that imports the part of its role from the kit is not a copy, so a thin component of the site can keep its name.

These parts are not in the kit, and each site keeps its own: the search, the Mermaid diagrams, the figures, the status icons, the error pages, the link of MDX and the restore of the scroll position.

## AsyncBrowserContext

The folder is `site/src` at the commit `c6eeb32`. The query finds 140 copies, 41775 bytes: 33971 bytes by name and 7804 bytes by declarations.

- Delete `app/SiteHeader.tsx`, `app/SiteFooter.tsx`, `components/CodeBlock`, `components/ScrollTable` and `lib/use-scrolls.ts` with their CSS modules. Use `SiteHead`, `SiteFooter`, `CodeBlock`, `ScrollTable` and `MarkdownTable`.
- `app/RootLayout.tsx` keeps its routes, and returns one `SiteShell`. `app/RootLayout.module.css` goes.
- `content/components/ContentPageView.tsx` keeps the load of the page, and returns one `DocsPage`. Its CSS module goes, but the rules `.loading` and `.missing` stay when the page uses them.
- `components/DataTable` keeps its data and its `details` element. Its table goes in a `ScrollTable`.
- `components/Code/HighlightedCode.tsx` keeps the tokens of the highlighter. Its frame becomes a `CodeBlock`.
- In `home/Home.module.css`, the card rules go. The home page uses `CardGrid` and `Card`.
- In `styles/global.css`, the rules of the table below go. `.graph-paper` stays. `styles/tokens.css` goes.

| Part | File | Kind | Found by | Names | Lines | Bytes |
| --- | --- | --- | --- | --- | --- | ---: |
| base | components/Mermaid/Mermaid.module.css | rule | declarations | `.figure` | 1-7 | 185 |
| base | explore/Explore.module.css | rule | declarations | `.widget` | 3-9 | 198 |
| base | home/Home.module.css | rule | declarations | `.githubButton` | 140-144 | 93 |
| base | search/Search.module.css | rule | name | `.button`, `.button:hover` | 1-18 | 439 |
| base | styles/global.css | rule | declarations | `html`, `body`, `h1, h2, h3, h4`, `a`, `:focus-visible`, `@media (prefers-reduced-motion: reduce) *, *::before, *::after` | 20-36, 48-56, 62-67, 74-78, 307-314 | 1147 |
| base | styles/global.css | rule | name | `.visually-hidden`, `.control`, `.button`, `.button:hover:not(:disabled)`, `.button:disabled`, `.button[data-variant="primary"]`, `.button[data-variant="primary"]:hover:not(:disabled)`, `.prose`, `[data-layout="wide"] .prose`, `[data-layout="wide"] .prose > :where(p, ul, ol, dl, blockquote, h2, h3, h4)`, `.prose > :first-child`, `.prose h2`, `.prose h3`, `.prose h4`, `.prose :where(p, ul, ol, dl, blockquote)`, `.prose :where(ul, ol)`, `.prose :where(ul:not([class]), ol:not([class])) > :where(li + li)`, `.prose li::marker`, `.prose :not(pre) > code`, `.prose pre`, `.prose blockquote`, `.prose hr`, `.prose table`, `.prose th, .prose td`, `.prose th`, `.heading-anchor`, `.heading-anchor:hover` | 106-116, 128-171, 177-179, 182-207, 214-216, 233-235, 238-304 | 3289 |
| cards | components/Mermaid/Mermaid.module.css | rule | declarations | `.status` | 19-23 | 96 |
| cards | components/PlotFigure/PlotFigure.module.css | rule | declarations | `.status` | 11-15 | 96 |
| cards | debugger/Debugger.module.css | rule | declarations | `.panel` | 170-178 | 210 |
| cards | home/Home.module.css | rule | declarations | `.consoleCard`, `.snapshot` | 276-282, 424-430 | 329 |
| cards | home/Home.module.css | rule | name | `.cards`, `.card`, `.cardTitle`, `.cardTitle a`, `.cardTitle a:hover`, `.cardText`, `.cardDetail`, `.cardMeta`, `.cardStatus`, `.cardLinks` | 516-577 | 1155 |
| code | components/Code/HighlightedCode.module.css | rule | name | `.code`, `.token`, `:global(:root[data-theme="dark"]) .token`, `@media (prefers-color-scheme: dark) :global(:root:not([data-theme="light"])) .token`, `.token[data-italic]` | 1-22, 25-27, 30-32 | 670 |
| code | components/Code/HighlightedCode.tsx | component | name | `HighlightedCode` | 1-37 | 1805 |
| code | components/CodeBlock/CodeBlock.module.css | rule | name | `.block`, `.copy`, `.copy:hover`, `@media (hover: hover) .copy`, `@media (hover: hover) .block:hover .copy, .copy:focus-visible`, `@media (hover: none) .block.block > pre` | 1-22, 26-34, 42-44 | 667 |
| code | components/CodeBlock/CodeBlock.tsx | component | name | `CodeBlock` | 1-29 | 1184 |
| code | styles/global.css | rule | name | `.shiki span`, `:root[data-theme="dark"] .shiki span`, `@media (prefers-color-scheme: dark) :root:not([data-theme="light"]) .shiki span` | 219-225, 228-230 | 201 |
| foot | app/SiteFooter.module.css | rule | name | `.footer`, `.inner`, `.text` | 1-18 | 370 |
| foot | app/SiteFooter.tsx | component | name | `SiteFooter` | 1-23 | 1082 |
| foot | home/Home.module.css | rule | declarations | `.actions`, `.snapshot figcaption` | 101-106, 444-449 | 259 |
| head | app/SiteHeader.module.css | rule | name | `.header`, `.inner`, `.brand`, `.brand:hover`, `.nav`, `.menuButton`, `.list`, `.list[data-open="true"]`, `.link`, `.link:hover`, `.link[aria-current="page"]`, `@media (min-width: 52rem) .nav`, `@media (min-width: 52rem) .menuButton`, `@media (min-width: 52rem) .list`, `@media (min-width: 52rem) .link[aria-current="page"]`, `.tools` | 1-52, 55-92, 95-114, 117-121 | 2329 |
| head | app/SiteHeader.tsx | component | name | `SiteHeader` | 1-105 | 4430 |
| head | app/StatusPage.module.css | rule | declarations | `.page` | 1-6 | 123 |
| head | debugger/Debugger.module.css | rule | declarations | `.iconButton, .playButton` | 702-713 | 299 |
| head | explore/Explore.module.css | rule | declarations | `.steps` | 205-210 | 100 |
| head | home/Home.module.css | rule | declarations | `.page`, `.install code` | 1-6, 72-77 | 245 |
| head | playground/Playground.module.css | rule | declarations | `.toolbarEnd` | 31-35 | 80 |
| layout | content/components/ContentPageView.module.css | rule | name | `.layout`, `@media (min-width: 48rem) .layout`, `@media (min-width: 76rem) .layout`, `@media (min-width: 76rem) .layout[data-layout="wide"]`, `@media (min-width: 76rem) .layout[data-layout="wide"] .toc`, `.sidebar`, `.toc`, `.article`, `.header`, `.title`, `.description`, `.loading`, `.missing` | 1-13, 16-24, 28-32, 35-45, 48-86 | 1608 |
| layout | content/components/ContentPageView.tsx | component | name | `ContentPageView` | 1-91 | 3572 |
| skip | app/RootLayout.module.css | rule | name | `.shell`, `.skip`, `.skip:focus`, `.main`, `.main:focus`, `.loading` | 1-39 | 676 |
| skip | app/RootLayout.tsx | component | name | `RootLayout` | 1-83 | 3580 |
| table | components/DataTable/DataTable.module.css | rule | name | `.table`, `.table [data-align="right"]`, `.disclosure`, `.disclosure > summary`, `.disclosure > summary:hover`, `.disclosure[open] > summary` | 1-26 | 411 |
| table | components/DataTable/DataTable.tsx | component | name | `DataTable` | 1-61 | 2303 |
| table | components/ScrollTable/ScrollTable.module.css | rule | name | `.scroll`, `.scroll > table`, `.scroll > table :is(th, td)`, `.scroll > table thead th`, `.scroll > table tbody tr:last-child > :is(th, td)`, `.scroll > table code`, `.scroll > table caption` | 1-31, 34-44 | 914 |
| table | components/ScrollTable/ScrollTable.tsx | component | name | `ScrollTable` | 1-59 | 2085 |
| table | lib/use-scrolls.ts | component | name | `use-scrolls` | 1-27 | 1201 |
| table | results/ResultViews.module.css | rule | declarations | `.table`, `.table th, .table td` | 1-13 | 252 |
| tokens | styles/tokens.css | rule | declarations | `:root`, `:root[data-theme="dark"]`, `@media (prefers-color-scheme: dark) :root:not([data-theme="light"])` | 10-80, 89-123, 126-160 | 4092 |

## lag

The folder is `packages/site/src` at the commit `e1460bd`. The query finds 146 copies, 36736 bytes: 26285 bytes by name and 10451 bytes by declarations.

- Delete `app/SiteHeader.tsx`, `app/SiteFooter.tsx`, `components/ScrollTable` and `home/CodeBlock.tsx` with their CSS modules. Use `SiteHead`, `SiteFooter`, `ScrollTable`, `MarkdownTable` and `CodeBlock`.
- `app/RootLayout.tsx` returns one `SiteShell`, and `content/components/ContentPageView.tsx` returns one `DocsPage`. Their CSS modules go.
- `components/DataTable` keeps its data and its `details` element. Its table goes in a `ScrollTable`.
- In `home/Home.module.css`, the card rules go. The home page uses `CardGrid` and `Card`.
- In `styles/global.css`, the rules of the table below go. `styles/tokens.css` goes.

| Part | File | Kind | Found by | Names | Lines | Bytes |
| --- | --- | --- | --- | --- | --- | ---: |
| base | components/FourLags/FourLags.module.css | rule | name | `.control`, `.control input[type="range"]`, `@media (max-width: 34rem) .control`, `@media (max-width: 34rem) .control label` | 18-30, 53-60 | 439 |
| base | components/Mermaid/Mermaid.module.css | rule | declarations | `.figure` | 1-7 | 185 |
| base | playground/Playground.module.css | rule | name | `.actions .button, .actions button` | 82-85 | 66 |
| base | playground/timeline/Analysis.module.css | rule | declarations | `.segmented input` | 85-90 | 93 |
| base | results/views/Results.module.css | rule | declarations | `.file` | 291-296 | 157 |
| base | styles/global.css | rule | declarations | `html`, `body`, `h1, h2, h3, h4`, `a`, `:focus-visible`, `@media (prefers-reduced-motion: reduce) *, *::before, *::after` | 20-36, 48-56, 62-67, 74-78, 282-289 | 1147 |
| base | styles/global.css | rule | name | `.visually-hidden`, `.control`, `.button`, `.button:hover:not(:disabled)`, `.button:disabled`, `.button[data-variant="primary"]`, `.button[data-variant="primary"]:hover:not(:disabled)`, `.prose`, `.prose > :first-child`, `.prose h2`, `.prose h3`, `.prose h4`, `.prose p, .prose ul, .prose ol, .prose dl, .prose blockquote`, `.prose ul, .prose ol`, `.prose li + li`, `.prose li::marker`, `.prose :not(pre) > code`, `.prose pre`, `.prose blockquote`, `.prose hr`, `.prose table`, `.prose th, .prose td`, `.prose th`, `.heading-anchor`, `.heading-anchor:hover` | 106-116, 128-171, 177-279 | 3095 |
| callout | results/views/Results.module.css | rule | declarations | `.failure` | 200-206 | 274 |
| cards | components/Mermaid/Mermaid.module.css | rule | declarations | `.status` | 19-23 | 96 |
| cards | components/PlotFigure/PlotFigure.module.css | rule | declarations | `.status` | 11-15 | 96 |
| cards | explainers/histogram/HistogramMerge.module.css | rule | declarations | `.loads .loadP95` | 33-38 | 144 |
| cards | home/Home.module.css | rule | name | `.cards`, `.card`, `.card:hover`, `.cardIndex`, `.cardTitle`, `.cardTitle a`, `.cardTitle a:hover`, `.cardText`, `.cardDetail`, `.cardMeta`, `.cardStatus`, `.cardLinks` | 367-386, 389-447 | 1643 |
| cards | home/hero/Hero.module.css | rule | declarations | `.instrumentHeader`, `.note`, `.strip` | 12-18, 219-223, 226-232 | 443 |
| cards | playground/LiveChart.module.css | rule | declarations | `.panel` | 1-7 | 170 |
| cards | playground/Playground.module.css | rule | declarations | `.profileText` | 107-112 | 123 |
| cards | playground/timeline/Analysis.module.css | rule | declarations | `.panel`, `.count`, `.chartNote` | 1-7, 92-97, 113-118 | 427 |
| cards | playground/timeline/SessionTimeline.module.css | rule | declarations | `.panel`, `.tooltipValue`, `.detailsHeader`, `.detailsTitle` | 1-7, 188-193, 267-278 | 524 |
| code | home/CodeBlock.tsx | component | name | `CodeBlock` | 1-63 | 2643 |
| foot | app/SiteFooter.module.css | rule | name | `.footer`, `.inner`, `.text` | 1-18 | 370 |
| foot | app/SiteFooter.tsx | component | name | `SiteFooter` | 1-24 | 1139 |
| foot | results/views/Results.module.css | rule | declarations | `.views ul` | 103-109 | 110 |
| head | app/SiteHeader.module.css | rule | name | `.header`, `.inner`, `.brand`, `.brand:hover`, `.nav`, `.menuButton`, `.list`, `.list[data-open="true"]`, `.link`, `.link:hover`, `.link[aria-current="page"]`, `@media (min-width: 52rem) .nav`, `@media (min-width: 52rem) .menuButton`, `@media (min-width: 52rem) .list`, `@media (min-width: 52rem) .link[aria-current="page"]` | 1-52, 55-92, 95-114 | 2246 |
| head | app/SiteHeader.tsx | component | name | `SiteHeader` | 1-52 | 2158 |
| head | app/StatusPage.module.css | rule | declarations | `.page` | 1-6 | 123 |
| head | components/FourLags/FourLags.module.css | rule | declarations | `.controls`, `.check`, `.term` | 11-16, 38-44, 213-218 | 357 |
| head | components/LiveDemo/LiveDemo.module.css | rule | declarations | `.loads` | 96-100 | 75 |
| head | home/Home.module.css | rule | declarations | `.page` | 1-6 | 138 |
| head | home/hero/Hero.module.css | rule | declarations | `.buttons` | 213-217 | 77 |
| head | playground/Playground.module.css | rule | declarations | `.page`, `.sessionBar` | 1-6, 25-30 | 259 |
| head | playground/timeline/Analysis.module.css | rule | declarations | `.segmented label` | 47-57 | 286 |
| head | results/views/Results.module.css | rule | declarations | `.page`, `.cellLink` | 5-10, 175-181 | 284 |
| layout | content/components/ContentPageView.module.css | rule | name | `.layout`, `@media (min-width: 48rem) .layout`, `@media (min-width: 76rem) .layout`, `.sidebar`, `.toc`, `.article`, `.header`, `.title`, `.description`, `.loading`, `.missing` | 1-13, 16-24, 28-32, 35-73 | 1332 |
| layout | content/components/ContentPageView.tsx | component | name | `ContentPageView` | 1-91 | 3525 |
| layout | playground/Playground.module.css | rule | declarations | `.intro` | 18-23 | 135 |
| layout | results/views/Results.module.css | rule | declarations | `.intro` | 22-27 | 118 |
| skip | app/RootLayout.module.css | rule | name | `.shell`, `.skip`, `.skip:focus`, `.main`, `.main:focus`, `.loading` | 1-39 | 676 |
| skip | app/RootLayout.tsx | component | name | `RootLayout` | 1-45 | 1738 |
| table | components/DataTable/DataTable.module.css | rule | name | `.table`, `.table [data-align="right"]`, `.disclosure`, `.disclosure > summary`, `.disclosure > summary:hover`, `.disclosure[open] > summary` | 1-26 | 411 |
| table | components/DataTable/DataTable.tsx | component | name | `DataTable` | 1-72 | 2900 |
| table | components/ScrollTable/ScrollTable.module.css | rule | name | `.scroll`, `.scroll:global(.scroll-cue)`, `.scroll > table`, `.scroll > table :is(th, td)`, `.scroll > table thead th`, `.scroll > table tbody tr:last-child > :is(th, td)`, `.scroll > table code`, `.scroll > table caption` | 1-34, 37-47 | 950 |
| table | components/ScrollTable/ScrollTable.tsx | component | name | `ScrollTable` | 1-30 | 954 |
| table | home/hero/Hero.module.css | rule | declarations | `.readout` | 293-297 | 91 |
| theme-toggle | explainers/Explainer.module.css | rule | declarations | `.check` | 86-91 | 110 |
| theme-toggle | home/Home.module.css | rule | declarations | `.tryIt` | 92-97 | 124 |
| toc | playground/Playground.module.css | rule | declarations | `.counters div` | 157-162 | 174 |
| toc | results/components/StatTiles.module.css | rule | declarations | `.tile` | 8-13 | 166 |
| tokens | styles/tokens.css | rule | declarations | `:root`, `:root[data-theme="dark"]`, `@media (prefers-color-scheme: dark) :root:not([data-theme="light"])` | 10-114, 117-151 | 3945 |

## page-lifecycle-tracker

The folder is `packages/site/src` at the commit `44db919`. The query finds 133 copies, 30772 bytes: 25292 bytes by name and 5480 bytes by declarations.

- Delete `app/SiteHeader.tsx`, `app/SiteFooter.tsx`, `components/CodeBlock.tsx`, `components/ScrollTable.tsx` and `content/components/TableOfContents.tsx` with their CSS modules. Use the parts of the kit.
- `app/RootLayout.tsx` returns one `SiteShell`, and `content/components/ContentPageView.tsx` returns one `DocsPage`. Their CSS modules go.
- `styles/tokens.css` keeps only the colors of its own that are different from the kit. The type scale, the spaces and the equal colors go. Each color needs its light and its dark value.
- In `styles/global.css`, the rules of the table below go.

| Part | File | Kind | Found by | Names | Lines | Bytes |
| --- | --- | --- | --- | --- | --- | ---: |
| base | search/Search.module.css | rule | name | `.button`, `.button:hover` | 1-18 | 413 |
| base | styles/global.css | rule | declarations | `html`, `body`, `h1, h2, h3, h4`, `a`, `:focus-visible`, `@media (prefers-reduced-motion: reduce) *, *::before, *::after` | 20-36, 44-52, 58-63, 70-74, 272-279 | 1017 |
| base | styles/global.css | rule | name | `.visually-hidden`, `.button`, `.button:hover:not(:disabled)`, `.button:disabled`, `.button[data-variant="primary"]`, `.button[data-variant="primary"]:hover:not(:disabled)`, `.prose`, `[data-layout="wide"] .prose`, `[data-layout="wide"] .prose > :where(p, ul, ol, dl, blockquote, h2, h3, h4, pre)`, `.prose > :first-child`, `.prose h2`, `.prose h3`, `.prose h4`, `.prose p, .prose ul, .prose ol, .prose dl`, `.prose ul, .prose ol`, `.prose li + li`, `.prose li::marker`, `.prose :not(pre) > code`, `.prose pre`, `.prose blockquote`, `.prose hr`, `.prose table`, `.heading-anchor`, `.heading-anchor:hover` | 102-150, 156-158, 161-243, 260-269 | 2698 |
| cards | live/LifecycleSimulator.module.css | rule | declarations | `.dom div` | 84-89 | 107 |
| cards | live/ListenerOrder.module.css | rule | declarations | `.setup` | 89-94 | 110 |
| cards | live/LiveInstrument.module.css | rule | declarations | `.readoutBody` | 38-44 | 132 |
| code | components/CodeBlock.module.css | rule | name | `.block`, `.copy`, `.copy:hover`, `@media (hover: hover) .copy`, `@media (hover: hover) .block:hover .copy, .copy:focus-visible` | 1-22, 26-34 | 566 |
| code | components/CodeBlock.tsx | component | name | `CodeBlock` | 1-31 | 1024 |
| code | styles/global.css | rule | name | `.shiki span`, `:root[data-theme="dark"] .shiki span`, `@media (prefers-color-scheme: dark) :root:not([data-theme="light"]) .shiki span` | 246-252, 255-257 | 191 |
| foot | app/SiteFooter.module.css | rule | name | `.footer`, `.inner`, `@media (min-width: 52rem) .inner`, `.name`, `.text`, `.links ul` | 1-15, 18-20, 23-43 | 758 |
| foot | app/SiteFooter.tsx | component | name | `SiteFooter` | 1-43 | 1557 |
| foot | home/Home.module.css | rule | declarations | `.actions` | 189-194 | 84 |
| head | app/SiteHeader.module.css | rule | name | `.header`, `.inner`, `.brand`, `.brand svg`, `.brand span`, `.brand:hover`, `.menuButton`, `.panel`, `.panel[data-open="true"]`, `.list`, `.link`, `.link:hover`, `.link[aria-current="page"]`, `.tools`, `.github`, `.github:hover`, `@media (min-width: 64rem) .inner`, `@media (min-width: 64rem) .brand`, `@media (min-width: 64rem) .menuButton`, `@media (min-width: 64rem) .panel`, `@media (min-width: 64rem) .nav`, `@media (min-width: 64rem) .list`, `@media (min-width: 64rem) .link`, `@media (min-width: 64rem) .link[aria-current="page"]`, `@media (min-width: 64rem) .search`, `@media (min-width: 64rem) .tools` | 1-60, 63-128, 131-142, 145-174 | 2802 |
| head | app/SiteHeader.tsx | component | name | `SiteHeader` | 1-90 | 3571 |
| head | app/StatusPage.module.css | rule | declarations | `.page` | 1-6 | 131 |
| head | home/Home.module.css | rule | declarations | `.page`, `@media (min-width: 30rem) .command code` | 1-6, 159-163 | 225 |
| head | live/ListenerOrder.module.css | rule | declarations | `.buttons` | 15-19 | 71 |
| layout | content/components/ContentPageView.module.css | rule | name | `.layout`, `.toc`, `@media (min-width: 48rem) .layout`, `@media (min-width: 76rem) .layout:not([data-layout="wide"])`, `@media (min-width: 76rem) .layout[data-layout="wide"]`, `@media (min-width: 76rem) .layout:not([data-layout="wide"]) .toc`, `@media (min-width: 76rem) .layout:not([data-layout="wide"]) .tocInline`, `.sidebar`, `.tocInline`, `.article`, `.header`, `.group`, `.title`, `.description`, `.loading`, `.missing` | 8-24, 27-32, 36-52, 55-101 | 1600 |
| layout | content/components/ContentPageView.tsx | component | name | `ContentPageView` | 1-92 | 3678 |
| skip | app/RootLayout.module.css | rule | name | `.shell`, `.skip`, `.skip:focus`, `.main`, `.main:focus`, `.loading` | 1-41 | 760 |
| skip | app/RootLayout.tsx | component | name | `RootLayout` | 1-57 | 1736 |
| table | components/ScrollTable.module.css | rule | name | `.scroll`, `.scroll:global(.scroll-cue)`, `.scroll > table`, `.scroll > table :is(th, td)`, `.scroll > table thead th`, `.scroll > table tbody tr:last-child > :is(th, td)`, `.scroll > table code` | 1-34, 37-40 | 759 |
| table | components/ScrollTable.tsx | component | name | `ScrollTable` | 1-30 | 909 |
| table | live/LifecycleSimulator.module.css | rule | declarations | `.log` | 145-149 | 81 |
| table | live/TransitionLog.module.css | rule | declarations | `.table` | 10-15 | 121 |
| toc | content/components/TableOfContents.module.css | rule | name | `.toc`, `.toc[data-variant="aside"]`, `.toc[data-variant="inline"]`, `.toc[data-variant="inline"] .list`, `.toc[data-variant="inline"] .list li`, `.toc[data-variant="inline"] .list li + li`, `.title`, `.list`, `.list li + li`, `.list li[data-depth="3"]`, `.link`, `.link:hover` | 1-20, 23-65 | 1158 |
| toc | content/components/TableOfContents.tsx | component | name | `TableOfContents` | 1-32 | 1112 |
| tokens | styles/tokens.css | rule | declarations | `:root`, `:root[data-theme="dark"]`, `@media (prefers-color-scheme: dark) :root:not([data-theme="light"])` | 13-79, 90-120, 123-153 | 3401 |

## client

The folder is `packages/site/src` at the commit `5c4188901`. The query finds 131 copies, 20442 bytes: 9997 bytes by name and 10445 bytes by declarations.

- `styles/tokens.css` goes, and the rules of the table below go from `styles/app.css`, `styles/docs.css` and `styles/home.css`.
- The head and the footer are in `App.tsx`: they become `SiteShell`, `SiteHead` and `SiteFooter`. The command palette goes in the property `tools` of `SiteHead`.
- The sidebar, the table of contents, the end of the page and the cards are in `pages/Docs.tsx`: they become `DocsPage`, `SectionSidebar`, `TableOfContents`, `PageFooter`, `CardGrid` and `Card`.
- The code blocks, the tables and the callouts of the Markdown pages become `CodeBlock`, `MarkdownTable` and `Callout`.

| Part | File | Kind | Found by | Names | Lines | Bytes |
| --- | --- | --- | --- | --- | --- | ---: |
| base | styles/app.css | rule | declarations | `html, body`, `@media (max-width: 720px) table.schema thead` | 9-17, 1581-1588 | 326 |
| base | styles/app.css | rule | name | `.visually-hidden` | 74-84 | 180 |
| base | styles/docs.css | rule | declarations | `.doc-content :not(pre) > code` | 196-201 | 166 |
| base | styles/docs.css | rule | name | `.heading-anchor`, `.doc-content :is(h2, h3, h4):hover .heading-anchor, .heading-anchor:focus-visible`, `@media (hover: none) .heading-anchor`, `@media (prefers-reduced-motion: reduce) .heading-anchor` | 166-177, 180-182, 625-627 | 328 |
| base | styles/lab.css | rule | declarations | `.layer-item` | 216-221 | 164 |
| base | styles/status-board.css | rule | declarations | `@media (max-width: 760px) table.board-table thead` | 230-236 | 135 |
| base | styles/status.css | rule | declarations | `@media (max-width: 760px) table.findings thead` | 338-344 | 132 |
| callout | styles/app.css | rule | name | `.callout` | 525-531 | 207 |
| cards | styles/app.css | rule | declarations | `.panel`, `.pill`, `.proc-list`, `.pkg-chart-head`, `.facts dd` | 453-459, 466-474, 1307-1311, 1323-1329, 1646-1650 | 663 |
| cards | styles/docs.css | rule | name | `.docs-cards`, `.docs-cards-compact`, `.docs-cards a`, `.docs-cards a:hover`, `.docs-card-title`, `.docs-card-badge` | 539-581 | 893 |
| cards | styles/gallery.css | rule | declarations | `.gallery-text` | 74-79 | 88 |
| cards | styles/graph.css | rule | declarations | `.program-graph` | 3-7 | 84 |
| cards | styles/home.css | rule | declarations | `.stat` | 316-322 | 118 |
| cards | styles/home.css | rule | name | `.cards` | 406-410 | 124 |
| cards | styles/lab.css | rule | declarations | `.lab-totals > div`, `.lab-controls` | 186-191, 200-205 | 234 |
| cards | styles/releases.css | rule | declarations | `.release-head` | 128-134 | 149 |
| cards | styles/status-board.css | rule | declarations | `.board-card` | 300-306 | 180 |
| cards | styles/status.css | rule | declarations | `.stat-tile`, `.area-chart`, `.july-summary li` | 65-74, 106-111, 456-462 | 547 |
| code | styles/app.css | rule | name | `pre.code, .code-block` | 497-510 | 416 |
| code | styles/docs.css | rule | name | `.doc-code`, `.doc-code[data-lang]`, `.doc-code[data-lang]::after`, `.doc-code code`, `.doc-diagram .doc-code`, `.doc-program .doc-code` | 263-275, 278-296, 363-365, 410-414 | 833 |
| foot | styles/app.css | rule | name | `.site-footer`, `.site-footer p`, `.site-footer p + p`, `@media (max-width: 720px) .site-footer` | 188-201, 276-278 | 301 |
| head | styles/app.css | rule | declarations | `@media (max-width: 720px) .palette`, `.toolbar`, `.saved-head`, `.saved-form`, `.saved-list li`, `.add-row`, `.trace-name`, `.trace-detail-head`, `.pkg-bar-name` | 578-582, 627-633, 675-688, 698-703, 998-1003, 1176-1181, 1238-1243, 1368-1373 | 977 |
| head | styles/app.css | rule | name | `.site-header`, `.brand`, `.brand-mark`, `.site-header nav`, `.site-header nav a`, `.site-header nav a:hover`, `.site-header nav a[aria-current="page"]`, `.header-end`, `@media (max-width: 1180px) and (min-width: 721px) .site-header`, `@media (max-width: 1180px) and (min-width: 721px) .site-header nav`, `@media (max-width: 1180px) and (min-width: 721px) .site-header nav a`, `@media (max-width: 1180px) and (min-width: 721px) .header-end`, `@media (max-width: 1180px) and (min-width: 721px) .header-end .github-link, .theme-label`, `@media (max-width: 720px) .site-header`, `@media (max-width: 720px) .site-header nav`, `@media (max-width: 720px) .site-header nav a`, `@media (max-width: 720px) .header-end .github-link, .theme-label` | 109-169, 205-209, 212-233, 242-266 | 2182 |
| head | styles/docs.css | rule | declarations | `.doc-program-actions` | 400-404 | 83 |
| head | styles/home.css | rule | declarations | `.hero-call-input` | 262-267 | 123 |
| head | styles/journey.css | rule | declarations | `.journey-where` | 268-273 | 114 |
| head | styles/lab.css | rule | declarations | `.scenarios`, `.timeline-text` | 17-21, 357-362 | 198 |
| head | styles/releases.css | rule | declarations | `.release-change-meta` | 167-172 | 121 |
| head | styles/status.css | rule | declarations | `.area-label` | 142-147 | 114 |
| layout | styles/docs.css | rule | name | `.docs-layout`, `.docs-layout-index`, `.docs-article`, `@media (max-width: 1180px) .docs-layout`, `@media (max-width: 860px) .docs-layout, .docs-layout-index`, `@media (max-width: 860px) .docs-article` | 5-17, 103-105, 586-588, 596-605 | 583 |
| page-footer | styles/docs.css | rule | name | `.docs-pager`, `.docs-pager a`, `.docs-pager a:hover`, `.docs-pager-next`, `@media (max-width: 860px) .docs-pager`, `@media (max-width: 860px) .docs-pager-next` | 458-486, 615-621 | 671 |
| shell | styles/app.css | rule | declarations | `.app` | 88-92 | 72 |
| sidebar | styles/app.css | rule | declarations | `button`, `.pkg-bars` | 291-297, 1340-1344 | 248 |
| sidebar | styles/docs.css | rule | name | `.docs-sidebar`, `.docs-sidebar h2, .docs-sidebar summary`, `.docs-sidebar summary`, `.docs-sidebar ul`, `.docs-sidebar li a, .docs-sidebar-home`, `.docs-sidebar-home`, `.docs-sidebar li a:hover`, `.docs-sidebar a[aria-current="page"]`, `@media (max-width: 860px) .docs-sidebar` | 43-99, 607-613 | 1340 |
| sidebar | styles/status.css | rule | declarations | `.status-history-details > summary` | 494-501 | 225 |
| skip | styles/app.css | rule | name | `.skip-link`, `.skip-link:focus` | 94-107 | 284 |
| table | styles/app.css | rule | declarations | `table.schema`, `table.schema th, table.schema td` | 1549-1561 | 256 |
| table | styles/app.css | rule | name | `.table-wrap`, `.panel .table-wrap` | 1539-1547 | 155 |
| table | styles/docs.css | rule | name | `.table-wrap`, `.table-wrap table`, `.table-wrap th, .table-wrap td`, `.table-wrap th`, `.table-wrap tr:last-child td` | 230-259 | 546 |
| table | styles/status-board.css | rule | declarations | `table.board-table`, `table.board-table th, table.board-table td` | 161-173 | 256 |
| table | styles/status.css | rule | declarations | `table.findings`, `table.findings th, table.findings td` | 237-249 | 247 |
| theme-toggle | styles/app.css | rule | declarations | `.filters label` | 1300-1305 | 110 |
| toc | styles/app.css | rule | declarations | `.pkg-chart` | 1315-1321 | 179 |
| toc | styles/docs.css | rule | name | `.docs-toc`, `.docs-toc h2`, `.docs-toc ul`, `.docs-toc a`, `.docs-toc .toc-sub a`, `.docs-toc a:hover`, `.docs-toc a[aria-current="location"]`, `@media (max-width: 1180px) .docs-toc` | 490-535, 590-592 | 954 |
| tokens | styles/tokens.css | rule | declarations | `:root`, `:root[data-theme="dark"]`, `@media (prefers-color-scheme: dark) :root:not([data-theme="light"])` | 9-116, 119-154 | 4136 |
