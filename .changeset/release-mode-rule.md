---
"@mark1russell7/conventions": patch
---

The rule `release-mode`: a release.yml that calls the build of the template has the job `version`, and its jobs publish and tag skip the mode `version`. The fix adds them (`addReleaseMode`). It warns until 2026-12-07.
