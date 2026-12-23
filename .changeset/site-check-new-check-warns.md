---
"@mark1russell7/site-pages": patch
---

A new check of `site-pages check` or `site-pages nav` can have a day `failsFrom`. Before that day, its problems are warnings with their day, and the command passes. A test holds the rule that each new check has a day. No check of today has a day, so the results of today do not change.
