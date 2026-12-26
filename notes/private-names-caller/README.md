# The private name list for the CI of this repository

The step "Private names of the change" of `reusable-ci.yml` reads the secret `CONVENTIONS_PRIVATE_NAMES`. The caller `ci.yml` of this repository does not give the secret. So the step gives the warning "no read", and the check stays green.

The patch `template.patch` adds the secret to the job `ci` and to the trigger `workflow_call`. The patch changes a workflow file, so a person applies it:

1. Start `git apply notes/private-names-caller/template.patch` in the root of this repository.
2. Start `node --test scripts/workflows/private-names.test.ts`.
3. Remove this folder in the same commit.
4. Set the value of the secret in the settings of the repository, if it has none. `CI.md` gives its format.

The patch also adds a test. With the `ci.yml` of today, the test fails with "The job ci does not give CONVENTIONS_PRIVATE_NAMES".

With no value of the secret, the check passes as before. A release calls `ci.yml` through `release.yml`, and that call gives no secret. The run of `ci.yml` for the same push to `main` reads the list.
