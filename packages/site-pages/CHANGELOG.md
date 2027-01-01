# @mark1russell7/site-pages

## 0.15.0

### Minor Changes

- 7a8e947: `site-pages check` fails a view that fits only by the width of its fonts, from 2027-01-25. Before that day, it only reports the problem. This changes a default, thus the version is a MINOR. To keep the report after that day, use `--wide-font report` or set the field `sitePages.wideFont` of `package.json` to `"report"`. In `.github/site.json`, the key is `site-check-wide-font`. The new export `WIDE_FONT_FAILS_FROM` gives the day.

## 0.14.7

### Patch Changes

- a5c3b64: `site-pages nav` can read a large site. When the folder of `--out` has more HTML files than `--browser-pages` (default: 100), the crawl reads the HTML of each page that a link reaches. Thus it finds a page with no bar, a link to a missing page and a page too far from home on each page.
  
  The browser opens one page of each kind and a part of the others. A kind with no page in the browser is a no-read, and it fails the crawl. Before, the crawl opened each page in the browser, and a site with 4000 pages did not end in the time of its job. A smaller site has no change. PATCH: a new option, before 1.0.0.
- 8edc201: `pageTags` reads a page one time. It made a lower-case copy of the page, and the optimizing compiler of V8 made that copy again for each tag. A page of 190 kB took 850 ms for each call in place of 1 ms. Also, a letter that is longer in lower case (`İ`) no longer moves the places of the tags after it.

## 0.14.6

### Patch Changes

- c391905: The slow phone pass of `site-pages check` can be a gate, and it can time a moving picture.
  
  - The field `limits` of `sitePages.slowPhone` names a file with budgets and the numbers of earlier runs. The pass then measures two arms of the same build. A time above its limit fails the check, and a run with too much noise cannot decide.
  - The field `frame` gives the time of the main thread for one frame, after a focus and a key press.
  
  With no new field, the pass does not change. PATCH: new optional fields, before 1.0.0.

## 0.14.5

### Patch Changes

- dddab3e: The width probe of a page also reads the boxes that scroll to the side. `widthRules(width, wide)` takes the selectors of the boxes that are wide by design. With this list, `measureWidth` also gives `scrolls`. `scrollProblems` gives one line for each kind of box. A call with no list gives the same measure as before.

## 0.14.4

### Patch Changes

- ca94551: The entry `/react` has `ErrorBoundary`, `memoizePromise` and `memoizePromiseByKey`. The boundary shows a fallback for the part of a page that fails, and it keeps the rest of the page. The other two load a file one time and try again after a rejection. A rejection stays for one second, so React can show the error, and `reset` of the boundary drops it at once. A probe of `site-pages check` has the function `button(within, text)`. It finds a button by its text, and its error names the buttons that the area has.

## 0.14.3

### Patch Changes

- 7ec673a: - `site-pages cue` works after an install from npm. Before this change, the command stopped with `ENOENT`, because it looked for `scroll-cue.css` outside the package. The command finds the file by its name in `exports`.
  - `site-pages --help` also names the commands `nav`, `bar` and `cue`.
  - `template --help` shows the help and exits with 0. The option also shows the help after a command, for example `template package add --help`. Before this change, that command read `--help` as the name of a new package.

## 0.14.2

### Patch Changes

- 2d13d41: `site-pages bar` can put the bar below a header that is fixed to the top of the screen. It writes the bar into the element with the attribute `data-site-bar-place`. On such a page, the skip link comes before the header. A site can also set the background and the line of the bar for each theme, with `--site-bar-bg` and `--site-bar-rule`. `site-pages nav` has a new rule. The site bar must not cover a control of the page. The page must not cover a link of the bar. The rule gives a warning before 2027-01-25 and fails from that day. The click count also clicks the button of a closed popover that has a link or is empty. Thus it finds the links of such a menu. The new parts are optional, thus the version is a PATCH.

## 0.14.1

### Patch Changes

- 5ed5ba9: `site-pages build` writes a reference page when the output folder has `reference.json` of `api-report model`. The page shows each export with its declaration and its doc comment, an index for each entry point and a filter. New exports: `readReference`, `renderReferencePage` and the types of the data.

## 0.14.0

### Minor Changes

