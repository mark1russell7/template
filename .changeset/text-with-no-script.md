---
"@mark1russell7/site-pages": minor
---

The command `site-pages check` reads the HTML that the server sent for each page, before a script changes it. It finds a page with no `h1` or with less than 200 characters of text. A search robot, a link preview and a reader app often start no script, and they read only that text. The check reports such a page before 2027-01-15, and it fails the first view of the page from that day. This is a MINOR because the default starts to fail a site.

- The field `sitePages.noScript` or the option `--no-script` gives the mode: `fail`, `report` or `off`.
- The option `--no-script-chars` changes the floor of 200 characters.
- New exports: `noScriptText`, `noScriptProblems`, `NO_SCRIPT_MIN_CHARS` and `NO_SCRIPT_FAILS_FROM`.
- `hasIconLink` no longer counts a link in a comment, a script or a template, because the browser does not read it. It reads a ">" in a quoted value as a part of the value.
