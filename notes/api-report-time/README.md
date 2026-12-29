# The time of the API report, before and after the form 2

The patch `workflow.patch` adds the workflow `.github/workflows/api-report-time.yml`. A person starts it by hand. It is not a gate.

The workflow measures the largest report of `mark1russell7/client`, `packages/client` with 2379 exports. It uses the version `0.7.4` from npm and the version of the branch.
The script `scripts/api-report-time/main.ts` starts each command in a fresh process, and it turns the order of the arms in each round. The summary of the run has the table, and the artifact has each time.

## How to use it

1. Apply the patch with `git apply notes/api-report-time/workflow.patch`.
2. Merge it to `main`, because GitHub starts a workflow by hand only when `main` has it.
3. Start the workflow on the branch that you want to measure.
4. Remove this folder, the script and the workflow after the numbers are in the pull request.

## What the arms are

| Arm | What it does |
|---|---|
| `check, old version` | The version `0.7.4` compares the report with the build. |
| `check, new version` | The new version does the same with a report of the form 1, and with one of the form 2. |
| `semver, old version` | The version `0.7.4` compares the report with the report at the base. |
| `semver, new version` | The new version does the same with a report of the form 1, and with one of the form 2. |
| `semver --self` | The new version compares the report with itself. |

The script only gives the times. It has no limit, because no run in CI gave a number yet.
