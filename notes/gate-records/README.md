# The records of the speed gates, one patch for each repository

Two kinds of patches are here:

- The programs of four repositories already write a gate record with `writeGateRecord`. Their jobs give no folder, so nothing is kept. Each patch puts the action `gate-record` before the gate step and after it (refer to `CI.md`, "The records of a gate run"). It changes only files of `.github/workflows/`.
- A program of `coeval` and a program of `collections` write only the gate line. Their patches add the record to the program. The job of `coeval` already has the action, and the patch of `collections` adds it.

The patches do not depend on each other. The patches of `algebra`, `geo` and `system-stack` come from `main` of 2026-12-24. The other three come from `main` of 2026-12-25 (`otel-ts` `082ee07`, `coeval` `2976fca`, `collections` `165545d`).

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
| `mark1russell7/coeval` | no workflow: `packages/core/bench/regions.ts` | `git apply <template>/notes/gate-records/coeval.patch` |
| `mark1russell7/collections` | `bench.yml`, and `packages/collections/bench/report.ts` | `git apply <template>/notes/gate-records/collections.patch` |

`<template>` is the path of a checkout of this repository.

The conventions rule `gate-record` gives a break for each of these jobs before the patch, and no break after it. To see the result in a run, start the workflow by hand. The run then has an artifact whose name starts with `gate-run`.

## The repositories with no patch

- `sqlite`: `packages/sqlite/bench/trace-cost.ts` writes only the line. Its lockfile has version 0.2.66 of `@mark1russell7/rigor-bench`, and `writeGateRecord` is in version 0.3.34 or later. Raise that package first.
- `client`: its draft pull request 1170 has the records and a patch of the workflows.
- `system-stack`: its pull request 369 also has the change of `bench.yml`. After its merge, do not apply the patch here.
