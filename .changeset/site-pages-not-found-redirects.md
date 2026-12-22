---
"@mark1russell7/site-pages": minor
---

The page of an unknown path and the pages of folders, for a site of static routes.

- `staticSite` writes `404.html` with its own title and `noindex`. Before, the file was a copy of `index.html`, so a search engine could index each wrong address as the home page. The option `notFoundTitle` sets the title. This changes a default, thus the version is a MINOR.
- The option `redirects` of `staticSite` writes a redirect page for each folder with no page. Thus `/docs/guide/` opens the first page of the folder. `folderRedirects` and `redirectHtml` give the same as plain functions.
- `site-pages check` reads `404.html`. It reports a file with no `noindex` and a file with the title of the home page. The field `sitePages.notFound` or the option `--not-found` makes the report a failure (`fail`) or stops it (`off`).
