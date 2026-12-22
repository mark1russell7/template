---
"@mark1russell7/conventions": patch
---

The rule `runner-peak` reads `github.repository` and `github.repository_owner` in a condition. A job that runs only in a different repository counts no runner. Thus a repository from the template does not count the jobs of the template. Five functions take the repository `owner/name` as an optional last parameter: `evaluateExpression`, `groupParts`, `mayRun`, `runsAtOnce` and `giveWaySlots`. The type `PeakOptions` has the new field `repository`.
