---
"@mark1russell7/site-pages": patch
---

The slow phone pass of `site-pages check` can be a gate, and it can time a moving picture.

- The field `limits` of `sitePages.slowPhone` names a file with budgets and the numbers of earlier runs. The pass then measures two arms of the same build. A time above its limit fails the check, and a run with too much noise cannot decide.
- The field `frame` gives the time of the main thread for one frame, after a focus and a key press.

With no new field, the pass does not change. PATCH: new optional fields, before 1.0.0.
