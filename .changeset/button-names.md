---
"@mark1russell7/site-pages": minor
---

The name of each shared button contains the text that the button shows. A person who controls the page by voice can then say that text.

- `setupTheme` gives the theme button the name "Theme: light. Select to change." The name was "Color theme: light. Select to change." The new function `themeButtonName` gives the same name to a button that a site draws itself.
- The new function `setupSearchButton` adds the shortcut keys to the name of a search button, for example "Search Ctrl K". The search button of Starlight needs it.
- The React kit has the new component `SearchButton`.
- From 2027-01-25 (`LABELS_FAILS_FROM`), the site check fails a control whose label leaves out its visible text. Before that day, it only reports the control. A site sets `sitePages.labels` in its `package.json` to choose its mode.
