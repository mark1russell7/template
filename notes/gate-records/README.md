# The records of the speed gates, two patches that wait

Each bench of `algebra` and `geo` writes a gate record with `writeGateRecord`. The jobs give no folder, so nothing is kept. Each patch puts the action `gate-record` before the gate step and after it (refer to `CI.md`, "The records of a gate run"). It changes only files of `.github/workflows/`.

The patches come from `main` of 2026-12-31: `algebra` at `4b8cd65` and `geo` at `63dd8dd`. They do not depend on each other. They replace the earlier patches of the two repositories.

| Repository | Workflows | Breaks of the rule `gate-record` before | After | Command |
| --- | --- | --- | --- | --- |
| `mark1russell7/algebra` | `bench.yml`, `bench-bigfloat.yml`, `bench-expression.yml`, `bench-integer.yml`, `bench-polynomial.yml`, `bench-predicates.yml`, `bench-select.yml` | 7 | 0 | `git apply <template>/notes/gate-records/algebra.patch` |
| `mark1russell7/geo` | `bench-suite.yml` | 1 | 0 | `git apply <template>/notes/gate-records/geo.patch` |

`<template>` is the path of a checkout of this repository. To apply a patch:

1. Go to a clean checkout of `main` of that repository, and make a branch.
2. Start the command of the table.
3. Commit the change and open a pull request.
4. After the merge of the two patches, remove this folder from the template.

The upload steps of `algebra` have a name. The monthly study uses two bench workflows with the same job id. With no name, the record of one bench replaces the record of the other. The suites of `geo` need no name, because each suite has a workflow file of its own.

## How a record gets to a reader

A reader takes the newest artifact with a name that starts with `gate-run`, of `main`. Thus a merge is not sufficient, and a bench must run on `main` after it:

- `algebra`: start one bench by hand on `main`. If not, the monthly study starts on the days 4 and 18.
- `geo`: a push to `main` that changes a file of a suite starts its bench. You can also start it by hand.

## The repositories that are done

On 2026-12-31, the newest 300 artifacts of `coeval`, `otel-ts`, `collections`, `client`, `system-stack` and `sqlite` have a gate record from `main`. Their patches are gone from this folder.