- cbd0104: `site-pages check` fails a site from 2027-01-25 when its `404.html` has no `noindex` rule, no title or the title of the home page. Before that day, it only reports the problem. This changes a default, thus the version is a MINOR. The page that `staticSitePlugin` writes by default passes. The field `sitePages.notFound` of package.json keeps the value of the site: `"fail"`, `"report"` or `"off"`.

### Patch Changes

- cbd0104: The new command `site-pages config` reads the site config of a repository (`.github/site.json`), or the inputs of a workflow. It writes the outputs `config` and `source` to the file of `GITHUB_OUTPUT`. A shared action can start it from the bundle, with each dependency in it.
  
  The commands `build`, `bar` and `nav` read their base paths and page paths with the URL path functions of `@mark1russell7/files`. Each path stays the same, with two exceptions. A run of slashes at the end of a path becomes one slash. For `build`, a base that starts with two slashes gets one slash, so a link does not go to a different host.
- cbd0104: The entry `/mdx` has the build tools that the docs sites kept as copies. `mdxPlugins` gives the remark and rehype lists of a page: the frontmatter, the headings as `toc`, the anchors, the diagrams and the code colors. `readContentFiles` reads the content folder, and `contentSearchIndex` makes the search index of it. `codeTokenLines` makes the tokens of Shiki small for the browser. The entry `/vite` has `BROWSER_API`, the address where the server of a browser test starts its search for a port.

## 0.13.2

### Patch Changes

- 39524e6: `site-pages check` has a probe of the word "null" or "undefined" in the visible text of a page. The probe is off until a site asks for it. Set `sitePages.nullText` in `package.json`, or give `--null-text report` or `--null-text fail`. A text in code does not count, and `data-null-ok` accepts an element.

## 0.13.1

### Patch Changes

- c09a2db: The command `site-pages nav` counts the clicks from home at 1280 px and at 360 px, through the links that a reader can open at each width. It reports a page over the limit also when the sitemap does not have it. It reports a site bar that goes past the right edge of the screen. The two new rules give a warning before 2027-01-18, and they fail from that day.
  
  A link to the home URL with no `/` at its end is a link back to home. The rule on repeated links of the bar compares pages, not the texts of the URLs. A link to a part of a different page is not a repeat.
  
  When a menu stayed closed, the crawl does not know the clicks to a page behind it. Its message then says that it has no read of the clicks. A crawl that cannot read the home page stops with an error.
  
  The skip link is the first stop of each page with the site bar. The bar comes after the skip link of the page. A page with no such link gets one from the bar.
  
  The site of an owner is at the root of its host, and the other sites of the owner are folders of that host. The bar shows these sites in a list of their own with the name "Other sites". The command `site-pages nav` does not count them as pages of the site.

## 0.13.0

### Minor Changes

- f9a78ec: The name of each shared button contains the text that the button shows. A person who controls the page by voice can then say that text.
  
  - `setupTheme` gives the theme button the name "Theme: light. Select to change." The name was "Color theme: light. Select to change." The new function `themeButtonName` gives the same name to a button that a site draws itself.
  - The new function `setupSearchButton` adds the shortcut keys to the name of a search button, for example "Search Ctrl K". The search button of Starlight needs it.
  - The React kit has the new component `SearchButton`.
  - From 2027-01-25 (`LABELS_FAILS_FROM`), the site check fails a control whose label leaves out its visible text. Before that day, it only reports the control. A site sets `sitePages.labels` in its `package.json` to choose its mode.

### Patch Changes

- 979c660: The React kit has the full frame of a docs site, and the site check has three new cases. PATCH: each export, option and field is new, and the package is before 1.0.0.
  
  - New parts: `SiteShell`, `SiteHead`, `SiteFooter`, `DocsPage`, `CardGrid`, `Card`, `CodeBlock`, `ScrollTable` and `MarkdownTable`.
  - New stylesheets: `tokens.css` has one set of colors with a light and a dark value, and one type scale. `base.css` has the styles of the elements and of the text. The two are in cascade layers, so each rule of a site wins.
  - The parts of the kit show a focus ring, and their targets are 44 px on a touch screen. A callout has a light tint of its kind.
  - `demo.css` and `bench-chart.css` read the `--color-*` tokens when a site has none of their own names. So a demo and a chart have the colors of the page.
  - The site check has a contrast probe: `--contrast` or `sitePages.contrast`. It also has a probe for one bar on each page: `--one-bar` or `sitePages.oneBar`. Both only report by default. The summary names each page with a text that has no contrast reading.
  - The site check also measures each page at 390 px. A page that is too wide there gives a warning. From 2027-01-25, it fails.

