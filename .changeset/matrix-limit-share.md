---
"@mark1russell7/conventions": patch
---

The rule `runner-budget` takes the largest `max-parallel` of a matrix from the runners of the owner. The limit is 15% of them, thus 6 of 40 and 9 of 60, and the smallest limit is 3. The new option `matrixShare` sets the share. A `maxParallel` above 0 stays a fixed limit, and its default is 0. A workflow with `max-parallel: 3` still passes.
