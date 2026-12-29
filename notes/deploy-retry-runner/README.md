# The test of deploy-retry on a real runner

The patch `actions-test.patch` adds the job `deploy-retry` to `.github/workflows/actions-test.yml`. Apply it at the root of the repository:

```sh
git apply notes/deploy-retry-runner/actions-test.patch
node --test scripts/workflows/job-plan.test.ts
```

Then delete this folder in the same pull request.

## Why a real runner

The first version of `deploy-retry` read the log pages of the runner. The runner writes a page only when it is full or when the step ends. The log of a refused deploy has about 2,500 bytes, so the step found an empty page. It did not try again after a 500. The tests did not show it, because they gave the script a full log.

Now `keep-errors.ts` keeps the errors in a file, and `NODE_OPTIONS` loads it in `actions/deploy-pages`. Only a run on GitHub shows that the runner gives this variable to an action.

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
