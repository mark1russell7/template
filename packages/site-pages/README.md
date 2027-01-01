# @mark1russell7/site-pages

This package makes two pages for the site of a GitHub repository: a release timeline and a live status page. A command at deploy time reads the sources. It writes the data as JSON, and it writes two standalone HTML pages into the built site.

- **Releases.** A timeline of the versions, with the changes, the commits and the packages of each version.
- **Status.** The open work of the roadmap file, the open pull requests with the state of their checks, and the open issues.

The pages need no framework, no font and no script from another server. A site can also show the JSON with its own components.

```sh
pnpm add -D @mark1russell7/site-pages
```

## The command

Start the command in the root of the repository, after the build of the site:

```sh
site-pages build --out dist --roadmap docs/ROADMAP.md
```

The command writes these files into the output folder:

| File | Content |
| --- | --- |
| `data/releases.json` | The versions, the newest first |
| `data/status.json` | The roadmap items, the open pull requests and the open issues |
| `releases/index.html` | The releases page |
| `status/index.html` | The status page |
| `data/reference.json`, `reference/index.html` | The reference page and its data, when the output folder has `reference.json` |

The options:

| Option | Default | Function |
| --- | --- | --- |
| `--out <dir>` | (necessary) | The built output folder of the site |
| `--repo <owner/name>` | `$GITHUB_REPOSITORY`, else the remote `origin` | The repository on GitHub |
| `--base </name/>` | `/<name>/`, or `/` for `<owner>.github.io` | The path of the site home, for the links of the pages |
| `--roadmap <file>` | none | The roadmap file. Without it, the status page has only the GitHub part. |
| `--packages <names>` | none | npm names or a scope (`@procedures`), separated by commas, for the npm dates |
| `--changesets <glob>` | `packages/*/CHANGELOG.md`, else `CHANGELOG.md` | The changelog files |
| `--group <name>` | none | The npm name of the package whose changelog gives the versions |
| `--token <token>` | `$GITHUB_TOKEN` | A GitHub token with read access |
| `--css <file>` | none | More CSS for the pages, after the default CSS |
| `--site-name <name>` | the name of the repository | The name of the site in the header of the pages |
| `--data-only` | off | Write only the JSON files, not the pages |

The exit code is 0 after a build. It is 1 when a changelog or the roadmap is not correct, and 2 for an incorrect command line.

A failure of GitHub or npm does not stop the build. Without a token, or when GitHub does not answer, the command writes a warning. Then the data has no GitHub part, and the status page tells why.

Give the token in the environment variable `GITHUB_TOKEN`, not with `--token`. Other processes can see a command line.

## The check of a site

The command `site-pages check` opens the pages of a site in a headless Chromium. It examines each page at phone and desktop widths, in the light and the dark scheme.

```sh
site-pages check --out dist --repo owner/name --pages /,/releases/ --probe site-probe.js --shots shots
site-pages check --url https://owner.github.io/name/
```

Before the measure, the check scrolls each view to its end, one screen at a time, and back to the top. Thus a part that starts when it comes into view starts first. An example is an Astro island with `client:visible` below the first screen. Then the check waits until no Astro island has the attribute `ssr`, for at most 10 seconds.

A view fails for each of these problems:

- The page is wider than the screen, or an element goes past the right edge. An element in a box that scrolls or clips does not count here.
- A box with `overflow-x: hidden` or `clip` cuts text at its right edge, at any width. A visitor cannot reach that text.
- A table goes out of view at a phone width. The table is in a box that scrolls, and a text of the table ends past the edge of the box.
- A text area hides a part of its text.
- The page shows no text.
- The page writes a console error, or a script throws an exception.
- A request to the site fails, or gets a status of 400 or more.
- A script or a style sheet does not load, from any origin. An example is a module script that imports `node:perf_hooks`.
- A check of the probe fails, or the probe makes no check.
- With `sitePages.textLayout` set to `"fail"`, a text starts past the left edge of the screen, two texts overlap, or a field cuts its placeholder.
- With `sitePages.mainText` set to `"fail"`, the page shows no `main` element, or that element shows no text. The option `--main-text` and the key `site-check-main` of `.github/site.json` override the field.
- The label of a control leaves out its visible text. Before 2027-01-25, only a site with `sitePages.labels` set to `"fail"` fails.
- With `sitePages.contrast` set to `"fail"`, a text has a contrast below 4.5 to 1 to its background, or a large text below 3 to 1.
- With `sitePages.oneBar` set to `"fail"`, the page has no bar at its top, or more than one.
- With `sitePages.nullText` set to `"fail"`, the page shows the word "null" or "undefined".
- The page does not fit at 390 px, the width of a common phone. From 2027-01-25 this problem fails the view. Before that day, it is a warning.
- An Astro island does not start in the time limit. A hidden island and an island of a media query that does not match do not count.

The first view of each page also reads the HTML that the server sent, before any script started. The check reports an HTML with no `h1`. It also reports an HTML with less than 200 characters of text (`NO_SCRIPT_MIN_CHARS`). The text in `head`, `script`, `style`, `template` and `noscript` does not count.

A search robot, a link preview and a reader app often start no script. An app that writes all its text with a script gives them an empty page. To correct it, put the title in an `h1` and a short text in the HTML of the page. The app can replace them when it starts. `noScriptText` and `noScriptProblems` give the same measure with no browser.

The option `--no-script-chars <n|off>` changes the floor. With `0`, only the rule of the `h1` stays. With `off`, the check does not read the HTML.

From 2027-01-15, the first view of such a page fails. To choose the mode, set `sitePages.noScript` in `package.json` to `"fail"`, `"report"` or `"off"`, or give `--no-script <mode>`.

The text of the problem has the element, the box, the two widths, the width of the view and the start of the text. For example:

```text
a table goes out of view at 360 px: table.api-table in div.table-scroll: content of 736 px in a box of 344 px, "Note". Make the table fit, give the box the class scroll-cue, or add data-overflow-ok to the box.
```

A code block gets the same problem, with the words "a code block" and "Make the lines fit".

The rule for a box that scrolls examines only tables and code blocks (`pre`), for these reasons:

- A table or a code block in a box that scrolls looks complete on a phone, with no scroll bar. The visitor does not see the end of the lines.
- A hex view, a row of tabs and a carousel are meant to scroll, and a visitor sees that they scroll.
- The class `scroll-cue` shows a fade at the edge of the box. So a table or a code block in such a box does not count. The check reads the computed style of the box. A box with the class, with no animation and no background image, counts.
- A false alarm costs more than a miss, because each false alarm needs an exception in the site.

A table is `table`, `role="table"` or `role="grid"`. A desktop view has a scroll bar, so a table in a box that scrolls is not a problem there. `report.json` still shows the table in `measure.cut`.

These items do not count as cut text:

- Text in a box with `text-overflow: ellipsis`.
- Text for a screen reader: `.sr`, `.sr-only`, `.visually-hidden`, `.skip`, or an element of 1 px or less, with or without a clip.
- Hidden text: `display: none`, `visibility: hidden`, `opacity: 0` or `aria-hidden="true"`.
- A decorative element with no text, and text in an `svg`.
- An overflow of 1 px or less. This tolerance is for rounding.

Vertical overflow does not count, because an accordion and a list with a line clamp use it on purpose.

The attribute `data-overflow-ok` marks a box that is meant to scroll or to clip. Put it on the box or on an element around the box:

```html
<div class="result-scroll" data-overflow-ok><table>...</table></div>
```

Use the attribute for a data table with many columns, a marquee or a slider. For an API table, the better fix is a layout that fits the phone.

The check serves one site, so a request to another site of the same origin gets a 404. A page that links to other sites names their paths in a meta tag. The content is a regular expression for the full path:

```html
<meta name="site-check-other-paths" content="^/[^/]+/$">
```

A status of 400 or more on a path that matches is not a problem. Other faults on that path still count: a failed request, a console error and an exception.

A passing check proves what it asserts, not the page. Read the screenshots at full size before a merge. When a read finds a fault that a script can find, add it to this check.

The probe is a JavaScript file or a TypeScript file (`.ts`, `.mts` or `.cts`). Its code is the body of an async function. These functions are available:

| Function | Operation |
| --- | --- |
| `check(name, ok, detail)` | Records a check. A false `ok` fails it, and `detail` tells why. |
| `$(selector)`, `$$(selector)` | Find one element, or all of them |
| `click(element)`, `type(element, text)` | Click an element, or write text into a field with an `input` event. The events are of the script: they do not move the focus |
| `button(within, text)` | Find the button with a text in an area. The area is a selector or an element. The probe stops when the area has no such button |
| `mouse.move(target)`, `mouse.down(target)`, `mouse.up(target)`, `mouse.click(target)` | Trusted mouse input, as the mouse of a person gives it |
| `touchscreen.tap(target)` | A trusted tap of one finger |
| `wait(ms)`, `until(fn, ms)` | Wait, or wait until `fn` gives a true value |

```js
type("#editor", "Utilize the cache.");
check("the linter finds a word", await until(() => $$(".finding").length === 1), $$(".finding").length);
```

A row of buttons often has no ids. Find such a button by its text:

```js
click(button("#presets", "A quote"));
```

A run of spaces in a text counts as one space. The error of a missing button names the buttons that the area has. A function of your probe with the same name replaces the helper.

For a TypeScript probe, the check removes the types and the line `export {};` before it runs the probe. Thus the typecheck of the site examines the probe, and the site needs no build step for it. Each line stays at its position, so the line of an error is the line of the source. `probeScript` does the same operation for a script of your own.

The entry `/probe` has the types of the functions of the table. The check removes these two lines with the types, and the import makes the file a module:

```ts
import type { ProbeHelpers } from "@mark1russell7/site-pages/probe";
declare const { check, until, $ }: ProbeHelpers;
```

`$` and `$$` give HTML elements. For a different kind, name its type, for example `$<HTMLInputElement>("#name")` or `$<SVGElement>("svg")`.

The probe runs in one call of the browser. Each call has a time limit of 60 s (`CALL_LIMIT_MS`). A probe that waits for a long job of the page needs a larger limit: give `--call-limit <ms>`, or the option `callMs`.

The check runs the probe on the first page, in the first scheme, at each width.

To probe other pages, give `--page-probe <page>=<file>` one time for each page, for example `--page-probe /structures/=structures-probe.ts`. A page with no probe has none. The first page takes `--probe` or `--page-probe`, not both. In `checkSite`, the option `probes` is the same map, from a page to the code of its probe.

To hold the size of the built files, give `--budget <glob>=<size>` one time for each budget, for example `--budget assets/index-*.js=280kB`. The glob starts at the folder of `--out`. Each file of the glob fails the check when its gzip size is larger than the size. A glob with no file also fails, so a new file name does not escape its budget.

The unit of a size is `B`, `kB` or `MB`, and a number with no unit is in kB. The option needs `--out`. The log, `report.json` and `summary.md` give the size of each budget.

### Trusted pointer input

An event that a script makes is not trusted (`event.isTrusted` is false). A click of a script does not move the focus, and it does not find an element that another element covers. A bug of the focus then passes the check, and it fails for a person. The functions `mouse` and `touchscreen` send the input to the browser, so the page sees the events of a person:

- A target is a selector, an element or a point `{ x, y }` in CSS pixels. The call scrolls an element to the middle of the screen. It then presses the middle of the element.
- The call fails when another element covers the middle of the element. A person cannot press such an element.
- Each call waits until the browser has handled the input, so the next line of the probe sees the result.
- The page acts as the page of a window that has the focus (the focus emulation of the browser). Thus `document.hasFocus()` is true, and a click moves the focus.
- The first tap turns on the touch emulation of the browser. The check turns it off at the end of the probe, so the next view starts with a mouse.

```js
await mouse.click("#menu");
check("a click moves the focus to the button", document.activeElement === $("#menu"), document.activeElement?.tagName);
await touchscreen.tap("#menu");
```

### Error texts with no error view

A page that shows `TypeError: Failed to fetch` gives the user no context, no retry and nothing to copy or report. The check finds each such text that a page shows outside an error view:

- The text has the shape of a thrown value (`Error: x`, `TypeError: x`, `DOMException: x`), or a message of the browser (`Failed to fetch`, `Cannot read properties of undefined`, `is not a function`, `[object Object]`).
- A script starts in each page before its own scripts and watches each text that the page adds or changes. Thus a text that shows for a short time also counts, and so does a text that an action of the probe shows.
- A text in an error view does not count: `<otel-error>` of `@mark1russell7/otel-ts/error-view`, or an element with `data-error-view`. A text in `pre`, `code`, `kbd`, `samp`, `textarea` or a hidden element does not count either.

By default, the check only reports each text, and the view does not fail. The log, `summary.md` and `report.json` (the field `bareErrors` of a view) give the texts. To make each text fail its view, set the field `sitePages.bareErrors` to `"fail"` in the `package.json` of the working folder:

```json
{ "sitePages": { "bareErrors": "fail" } }
```

The option `--bare-errors fail` or `--bare-errors report` overrides the field. In `reusable-pages.yml`, the key `site-check-bare-errors` of `.github/site.json` gives the option. A repository with one package uses the key: the field changes the `package.json` of its npm release. Turn the failure on when the report of the site gives no text.

