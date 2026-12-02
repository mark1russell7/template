---
"@mark1russell7/conventions": patch
---

The rule `release-mode` gives the function `withDrift`: the drift condition of the job `version` in a release.yml, and no other change. `bump-pins.ts` of the template uses it, so that each pin move also gives the condition.
