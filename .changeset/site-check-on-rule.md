---
"@mark1russell7/conventions": patch
---

The new rule `site-check-on`: a repository that deploys a site has `"site-check": true` in `.github/site.json`.

With no such key, the site job of a pull request builds the site and opens no page, so a broken page is green. The rule warns until 2027-01-25, and then it fails. PATCH: a new rule that warns first, before 1.0.0.
