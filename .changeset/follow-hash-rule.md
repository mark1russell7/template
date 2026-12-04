---
"@mark1russell7/conventions": patch
---

The rule `follow-hash` finds a source that reads `location.hash` and does not follow the changes of the hash. A second link to the same page in the same tab changes only the hash, and the page does not load again. A page that reads the hash only at its load thus keeps the old view. The fix is `followHash` of `@mark1russell7/site-pages/chrome`. A break is a warning until 2026-12-21.
