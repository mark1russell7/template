---
"@mark1russell7/site-pages": minor
---

`site-pages check` fails a site from 2027-01-25 when its `404.html` has no `noindex` rule, no title or the title of the home page. Before that day, it only reports the problem. This changes a default, thus the version is a MINOR. The page that `staticSitePlugin` writes by default passes. The field `sitePages.notFound` of package.json keeps the value of the site: `"fail"`, `"report"` or `"off"`.
