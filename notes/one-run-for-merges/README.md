# One run for a row of merges

The workflows of the template give each commit of `main` its own concurrency group. Thus each merge of a batch starts a full run. The patch here gives the pushes of `main` one group (refer to `CI.md`, "One run for a row of merges").

The patch changes only files of `.github/workflows/`: `ci.yml`, `security.yml` and `homes-npm.yml`. It comes from `main` of 2026-12-24. `actions-test.yml` keeps its group, because each run examines only the files of its own push.

To apply the patch:

1. Go to a clean checkout of `main` of this repository, and make a branch.
2. Start `git apply notes/one-run-for-merges/template.patch`.
3. Remove the folder `notes/one-run-for-merges`.
4. Commit the change and open a pull request.

In each other repository, `pnpm exec conventions fix` writes the same change after the update of `@mark1russell7/conventions`.

To see the result, merge two or more pull requests in a row. The list of the runs of `CI` on `main` then shows one run in progress and one run that waits.
