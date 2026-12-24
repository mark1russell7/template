# The workflow part of an old pull request

This folder has the one part of the old pull requests that needs a change of a workflow file.

## `data-stamps-base.patch`

The patch is the workflow part of pull request 722. The actions `data-stamps` and `pages-build` already have the input for the base. The patch gives that input to `reusable-pages-check.yml`, with the default `auto`.

With the patch, the check of a pull request fails only on a data stamp fault that the change causes. The deploy and the default branch keep all the rules.

The patch also changes `scripts/workflows/site-config.test.ts`. The test then fails when the workflow does not give the base to `pages-build`.

To apply the patch, start `git apply notes/old-requests/data-stamps-base.patch` in the root of this repository. Then start `node --test scripts/workflows/site-config.test.ts`. Remove this folder in the same commit.
