---
"@mark1russell7/site-pages": patch
---

`site-pages nav` can read a large site. When the folder of `--out` has more HTML files than `--browser-pages` (default: 100), the crawl reads the HTML of each page that a link reaches. Thus it finds a page with no bar, a link to a missing page and a page too far from home on each page.

The browser opens one page of each kind and a part of the others. A kind with no page in the browser is a no-read, and it fails the crawl. Before, the crawl opened each page in the browser, and a site with 4000 pages did not end in the time of its job. A smaller site has no change. PATCH: a new option, before 1.0.0.
