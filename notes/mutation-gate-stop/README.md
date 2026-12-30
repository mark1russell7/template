# A mutation gate that stops at its limit fails

The patch `mark1russell7-template.patch` changes the job `gate` of `reusable-mutation.yml`, its text in `CI.md` and its test. Apply it at the root of the repository:

```sh
git apply notes/mutation-gate-stop/mark1russell7-template.patch
node --test scripts/workflows/mutation-gate-stop.test.ts
```

Then delete this folder in the pull request that applies the patch.

## The fault

GitHub cancels a job at its time limit. A cancelled run is not a red run, so GitHub sends no notice, and the run shows no score. One scheduled run of a lane with 31 selections stopped in this way on 2026-12-28, after 15 minutes and 15 seconds. The gate used an old version of `@mark1russell7/rigor-mutation`.

## The change

- The command of the step Gate stops after 10 minutes. The error has the title "Mutation gate: no verdict", and the job fails.
- The job also fails with the input `report-only`, because a stopped gate gives no score to report.
- A command that ends keeps its verdict.
- Each step of the job has its own time limit. The runner fails a step that comes to its limit, and it does not cancel the job.
- The limit of the job goes from 15 to 32 minutes, above the sum of its steps (30 minutes). The install alone can take 9 minutes, with three tries.

GitHub then sends its notice of a failed run on the same day.

## The limits of the change

- The exit code 137 also comes from a process that the system stopped for its memory. The job then fails too, but its message names the time limit.
- A caller gets the change only after it moves its pin of `reusable-mutation.yml`.

## The proof

The test starts the real step with a command that does not end, and it adds the limits of the steps. With no patch, the tests of the command and of the limits fail. With the patch, the 5 tests pass.