## 0.12.1

### Patch Changes

- 9d031df: The offline worker makes no cache again after a page removed its caches. The worker answers an open page until the page closes, also after the page removed the registration. A request of that page made an empty cache with the old name, and the cache stayed on the device.

## 0.12.0

### Minor Changes

- 3b2e240: This release has breaking changes for the code that builds a `SiteConfig`. The site config has the new key `site-check-main`: `fail`, `report` or `off`. It tells the shared Pages check what a view with no `main` element, or with an empty one, does. The change is MINOR, because the type `SiteConfig` gets a member. Before, only the field `sitePages.mainText` of `package.json` set it, and such a field changes the npm release of a repository with one package.

### Patch Changes

- 3b2e240: The new subpath `/page-probes` has four probes for the tests of the pages of an app. The first one measures the width of a page on a phone. The second one finds the words null and undefined. The third one reads the graph of the modules. The last one finds an error text with no error view.

## 0.11.2

### Patch Changes

- c528052: The function `escapeHtml` is a re-export of `escapeAttribute` of `@mark1russell7/text`, with no copy of its code. The script `check/main.ts` starts the bundle of the bin, so it still starts with no install, and it has the check `--no-script` too.

## 0.11.1

### Patch Changes

- 968901f: - The freshness gate can check a change against its base. The new option `--base <folder>` of `site-pages freshness` and the new function `checkAgainstBase` compare the two sides. A fault fails the change only when the change causes it, and a fault that the base has too is a warning. With no base, the gate keeps all the rules.
  - The site bar holds the controls of a site. An element with the attribute `data-site-bar-tools` moves into the bar at the build.
  
  PATCH: new optional features, before 1.0.0.

## 0.11.0

### Minor Changes

- 2da8ef6: The command `site-pages check` reads the HTML that the server sent for each page, before a script changes it. It finds a page with no `h1` or with less than 200 characters of text. A search robot, a link preview and a reader app often start no script, and they read only that text. The check reports such a page before 2027-01-15, and it fails the first view of the page from that day. This is a MINOR because the default starts to fail a site.
  
  - The field `sitePages.noScript` or the option `--no-script` gives the mode: `fail`, `report` or `off`.
  - The option `--no-script-chars` changes the floor of 200 characters.
  - New exports: `noScriptText`, `noScriptProblems`, `NO_SCRIPT_MIN_CHARS` and `NO_SCRIPT_FAILS_FROM`.
  - `hasIconLink` no longer counts a link in a comment, a script or a template, because the browser does not read it. It reads a ">" in a quoted value as a part of the value.

### Patch Changes

- 2da8ef6: The Vite plugin `siteShell` adds the `sha256` hash of its theme script to the CSP `meta` of each built page that has one. Before, a page with a policy of hashes only refused the theme script, so it needed `'unsafe-inline'`.
- 2da8ef6: A new check of `site-pages check` or `site-pages nav` can have a day `failsFrom`. Before that day, its problems are warnings with their day, and the command passes. A test holds the rule that each new check has a day. No check of today has a day, so the results of today do not change.

## 0.10.1

### Patch Changes

