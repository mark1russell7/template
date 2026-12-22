---
"@mark1russell7/conventions": patch
---

The new rule `security-bumps` writes the fixed version of a transitive package in `pnpm-lock.yaml` (version 9) or `package-lock.json` (version 3), with `conventions fix`. It does so only when each parent range admits the version and the engines and dependencies are the same. Else the break tells the reasons. The rule warns until 2027-01-08. The plan is a set of pure functions: `planPnpmLock`, `planNpmLock` and `parentsToRead`. Each entry of `SHARED_OVERRIDES` has the new field `parentRange`, the range of the parent that refuses the fixed version.
