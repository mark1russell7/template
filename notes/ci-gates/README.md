# Four changes of the workflow files

This folder has the parts of the CI gates that need a change of a workflow file. The four patches do not depend on each other. To apply one, start `git apply notes/ci-gates/<name>.patch` in the root of this repository. Then start its test file. Remove the patch in the same commit.

Each patch holds its own tests. These tests pass with the patch, and they fail on the old workflow.

## `release-changeset-config.patch`

The filter `paths` of `release.yml` gets `.changeset/config.json`. A change of `ignore` or `privatePackages` in that file can start or end the mode `version`. Today, a push of only that file starts no release run. Thus the versions wait for the next changeset.

The patch edits `release.yml`, so its commit needs a line `Release-Edit: <reason>`. The test file is `scripts/release/release-mode.test.ts`.

## `presets-mutation-runs.patch`

The presets `node`, `node-cjs` and `ts` write a mutation lane into `mutation.json`. The job `presets` of `ci.yml` does not read that lane today. With the patch, the job starts two commands of the job `plan` for each library:

- `rigor-mutation list --runs`: the list must have the new package.
- `rigor-mutation load-check`: the package has no relative path that leaves its folder.

The test file is `scripts/workflows/presets-job.test.ts`.

## `cut-of-a-run-by-hand.patch`

The shared CI gets the input `selection-cut-by-hand`, with the default `false`. With `true`, a run that a person or a tool starts on the branch of an open pull request runs only the selected tests. The record of the selection is already there on such a run. Only the condition of the cut left it out.

A run with no pull request, a push and a schedule still run each test. The test file is `scripts/workflows/selection-cut.test.ts`.

## `mutation-report-path.patch`

The shared mutation workflow joins the working directory and the folder of the package into the path of the report. When both are `.`, the path is `././reports/mutation/`. The action `upload-artifact` refuses a `.` after the first part of a path. With the patch, the step Stryker gives the path with no such part, and the upload reads that output.

The path of each other package does not change. The test file is `scripts/workflows/mutation-report-path.test.ts`.
