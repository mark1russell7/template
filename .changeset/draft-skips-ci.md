---
"@mark1russell7/conventions": patch
---

The new rule `draft-skips-ci` finds a workflow of a private repository that starts a job for a draft pull request. It also finds a workflow with no type `ready_for_review`. A private repository pays for the minutes of each job, and GitHub does not merge a draft. `conventions fix` writes the types and the conditions. The rule skips a public repository. The option `visibility` tells the visibility on a computer. The rule warns first, and it fails from 2027-01-15.

The functions `evaluateExpression` and `mayRun` take the values that the caller knows (`KnownContext`). They also decide `unknown && false` and `unknown || true`.
