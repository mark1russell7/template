---
"@mark1russell7/api-report": patch
---

A new kind of failure of `check`, `update` or `semver` can have a day `failsFrom` in `FAILURE_KINDS`. Before that day, the failure is a warning with its day, and the command passes. A test holds the rule that each new kind has a day. No kind of today has a day, so the results of today do not change.
