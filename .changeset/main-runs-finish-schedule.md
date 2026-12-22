---
"@mark1russell7/conventions": patch
---

The rule `main-runs-finish` reads a workflow that starts on `schedule`. A scheduled run is a run of the default branch, and `cancel-in-progress: true` lets a run by hand or the next scheduled run cancel it. The fix writes the condition that cancels only the run of a pull request. The rule does not examine the concurrency group of such a workflow. A break of a workflow that starts only on `schedule` is a warning until 2027-01-11.