- c1e330a: A measure of `kpi.json` can give the reason that it has no target, in the new field `noTarget`. The Status page shows the reason. With `requireTargets: true` in the input of `siteKpi`, a measure with no target and no reason stops the build.
- c1e330a: The command `site-pages check` finds a page that shows no `main` element, or a `main` element with no text. By default, it only reports the page. The field `sitePages.mainText` or the option `--main-text fail` makes it fail the check. The mode `off` skips the probe.
- c1e330a: The new entry `./bench-chart` draws a paired bench. `benchChartHtml` gives the HTML of a `paired-chart/1` document of `@mark1russell7/rigor-bench`: the interval of each case, the zone of `same`, the A/A pair and the verdict. Its style is in `./bench-chart.css`.
- c1e330a: The option `paths` of `githubReleaseLag` takes globs. An entry can be a file, a folder or a glob, for example `packages/*/src` or `!packages/*/src/**/*.test.ts`, with the syntax of `matchesGlob` of `@mark1russell7/files/glob`. So a repository can count only the files that npm ships, from the field `files` of each package. An entry with no glob character reads as before.
- c1e330a: New entry `@mark1russell7/site-pages/served-data` for a site that serves files of a data branch. `overlayFolder` puts a file of the branch on the committed file only when its record is later. `readServedSet` reads each served file through the reader of the page, so the build fails before the page gets a file that it cannot read. `servedSetTelemetry` writes the result as log records and a metric.
- c1e330a: The site check stops its browser at each end of its process: an uncaught error, `process.exit`, `SIGINT`, `SIGTERM` and `SIGHUP`. A browser that refuses `SIGTERM` for 5 seconds gets `SIGKILL`. Before, such a browser stayed after the check and kept its memory.

## 0.10.0

### Minor Changes

- c6ecd3b: The offline worker tells the page when it removes the offline copy. It does not remove the copy at the first final status of the home page. The worker posts a record for each removal (`forget` and `retire`) and for each kept copy (`hold`) to the open pages. The register script sends it as the event `site-offline-forget` and sets the new state `gone`. `watchOfflineForget` and `offlineForgetTelemetry` of the `chrome` entry read the record and write a log record and the counter `site.offline.removals`. A short 404 of the home page, for example during a deploy, only notes its time. The next final status of the home page, after `forgetGraceMs`, removes the copy. The default `FORGET_GRACE_MS` is 10 minutes. Give `forgetGraceMs: 0` to `siteOffline` or `serviceWorkerSource` for the old behavior.
- c6ecd3b: The probe of `site-pages check` has trusted pointer input: `mouse.move`, `mouse.down`, `mouse.up`, `mouse.click` and `touchscreen.tap`. The browser gets the events as the mouse or the finger of a person. Thus a click moves the focus, and a press on an element that another element covers fails. The page also has the focus emulation, so a bug of the focus fails the check.
- c6ecd3b: The page of an unknown path and the pages of folders, for a site of static routes.
  
  - `staticSite` writes `404.html` with its own title and `noindex`. Before, the file was a copy of `index.html`, so a search engine could index each wrong address as the home page. The option `notFoundTitle` sets the title. This changes a default, thus the version is a MINOR.
  - The option `redirects` of `staticSite` writes a redirect page for each folder with no page. Thus `/docs/guide/` opens the first page of the folder. `folderRedirects` and `redirectHtml` give the same as plain functions.
  - `site-pages check` reads `404.html`. It reports a file with no `noindex` and a file with the title of the home page. The field `sitePages.notFound` or the option `--not-found` makes the report a failure (`fail`) or stops it (`off`).

### Patch Changes

- c6ecd3b: The commands `site-pages cue` and `site-pages bar` read the CSP `meta` of a page. They add the `sha256` hash of each inline style and script that they write to its policy. Before, a page with a policy of hashes only refused the scroll cue and the site bar, so the site check failed.
- c6ecd3b: The response explorer compares the levels of one categorical dimension in one chart, for example the strategies of a benchmark. The control "Compare" and the field `series` of the state choose the dimension.
  
  - Each level has a line with its band, its own color, its own dash and its own form of the measured points. The legend names them.
  - The cursor reads all the series at one place, and the table of numbers puts the rows of one place together.
  - New exports: `seriesChoices`, `setSeries`, `MAX_SERIES` and the types `SeriesPanel` and `PanelSeries`. A view has a panel of the kind `series` only when the state has the field `series`.
