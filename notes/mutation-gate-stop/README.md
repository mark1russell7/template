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

- The command of the step Gate stops after 10 minutes. The limit of the job stays at 15 minutes.
- A stopped command gives an error with the title "Mutation gate: no verdict", and the job fails.
- The job also fails with the input `report-only`, because a stopped gate gives no score to report.
- A command that ends keeps its verdict.

GitHub then sends its notice of a failed run on the same day.

## The limits of the change

- The setup of the job has 5 minutes. If the setup takes longer, GitHub cancels the job as before.
- The exit code 137 also comes from a process that the system stopped for its memory. The job then fails too, but its message names the time limit.
- A caller gets the change only after it moves its pin of `reusable-mutation.yml`.

## The proof

The test starts the real step with a command that does not end. With no patch, 3 of its 4 tests fail. With the patch, the 4 tests pass.
