# The ratchet of the functions in the shared CI

The patch `workflow.patch` adds the job `ratchet` to `.github/workflows/reusable-ci.yml`. The job starts the action `ratchet` of the public repository `metrograph-labs/codeatlas` on each pull request. A worker session does not change a workflow file, so the change is a patch here.

## What the job does

- It compares the functions of the changed files with the merge base of the pull request.
- It fails when a new function is over a limit. The limits are 15 for the cognitive complexity, 20 for the cyclomatic complexity and 4 for the nesting depth.
- It fails when the total excess of the repository rises.
- It needs no install of the repository.
- It also starts on a dispatched run of a pull request. The job `pull` then gives the base.

The patch has three parts: the workflow, the text of `CI.md`, and the test `scripts/workflows/ratchet-job.test.ts`. The test fails when the job is not there, or when its mode is not `fail` by default.

## Proof on a clone of this repository

These two commits were on a clone of `main` at `a03c7b68`. The action examined each of them on 2027-01-01.

| Commit | Exit code | Change of the cognitive excess |
| --- | ---: | ---: |
| One small new function | 0 | 0 |
| One new function with a cognitive complexity of 480 | 1 | +465 |

No run of the job on GitHub exists. The first pull request after the merge of the patch gives it.

## How to apply it

```sh
git apply notes/ratchet/workflow.patch
node --test scripts/workflows/ratchet-job.test.ts
git rm -r notes/ratchet
```

## Before you apply it

- The job adds one job to each pull request of each repository that uses the shared CI.
- On 2027-01-01, 1 of 66 public repositories has the ratchet in a check that a merge needs. With the patch at the pin of each repository, 62 of 66 have it.
- These four repositories do not get it from the shared CI: `grafana-infra`, `runner-gate-test`, `wirelab` and `capacity`. Their patches are in the folder `notes/ratchet` of `metrograph-labs/codeatlas`.
- In a replay of 102 past changes of 8 repositories, 55 changes break a rule. For a slow start, a repository can set the input `ratchet: warn`. Then the job shows its findings and passes.