- c6ecd3b: The freshness gate can hold a slow run in flight past the age limit of its page, while the jobs of the run end. The new field `hold` of a stamp gives the end, the stall hours and the reason. The hold ends at most 24 hours past the limit. It ends at once when the run fails, or when the gate cannot read the run. New exports: `FlightHold`, `MAX_HOLD_HOURS`, `MAX_STALL_HOURS`, `githubRunProgress` and `runProgressOf`.
- c6ecd3b: The command `site-pages check` finds each control whose label leaves out its visible text, by the rule `label-content-name-mismatch` of axe-core 4.14. By default, it only reports them. The field `sitePages.labels` or the option `--labels fail` makes them fail the check. The field `sitePages.labelsAccept` gives the accepted controls, each with a selector and a reason.
- c6ecd3b: The entry `/react` has `mountApp()`: the change from the prerendered HTML of a page to the live app, with no flash. The app renders into a hidden element, and that element shows when the page is ready. The page keeps its scroll position and its focus. New exports: `mountApp`, `routePathOf`, `whenReady`, `getHandoffState`, `subscribeHandoff`, `findCounterpart`, `HANDOFF_ID_PREFIX` and `HANDOFF_MEASURE`.
- c6ecd3b: The new entry `/probe` has the types of the helpers that the site check gives to a probe. The helpers are `check`, `wait`, `until`, `$`, `$$`, `type` and `click`. A TypeScript probe takes them with one line, `declare const { check, until }: ProbeHelpers;`, and keeps no copy of the types.
- c6ecd3b: The new rule `replace-function` finds a `replace` or `replaceAll` whose second argument is a data value. A data value with `$&` or `$'` puts a part of the input in the output. Give a function in its place: `text.replace(mark, () => value)`. The breaks are warnings until 2027-01-12. The build steps of `site-pages` give functions too, so a data stamp or a repository name with a `$` stays as it is. `maskText` reads a template in a template correctly, and its new option `expressions` keeps the code in each `${}`.
- c6ecd3b: One look for the shared parts of a site. The colors of `shell.css` are the colors of the releases page, the status page and `react.css`. Before, the home page had a warm background and the pages next to it had a cool one.
  
  - `shell.css`: the links have the color `--link`, the theme button has a look, and a paragraph has at most `--measure`. A wide code block scrolls in its box. These rules use `:where()`, so each rule of a site wins.
  - `demo.css`: the demo has the background of a surface, and its title is one step below the titles of the page. The cards go side by side where they fit. A chosen button keeps its width, so the buttons after it do not move.
  - The releases page: the timeline of a phone shows the days that fit. Before, it showed no day when no label was as narrow as its band.
  - The status page: the columns of all the groups are on the same lines.
  - On a touch screen, each control has a height of 44 px, and an input has 16 px text, so the browser does not zoom in.
  
  PATCH: new tokens and rules before 1.0.0, and no change of a class name or of an export.
- c6ecd3b: The text probe of `site-pages check` finds a third fault: a placeholder that is wider than its field. The visitor then sees only the start of the hint. The field `placeholder` of `TextLayout` gives each one with the two widths. The mode is `sitePages.textLayout`, as for the other two faults, and the default only reports. A field with `text-overflow: ellipsis` or `data-overflow-ok` does not count.
- c6ecd3b: The browser launch of the check takes its wait from one setting, `SITE_CHECK_LAUNCH_MS` (30 seconds by default). A start with no DevTools port tries one more time with a new profile folder, and a second start with no port still fails. The error of a launch has the last lines that the browser wrote.
- c6ecd3b: The site config has two new keys: `artifacts` and `artifacts-path`. With them, the build of the site gets the artifacts of earlier jobs of the same run. The type `SiteConfigKeySpec` has the new optional field `fileOnly`.
- c6ecd3b: The shared actions of a Pages build start one bundle of the bin `site-pages`, with each npm package in it. Before, they started the source with no install, so the source of the bin had no npm import. The counts and the lists of the Releases page and the Status page come from `@mark1russell7/text`. A count of 1,000 or more has the digit groups of English.
- c6ecd3b: The new entry `@mark1russell7/site-pages/mdx` has the build tools of the MDX pages of a docs site. It has the `?frontmatter` modules, the wrapper of the MDX compiler, the export of the table of contents, the Mermaid fences and the search index. The entry has no dependency on Vite, MDX or unified: the site gives its own compiler. The package has the new dependency `yaml`.
- c6ecd3b: The React kit: `TableOfContents` takes a `form`. The form `column` is a column at each width, and the form `box` is a box with two columns of links. The default `auto` keeps the look of before. The kit also exports `fallbackTitle`, the title of a page with no title, for a build that reads the content files with no registry.
- c6ecd3b: `site-pages check` can measure the first page on a slow phone. It gives the first paint, the time from a press on a link to the next page, and the performance marks of the page. Set `sitePages.slowPhone` in `package.json`, or give `--slow-phone <rounds>`. The times do not fail the check. The level is PATCH: before 1.0.0, a new option that is off by default raises PATCH.

