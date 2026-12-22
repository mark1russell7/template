---
"@mark1russell7/site-pages": patch
---

`site-pages check` can measure the first page on a slow phone. It gives the first paint, the time from a press on a link to the next page, and the performance marks of the page. Set `sitePages.slowPhone` in `package.json`, or give `--slow-phone <rounds>`. The times do not fail the check. The level is PATCH: before 1.0.0, a new option that is off by default raises PATCH.
