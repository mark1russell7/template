# The records of the speed gates, one patch for each repository

The programs of four repositories already write a gate record with `writeGateRecord`. Their jobs give no folder, so nothing is kept. Each patch here puts the action `gate-record` before the gate step and after it (refer to `CI.md`, "The records of a gate run").

Each patch changes only files of `.github/workflows/`. The patches do not depend on each other, and each one comes from `main` of 2026-12-24.

To apply a patch:

1. Go to a clean checkout of `main` of that repository, and make a branch.
2. Start the command of the table.
3. Commit the change and open a pull request.
4. After the merge of the last patch, remove this folder from the template.

| Repository | Workflows | Command |
| --- | --- | --- |
| `mark1russell7/algebra` | `bench.yml`, `bench-bigfloat.yml`, `bench-expression.yml`, `bench-integer.yml`, `bench-polynomial.yml`, `bench-predicates.yml`, `bench-select.yml` | `git apply <template>/notes/gate-records/algebra.patch` |
| `mark1russell7/otel-ts` | `measure-cpu.yml`, `measure-memory.yml`, `measure-prune.yml`, `measure-queries.yml` | `git apply <template>/notes/gate-records/otel-ts.patch` |
| `mark1russell7/geo` | `bench-suite.yml` | `git apply <template>/notes/gate-records/geo.patch` |
| `mark1russell7/system-stack` | `bench.yml` | `git apply <template>/notes/gate-records/system-stack.patch` |

`<template>` is the path of a checkout of this repository.

The conventions rule `gate-record` gives a break for each of these jobs before the patch, and no break after it. To see the result in a run, start the workflow by hand. The run then has an artifact whose name starts with `gate-run`.
