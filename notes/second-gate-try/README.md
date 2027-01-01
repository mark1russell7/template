# The second try of a speed gate, on the main branch of 2027-01-01

Pull request 434 adds the shared workflow `reusable-gate.yml`. It starts a gate again on a different runner after a no read. The branch has conflicts with `main`. The patch `workflow.patch` has the work of that pull request on `main` at `a03c7b68`. A worker session does not change a workflow file, so the change is a patch here.

## What is different from the pull request

- The pins of the actions are the pins of the other shared workflows on `main`.
- The input `install` is true or false. The install uses the action `pnpm-install`, because the rule `pnpm-install` fails from 2027-01-11.
- The first try writes to the step summary why the second try does not start. The rule `skip-says-why` asks for it from 2027-01-11.
- The three test jobs in `actions-test.yml` follow the job plan, and `job-plan.test.ts` has them.
- The test `gate-attempt.test.ts` reads the workflow with the one reader of conventions.
- The version of `@mark1russell7/conventions` does not change. A changeset gives its next patch version.

## Proof on a clone

These tests pass with the patch: `job-plan.test.ts`, `one-reader.test.ts`, `gate-attempt.test.ts` and `gates.test.ts`. The conventions check finds nothing in the files of the patch. No run on GitHub exists. The jobs `gate-once`, `gate-again` and `gate-check` give it on the first pull request with the patch.

## How to apply it

```sh
git apply notes/second-gate-try/workflow.patch
node --test scripts/workflows/gate-attempt.test.ts scripts/workflows/job-plan.test.ts
git rm -r notes/second-gate-try
```

Put the patch on the branch of pull request 434. Or merge the patch first, and then close that pull request.

## The first user

The repository `mark1russell7/vex` uses the workflow after the merge. Its job for the speed gate uses `reusable-gate.yml` at the commit of the merge. The gate command writes `pass`, `block` or `no-read` to the file `$GATE_VERDICT_FILE`, one line for each gate.
