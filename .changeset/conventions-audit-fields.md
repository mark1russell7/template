---
"@mark1russell7/conventions": patch
---

The parser reader parseWorkflow gives two new fields: `with` of each job and each step (the inputs of the called workflow or action) and `run` of each step (its shell script). The audit of the conventions check reads them. PATCH: new fields, and each old field stays the same.
