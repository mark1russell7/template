---
"@mark1russell7/conventions": minor
---

The new rule `generated-files` reads the registry `generated-files.json` of a repository: each file that a script writes. Git keeps no view, a record is one file for each package, and a record of the whole repository states its end. The rule also finds a file that a script writes and that the registry does not name. The library has the reader of the registry (`parseRegistry`, `registryFaults`) and the reader of the writes of a script (`createWriteReader`). It also has the merge check of the views (`mergeViews`, `mergeProblems`). The rule warns until 2027-01-11.
