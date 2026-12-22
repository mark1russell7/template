---
"@mark1russell7/conventions": patch
---

`parseWorkflow` gives the runner of each job in the new field `runsOn`: the labels and the group of `runs-on`. The value is null when the job has no `runs-on`. An expression stays as text.
