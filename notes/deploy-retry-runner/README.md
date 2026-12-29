# The test of deploy-retry on a real runner

The patch `actions-test.patch` adds the job `deploy-retry` to `.github/workflows/actions-test.yml`. Apply it at the root of the repository:

```sh
git apply notes/deploy-retry-runner/actions-test.patch
node --test scripts/workflows/job-plan.test.ts
```

Then delete this folder in the pull request that applies the patch, and correct the paragraph on `deploy-retry` in `CI.md`. It tells that no run on GitHub has shown the second try.

## Why a real runner

The first version of `deploy-retry` read the log pages of the runner. The runner writes a page only when it is full or when the step ends. The log of a refused deploy has about 2,500 bytes, so the step found an empty page. It did not try again after a 500. The tests did not show it, because they gave the script a full log.

Now `keep-errors.ts` keeps the errors in a file, and `NODE_OPTIONS` loads it in `actions/deploy-pages`. Only a run on GitHub shows that the runner gives this variable to an action.

## The count of the refusals

The count has the failed Pages runs on `main` of 95 public repositories, from 2026-10-29 to 2026-12-29. Of 325 failed runs, 28 were red at the deploy. The count reads only the newest 100 failed runs of one repository, and it does not find each run that a second attempt made green. Thus five is the lowest possible count.

| Repository | Run | Status | Date |
| --- | --- | --- | --- |
| algebra | 41807626020 | 500 | 2026-11-04 |
| cue | 42122505793 | 500 | 2026-11-05 |
| docker-sqlite | 42122543991 | 500 | 2026-11-05 |
| coeval | job 141607447563 | 502 | 2026-11-30 |
| package-id | 48883840735 | 500 | 2026-12-11 |

A person started the runs of cue and docker-sqlite again, 37 and 42 minutes later, and they passed. No run shows that a wait of 60 s is sufficient. After the 502 of coeval, GitHub refused the next deploys for more than 10 minutes with a 400, because a deployment was in progress. In such a case the second try also fails, and the job is red.

## What the job does

`.github/actions/deploy-retry/refusal/runner-test.ts` has the cases, writes one action for each case, and checks the results. Each action is the real `action.yml`. Only `actions/deploy-pages` is replaced, by the action `refusal`. The job deploys nothing.

| Case | Try 1 | Try 2 | Result |
| --- | --- | --- | --- |
| `server-error-once` | 500 | 200 | It passes, with 2 tries. |
| `server-error-twice` | 500 | 500 | It fails. |
| `not-found` | 404 | No try | It fails. |
| `first-try` | 200 | No try | It passes, with 1 try. |

A wrong second try after the 404 gets a 200, so the case then passes and the check is red.

## What a person examines after the first run

- The job is green, and its log has the line `deploy-retry: 4 cases passed.`
- The log has red annotations from the cases that must fail. They are correct.

The workflow `reusable-pages.yml` needs no change: its job `deploy` uses the action. The tool `actionlint` did not run on the patched file. The reader of the conventions found no fault in it, and the tests of the workflows passed.
