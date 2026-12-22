---
"@mark1russell7/conventions": patch
---

`ParsedJob` has the new field `maxParallelExpression`: true when an expression gives `strategy.max-parallel` or the full `strategy`. Thus a reader tells an unknown limit apart from no limit. `maxParallel` stays `null` in both cases.