## 0.9.9

### Patch Changes

- c3395d2: The release train: the ranges of @mark1russell7/text change to a version outside the old range.

## 0.9.8

### Patch Changes

- 76c092a: The release train: the ranges of @mark1russell7/text change to a version outside the old range.
- a1e9f7b: `site-pages check` finds two faults that the width of a page does not show. They are a text that starts past the left edge of the screen, and two texts that overlap. By default it only reports them. The log, `summary.md` and the field `textLayout` of a view give them. Set `sitePages.textLayout` to `"fail"`, or give `--text-layout fail`, to fail the view. `data-overlap-ok` marks a box whose text is meant to overlap. The root of the package exports the page expression `TEXT_LAYOUT` and `textLayoutProblems` for other screenshot gates.

## 0.9.7

### Patch Changes

- d070156: The offline worker removes the kept copy of a page that the site refuses (401, 403), as for a page that is gone (404, 410). Before, a slow network or no network gave the old copy again. When the status comes after `pageWaitMs`, the worker opens the page again in its window, so the window shows the answer of the site. When the home page is refused, the worker removes its caches and its registration. `GONE_STATUSES` is deprecated: use `FINAL_STATUSES`.

## 0.9.6

### Patch Changes

- 97be972: The release train: the ranges of @mark1russell7/text change to a version outside the old range.

## 0.9.5

### Patch Changes

- c59d065: The offline worker gives the answer of the site for a page that is gone (404, 410) or refused (401, 403), not the kept copy. It removes the copy of a gone page, and it removes its caches and its registration when the home page is gone. The new `retireWorkerSource` gives a worker that a host serves at the address of the worker script of a site that is gone.

## 0.9.4

### Patch Changes

- ae9e61a: The release train: the ranges of @mark1russell7/text change to a version outside the old range.

## 0.9.3

### Patch Changes

- 0ed9a3e: The release train: the ranges of @mark1russell7/text, @mark1russell7/files change to a version outside the old range.

## 0.9.2

### Patch Changes

- 9c06010: The site check counts the words, controls, links and label words of the first screen of each page. The first screen is the view at the top, before a scroll. The field `sitePages.screenBudget` of package.json and the option `--screen-budget` give a budget for each page. A count over its limit fails the check. With `exact`, a count under its limit also fails, so the budget goes down with each gain. In `checkSite`, the option `screenBudgets` gives the budgets. The field `screen` of a view gives its counts, and the field `screens` of the result gives the result of each budget.

## 0.9.1

### Patch Changes

- 1eabce6: `site-pages check` writes its report when a page answers after the time limit. The wait for an event of the page had no handler while its command ran, so a late answer ended the check with no report. The late page gets the problem `no Page.loadEventFired after <ms> ms`, and the check goes on.
- 03d1937: The URL path helpers of the site URL functions, the entry `./offline` and the entry `./react` come from `@mark1russell7/files/url-path`. The class-name join of `./react` comes from `@mark1russell7/text/class-names`. A base with a run of slashes at an end, for example `//repo//`, gives `/repo/`. Before, it gave `//repo/`, which a browser reads as a different host. `pageSlug` takes linear time for a page with many slashes.

## 0.9.0

### Minor Changes

- 070deb0: The React kit of the entry `./react` gets four fixes for a docs site:
  
  - `SectionSidebar` marks the page of the path also when the path has a `/` at the end, for example `/docs/start/`.
  - Each optional property of a part and of a provider also takes `undefined`. Thus a class of a CSS module fits with `exactOptionalPropertyTypes`.
  - The stylesheet `react.css` has no cascade layer. In the layer `site-pages`, each element rule of a site won, for example `a { color: inherit }`.
  - A callout and a tab panel keep the margins of their content under a content rule of a site, for example `.prose p { margin: 2rem 0 }`. A tab panel also removes the top margin of its first child.
  
  This change breaks the CSS of a site that changes the kit. Before, each rule of the site won over the kit. After this change, each selector of the kit starts with the class of its part, and an element in a part has two classes. A rule of the site wins when it has the same or a higher specificity and comes after `react.css`. To keep the kit in a cascade layer, import it with `@import "@mark1russell7/site-pages/react.css" layer(kit);`.

