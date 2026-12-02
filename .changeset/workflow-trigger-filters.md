---
"@mark1russell7/conventions": minor
---

The result of `parseWorkflow` has the new field `filters`: the filters of each event of `on` that has one. The keys are `paths`, `paths-ignore`, `branches`, `branches-ignore`, `tags` and `tags-ignore`, each with its patterns. A probe can then tell if a change of a file starts a workflow. The export `FILTER_KEYS` lists the keys, and the type `TriggerFilters` is the filters of one event. The type needs the field, so code that makes its own `ParsedWorkflow` values adds it.
