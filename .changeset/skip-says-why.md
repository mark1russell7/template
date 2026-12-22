---
"@mark1russell7/conventions": patch
---

Two new rules find a green run that did no work. Each rule warns until 2027-01-11.

- `skip-says-why` finds a job that a green run can skip with no word in a step summary. The cause of the skip is an output, an input of a called workflow or a variable.
- `window-gate` finds a workflow that follows a run and takes the records of a time window. The correct read is by the id or the commit of the run.
