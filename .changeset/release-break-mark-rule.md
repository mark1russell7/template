---
"@mark1russell7/conventions": patch
---

The new rule `release-break-mark` finds a release section that is a break by the version rule and has no break mark. The marks are the heading `### Breaking` and the words "has breaking changes". The rule uses `changelogFaults` of `@mark1russell7/site-pages`, so a release page and the rule agree. By default it reads the newest section of each changelog, so no old section needs a rewrite. The options are `from` (the oldest version to read) and `fixedGroup`. The rule warns until 2027-01-18.
