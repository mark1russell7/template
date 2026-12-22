---
"@mark1russell7/conventions": minor
---

The new rule `mutation-plan` reads each workflow that starts on pull requests and calls `reusable-mutation.yml`. No `if` can skip the call on a pull request, and the call gives the input `plan-only`. Without the plan, a new source file in no part of the mutation lane merges green. The rule warns until 2027-01-11.