### The word null on a page

A write of a null value into a page shows the word "null". The page opens and logs no error, so the other checks pass. The null probe finds "null" and "undefined" in the text that a person reads:

- The probe reads the text of each visible element, also in each open shadow root. It also reads the value and the placeholder of each text field.
- The probe is in the first scheme only, and not in an offline view. It runs after the probe of the site, so a text that an action shows also counts.
- A text in `pre`, `code`, `kbd` or `samp` does not count. A longer word, for example `nullable`, does not count.
- The word is correct in some texts, for example "the null hypothesis". Add `data-null-ok` to the element of such a text.

By default, the probe is off. To start it, set the field `sitePages.nullText` to `"report"` or `"fail"`:

```json
{ "sitePages": { "nullText": "fail" } }
```

With `"report"`, the log, `summary.md` and `report.json` (the field `nullText` of a view) give the texts, and the view does not fail. The option `--null-text fail`, `--null-text report` or `--null-text off` overrides the field. A browser test of an app uses the same rule of the word: `nullTexts` of [the page probes](#the-probes-of-the-pages-of-an-app).

### Pages that fit only by the width of their fonts

A page can fit a phone in the fonts of one computer and not in the fonts of another. A long word in a card fits 360 px in Arial, and the wider DejaVu Sans of a Linux computer pushes the page past the edge. The check finds this class of page on each computer:

- After the measure of a view, the check gives each element of text a wide font: Verdana, else DejaVu Sans. Both are approximately 10 % wider than Arial.
- Monospace fonts and icon fonts keep their own font. A code block keeps its columns, and an icon keeps its ligature.
- The check measures the view again. A width problem that shows only in the wide font is a page that fits by the width of its font, not by its layout.
- The pass is in the first scheme only, not in an offline view, and only when the view fits in its own fonts. The screenshot shows the page in its own fonts.

Before 2027-01-25 (`WIDE_FONT_FAILS_FROM`), the check only reports each problem. From that day, each problem fails its view. The log, `summary.md` and `report.json` (the field `wideFont` of a view) give the problems. To start before that day, set the field `sitePages.wideFont` to `"fail"`:

```json
{ "sitePages": { "wideFont": "fail" } }
```

The value `"report"` keeps the report after that day, and the value `"off"` skips the pass. The option `--wide-font fail`, `--wide-font report` or `--wide-font off` overrides the field. In `reusable-pages.yml`, the key `site-check-wide-font` of `.github/site.json` gives the option. The usual fix is a place to break the word: `overflow-wrap: anywhere` on the text, or `min-width: 0` on a grid or flex item.

### Text past the left edge, text on text, and cut placeholders

A page does not scroll to the left, so the width of a page does not show a text that starts past the left edge. It also does not show a badge that goes out of its column onto the next text, or a placeholder that its field cuts. The check finds the three faults:

- A line of a text starts more than 1 px left of the screen.
- The boxes of two texts share more than 2 px on each axis.
- The placeholder of an `input` is more than 1 px wider than the field without its padding.
- The probe reads the lines of each text node, also in each open shadow root. It cuts each box to the clips of its ancestors, so the hidden part of a text does not count.
- The probe is in the first scheme only, and not in an offline view.

These texts do not count:

- A hidden text, and a text for a screen reader: `.sr`, `.sr-only`, `.visually-hidden` or `.skip`.
- Past the left edge: a text fully left of the screen in an absolute, fixed or moved box, for example a closed drawer.
- Past the left edge: a text in an element with `data-overflow-ok`, or in a box that the visitor scrolled.
- Overlap: two texts of one element, or of an element and an element in it.
- Overlap: two texts of different layers. A fixed or sticky box, a dialog and a popover cover the page on purpose.
- Overlap: a text in an element with `data-overlap-ok`.
- Placeholder: a field with `text-overflow: ellipsis`, or a field in an element with `data-overflow-ok`.

By default, the check only reports each problem, and the view does not fail. The log, `summary.md` and `report.json` (the field `textLayout` of a view) give the problems. To make each problem fail its view, set the field `sitePages.textLayout` to `"fail"`:

```json
{ "sitePages": { "textLayout": "fail" } }
```

The value `"off"` skips the probe. The option `--text-layout fail`, `--text-layout report` or `--text-layout off` overrides the field.

### The page of an unknown path

GitHub Pages serves `404.html` for each unknown path. With `--out`, the check reads this file and reports two problems:

- The page has no `robots` rule with `noindex`, so a search engine can keep a wrong address.
- The page has no title, or it has the title of the home page.

The page that `staticSitePlugin` writes by default has its own title and a `noindex` rule, so it passes the check.

Before 2027-01-25 (`NOT_FOUND_FAILS_FROM`), the check only reports a problem. From that day, a problem fails the check. To start before that day, set the field `sitePages.notFound` to `"fail"`. The value `"report"` keeps the report, and the value `"off"` skips the read. The option `--not-found` overrides the field.

### A new check warns first

A new version of this package reaches a repository through an update pull request. A new check that fails at once blocks that pull request. Thus each new check of `site-pages check` and `site-pages nav` has a day `failsFrom` in `check-days.ts`, at least 14 days after its release.

- Before that day, a problem of the check is a warning. The log, `summary.md` and the field `warnings` of `report.json` show it with its day.
- From that day, the problem fails the check.
- A check with a mode field stays a choice of the site, and it needs no day.

### The text probe in another gate

A screenshot gate that does not use `site-pages check` can use the same probe. The root of the package gives the page expression `TEXT_LAYOUT` and the function `textLayoutProblems`:

```ts
import { TEXT_LAYOUT, textLayoutProblems, type TextLayout } from "@mark1russell7/site-pages";

const problems = textLayoutProblems(await page.evaluate<TextLayout>(TEXT_LAYOUT));
```

### Labels that leave out the visible text

The check reads each control with an `aria-label` or an `aria-labelledby`. A visitor who speaks the visible words to voice control gets no match when the label leaves them out. The rule follows `label-content-name-mismatch` of axe-core 4.14, and a test compares the two.

```text
a label leaves out the visible text: a#row has the label "a 12 items" and shows "a12". Start the label with the visible text, and put a space between elements.
```

Before 2027-01-25 (`LABELS_FAILS_FROM`), the check only reports each problem. From that day, each problem fails its view. To start before that day, set the field `sitePages.labels` to `"fail"`. The value `"report"` keeps the report after that day. A control of a package that the site cannot change goes to the accepted list, with a reason:

```json
{
  "sitePages": {
    "labels": "fail",
    "labelsAccept": [{ "selector": "#vendor-help", "reason": "The package of the help button sets its label." }]
  }
}
```

The shared theme button and the shared search button pass the check (refer to "The page helpers"). The search button of Starlight fails it, and `setupSearchButton` repairs its name.

The value `"off"` skips the probe. The option `--labels fail`, `--labels report` or `--labels off` overrides the field. The probe reads no icon font, so the name of an icon in the text can give a false problem.

### Contrast, one bar and the width of a common phone

The contrast probe reads the color of each text and the color behind it, in each scheme of `--schemes`. The least contrast is 4.5 to 1, and 3 to 1 for a text of 24 px or a bold text of 18.66 px. A test compares the probe with the rule `color-contrast` of axe-core.

```text
a text has a contrast of 4.47 to 1, and the least is 4.5 to 1: p#note shows "A gray text" in #777777 on #ffffff. Use a color that is farther from the background.
```

The probe gives no answer for a text on an image, a gradient or a filter. The summary names each page with such texts and their number. Look at these texts yourself.

The bar probe counts the bars of the page: the site bar, and each `header` element outside the main part. Each page has one. A page with no bar gives no way to the other pages, and two bars fill the first screen of a phone.

By default, the check only reports these problems. To make each problem fail its view, set the fields in `package.json`:

```json
{ "sitePages": { "contrast": "fail", "oneBar": "fail" } }
```

The value `"off"` skips the probe. The options `--contrast` and `--one-bar` override the fields.

The check also measures each page at 390 px when `--widths` does not have this width. It changes the size of the open page, so this measure loads nothing. It uses the view of the nearest phone width and the first scheme.

### The first screen

The first screen of a view is the part of the page that a visitor sees before a scroll. It has the width of the view and a height of 900 px, at the top of the page. A budget holds the size of the first screen of a page, so a change cannot add to it in silence. The check counts four kinds in the built page, in the browser:

- `words`: the visible words, also the value or the placeholder of a field.
- `controls`: the buttons, fields, summaries and other elements that a visitor operates. A link is not a control.
- `links`: the links.
- `labels`: the words that a screen reader reads but a visitor does not see. These are the words of `aria-label`, `title` and `alt`, and the text of a box of 1 px or less, for example `.sr-only`.

The count reads the page as a visitor sees it:

- A hidden element does not count: `display: none`, `visibility: hidden`, `opacity: 0` or the content of a closed `details`.
- A text that a clip cuts counts only in its visible part. The clips are the overflow of an ancestor, `clip`, `clip-path: inset()` and `contain: paint`.
- A text that crosses the fold gives each word whose center is above the fold.
- The count goes into each open shadow root.

The counts do not depend on the scheme, so the check counts in the first scheme only, at each width. Each view of a page gets its counts in `report.json` (the field `screen` of a view), also with no budget. Thus a site can choose its budget from them. Give the budgets in the field `sitePages.screenBudget` of the `package.json` in the working folder:

```json
{ "sitePages": { "screenBudget": { "/": { "words": 1, "controls": 1, "links": 1, "labels": 15, "exact": true } } } }
```

Each count over its limit at a width fails the check, and the problem gives the first items of the count. A kind with no limit has no check. With `"exact": true`, a largest count under its limit also fails. Then the budget goes down with each gain, and no later change can take the gain back.

The option `--screen-budget <page>=<counts>` gives the budget of one page, for example `--screen-budget /=words:1,links:1,exact`. It replaces the budget of the same page in the field. Each page of a budget must be in `--pages`. In `checkSite`, the option `screenBudgets` is the list of the budgets. The log, `summary.md` and `report.json` (the field `screens`) give the result of each budget.

### The times on a slow phone

The check can also measure the first page of `--pages` on a slow phone. The values are the mobile values of Lighthouse: 150 ms for each request, 1.6 Mbit/s down and a CPU slowdown of 4. The pass gives two times:

- The first paint: from the start of the page to its first text or picture.
- The press: from a press on a link to the first paint of the next page. The pass presses the first link to a different page of the site that a visitor can press. In a page that changes in place, the time ends at the first frame after the address changes.

Give the count of rounds in the field `sitePages.slowPhone` of the `package.json` in the working folder. The count is an odd number from 1 to 25. Each round starts a new browser with an empty cache:

```json
{ "sitePages": { "slowPhone": { "rounds": 5, "marks": ["ready"] } } }
```

`marks` are names of performance marks of the page (`performance.mark("ready")`). Use a mark for a part that comes after the first paint, for example a 3D picture. The pass waits for each mark, for at most the time of `--timeout`.

The option `--slow-phone <rounds>` overrides the count of the field, and `--slow-phone 0` skips the pass. In `checkSite`, the option is `slowPhone`. The log, `summary.md` and `report.json` (the field `slowPhone`) give the time of each round and the middle round.

- With no file of limits, the pass is a measure, not a gate. A slow time or a time that is not there does not fail the check.
- With `--out`, the server of the pass sends gzip and a cache time of 10 minutes, as GitHub Pages does.
- The pass does not slow the requests of a service worker.

#### The time of one frame

The field `frame` adds a third time: the work of the main thread for one frame of a moving picture. The pass opens the page again and waits for the marks. Then it does these steps, and it measures 90 frames after one second:

- `focus`: the CSS selector of the element that gets the focus.
- `key`: the key to press. It is one letter, one digit, `Enter` or `Space`.
- `ready`: the CSS selector that matches when the picture is there.

```json
{ "sitePages": { "slowPhone": { "rounds": 7, "marks": ["ready"], "frame": { "focus": "#map canvas", "key": "o", "ready": "#map[data-view=orbit]" }, "limits": "slow-phone.json" } } }
```

An empty `frame` measures the page as it is. The work of the graphics card is not in the time.

#### The limits of the times

The field `limits` is the path of a file from the working folder. With it, the pass is a gate. It measures two arms of the same build, and each arm has the count of `rounds`. The count is then 7 or more.

```json
{
  "format": "site-pages-slow-phone/1",
  "measures": { "firstPaint": { "budget": 1000 }, "press": { "budget": 600 }, "mark:ready": { "budget": 2500 }, "frame": { "budget": 16.7 } },
  "runs": [{ "run": "50327022116", "times": { "firstPaint": { "median": 380, "difference": 2 } } }]
}
```

- `measures` names the times of the gate. The budget is the time in milliseconds that a person accepts.
- With fewer than 5 runs of a measure, its budget is its limit. From 5 runs, the limit is the worst median plus the spread of the medians.
- A budget that each run holds is an upper bound of the limit. A budget below a run is a goal only.
- The field `slowPhone.gate.times` of `report.json` has the numbers of a run. Copy them into `runs` to give the limits one more run. Use only runs of one kind of computer and of a good build.

The result of each measure is one of these words:

| Result | Meaning | The check |
| --- | --- | --- |
| `within` | The 95% interval of the median is at or below the limit. | passes |
| `beyond` | The interval is above the limit. Or each time is above the limit by more than the difference of the arms. | fails |
| `cannot decide` | The two arms differ too much, or the interval holds the limit. | does not fail. The log has the words `NO READ` and the reason |
| `missing` | An arm has fewer than 6 times. A lost round is often a slow round. | fails |

The folder of `--shots` gets a screenshot of each view, `report.json` and `summary.md`. The exit code is 0 when each view and each budget passes. It is 1 when a view, a budget or a limit fails, and 2 for an incorrect command line.

The check finds a browser in this order: `--browser`, `$SITE_CHECK_BROWSER`, the newest Chromium of Playwright, and then Chrome or Edge. Node.js 22.18 or later can start `src/check/main.ts` from a checkout of the template with no install. The script starts `.github/actions/bundles/site-pages.mjs`, the bundle of the bin, which has each npm package in it. The site audit of the template uses it this way. The workflow `reusable-pages.yml` starts the same bundle.

The browser gets 30 seconds to write its DevTools port. The variable `SITE_CHECK_LAUNCH_MS` sets this wait for each launch of the check, in milliseconds. When the browser writes no port in the wait, the check stops it and starts it one more time with a new profile folder. A second start with no port fails the check. A browser that stops or does not start fails at once, with no second start. The error has the last lines that the browser wrote.

The browser starts with no graphics card, and it draws WebGL in software (`--enable-unsafe-swiftshader`). Thus a page with a 3D picture shows the same picture on Windows, on macOS and on Linux.

## The site bar

The command `site-pages bar` writes one shared bar into each HTML page of a built site. The bar comes first in the body of each page, after the skip link of the page.

```sh
site-pages bar --out dist --repo owner/name --pages "Demo=demo/,Docs=docs/" --site-pages --npm @owner/name
```

- The bar has the portfolio of the owner and the name of the site. The name links to the home.
- It has a link to the home, to each page of `--pages`, and to Releases and Status with `--site-pages`. The link of the current page has `aria-current="page"`.
- It also links to the repository on GitHub, and to npm with `--npm`.
- The site of an owner is at the root of its host, and the other sites of the owner are folders of the same host. The home page names their paths in the meta tag `site-check-other-paths`. A page of `--pages` that matches shows apart, under "Other sites". A folder of the built site is always a page of the site.
- The bar takes the place of the header of the Releases page and the Status page.
- The first stop of the keyboard on each page is a skip link. The bar comes after each skip link at the start of the body. A skip link is a link to a part of the same page, for example `<a class="skip" href="#main">`.
- A page with no skip link at its start gets one in the bar. The link goes to the `<main>` of the page when it has an `id`. Otherwise it goes to the end of the bar (`#spb-end`).
- The bar ends with a slot for the controls of the site. The command moves each element with the attribute `data-site-bar-tool` into the slot, in the order of the page. Thus a theme button stays, and the site needs no header of its own.
- A single-page application makes its controls in the browser. It can put them into the slot `[data-site-bar-tools]` at run time.
- Its CSS has its own class names, so the CSS of the site does not change the bar. It follows the light and the dark scheme. Its rows wrap at 360 px.
- A site can give the bar the background of its own pages. Set `--site-bar-bg` for the background and `--site-bar-rule` for the line below the bar, on `:root` in each theme.
- A header that is fixed to the top of the screen lies over the start of the body. Put an empty `<div data-site-bar-place></div>` below such a header. The command writes the bar into that element. The skip link of the bar then goes to the start of the body, before the header.
- A Starlight site has such a header. Its component `Banner` is the correct location for the element.
- The command can start two times on one folder. The second start gives the same pages.

In `reusable-pages.yml`, the input `site-bar: true` starts the command before the upload. Then `site-pages nav --require-bar` crawls the built site, and a failure stops the deploy. Thus a site that turns on the bar removes the links of the bar from its own header in the same change. Then each page has one row of links.

## The scroll cue of the built pages

The command `site-pages cue` changes each code block (`pre`) of each HTML page of a built site. Each block gets the class `scroll-cue` and a place in the tab order. It also writes the style `scroll-cue.css` into each changed page.

```sh
site-pages cue --out dist
```

- A code block that is wider than its box shows a fade at the edge with more content. A block that is not wider shows no cue.
- A block with `data-overflow-ok` or with the class `scroll-cue` stays as it is. The text of `script`, `style` and `textarea` does not change.
- In a browser with no scroll timelines, a small script gives `--scroll-cue-bg` the background color of the block. Thus the block keeps the color of its theme.
- A script of a page can make a code block in the browser, for example from Markdown. Thus a page with a script of its own also gets the style and a small script. That script gives the cue to each code block that the page makes, by the same rules.
- A page can put a code block in a box of its own that scrolls, and give the block the width of its text. When that box holds only the block and the text is wider than the box, the script gives the box the cue.
- A page can have a Content Security Policy in a `meta`. Then the command adds the `sha256` hash of its style and of its script to that policy. Thus a policy with hashes only stays strict, and it needs no `'unsafe-inline'`. The command `site-pages bar` does the same for its style.
- The command can start two times on one folder. The second start gives the same pages.

In `reusable-pages.yml`, the input `scroll-cue` (default `true`) starts the command before the site check and the upload.

## The navigation of a site

The command `site-pages nav` opens the home page of a site in a headless Chromium. It follows the links that the page shows, page by page, and counts the clicks from home.

```sh
site-pages nav --url https://owner.github.io/name/ --shots nav
site-pages nav --out dist --repo owner/name --max-clicks 2
```

The command fails for each of these problems:

- A page of `sitemap.xml` is more than `--max-clicks` clicks from home, or no chain of links from home reaches it.
- A page of the crawl is more than `--max-clicks` clicks from home at 1280 px or at 360 px. This rule also reads the pages that `sitemap.xml` does not have.
- A page shows no link back to home at 1280 px or at 360 px. A hidden link does not count.
- A link to a page of the site opens a new tab. Then the back button of the browser cannot go back.
- A link goes to a page that gives a status of 400 or more.
- A click on a link to `releases/` or `status/` does not show the page of site-pages. A single-page application can catch the click and show its own page.
- With `--require-bar`, a page has no shared site bar.
- The site bar of a page goes past the right edge of the screen at 1280 px or at 360 px.
- The site bar covers a control of the page, or the page covers a link of the bar. This rule gives a warning before 2027-01-25, and it fails from that day.
- A page with the bar shows a link of the bar again in its own header or navigation. The check compares the target pages. The name of the site that links to the home counts too. A link to a part of the same page, for example `#use`, does not count. A link in a footer does not count.

The count at each width uses the links that a reader can open at that width. A link in a closed menu counts when a control of the page opens the menu. Such a control is a `summary`, an element with `aria-expanded="false"` or a button with `popovertarget`. A closed popover with a text and no link is a tip, so its button does not count. A link that `overflow: hidden` cuts away does not count. The clicks on the menus of one page stop after 2 seconds at each width, and the log names a page with menus that stayed closed. The table of `summary.md` shows the clicks of each page at the two widths.

### A large site

A browser needs approximately 2 seconds for one page. A site is large when `--out` has more HTML files than `--browser-pages` (default: 100). The crawl then has two parts:

- It reads the HTML of each page that a link reaches from home. Each rule about the links, the status and the bar of a page applies to each page.
- The browser opens one page of each kind, and then pages at equal steps of the list. The pages of one folder at one depth are one kind, for example `docs/<name>/`. When these kinds are more than half of `--browser-pages`, the depth alone makes the kind. Then the browser can open no page of some folders.

Some rules need a browser: a hidden link, the width of the bar, a covered control and a repeated link of the bar. On a large site, these rules apply only to the pages that the browser opened. The crawl clicks the links to `releases/` and `status/` only from the first page of each kind.

The last pages of the browser can show a kind that is new. The browser then opens one page of it past the limit, to two times `--browser-pages`. A kind with no page in the browser after that is a no-read, and the command fails. The HTML does not have a link that a script makes. Thus a large site needs its links in its HTML. `report.json` has the pages of the browser, and `pagesRead` is the number of all pages.

The two rules at the two widths are new, and each one has its first day in `check-days.ts`. Before that day, they give a warning.

The home page can name the paths of the other sites of its host in the meta tag `site-check-other-paths`. The crawl gives these sites in `others` of `report.json`, and it does not open them. The site can link to them in a new tab. The Releases page, the Status page and each folder of `--out` are pages of the site, also when the pattern matches. A crawl of a live site has no such folder. Thus the pattern must leave out the pages of the site itself, for example `^/(?!about/)[^/]+/$`.

The crawl opens at most `--max-pages` pages (default: 60). On a large site, this limit counts only the pages of the browser, because the crawl reads the HTML of each other page. When a crawl of a smaller site or of a live site has more pages, it stops. When it stops at this limit, the pages that it did not open are a "no read". A no-read is not a pass: the command fails, and `report.json` lists the pages in `unread`. The summary shows their count and their paths. In `site-audit.yml`, each no-read is a warning on the check of the pull request.

The folder of `--shots` gets `report.json`, `summary.md` and screenshots of the home, the releases and the status pages, at 1280 px and 360 px.

## The freshness of a measured page

A measured page shows numbers from a run. The numbers become old when the run becomes old or when an engine has a new release. A site keeps one file of data stamps. Each stamp names the page, its runs, the date of each run and the engine versions of each run. The gate reads this file:

```sh
site-pages freshness --stamps data/stamps.json
```

```json
{
  "schema": "data-stamp/1",
  "pages": [
    {
      "page": "index.html",
      "runs": [{ "id": "101", "url": "https://github.com/owner/repo/actions/runs/101", "date": "2026-11-02T10:00:00Z", "engines": { "@scope/engine": "0.7.0" } }],
      "inFlight": { "id": "102", "url": "https://github.com/owner/repo/actions/runs/102", "date": "2026-11-04T10:00:00Z", "engines": { "@scope/engine": "0.8.0" } }
    }
  ]
}
```

The gate has three rules. A fault of one rule gives the exit code 1.

1. Each page names a run, and each run has an id, a link, a date and its engine versions.
2. The data of a page is at most 3 days old (`MAX_DATA_AGE_DAYS`), or a run on newer engines is in flight. The stamp of that run is at most 3 days old, so an old stamp does not hold the gate open. Only a `hold` keeps a slow run past it, while the jobs of that run end.
3. The engines of the newest run are at most 1 minor version behind npm at the start of the run (`MAX_MINORS_BEHIND`). A release during a long run does not fail the gate. An engine that is a package of the same repository has its version from its `package.json` at the build commit, not from npm. The gate reads each `package.json` that git tracks.

For an engine of the same repository, a break of rule 3 is a warning for 3 days (`VERSION_GRACE_DAYS`). The 3 days start at the commit that raised the version past the limit. Then the break is a fault, and the failing case is the end of the grace. The rule starts on 2026-11-30 (`WORKSPACE_RULE_START`). Before that start, each break is a warning. In a shallow clone, the gate cannot find the commit, so a break has no grace.

Stamps that pass also show one failing case for each page, in the log of each build. The case is the first time at which the gate fails on the page. A measured page must fail one day after the limit of its data. When the data is old at the start of the limit, it fails at that start. A study with no limit must fail before the date of its run. A page with no failing case gives the exit code 1, so each site that uses the gate shows that the gate holds it.

These fields of a stamp change the age rule:

- `"study": true` marks a study of the versions of its runs. The rule 3 does not apply. A study has a `limit`, or it has the field `noLimit`. Each other study fails the gate.
- `"noLimit"` is for a study that no scheduled run can refresh: `{ "reproduce": "The code of the study is gone.", "today": "The page tells of one day." }`. The first text tells why no run of the current code can reproduce the numbers. It names the subject of the study, pinned to an exact version. The second text tells why the page claims nothing about today. The stamp line shows both, and tells that the page is a fixed study of that version.
- `"limit"` sets a longer age limit: `{ "days": 7, "reason": "The scan is weekly.", "workflow": ".github/workflows/scan.yml" }`. The stamp line shows the limit and the reason. The schedule of that workflow must meet the limit, or the gate fails. A limit with no schedule fails. A limit over 14 days (`MAX_LIMIT_DAYS_WITHOUT_RULING`) also needs a `ruling`, a public https link for that site. A study has the same line, and its limit is at most 30 days (`MAX_STUDY_LIMIT_DAYS`), also with a ruling. Each run of the study names the full `commit` of the code that ran. A monthly line has a gap of 31 days, so it fails a limit of 30.
- `"startsAt"` in a limit is the time at which the age rule and the commit rule start. Before it, a break of these rules is a warning: `::warning::` in GitHub Actions. The start does not change the age, which is always the time of the check minus the date of the data. The schedule rule applies at once. A site removes the field at the first green read of its workflow. The gate refuses a time after 2026-12-07 (`LAST_LIMIT_START`), so each limit turns on by that date.
- `"hold"` keeps a slow run in flight past the age limit: `{ "until": "2026-11-08T19:36:10Z", "stallHours": 6, "reason": "The shared queue of CI is full." }`. The run counts as in flight while one of its jobs ended in the last `stallHours`. The hold ends at `until`, when the run fails or is cancelled, and when the gate cannot read the run. The gate reads the jobs from GitHub with the token of the build, so the link of the run in flight is a GitHub Actions run. The end is at most 24 hours past the age limit of the page (`MAX_HOLD_HOURS`). With the default limit of 3 days, it is 4 days after the start of the run. The stall hours are at most 24 (`MAX_STALL_HOURS`). The gate must fail one hour after the end of the hold at the latest. The stamp line tells since when the refresh runs, with its link and the end of the hold.

### A change against its base

The data of the default branch gets old with no change. So a pull request that does not touch the data must not fail on that age. With `--base <folder>`, the gate checks a change against a checkout of its base, at the same time:

```sh
site-pages freshness --stamps dist/data-stamps.json --base ../base
```

The base has its file of stamps at the same path in its folder. The gate reads the workflows and the packages of each side from its own folder. A fault of the change fails the gate only when the change causes it:

- A fault with the same words in the base does not fail. The words name the page, the run, the age and the rule.
- An age fault does not fail when the base has an age fault on the same page that is at least as old. The old runs of the two sides pair from the oldest. So a newer run that is still old does not fail, and an older run fails.
- A commit fault does not fail when the base has at least as many runs with no commit on the same page. So a change that drops the commit of a run fails.
- Each other fault fails, and each fault on a page that the base does not have fails.

Each fault of the change that the base has too is a warning, with the reason. The default branch, a deploy and a scheduled build check with no base, so they fail on old data. A base with no file of stamps that the gate can use gives `Not run`, and the gate checks the change with no base. The function `checkAgainstBase(change, base)` is the same rule for the stamps and the options of the two sides.

When npm does not answer for an engine that is not a package of the repository, the gate prints the rule 3 under `Not run`. It does not fail. A workflow turns the gate on with the input `data-stamps` of `reusable-pages.yml`. A site with its own Pages workflow uses the action `data-stamps` of the template. The gate then runs from the template commit, so it needs no install.

`renderDataStamp(stamp)` gives the line that the page shows with its data: the run, its date, its engine versions and the run in flight. The line also shows the age of the oldest run at the build.

A Vite site uses the plugin `siteStamps` from `@mark1russell7/site-pages/vite`. Give the stamps, or a function that reads them from the record of the run. The plugin replaces `<!-- data-stamp -->` in each measured page. It also adds `data-stamps.json` to the built site. So the page and the gate read one record:

```ts
export default defineConfig({
  plugins: [siteStamps(() => stampsOf(readRun()))],
});
```

```yaml
      data-stamps: packages/site/dist/data-stamps.json
```

A fault stops the build. A fault is a bad stamp, a mark with no stamp or a stamp with no mark. A stamp of a page that the build does not hold is also a fault.

## The releases

The command merges four sources by version:

1. **The changelogs of Changesets.** Each `## 1.2.3` section of a `CHANGELOG.md` gives a version and its changes. Each change has its commit, the first sentence of its text, and the packages that list it.
2. **The GitHub releases.** Each release gives a version (from its tag), a date and a link. When no changelog has the version, the list items of the release text are the changes.
3. **The git tags.** The tags `1.2.3`, `v1.2.3` and `name@1.2.3` give the date of a version.
4. **npm.** The publication time of each version of `--packages` is the last source of a date. Each stable version of the group, or of the only package, is also a release. So a publication with no changelog heading stays on the list. With `--group`, a version of another package that the group does not have is a release with the name of its package, for example `viewer@0.4.1`.

The date of a version comes from the git tag, else from the GitHub release, else from npm. Else it comes from the commit that added the version heading to the changelog. A version without a date gets the date of the next version, and the command writes a warning.

The pipeline needs the full history for the tags and the commits. Use `fetch-depth: 0` in `actions/checkout`.

For a monorepo with one version for all its packages, give `--group` and the name of one package. Then only its changelog gives the versions, and the dates come from its tags. Without `--group`, each version of each source is a version.

`changelogFaults(markdown, { from, fixedGroup })` examines a changelog and gives its faults:

- An empty section.
- A section with only dependency lines on a break of the version rule.
- A first statement that names only the version kind.
- A break of the version rule with no mark.
- A mark on a release with no break.

The option `from` leaves out older sections. The option `fixedGroup` passes a section with no change or with only PATCH changes, because its raise comes from another package of the group.

### The changelog gate

The command `build` reads each changelog with `changelogReading`. A repository puts the oldest version of its gate in its root `package.json`:

```json
{ "sitePages": { "changelogFrom": "0.1.0" } }
```

- With the field, a fault in a section of that version or newer stops the build with code 1. The error names each section and its fault.
- Without the field, the build gives a warning with the count of the sections with a fault, and it does not fail.
- In both cases, `status.json` holds the reading in the field `changelog`, and the Status page shows the count. A reader of all the sites can thus list each repository, also a repository with no gate.

To join the gate, a repository adds the field with no change to its code. Older sections can follow older habits, so the repository picks the first version that has no fault.

`sectionMarksBreak(section)` tells if the text of a section marks a break. The marks are the heading `### Breaking` and the words "has breaking changes". A page that counts breaks uses this function.

A repository can have no changelog and no GitHub release. Then each npm version of each package of `--packages` is a release:

- The label is the version when there is one package. With more packages, the label is the name without its scope and the version, for example `service@0.5.8`.
- The kind comes from the step after the previous version of the same package. The first version of each package has the kind `first`.
- A version with a prerelease part is not a release. npm also keeps the placeholder `0.0.0-bootstrap.0` of a new package.
- The change of a release names its package, and the link goes to the version on npm.

The kind of a version:

| Kind | Rule |
| --- | --- |
| `first` | The oldest version |
| `major` | `X.0.0`, with `X` of 1 or more |
| `minor` | The PATCH number is 0 |
| `patch` | All other versions |

## The status

The command reads two forms of a roadmap file. It reads both forms in one file, and it keeps the items in the order of the file.

### The tables

The command reads each Markdown table of the roadmap file with an `ID` column and a `Status` column. Each row is one item, and the heading above the table is its section. The header names match without case.

| Column | Use |
| --- | --- |
| `ID` | The ID of the item. A row without an ID is not an item. |
| `Status` | Free text. Its first keyword gives the class of the item. |
| `Item` or `Title` | The text of the item |
| `Owner`, `Area`, `Needs` | Optional fields |
| `Where`, `Commit`, `Links`, `PR` | The links: Markdown links, `#12`, `PR #12` and commit hashes in code spans |

The classes, in the sequence of the page:

| Class | Keywords |
| --- | --- |
| `waiting` | waiting, waits, awaiting, needs |
| `blocked` | blocked |
| `progress` | in progress, active, ongoing, started, wip |
| `open` | not started, to do, and a status without a keyword |
| `later` | later, deferred, postponed, someday |
| `done` | done, shipped, merged, fixed, released, complete, closed, dropped, cancelled, wontfix, and the word in `## Never` |

A row whose cells do not match the header stops the build with the file and the line. Thus the page does not lose an item without a message.

### The item headings

The command also reads each heading `` ### `id`: Title `` under a `##` heading. The `##` heading is the section and the status of its items, for example `## Waiting on Mark`, `## Later` or `## Shipped`. A dash can replace the colon.

```md
## Waiting on Mark

### `eval-b`: Eval, part B

- Area: Site and growth
- Waits for: `eval`
- [crawler #22](https://github.com/acme/crawler/pull/22)
```

The command also reads the heading `### S1 · Title`: the ID is one word before the middle dot. A list item `Status:` gives the status of its item, and it wins over the `##` heading.

```md
### S1 · Detection and divergence in Docker

- **Status:** in progress
- **Area:** program
- **Depends on:** S0
- **Links:** [The results](https://example.com/results/)
```

- The list items `Area:`, `Owner:` and `Waits for:` (or `Depends on:`) give the optional fields. A label can be bold.
- The list item `Links:` and the other list items give the links: Markdown links, `#12`, `PR #12` and commit hashes in code spans.
- A `###` heading without an ID is not an item. A heading without a `##` heading above it and without a `Status:` item is not an item either. The text of an item is not read.
- A roadmap without a table and without an item heading stops the build.

The GitHub part comes from one GraphQL request: the 50 open pull requests and the 50 open issues that changed last, with the totals.

## The data shapes

`data/releases.json` holds an array of `Release`, the newest version first:

```ts
interface Release {
  version: string;
  date: string; // ISO 8601
  kind: "first" | "major" | "minor" | "patch";
  changes: Array<{ commit: string | null; text: string; packages: string[] }>; // text is inline Markdown
  links: Array<{ label: string; url: string }>; // the GitHub release or the tag, the changelog section, npm
}
```

`data/status.json` holds one `StatusBoardData`:

```ts
interface StatusBoardData {
  generatedAt: string; // ISO 8601
  commit: string | null;
  source: { roadmap: string | null; github: string }; // github is "owner/name"
  items: Array<{
    id: string;
    title: string;
    status: string;
    statusClass: "waiting" | "blocked" | "progress" | "open" | "later" | "done";
    owner?: string;
    area?: string;
    needs?: string;
    section: string;
    line: number;
    links: Array<{ label: string; url: string }>;
  }>;
  pullRequests: Array<{
    number: number;
    title: string;
    url: string;
    author: string;
    branch: string;
    draft: boolean;
    createdAt: string;
    updatedAt: string;
    labels: string[];
    checks: "success" | "failure" | "pending" | "none";
  }>;
  issues: Array<{ number: number; title: string; url: string; author: string; createdAt: string; updatedAt: string; labels: string[] }>;
  github: { available: boolean; reason?: string; totals?: { pullRequests: number; issues: number } };
}
```

The package exports these types: `Release`, `ReleaseChange`, `StatusBoardData`, `BoardItem`, `BoardPullRequest` and `BoardIssue`.

## A site with its own components

A site can show the data with its own components, and keep its own pages:

- Start `site-pages build --data-only`. The command then writes only the JSON files.
- Read `<base>data/releases.json` and `<base>data/status.json` in the browser, or read the files in the build of the site.
- Import the types from the package: `import type { Release, StatusBoardData } from "@mark1russell7/site-pages"`.

The functions of the command are also in the package:

| Function | Result |
| --- | --- |
| `readReleases(options)` | The releases of a repository on disk, with GitHub and npm |
| `mergeReleases(sources)` | The releases from sources that the caller reads |
| `releaseReading(listed, sources, now)` | The versions that the changelog, the package or npm name and a list does not show, and the version in flight. Use it for a list that a site keeps itself |
| `versionCommitTime(repoDir, file)` | The time of the commit that set the version of a `package.json`, for the version in flight |
| `changelogVersions(markdown)` | The versions of the headings of a changelog |
| `readStatusBoard(options)` | The status data of a repository on disk, with GitHub |
| `githubReleases`, `githubOpenWork`, `githubGreenRun`, `githubReleaseLag`, `githubRunProgress`, `npmPublishTimes` | The data of one source. After an error, each function gives `{ available: false, reason }`. It does not throw. |
| `renderReleasesPage(releases, options)`, `renderStatusPage(data, options)` | The HTML of a page |
| `timelineLayout(releases, { width })` | The positions of the marks of the timeline |

## The look of the pages

The pages have the light and the dark colors. They obey `prefers-color-scheme`. A `data-theme="light"` or `data-theme="dark"` attribute on the `html` element has priority.

The CSS uses variables. To change them, give a CSS file with `--css`:

```css
:root {
  --sp-accent: #b4232a;
  --sp-font: "Inter", system-ui, sans-serif;
}
:root[data-theme="dark"] {
  --sp-accent: #ff8a80;
}
```

The variables are `--sp-bg`, `--sp-surface`, `--sp-sunken`, `--sp-fg`, `--sp-fg-2`, `--sp-muted`, `--sp-rule`, `--sp-rule-strong`, `--sp-accent`, `--sp-accent-strong` and `--sp-accent-wash`. The status colors are `--sp-good`, `--sp-warn`, `--sp-bad` and `--sp-neutral`, with `-ink` variants for text. `--sp-font`, `--sp-mono`, `--sp-radius` and `--sp-width` set the fonts and the layout.

The pages operate at a width of 390 px without horizontal scroll. The timeline scrolls in its own box. The keyboard operates all controls: the arrow keys, Home and End move between the versions, and Enter or Space selects one. Without JavaScript, the releases page shows all versions.

## A cue on a box that scrolls

A wide code block or table on a narrow screen scrolls sideways. Without a cue, its text looks cut. The file `scroll-cue.css` of the package gives a cue:

- The content fades at each edge that has more content. At an end of the box, the fade of that end goes.
- The fade shows along all of the edge of a tall box, and over cells with their own background color.
- The ring of the keyboard focus shows inside the box, because the mask of the fade hides all that is outside the box.
- A browser with no scroll timelines gets a shade at the edge. This shade shows only where the content has no background color.
- The cue uses only CSS. It needs no JavaScript.

Import the file in the site, and give the class `scroll-cue` to the box:

```ts
import "@mark1russell7/site-pages/scroll-cue.css";
```

```html
<pre class="scroll-cue">pnpm add @mark1russell7/site-pages</pre>
```

The class sets `overflow-x: auto`. A browser with scroll timelines keeps the background of the box, so a code block keeps the color of its theme. A browser with no scroll timelines gets the background color `--scroll-cue-bg` and a shade of the color `--scroll-cue-shade`. Set `--scroll-cue-bg` to the background color of the box:

```css
.code.scroll-cue {
  --scroll-cue-bg: var(--code-bg);
}
```

The rule that sets `--scroll-cue-bg` must be more specific than `.scroll-cue`, which sets the default `Canvas`. The command `site-pages cue` puts its style last in `<head>`. Thus a rule with only `pre` or `.code` loses, and the fade gets the wrong color.

The fades run on a scroll timeline (`animation-timeline: scroll(self inline)`). In Chromium, `document.getAnimations()` gives each fade as a running animation with one iteration, and the fade does not end. A test that waits for the end of each animation, for example before an axe check of the contrast, then stops at its time limit. Such a test must skip each animation whose timeline is not `document.timeline`:

```ts
const running = document.getAnimations().filter((a) => a.timeline === document.timeline && a.playState === "running");
```

Markdown has no way to set the class of a table or a code block. For a Markdown page, add the plugin `rehypeScrollCue` of the entry `@mark1russell7/site-pages/vite`. It gives the class and a tab stop to each table and each code block. A table also gets a label. A code block keeps a tab stop that it has:

```js
import { rehypeScrollCue } from "@mark1russell7/site-pages/vite";

export default defineConfig({ markdown: { rehypePlugins: [rehypeScrollCue] } });
```

## The page helpers

The entry `@mark1russell7/site-pages/chrome` has small helpers for the script of a page. It imports no Node.js module, so a site can bundle it for the browser. The package root does not export these helpers. Thus a Node.js program that imports the root gets no DOM types.

| Function | Operation |
| --- | --- |
| `h(tag, attrs, ...children)` | Makes an element. The attribute `class` sets the class name. `false`, `null` and `undefined` give no attribute and no child. |
| `svg(tag, attrs, ...children)` | Makes an SVG element, with the rules of `h`. The attribute `class` sets the attribute `class`. |
| `byId(id)` | Gives the element with the ID. It throws when the page has no such element. |
| `setupTheme(button, storageKey)` | Makes a theme button: auto, light, dark, in turn. It sets `data-theme` on the `html` element and keeps the choice in `localStorage`. The name of the button starts with its text. |
| `themeButtonName(theme)` | Gives the name of a button that shows "Theme: auto", "Theme: light" or "Theme: dark". A site with its own button uses it. |
| `setupSearchButton(button)` | Gives a search button a name with its word and its shortcut keys, for example "Search Ctrl K". The keys are `kbd` elements. |
| `currentTheme()`, `nextTheme(storageKey)`, `applyTheme(theme, storageKey)` | Read the theme, set the next theme, or set one theme. A site with its own button, for example a React component, uses them. |
| `copyText(button, text, options)` | Copies a text. The button shows "Copied" or "Copy failed" for 1600 ms. |
| `copyToClipboard(text)` | Copies a text with the Clipboard API, else with `document.execCommand`. It gives `true` after a copy. |
| `showBuild(element, build, repository)` | Adds "Version 1.2.3, build abc1234 of 2026-11-03" to an element. The commit is a link to GitHub. |
| `new Segmented(container, choices, current, onChange, axis)` | Makes a radio group with one focus stop. The arrow keys select the next button and move the focus to it. `set(value)` changes the value with no event. |
| `rovingIndex(key, index, count, axis)` | Gives the index after an arrow key, with a wrap at each end. A tab list or a list of results uses it. |

Put the role and the label of the group on the container, for example `<div role="radiogroup" aria-label="Unit">`. The axis `horizontal` uses only the left and right arrows, and `vertical` uses only the up and down arrows. The default `both` uses the four arrows.
Add the class `sp-choices` of `demo.css` to the container. Then the buttons show as a row, and the button of the value shows as chosen.

```ts
import { byId, copyText, h, setupTheme } from "@mark1russell7/site-pages/chrome";

setupTheme(byId<HTMLButtonElement>("theme"), "my-site-theme");
const copy = h("button", { type: "button", class: "copy" }, "Copy");
copy.addEventListener("click", () => void copyText(copy, "pnpm add my-package"));
byId("install").append(copy);
```

A site with Starlight puts this component at `src/components/Search.astro`. Its config names the component in `components: { Search: "./src/components/Search.astro" }`:

```astro
---
import Default from "@astrojs/starlight/components/Search.astro";
---

<Default {...Astro.props} />
<script>
  import { setupSearchButton } from "@mark1russell7/site-pages/chrome";
  const button = document.querySelector<HTMLElement>("site-search button[data-open-modal]");
  if (button !== null) setupSearchButton(button);
</script>
```

The theme `auto` removes `data-theme`, and the CSS of the site then obeys `prefers-color-scheme`. Put this script in the `head` of the page, with the same key. It sets the theme before the first paint, so a dark page does not show white for a moment. A site with the plugin `siteShell` does not need this script, because the plugin adds it:

```html
<script>
  try {
    const t = localStorage.getItem("my-site-theme");
    if (t === "light" || t === "dark") document.documentElement.dataset.theme = t;
  } catch {}
</script>
```

## The parts of a live demo

A home page shows the package at work: a visitor types or clicks, and the page shows the result of the real functions. The entry `@mark1russell7/site-pages/demo` has the parts that each demo uses. Like `./chrome`, it imports no Node.js module. The file `@mark1russell7/site-pages/demo.css` has their style.

| Function | Operation |
| --- | --- |
| `examples(row, items, pick)` | Fills a row with one button for each example `[label, value]`. A click starts `pick` with the value. |
| `verdict(pass, title, ...reason)` | Makes the line of a verdict: a check or a cross, a title in bold and a reason. The mark has the label "Pass" or "Fail". |
| `setField(field, value)` | Sets the value of a field and sends an `input` event, as typing does. |
| `markedText(parts, label)` | Shows a text in a box, with a `mark` element on each part with `hit`. `partsAt` and `partsOf` of `@mark1russell7/text/parts` give the parts. |

The style gives these classes:

| Class | Element |
| --- | --- |
| `sp-demo` | A section of the page with one demo. |
| `sp-field` | A label with its input, its text box or its range. Put the text of the label in a `span`. |
| `sp-pair` | Two or three fields side by side. On a phone, they are in one column. |
| `sp-examples` | The row of `examples`. A button with `aria-pressed="true"` shows as chosen. |
| `sp-choices` | A row of choices, for example a radio group. The button with `aria-checked="true"` shows as chosen. |
| `sp-cards`, `sp-card` | One card for each version of a result. |

```ts
import "@mark1russell7/site-pages/demo.css";
import { byId } from "@mark1russell7/site-pages/chrome";
import { examples, markedText, setField, verdict } from "@mark1russell7/site-pages/demo";
import { partsOf } from "@mark1russell7/text/parts";

const input = byId<HTMLInputElement>("find");
const result = byId("result");
const show = (): void => {
  const parts = partsOf("Is 1+1=2? Yes.", input.value);
  const found = parts.some((part) => part.hit);
  result.replaceChildren(verdict(found, found ? "Found:" : "Not found:", `the text has "${input.value}".`), markedText(parts, "The text"));
};
input.addEventListener("input", show);
examples(byId("find-examples"), [["A question", "1+1=2?"], ["A word", "Yes"]], (value) => setField(input, value));
show();
```

The style reads the tokens of a site when they exist, for example `--surface`, `--ink`, `--muted` and `--rule` of `shell.css`. Without them, it uses its own colors, in light and in dark. The demo has the background `--surface`, and the class `sp-cards` puts its cards side by side where they fit. The tokens `--sp-pass`, `--sp-pass-bg`, `--sp-fail`, `--sp-fail-bg` and `--sp-hit` set the colors of a verdict and of a mark.

## The chart of a paired bench

A page that claims a speed shows its measurement. The entry `@mark1russell7/site-pages/bench-chart` draws a paired bench: the times of a baseline and of a candidate in the same rounds. The function `pairedChart` of `@mark1russell7/rigor-bench` gives its input, the document `paired-chart/1`.

| Function | Operation |
| --- | --- |
| `benchChartHtml(chart, options)` | Gives the HTML of the chart. The options are the `title` and the names `a` and `b` of the two arms. |
| `ratioText(ratio)` | Gives the text of a ratio, for example `1.032×`. |
| `axisRatios(domain)` | Gives the ratios of the axis marks. |

```ts
import "@mark1russell7/site-pages/bench-chart.css";
import { benchChartHtml, type BenchChart } from "@mark1russell7/site-pages/bench-chart";
import record from "./bench/parse.json";

document.querySelector("#speed")!.innerHTML = benchChartHtml(record as BenchChart, { title: "Parse time", a: "1.4", b: "1.5" });
```

Each row is one case with its interval on a log axis. The shaded zone is the zone where the verdict is `same`. The rows of the A/A pair show the noise of the machine.

The document holds each interval and the verdict, so the chart always agrees with the gate of the bench. The numbers are also in the table, thus the chart needs no color and no pointer. It has no script and no inline style. The function gives a string, so a build step can also write the chart into a static page.

The function throws for a document with a different schema, and for a ratio that is not a finite number above 0.

## The measures of a site

The file `kpi.json` at the root of a site holds the measures of the project, in the format `kpi/1`. A reader outside the site takes the numbers from this file.

A count that the build reads from the source is true at the commit of the build. Use `commitTime()` from `@mark1russell7/site-pages/vite` for its `at`.

```ts
import { defineConfig } from "vite";
import { siteKpi } from "@mark1russell7/site-pages/vite";

export default defineConfig({
  plugins: [siteKpi({ project: "acme", at: data.at, measures: [{ id: "cases", value: data.cases.length, unit: "cases" }] })],
});
```

```ts
interface KpiFile {
  format: "kpi/1";
  project: string;
  at: string; // the ISO time of the data in UTC, never the time of the build
  commit: string; // the full commit of the build
  measures: Array<{ id: string; value: number; unit?: string; at?: string; notCounted?: string; targets?: Array<{ value: number; by: string }>; noTarget?: string }>;
  engines?: Array<{ name: string; version: string }>; // the Status page shows them
}
```

- Give `at` from the record of the data. The writer has no default for this field, because a build time hides old data.
- Give `at` on a measure when its data is from another time than the file. The Status page then shows a date for each measure.
- Give `targets` on a measure with a plan. Each target has a value of 0 or more and a date `by` as `YYYY-MM-DD`. The dates go up from the first target to the last. The Status page shows the first target on or after the date of the data, with the unit of the measure. Without such a target, it shows the last target with the word "(past)".
- Give `noTarget` on a measure that has no plan, with the reason in plain words. The Status page shows the reason. A measure does not have `targets` and `noTarget` together.
- Set `requireTargets: true` in the input of `siteKpi` when each measure of the project has a plan or a reason. Then a measure with no `targets` and no `noTarget` stops the build. The default is `false`. For `writeKpi`, `kpiFile` and `kpiProblems`, it is a field of the last parameter.
- Give `notCounted` on a count of faults, for example a count of old text. The text names what the count does not read, so a 0 does not seem to tell more than it measured. The Status page shows the text.
- Without `commit`, the plugin takes `GITHUB_SHA`, else the head of the repository.
- A fault in the data stops the build, and the old site stays. A fault is a wrong form, a value that is not finite, a repeated id, a time after the check or a wrong target. The time rules apply to the file and to each measure.
- A site with no Vite build calls `writeKpi(out, input)` from the root entry, before `site-pages build`.
- `site-pages build` reads the file from the output folder. It adds the file to `data/status.json`, and the Status page shows the measures, the data date and the engines.

Two functions read a measure from GitHub at the build. Each result has the `at` of its data. Without a token, the result has only a reason, so leave the measure out.

| Function | Measure |
| --- | --- |
| `githubGreenRun({ owner, repo, token, workflow })` | The scheduled runs of a workflow that passed in a row, from the newest run |
| `githubReleaseLag({ owner, repo, token, tagPrefix, branch, paths })` | The age in days of the oldest commit of the first-parent line of the branch that is not in the newest release of the tag prefix. A merge commit counts at its own date. Drafts and pre-releases do not count. With `paths` (for example `["packages/", "!packages/site/"]`), only a commit that changes a file in the paths counts. An entry is a file, a folder or a glob (the syntax of `matchesGlob` of `@mark1russell7/files/glob`, for example `"!packages/*/src/**/*.test.ts"`). The last entry that matches a file decides. |
| `githubRunProgress({ owner, repo, token, runId })` | The state of one run and the time of the newest end of its jobs. The rule `hold` of the freshness gate reads it. |

## The reference page

The reference page shows each export of the packages, with its declaration and its doc comment. The data comes from `reference.json` at the root of the output folder.

```sh
api-report model --out dist/reference.json
site-pages build --out dist
```

- The command `api-report model` of `@mark1russell7/api-report` writes the file in the format `api-model/1`.
- `site-pages build` examines the file. A fault in the form stops the build with exit code 1.
- The build writes `data/reference.json` and `reference/index.html`. The navigation of each page then has a Reference link.
- The page has a section for each entry point, with its import path, an index and an article for each name.
- A name of two entries has its article in the first entry only. A second name of one declaration has a short article that links to the first name.
- The lead counts each exported name. Then it gives the count of the declarations of the packages, and how many of them have a doc comment.
- The doc comments become HTML: paragraphs, bullet lists, numbered lists, code fences, `{@link}` and the block tags. The page does not show `@internal`, `@privateRemarks` or `@hidden`.
- A filter at the top shows only the names that contain its text. Without JavaScript, the page shows each name.
- `readReference(text)` reads the file for a site with its own components. `renderReferencePage(file, options)` gives the HTML of the page.

## The shell of a site

The shell is the part of a page that is not its content. The package has two parts of the shell, and each part is optional.

The entry `@mark1russell7/site-pages/vite` is for `vite.config.ts`. The plugin `siteShell` sets `base` from `SITE_BASE`, sets `build.target` to `es2022`, defines `__BUILD__`, and adds the theme script to the `head` of each HTML page. A built page with a Content Security Policy in a `meta` gets the `sha256` hash of that script in its policy.

The plugin also adds an icon link to each HTML page with no icon link. Without an icon link, the browser asks for `/favicon.ico`. A project site on GitHub Pages has no such file, so the console shows a 404 error. The option `icon` sets the `href` of the icon. The value `false` adds no icon.

The releases page and the status page have the same icon. `PageOptions.icon` sets its `href`. The root entry exports `SITE_ICON_HREF`, `iconLink(href)` and `hasIconLink(html)`, for a page without the plugin.

```ts
import { defineConfig } from "vite";
import { siteShell } from "@mark1russell7/site-pages/vite";

export default defineConfig({
  root: "site",
  plugins: [siteShell({ themeKey: "my-site-theme" })],
});
```

```ts
import { byId, setupTheme, showBuild, type BuildInfo } from "@mark1russell7/site-pages/chrome";

declare const __BUILD__: BuildInfo;

setupTheme(byId<HTMLButtonElement>("theme"), "my-site-theme");
showBuild(byId("build"), __BUILD__, "owner/my-site");
```

| Export of `./vite` | Operation |
| --- | --- |
| `siteShell({ themeKey, packageFile, icon })` | Makes the plugin. A `base` or a `build.target` in the config of the site has priority. |
| `siteStamps(input)` | Makes the plugin of the data stamps of a site. |
| `themeScript(storageKey)` | Gives the text of the theme script, for a page without the plugin. |
| `siteBase(env)` | Gives `SITE_BASE` with one `/` at the end, or `/`. |
| `buildInfo(version, env, now)` | Gives the data of `__BUILD__`: the short commit, the date and the version. |

The version comes from `../package.json`, relative to the folder of the site. Set `packageFile` to another file, or to `false` for a site with no version.

The file `@mark1russell7/site-pages/shell.css` has the tokens and the rules of the shell. The rules are for the document, the skip link, the header, the links, the theme button, the main column and the footer. Import it before the style sheet of the site, so the rules of the site come last:

```ts
import "@mark1russell7/site-pages/shell.css";
import "./style.css";
```

The colors are the colors of the releases page, the status page and `react.css`. Thus a visitor who goes from the home page to one of these pages stays in one look.

The file sets no look for the content. Buttons, cards, code and tables stay in the site. It gives the text its limits: a paragraph has at most `--measure` (70 characters), and a wide code block scrolls in its box. These rules use `:where()`, so each rule of the site wins. The token `--link` is the color of the links. The header, the navigation, the footer text and each widget also stay in the site, because each site has its own words there.

A site with its own look does not import `shell.css`. It uses only the plugin and `showBuild`, or nothing from this section.

## The offline shell of a site

The entry `@mark1russell7/site-pages/offline` is for `vite.config.ts`. Its plugin `siteOffline` lets a built site open with no network. A phone can also install the site as an app.

```ts
import { defineConfig } from "vite";
import { siteOffline } from "@mark1russell7/site-pages/offline";

export default defineConfig({
  root: "site",
  plugins: [siteOffline({ manifest: { name: "Field notes", icons: [{ src: "icon.svg", sizes: "any", type: "image/svg+xml" }] } })],
});
```

The plugin operates only in a build. It does these three operations:

- It adds a manifest link and a small script to each HTML page. The script registers the service worker. A failure goes to `console.warn`, so a browser with no service worker shows the page as usual.
- It writes `manifest.webmanifest`. The app starts at the site home, and its scope is the site home.
- It writes `service-worker.js`. The worker keeps each file of the built folder. These files include the files of the public folder and of other plugins.

Put `siteOffline` last in the list of plugins. A file that a step after the Vite build adds is not in the list of the worker.

These files stay out of the cache:

- source maps,
- the files and folders with a name that starts with a dot,
- each file larger than `maxFileBytes` (the default is 10 MiB),
- each file that a pattern of `exclude` matches. A pattern examines the path from the root of the folder.

The worker answers a request of a kept file from its cache. The path of a folder gives its `index.html`.

A navigation to a kept page goes to the network first, so a page with data from the build does not go old. A good answer replaces the kept copy. The worker gives the kept copy when the network fails, gives a server error, or is slower than `pageWaitMs` (the default is 3 seconds).

The statuses 401, 403, 404 and 410 (`FINAL_STATUSES`) are the answer of the site, so the worker gives them and not the kept copy. Thus a page that is gone does not show as an old page with no network. The worker also removes the copy of that page, so a slow network or no network does not show it again. When the home page has such a status, the site can be gone. A deploy can also give a short 404 of the home page, and one answer must not delete the copy of each visitor. So the first such status only notes its time, and the worker keeps each cache. The next final status of the home page, at least `forgetGraceMs` later, removes each cache of its base and its registration. The default `FORGET_GRACE_MS` is 10 minutes. A good answer of the home page clears the note. With `forgetGraceMs: 0`, the first status removes the copy. A page that registers the worker again brings it back.

When such a status comes after `pageWaitMs`, the window already shows the kept copy. The worker then removes the copy and opens the page again in that window. Thus the window shows the answer of the site.

The browser does not remove a worker when its script gives 404. To remove the offline copy of a site that is gone, serve `retireWorkerSource()` at the address of the worker script. The browser installs it after the next navigation in the scope. It removes each cache of the scope and its registration. With `{ home: "/" }`, it also sends each open window of the scope to that address.

### The record of a removal

The worker posts a record to each open window of its scope for each removal and for each kept copy. The register script sends it to the page as the event `site-offline-forget` on `window`, and it sets the state `gone` after a removal. The record has these fields:

| Field | Meaning |
| --- | --- |
| `action` | `forget` (the home page kept its final status, so the worker removed each cache of its base and its registration), `retire` (the retire worker removed the copy of its scope) or `hold` (the home page gave a final status, and the worker kept the copy for the grace time). |
| `scope` | The path of the scope, for example `/site/`. |
| `status` | The status of the home page. A `retire` has none. |
| `caches` | The number of caches that the worker removed. A `hold` removes none. |

`watchOfflineForget(listener)` of `@mark1russell7/site-pages/chrome` calls the listener with each record. `offlineForgetTelemetry({ logger, meter })` gives a listener that writes one log record (a warning for `forget` and `retire`, info for `hold`) and adds 1 to the counter `site.offline.removals` with the attributes `site.offline.action` and `http.response.status_code`. Give it the logger and the meter of `@mark1russell7/otel-ts`. Then the log record has the trace context of the page. The chrome module imports no OpenTelemetry package. The rule `offline-forget` of `@mark1russell7/conventions` finds a site with `siteOffline` and no such call. A window that goes to `home` after a `retire` can leave before it logs the record.

```ts
import { offlineForgetTelemetry, watchOfflineForget } from "@mark1russell7/site-pages/chrome";

watchOfflineForget(offlineForgetTelemetry({ logger, meter }));
```

A navigation to a page that the worker does not keep goes to the network. With no network, it gets the home page from the cache, with the header `x-site-offline: fallback`. The worker does not answer other requests.

The name of the cache has the base of the site and a SHA-256 hash of the kept files. A new build with a changed file gives a new name. The new worker then removes the old cache of the same base, and only that cache.

The register script also tells the state of the offline copy to the page. It sets the attribute `data-offline` of the root element, and it sends the event `site-offline` on `window` at each change. Show the state to the visitor. A phone that closes the page before the end of the copy keeps no copy.

| State | Meaning |
| --- | --- |
| `none` | The browser has no service worker. The site has no offline copy. |
| `outside` | The page is outside the scope of the worker, for example the home address with no slash at its end. |
| `saving` | The worker keeps the files. The copy is not complete. |
| `ready` | An active worker kept each file. The site opens with no network. |
| `failed` | The browser refused the worker, or the worker did not keep each file. |
| `gone` | The worker removed the offline copy and its registration. The next visit goes to the network only. |

`watchOffline(listener)` of `@mark1russell7/site-pages/chrome` calls the listener with the current state and with each change. It gives the function that stops the calls.

```ts
import { watchOffline } from "@mark1russell7/site-pages/chrome";

watchOffline((state) => (byId("offline").textContent = state === "ready" ? "This page opens with no network." : ""));
```

The worker keeps only the built files. It keeps no data of the site. Data that the site reads or writes goes offline through its own store.

The base of the site must be a path from the root of the origin, for example `/` or `/name/`. A relative base, for example `./`, stops the build.

| Export of `./offline` | Operation |
| --- | --- |
| `siteOffline({ manifest, maxFileBytes, forgetGraceMs, exclude, onList })` | Makes the plugin. The value `false` for `manifest` writes no manifest. `onList` gets the kept files and the files that stay out. |
| `precacheList(files, { base, maxFileBytes, exclude })` | Gives the URLs that the worker keeps, in order, and the reason of each file that stays out. It has no I/O. |
| `offlineCacheName(base, files)` | Gives the name of the cache from the URLs and the contents of the kept files. |
| `serviceWorkerSource({ base, cache, urls })` | Gives the source of the service worker. |
| `retireWorkerSource({ home })` | Gives the source of a worker that removes the offline copy of its scope and its registration. |
| `webManifest(options, base)` | Gives the web manifest. |
| `registerScript(base)` | Gives the script that registers the worker and tells the state of the copy, for a page without the plugin. |
| `OFFLINE_STATES`, `OFFLINE_EVENT`, `OFFLINE_ATTRIBUTE` | Give the states of the copy, the name of the event and the name of the attribute. |
| `OFFLINE_FORGET_EVENT`, `FORGET_GRACE_MS` | Give the name of the event of a removal and the default grace time. |

The command `site-pages check --out <dir> --offline` is the gate of the offline shell. After the usual views, it opens the home page in a new browser and waits until a service worker controls the page. Then it stops its server, cuts the network of the page, and opens each page again, at the first width and in the first scheme. An offline view fails for each of these problems:

- No service worker of the site becomes active in the time limit of a page load.
- The worker does not answer the page, or gives the home page in its place.
- Each problem of a usual view, for example a request that fails.

The option `--offline` needs `--out`, because the check stops the server of the folder to cut the network.

## The served data of a site

Some sites keep measured data on a data branch. The Pages build puts those files on the committed files. A test reads only the committed copy, so a page can get a file that its reader does not accept. The entry `@mark1russell7/site-pages/served-data` finds that in the build, before the deploy.

```ts
import { overlayFolder, readDataFolder, readServedSet, servedSetLines, throwingReader } from "@mark1russell7/site-pages/served-data";

// parseTimes is the parser that the page uses.
const overlay = overlayFolder("data-branch/data", "public/data");
const served = readServedSet(readDataFolder("public/data"), { "times.json": throwingReader(parseTimes) });
process.stdout.write([...overlay.lines, ...overlay.faults, ...servedSetLines(served), ""].join("\n"));
if (overlay.faults.length + served.faults.length > 0) process.exitCode = 1;
```

- `overlayFolder` copies a file of the data branch only when its record is later than the committed record. A tie keeps the committed file. The time comes from the list `origin` of the file: `[{ "date": "2026-11-05", "run": 123 }]`. For another form, give a function `timeOf`. When a file has no time that reads, the function copies nothing and gives a fault.
- `readServedSet` reads each file through its reader. A file that is missing and a file with no reader are faults too. Use the same parser as the page, because a second parser can accept a file that the page does not.
- `jsonReader` makes a reader from a decoder or a schema check of `@mark1russell7/optional`. `throwingReader` makes a reader from a parser that throws. When the error has a list `faults` of fields and reasons, each one is a fault.
- `servedSetLines` gives one line for the faults of one form, with their count. After a fault, the last line tells the order of the steps for a new field.
- `servedSetTelemetry` writes one error record for each fault, and the metric `site.served_data.files` with the result `read` or `fault`. Give it the logger and the meter of `@mark1russell7/otel-ts`.

## The probes of the pages of an app

The site check reads the built pages of a site. An app has pages that its server makes, and its own tests. The entry `@mark1russell7/site-pages/page-probes` has four probes for such tests. They read a text or operate in the page. They start no browser and read no file.

```ts
import { bareErrorFinds, measureWidth, nullTexts, pageModules, readGraph, visibleText, widthProblems, widthRules } from "@mark1russell7/site-pages/page-probes";

// In a browser test, page is a page of Playwright.
expect(widthProblems(await page.evaluate(measureWidth, widthRules(390)), 390)).toEqual([]);
expect(nullTexts(await page.evaluate(visibleText))).toEqual([]);

// In a test with no browser, get gives the status, the location and the text of a path.
const { roots, resolve } = pageModules(html, "http://localhost:8080/app/");
const graph = await readGraph(roots, get, { origin: "http://localhost:8080", resolve });
expect(graph.size).toBeLessThan(40);

// maskText of @mark1russell7/conventions gives the skeleton of a script.
expect(bareErrorFinds(skeleton)).toHaveLength(0);
```

- **The width of a page.** `measureWidth` finds each element past the right edge, also in an open shadow root. It finds each text box with a text smaller than 16 px too, because iOS Safari zooms into it. `PHONE_CSS` is a style that prevents these faults.
- **The boxes that scroll to the side.** A person on a phone does not see the hidden part of such a box. `widthRules(390, ["pre"])` asks for these boxes and leaves out each box that is wide by design. `scrollProblems` then gives one line for each kind of box. Its second parameter has the names of the known boxes.
- **The word null on a page.** `nullTexts` finds "null" and "undefined" in a visible text. `nullInserts` finds the cause in the source: a DOM insert with an argument that can be null.
- **The graph of the modules.** `pageModules` gives the module scripts of a page and its import map. `readGraph` follows the static imports, and `moduleKeys` gives the addresses for the `modulepreload` hints. `styleSheets` and `styleImports` give the style sheets.
- **The error text with no error view.** `bareErrorFinds` finds each error handler that writes the text of its error into the page. The second parameter has the names of the error view of the app.

The probes of the source are static, and they can miss a fault. Use their count as a ratchet that only falls.

## The static files of a docs site

The root entry also has the build tools of a docs site with a React app. They make a static HTML file for each route at build time. Search engines and link previews then read each page with no JavaScript.

```ts
import { defineConfig } from "vite";
import { chromium } from "playwright";
import { fontPreloadPlugin, headTags, homeRoute, resolveSiteUrl, staticSitePlugin } from "@mark1russell7/site-pages";

export default defineConfig({
  plugins: [
    fontPreloadPlugin(),
    staticSitePlugin({
      launch: () => chromium.launch(),
      robots: true,
      pages: ({ template, env }) => {
        const site = { url: resolveSiteUrl(env["SITE_URL"], "https://owner.github.io/repo/"), name: "repo", softwareDescription: "The library.", repository: "https://github.com/owner/repo", license: "MIT" };
        const routes = [homeRoute(template), { path: "docs", title: "Docs – repo", heading: "Docs" }];
        return { site, routes, head: (route, { images }) => headTags(route, routes, site, { images }) };
      },
    }),
  ],
});
```

The plugin `staticSitePlugin` operates after the Vite build. It writes these files into the output folder:

- `404.html`, with the title of `notFoundTitle` and a `noindex` rule. For an unknown path, GitHub Pages serves this file, and the router of the app shows the page.
- An HTML file for each route, with its title, its description and its head tags. The browser gives the HTML of the app in the root element.
- With `redirects: true`, a redirect page for each folder with no page of its own, for example `docs/concepts`. The page goes to the first route below the folder, so give the routes in reading order.
- An Open Graph image for each route, when the function `images` of the site gives them.
- `sitemap.xml` with each route that has no `noindex`, and `robots.txt` when `robots` is true.

The package has no dependency on Playwright or Vite. The site gives the browser in `launch`, and the plugin closes it.

The variable `SITE_PRERENDER` sets the mode of the browser. The words `0`, `false`, `no` and `off` give a build with no browser. The words `1`, `true`, `yes` and `on` need the browser. Each other value gives the mode of `prerenderFallback`. In the mode `auto`, a browser that does not start gives a warning and a build with no browser.

The prerender answers each request of the browser from the output folder, with no server. A request to another origin stops. A page is ready when its root element has content and no element matches `loadingSelector`. A page error stops the build. A console error gives a warning.

Each prerendered page keeps the colors of the dark theme. The capture changes each color of a light token to `var(<token>)`. An SVG attribute cannot hold `var()`, so a CSS rule with no specificity sets its color.

| Root export | Operation |
| --- | --- |
| `staticSitePlugin(options)` | Makes the Vite plugin that writes the static files. |
| `prerenderMode(value, fallback)` | Gives the mode of a value of `SITE_PRERENDER`. |
| `prerenderRoutes(options)` | Renders each route in the browser, and gives the HTML of each page. |
| `renderImages(browser, outDir, render)` | Renders the Open Graph images to PNG files. |
| `answerRequest(route, outDir, baseUrl, template)` | Answers one request of the browser from the output folder. |
| `captureScript(tokens, options)` | Gives the script that captures the root element of a page. |
| `pageHtml(template, parts, options)` | Gives the HTML file of a route, with its head tags and its prerendered body. |
| `colorTokens(css)`, `replaceTokenColors(text, tokens, keep)`, `colorRules(attributes, tokens)` | Read the light tokens, and change their colors to variables. |
| `headTags(route, routes, site, options)` | Gives the canonical link, the Open Graph tags, the Twitter card, the sitemap link and the JSON-LD data. |
| `structuredData(route, routes, site, options)`, `breadcrumbs(route, routes, site, form)` | Give the schema.org data and the breadcrumb trail of a route. |
| `routeHtml(template, route)`, `notFoundHtml(template, title)` | Give the template with the title and the description of a route, or of the page of an unknown path. |
| `folderRedirects(routes)`, `redirectHtml(target, addresses)` | Give the redirect of each folder with no page of its own, and the HTML of a redirect page. |
| `homeRoute(template, options)`, `routeFiles(route)`, `routeKind(route)`, `sectionLabel(segment)` | Give the home route, the files of a route, the kind of a route and the label of a segment. |
| `resolveSiteUrl(value, fallback)`, `routeUrl(siteUrl, path, options)`, `fileUrl(siteUrl, file)`, `routeHref(base, path, options)`, `normalizeBase(value)` | Give the URLs of the site, of a route and of a file, and the Vite base. |
| `sitemapXml(pages, options)`, `robotsTxt(sitemapUrl)` | Give `sitemap.xml` and `robots.txt`. |
| `fontPreloadPlugin(options)`, `preloadFiles(files, patterns, order)` | Add a preload link for each main font file of the bundle. |
| `siteFonts(root, files)`, `ogFontFaces(fonts, families)`, `fitTitleScript(fit)`, `siteAddress(url)` | Give the fonts as data URLs, the font rules, the script that fits the title, and the address of an image page. |

Each site keeps its own design of the images, its own routes and its own content pipeline.

## The React kit of a docs site

The entry `@mark1russell7/site-pages/react` has the parts that each React docs site needs. Only this entry imports React. React is an optional peer dependency, so a site with no React does not install it.

```tsx
import { ContentRegistryProvider, SiteLinkProvider, ThemeProvider, createBrowserPreferenceStore } from "@mark1russell7/site-pages/react";
import "@mark1russell7/site-pages/react.css";

const store = createBrowserPreferenceStore();

<ThemeProvider store={store} storageKey="my-site:theme">
  <ContentRegistryProvider registry={registry}>
    <SiteLinkProvider link={RouterLink} path={location.pathname}>
      <App />
    </SiteLinkProvider>
  </ContentRegistryProvider>
</ThemeProvider>;
```

| Export | What it does |
| --- | --- |
| `ThemeProvider`, `useTheme`, `ThemeToggle` | Keep the theme `auto`, `light` or `dark` in the store, and in the attribute `data-theme` of the root element. The themes are the themes of the entry `./chrome`. |
| `SearchButton` | Shows the search button of a header. Its name has its word and its keys, for example "Search Ctrl K". The site gives `onOpen`, and `onPrepare` for the load of its index. |
| `readThemeColors`, `useThemeColors`, `seriesColor` | Give the colors of the theme as values, for a chart or a diagram. |
| `createBrowserPreferenceStore`, `createMemoryPreferenceStore`, `PreferenceStoreProvider`, `useStoredFlag` | Keep the preferences of a reader. The browser store works when the browser blocks the storage. |
| `createContentRegistry`, `parsePageMeta`, `ContentRegistryProvider` | Make the sections, the sidebar and the order of the pages from the content files and their frontmatter. |
| `SiteLinkProvider` | Give the link component of the router and the path of the page to the parts. The parts import no router. |
| `SiteShell`, `SiteHead`, `SiteFooter` | Show the frame of each page: the link to the content, the head with its menu, the main part and the footer. |
| `DocsPage` | Puts the sidebar, the title, the table of contents and the text of a page in their places. |
| `CardGrid`, `Card` | Show cards in columns. The full card is the target of its link. |
| `CodeBlock` | Shows code with a button that copies it. It is also the `pre` component of an MDX page. |
| `ScrollTable`, `MarkdownTable` | Put a table in a box that scrolls. `MarkdownTable` is the `table` component of an MDX page. With it and `CodeBlock`, a site does not need `rehypeScrollCue`. |
| `SectionSidebar`, `TableOfContents`, `PageFooter` | Show the pages of a section, the headings of a page, and the file to edit with the previous and the next pages. |
| `mountApp`, `routePathOf` | Change a prerendered page to the live app with no flash. Refer to the next section. |
| `getHandoffState`, `subscribeHandoff` | Give the state of this change (`none`, `pending` or `done`) for `useSyncExternalStore`. |
| `ErrorBoundary` | Shows a fallback for the part of the page that fails, and keeps the rest of the page. Refer to the section about errors below. |
| `memoizePromise`, `memoizePromiseByKey` | Load a file or a module one time, and try again after a rejection. |
| `Callout`, `Tabs`, `Tab` | Show a note, a caution or a warning, and tabs that obey the WAI-ARIA pattern of tabs. |
| `REACT_TOKENS` | Gives the tokens that `react.css` reads, with the value that it uses when the site does not set the token. |

### The frame and the design of a site

Four stylesheets have the design of a docs site. Import them in this order, and then the stylesheet of the site:

```ts
import "@mark1russell7/site-pages/tokens.css";
import "@mark1russell7/site-pages/base.css";
import "@mark1russell7/site-pages/scroll-cue.css";
import "@mark1russell7/site-pages/react.css";
```

| Stylesheet | Contents | Cascade layer |
| --- | --- | --- |
| `tokens.css` | One set of colors with a light and a dark value, one type scale, the spaces, the radii and the shadows. | `sp-tokens` |
| `base.css` | The styles of the elements, the focus ring, the buttons and the text of a page (`prose`). | `sp-base` |
| `scroll-cue.css` | The cue of a code block or a table that scrolls. | none |
| `react.css` | The styles of the parts. | none |

A rule of the site wins over each rule in a layer. So a site keeps its own color with one line for each theme:

```css
:root { --color-accent: #7a2e8e; }
:root[data-theme="dark"] { --color-accent: #d6a2e4; }
@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { --color-accent: #d6a2e4; } }
```

The frame of a page needs only the data of the site:

```tsx
<SiteShell
  head={<SiteHead name="My library" items={[{ href: "/docs", label: "Docs" }]} tools={<ThemeToggle />} />}
  footer={<SiteFooter links={[{ href: `${import.meta.env.BASE_URL}llms.txt`, label: "llms.txt" }]}>MIT license.</SiteFooter>}
>
  <DocsPage title={page.title} sidebar={<SectionSidebar label="Docs" items={items} />} toc={<TableOfContents entries={headings} />}>
    <Content components={{ pre: CodeBlock, table: MarkdownTable }} />
  </DocsPage>
</SiteShell>
```

The parts obey these rules, and tests hold each one:

- The head has the height of the token `--header-height` at each width. No script measures it, so the page does not move at the load.
- Each text has a contrast of 4.5 to 1 or more, in the light and the dark theme.
- Each control shows a focus ring for the keyboard.
- On a touch screen, each target is 44 px or more.

### The copies of the parts in a site

A site that has a copy of a part does not get the corrections of the part. This query lists the rules and the components of a site that are copies, each with its size in bytes. It is in the repository, not in the npm package:

```sh
node src/copies/main.ts my-site=../my-site/src
```

With `--check`, the command fails when a site has a copy.

### The rules of the parts

`TableOfContents` has the property `form`. The form `auto` is a box on a narrow screen and a column on a wide screen. The form `column` or `box` is the same at each width.

A build that reads the content files with no registry uses `fallbackTitle` for a page with no title.

Each class of `react.css` starts with `sp-`. Set each token of `REACT_TOKENS` for the light and the dark themes of the site.

The rules of `react.css` have no cascade layer. Each selector starts with the class of its part, so the global rules of a site do not change the parts:

| Rule of the site | Example | Result |
| --- | --- | --- |
| An element rule | `a { color: inherit }`, `button { color: inherit }`, `p { margin: 0 }` | The kit wins. |
| An element rule with a state | `a:hover { color: red }` | The kit wins. |
| A content class and an element | `.prose p { margin: 2rem 0 }` | The kit wins in a callout and a tab panel. |
| A class on the root of a part, with the property `className` | `.sidebar { padding: 0 }` | The site wins when its stylesheet comes after `react.css`. |
| A class and the class of an element in a part | `.sidebar .sp-sidebar__link { color: red }` | The site wins when its stylesheet comes after `react.css`. |

Import `react.css` before the stylesheet of the site. To put the kit in a cascade layer of the site, import it with `@import "@mark1russell7/site-pages/react.css" layer(kit);`.

The sidebar marks the page of the path with or without a `/` at the end. Thus the path `/docs/start/` marks the page `/docs/start`.

### From the prerendered page to the live app

`staticSitePlugin()` saves the HTML of each page in its root element. A plain `createRoot(root)` removes that HTML at once, and the reader sees an empty page until the app is ready. `mountApp()` prevents this flash:

```tsx
import { mountApp, routePathOf } from "@mark1russell7/site-pages/react";

const route = routePathOf(location.pathname, import.meta.env.BASE_URL);
const { element, options } = mountApp(root, route, { query: location.search });
createRoot(element, options).render(<App />);
```

- The app renders into a hidden element next to the root. That element replaces the root when no element matches `loadingSelector` and the DOM is quiet for 100 ms.
- Give the attribute `data-loading` to each placeholder of code or data. The build waits for the same attribute.
- The page keeps its scroll position. The element with the focus gives the focus to the same element of the app.
- With the HTML of another route, or with a query, the app renders into the root at once. The build has no HTML for a query.
- After 10 seconds (`timeoutMs`), the app shows also when an element still loads.
- The performance measure `site-pages:handoff` has the time of the change. Its `detail` has the route and the cause: `quiet`, `settled` or `timeout`.

### The errors and the loads of a page

`ErrorBoundary` holds the render errors of one part of a page. `memoizePromise()` gives the same promise to each render, as `use()` of React needs it. Together they give a page with a button that loads the file again:

```tsx
import { Suspense, use } from "react";
import { ErrorBoundary, memoizePromiseByKey } from "@mark1russell7/site-pages/react";

const loadPage = memoizePromiseByKey((path) => fetchPage(path));

function Page({ path }: { path: string }) {
  return <article>{use(loadPage(path))}</article>;
}

<ErrorBoundary resetKey={path} fallback={(error, reset) => <FailedPage error={error} retry={reset} />} onError={report}>
  <Suspense fallback={<p data-loading="">The page loads.</p>}>
    <Page path={path} />
  </Suspense>
</ErrorBoundary>;
```

- A new `resetKey` clears the error, for example the path of a new page. The function `reset` renders the children again.
- `onError` gets each error one time, with the stack of the components. Use it to write a log record.
- `fallback` and `onError` always get an `Error`. A thrown value of another type is in its field `cause`.
- A rejection of `memoizePromise()` stays for one second, because React reads it at the next render. After that second, the next call starts the load again.
- `reset` drops the rejection at once, so the button of the fallback always starts a new load.
- `memoizePromiseByKey()` keeps one promise for each key, with no limit. Use it for keys that the site knows.

Each optional property of a part and of a provider also takes `undefined`. Thus a class of a CSS module (`string | undefined`) fits with `exactOptionalPropertyTypes`.

The module of a page is a type parameter of the registry. An MDX site gives the type of its compiled modules, and the entry needs no MDX types.

## The MDX pages of a docs site

The entry `@mark1russell7/site-pages/mdx` has the build tools of MDX pages for `vite.config.ts`. It imports no Vite, no MDX and no unified. The site gives its own compiler, so the site owns the versions.

```ts
import { join } from "node:path";
import { createProcessor } from "@mdx-js/mdx";
import mdx from "@mdx-js/rollup";
import rehypeShiki from "@shikijs/rehype";
import rehypeAutolinkHeadings from "rehype-autolink-headings";
import rehypeSlug from "rehype-slug";
import remarkFrontmatter from "remark-frontmatter";
import remarkGfm from "remark-gfm";
import remarkMdxFrontmatter from "remark-mdx-frontmatter";
import { contentSearchIndex, mdxFrontmatterPlugin, mdxPagePlugin, mdxPlugins, searchIndexPlugin } from "@mark1russell7/site-pages/mdx";

const { remarkPlugins, rehypePlugins, treeOptions } = mdxPlugins({ remarkFrontmatter, remarkMdxFrontmatter, remarkGfm, rehypeSlug, rehypeAutolinkHeadings, rehypeShiki });

export const plugins = [
  mdxFrontmatterPlugin(),
  mdxPagePlugin(mdx({ remarkPlugins, rehypePlugins })),
  searchIndexPlugin((root) => contentSearchIndex(join(root, "content"), (last) => createProcessor(treeOptions(last)))),
];
```

Each page module exports its component, its `frontmatter` and its headings as `toc`. The site can do more with the lists:

- Without `rehypeShiki`, the code blocks have no colors. The options `languages` and `themes` change the languages and the themes.
- The option `mermaid: false` is for a site with no component `Mermaid`.
- The option `anchorClass` gives the class of the link of a heading. The default is `heading-anchor`.
- To add a plug-in, make a new list: `rehypePlugins: [...rehypePlugins, rehypeScrollCue]`.

| Export | What it does |
| --- | --- |
| `mdxPlugins(packages, options)` | Gives the remark and rehype lists of a page, and the lists of the compiler for the search index. |
| `mdxFrontmatterPlugin()` | Serves `page.mdx?frontmatter`: a small module with only the frontmatter. A registry imports it, so each page stays in its own chunk. |
| `mdxPagePlugin(compiler)` | Gives each `.mdx` file to the compiler of the site. It leaves out `?frontmatter` and `?raw`. |
| `extractFrontmatter(source)`, `isFrontmatterRequest(id)`, `isRawRequest(id)` | Read the YAML block of a source, and know the two requests. |
| `rehypeExportToc()`, `collectToc(tree)`, `tocExportNode(name, entries)` | Export the `h2` and `h3` headings of a page as `toc`. `TableOfContents` of the React kit shows them. |
| `remarkMermaid()`, `replaceMermaidFences(tree)`, `parseFenceMeta(meta)` | Change a `mermaid` code fence into the component `Mermaid` of the site. |
| `readContentFiles(contentDir)` | Reads each page of the content folder: its route, its section, its frontmatter, its problems and if it is a draft. |
| `contentSearchIndex(contentDir, createProcessor, options)` | Makes the search index of the content folder with no draft. |
| `searchIndexPlugin(build)` | Serves `virtual:search-index`: the title, the headings and the text of each page. |
| `searchEntry(page, tree, limits)`, `pageText(tree)`, `searchText(text, limits)`, `readPageTrees(createProcessor, sources, read)` | Make the entry of a page from its HTML tree, so the headings have the `id` values of the page. |
| `CODE_THEMES`, `CODE_LANGUAGES` | Give the light and dark themes and the languages of the code blocks to Shiki. |
| `codeTokenLines(lines)` | Makes the tokens of Shiki small, so a page shows highlighted code with no Shiki in the browser. |

### The port of a browser test

The constant `BROWSER_API` of `@mark1russell7/site-pages/vite` is the address where the browser API server of Vitest starts its search for a port. Give it to the option `browser.api`. Vite takes the next port when a program holds the port, so two test runs on one computer do not stop each other. Do not set `strictPort`.

## The response explorer

The entry `@mark1russell7/site-pages/explorer` shows a measured response in the browser. A visitor chooses a measure, varies one or two dimensions, and holds or facets the others. The view shows the measured points, the fitted curve or surface, and its held-out error in plain words. The record has the format `response-records/1` of `@mark1russell7/rigor-statistics`.

```ts
import { mountExplorer } from "@mark1russell7/site-pages/explorer";
import "@mark1russell7/site-pages/explorer.css";
import record from "./record.json";

mountExplorer(document.getElementById("chart")!, record, { initial: { x: "boxes" } });
```

| Argument | Use |
| --- | --- |
| `host` | The element for the explorer |
| `recordJson` | The record, as JSON text or as parsed data |
| `options.initial` | The first measure, axes, panels, series and held values. For example, `{ x: "boxes", series: "strategy" }` compares the strategies in one chart. The explorer corrects a value that does not apply. |
| `options.budgetMs` | The time limit of one surface, in milliseconds. The default is 50. |
| `options.now` | The clock, for tests |

`mountExplorer` gives a handle: `state()` reads the current state, and `destroy()` removes the view.

The explorer obeys these rules:

- **A bad record.** The explorer reads a record only through `parseResponseRecord`. It shows each fault with its path, and it does not throw.
- **Conditions.** A dimension with `when` has its parent at a level inside `when`. The controls disable a choice that a view refuses, and they tell why.
- **Series.** The control "Compare" takes one categorical dimension with 8 levels or fewer, and one chart then has a line for each level. The legend names each series by its color, its dash and the form of its points, so a reader needs no color. A level keeps the three in each view. The cursor reads all the series at one place, and the table of numbers puts them together. On an axis of levels, the series stand side by side. A surface has no series.
- **Held values that do not apply.** A held dimension whose parent is at an other level goes in one closed fold, after the held values that change the view. The fold tells their count, and it stays open or closed when the view changes.
- **The band.** The band shows `low` to `high`. It fades with the distance from the nearest measured point.
- **The time of a surface.** The field `nearest` reads each point at each place. So `planSteps` bounds the grid from the point count before the call. After a surface that passes the budget, `nextStepsCap` makes the next grid smaller.
- **A table model.** A table model has no smooth surface, so the view shows cells.
- **No model.** A measure with no valid model shows only the points, and the view says so.

The view draws SVG, and it needs no framework, no font and no script from another server. It reads the tokens of a site when they exist, and it has its own colors for the light and the dark scheme. The keyboard reaches each control, and the arrow keys move a cursor on a chart. "Show the numbers" opens a table of the values.

The entry also exports the pure core, for a site with its own view. These functions are `settle`, `viewOf`, `axisChoices`, `facetChoices`, `seriesChoices`, `holdControls`, `setMeasure`, `setAxis`, `setFacet`, `setSeries`, `setHold`, `planSteps`, `nextStepsCap`, `openRecord` and `numberTable`.

## The site config of a workflow

The command `site-pages config` reads `.github/site.json`, checks each value, and writes the outputs `config` and `source` of a workflow step. It has no options and reads the environment. `site-pages config --help` gives the variables.

```yaml
- id: config
  env:
    INPUTS: ${{ toJSON(inputs) }}
  run: pnpm exec site-pages config
```

A repository with no such file gets the values of `INPUTS`. A wrong file or a wrong input gives exit code 1 and an annotation with the reason.

## A GitHub Pages workflow

This workflow builds the site, adds the two pages, and deploys. It also starts every 3 hours, so the status page stays current without a push. A scheduled run builds the newest commit of `main` that passed CI.

```yaml
name: Pages

on:
  workflow_run:
    workflows: [CI]
    types: [completed]
    branches: [main]
  schedule:
    - cron: "17 */3 * * *"
  workflow_dispatch:

permissions:
  contents: read

concurrency:
  group: pages
  cancel-in-progress: false

jobs:
  build:
    if: >-
      github.event_name != 'workflow_run' ||
      (github.event.workflow_run.conclusion == 'success' && github.event.workflow_run.event == 'push' &&
       github.event.workflow_run.head_branch == github.event.repository.default_branch)
    runs-on: ubuntu-latest
    # Read access only: the status page reads the pull requests, the issues and their checks.
    # A scheduled run reads the runs of CI to find the newest commit that passed.
    permissions:
      contents: read
      issues: read
      pull-requests: read
      checks: read
      statuses: read
      actions: read
    steps:
      - name: Select the commit
        id: commit
        env:
          GH_TOKEN: ${{ github.token }}
          EVENT: ${{ github.event_name }}
          RUN_SHA: ${{ github.event.workflow_run.head_sha }}
        run: |
          if [ "$EVENT" = "schedule" ]; then
            sha=$(gh api "repos/$GITHUB_REPOSITORY/actions/workflows/ci.yml/runs?branch=main&event=push&status=success&per_page=1" --jq '.workflow_runs[0].head_sha // empty')
          else
            sha="${RUN_SHA:-$GITHUB_SHA}"
          fi
          if [ -z "$sha" ]; then echo "::error::No commit of main passed CI."; exit 1; fi
          echo "sha=$sha" >> "$GITHUB_OUTPUT"
      - uses: actions/checkout@v7
        with:
          ref: ${{ steps.commit.outputs.sha }}
          fetch-depth: 0 # the tags and the history give the release dates
          persist-credentials: false
      - uses: pnpm/action-setup@v6
      - uses: actions/setup-node@v7
        with:
          node-version: 24
          cache: pnpm
      - run: pnpm install --frozen-lockfile
      - run: pnpm build # the build of the site, into dist/
      - run: pnpm exec site-pages build --out dist --roadmap docs/ROADMAP.md
        env:
          GITHUB_TOKEN: ${{ github.token }}
      - uses: actions/upload-pages-artifact@v5
        with:
          path: dist

  deploy:
    needs: build
    runs-on: ubuntu-latest
    permissions:
      pages: write
      id-token: write
    environment:
      name: github-pages
      url: ${{ steps.deployment.outputs.page_url }}
    steps:
      - id: deployment
        uses: actions/deploy-pages@v5
```

The token of the build job has read access only. The status page needs `contents`, `issues` and `pull-requests`. The check states need `checks` and `statuses`. The scheduled run needs `actions` to find the commit. Only the deploy job can write to Pages.

The package operates in Node.js 22 or later. The license is MIT.
