# @mark1russell7/site-pages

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
