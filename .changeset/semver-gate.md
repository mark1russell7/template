---
"@mark1russell7/api-report": patch
---

The command `api-report semver` checks that the version bump of each package fits the change of its public API. A TypeScript check of each changed export tells a break from a change that fits. The functions `classifyReports`, `fitChanges`, `apiLevel` and `checkBump` give the same steps in code.
