---
"@mark1russell7/site-pages": patch
---

The site config has the new key `site-check-main`: `fail`, `report` or `off`. It tells the shared Pages check what a view with no `main` element, or with an empty one, does. Before, only the field `sitePages.mainText` of `package.json` set it, and such a field changes the npm release of a repository with one package.
