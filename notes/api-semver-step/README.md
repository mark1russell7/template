# The semver gate in the shared CI

The command `api-report semver` compares the version bump of a pull request with the change of its API reports. No workflow starts it today. The patch `template.patch` adds the step "Version bump of the API change" to the job `checks` of `reusable-ci.yml`.

The patch changes a workflow file, so a person applies it:

1. Start `git apply notes/api-semver-step/template.patch` in the root of this repository.
2. Make sure that the day `FAILS_FROM` of the step is at least 14 days after the merge. The same day is in `CI.md`.
3. Start `node --test scripts/workflows/api-report-semver.test.ts`.
4. Remove this folder in the same commit.

What the step does:

- It starts on a pull request, in the first cell of the matrix, after the scripts. A repository whose `check:api` does not start `api-report` sees no change.
- A removed export with a PATCH bump from 1.2.0 fails the step. The error names the package, and the log names the export.
- Before the day `FAILS_FROM`, the step gives a warning. Thus the next move of the pin blocks no open pull request.
- An older `api-report` with no command `semver` gives a notice.

The test starts the real command on a git fixture. With the workflow of today, each test of the file fails, because the step is not there.
