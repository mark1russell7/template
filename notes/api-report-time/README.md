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
| `semver, old version again` | The same command a second time. Its difference from the first one is the noise of the run. |
| `semver, new version` | The new version does the same with a report of the form 1, and with one of the form 2. |
| `semver --self` | The new version compares the report with itself. |

The script only gives the times. It has no limit, because no run in CI gave a number yet.

## The reports of two repositories, compared with themselves

The runs used clean clones of the main branches: `mark1russell7/visuals` at `be69983` and `mark1russell7/room-view` at `8b2393f`.
The old version is `0.7.4`. The new version read the reports of the form 2, which it wrote from the build of the same commits.

| Package | Exports | Do not fit, old version | Do not fit, new version |
|---|---|---|---|
| `visuals` | 3072 | 17 | 0 |
| `room-view` | 281 | 12 | 0 |
| `electrical` | 67 | 0 | 0 |

With the committed reports of the form 1, the new version leaves 11 exports of `room-view` with no verdict. Two private types there have the name `Level`, and only the form 2 tells them apart.
To repeat a run, build the repository, then start `api-report update` and `api-report semver --self` with the new version.
