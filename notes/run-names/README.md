# The run name of each workflow that a pull request starts

One commit can start a workflow two times, for example from a push and from a change of the base branch. The two runs then have the same name in the list. GitHub does not give the action of a run in its API.

The workflows `ci.yml` and `security.yml` have the action of the event in `run-name`. The patch `template.patch` gives the same line to the other workflows that a pull request starts: `actions-test.yml`, `homes-npm.yml`, `queue.yml`, `site-audit.yml`.

The patch also adds the test `scripts/workflows/run-names.test.ts`. It fails when such a workflow has no action in its run name. Without the lines of the patch, this test fails.

A change of a workflow file needs a person with that right. In a clean checkout of `main`, start `git apply notes/run-names/template.patch`. Then start `node --test scripts/workflows/run-names.test.ts` and open a pull request. Remove this folder after the merge.
