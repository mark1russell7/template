---
"@mark1russell7/conventions": patch
---

The new rule `release-check-in-ci`: a public repository that publishes a package starts the release check on each pull request.

A repository with a `release.yml` and a published package has the check on a pull request. It calls `reusable-ci.yml`, or it uses the action `release-check` in a job. The input `release-check: false` is a break. The rule warns until 2027-01-12. PATCH: a new rule that warns first, before 1.0.0.