## 0.8.19

### Patch Changes

- 216b810: The root entry has the build tools of a docs site. They make the static routes, the prerender in a browser, the head tags and the Open Graph images. They also make the sitemap, `robots.txt` and the font preload. `siteBase` adds a slash at the start of the base.

## 0.8.18

### Patch Changes

- 22b426e: The entry `/chrome` gets `followHash` and `hashText`. `followHash` gives the hash of the address to a listener at the load and at each change of the hash. A second link to the same page in the same tab changes only the hash. A page that reads the hash only at its load thus keeps the old view. The releases page follows each change of the hash.

## 0.8.17

### Patch Changes

- 72517f5: The command `site-pages check` finds a page that fits a phone only by the width of its fonts. After the measure of a view, it gives the text a wide font (Verdana, else DejaVu Sans) and measures the view again. The mode `report`, the default, gives the problems in the field `wideFont` of the view. The field `sitePages.wideFont` of package.json, the option `--wide-font` and the key `site-check-wide-font` set the mode to `fail`, `report` or `off`.

## 0.8.16

### Patch Changes

- 2d274af: `copyText` keeps the first label of a button. Before, a second press during the result read the result text as the label, so the button kept the result text. After this change, a second press copies again and starts the time again, and the button shows its first label after the time.

## 0.8.15

### Patch Changes

- 06a1dbe: The new entry `./react` is the React kit of a docs site. It has the theme, the store of the preferences, the content registry and the links. It also has the parts of a page: a callout, tabs, the theme button, the sidebar, the table of contents and the footer. The new stylesheet `./react.css` gives their styles in the cascade layer `site-pages`. React is an optional peer dependency, and only the entry `./react` imports it. The entry `./chrome` also exports `parseTheme`, `followingTheme` and `setThemeAttribute`, which the React theme uses.

## 0.8.14

### Patch Changes

- 253bd32: The command `site-pages check` has the new option `--header <name: value>`. The server of `--out` adds each header to each file that it sends. Give the content security policy of the live host, so that the check finds a page that the policy breaks. The option needs `--out`. The field `sitePages.headers` of `package.json` gives headers too, so the build config of a site and its check can read one policy. `--header` replaces a header of the same name. `CheckOptions` has the field `headers`.
  
  The check also reports each security error of the browser log as a problem of the view, from the page and from each of its workers. A refusal of a content security policy is such an error. A page that catches a refused request shows no exception, so this entry is the only sign of the fault. The check attaches to each worker of the page, and an exception or a console error in a worker is a problem of the view too.
- 6c5ba19: The service worker of `siteOffline` does not download the unchanged files of a new build again. The plugin gives the worker the content hash of each kept file. At the install, the worker copies a file from the old cache of its base when the old copy has the same hash, and downloads only the other files. The new function `contentHashes` gives these hashes, and the header `CONTENT_HASH_HEADER` holds the hash of each copy that the install keeps. A copy that a navigation puts in the cache has no hash, so a later install does not copy it.

## 0.8.13

### Patch Changes

- 6265de9: The service worker of `/offline` sends a request of a kept page with the cache mode `no-store`, `reload` or `no-cache` to the network first. Before, only a navigation went to the network first. Thus a page that reads its own HTML again, for example for a new token, gets the new copy and does not need a reload.

## 0.8.12

### Patch Changes

- 3576813: The offline worker sends a navigation to a kept page to the network first. Thus a page with data from the build does not go old. A good answer replaces the kept copy. The worker gives the kept copy when the network fails, gives an error status, or is slower than the new option `pageWaitMs`. Its default `PAGE_WAIT_MS` is 3 seconds.

## 0.8.11

### Patch Changes

- d16f717: The build of tsdown uses rolldown 1.3.4 from the lock file update. The shipped files of the build change, with no change of behavior.
