---
"@mark1russell7/conventions": patch
---

The new rule `site-check-on`: a repository that deploys a site has `"site-check": true` in `.github/site.json`.

With no such key, the site job of a pull request does not start the page check. A page that is too wide for a phone is then green. The rule warns until 2027-01-25, and then it fails. PATCH: a new rule that warns first, before 1.0.0.
