# Shared CI workflows

The template holds the CI, the release and the Pages workflows of the repositories of mark1russell7. Each repository keeps short caller workflows. The callers use the shared workflows from GitHub, so a change in the template gets to each repository.

| File | Type | What it does |
|---|---|---|
| `.github/workflows/reusable-ci.yml` | Workflow | Installs with pnpm and starts the standard scripts of `package.json`. |
| `.github/workflows/reusable-release-build.yml` | Workflow | Builds and packs the published packages, and writes the plan of the tags. |
| `.github/actions/npm-publish` | Action | Publishes the tarballs to npm with trusted publishing (OIDC) and provenance. |
| `.github/workflows/reusable-release-tag.yml` | Workflow | Makes a git tag and a GitHub release for each published version. |
| `.github/workflows/reusable-release-version.yml` | Workflow | Opens or updates the Changesets pull request "Version the packages" when changesets wait (`RELEASING.md`, "Changesets"). |
| `.github/workflows/reusable-mutation.yml` | Workflow | Starts the mutation tests of each package with Stryker, with a gate for each package. |
| `.github/workflows/reusable-pages.yml` | Workflow | Builds a site, adds the Releases page and the Status page, and deploys it to GitHub Pages. |
| `.github/workflows/reusable-pages-check.yml` | Workflow | Builds and checks the site of a pull request in the job `site` of CI, with no deploy. |
| `.github/actions/site-config` | Action | Reads `.github/site.json`, the one home of the values of the site, and gives them as JSON. |
| `.github/actions/pages-build` | Action | Builds the site from the site config, adds the pages of `site-pages`, checks it and uploads the artifacts. |
| `.github/actions/security-scan` | Action | Scans the dependencies and the code with the dependency review, osv-scanner and CodeQL, in one job. |
| `.github/workflows/reusable-security.yml` | Workflow | Deprecated. The same scans in three jobs ("Security", "The old workflow"). |
| `.github/workflows/reusable-queue.yml` | Workflow | Merges `main` into each pull request with auto-merge that is behind, and starts the held runs of its new head ("The queue"). |
| `.github/workflows/reusable-lockfile.yml` | Workflow | Makes the `pnpm-lock.yaml` of a branch again on a runner, with no local install ("The lockfile of a branch"). |
| `.github/workflows/reusable-clock-forward.yml` | Workflow | Starts the tests of `main` each day, with the real clock and with a later clock ("The clock-forward run"). |
| `.github/workflows/reusable-stamp.yml` | Workflow | Makes a new repository on a runner, with no local install, and gives the tree as an artifact ("The stamp on a runner"). |
| `.github/workflows/reusable-rigs.yml` | Workflow | Checks the rig records of a pull request against the map of the rigs of rigor ("The rig records"). |
| `.github/workflows/reusable-study-refresh.yml` | Workflow | Measures the data of a page again, and gives the change to a person in a pull request or in one issue ("The study refresh"). |

## CI

The job of `reusable-ci.yml` installs the dependencies with pnpm. The version of pnpm comes from `packageManager` in `package.json`. Then the job starts each script of the list that `package.json` has. It skips the other scripts. Thus most repositories need no inputs:

```yaml
jobs:
  ci:
    uses: mark1russell7/template/.github/workflows/reusable-ci.yml@<commit> # main
```

The job starts all the scripts, also after a failure. Then it fails with the names of the failed scripts. The summary of the run shows a table of the scripts.

When `check:api` fails, the job writes the API reports again and uploads them as the artifact `api-reports-<os>-node-<version>`. A person with no build on their computer can then commit the reports. The log of `check:api` shows at most 400 lines of a diff, so a large change of an API needs the files.

- The job starts the script `update:api` when `package.json` has it. Else it starts `api-report update` with the arguments of `api-report check`.
- The job uses only plain arguments: no quote, no glob and no character of the shell. For a different `check:api`, add a script `update:api`.
- The summary of the run gives the command that downloads the reports: `gh run download <run> -R <owner>/<repo> -n <artifact>`. Start it in the folder of `package.json`, and examine the diff before the commit.
- GitHub keeps the artifact for 7 days.

On a pull request, the step "Version bump of the API change" starts `api-report semver` after the scripts. It fails when the version bump, or the changeset, is too small for the change of the API reports. It names the package and each export.

- The step needs `check:api` in `scripts` and a script `check:api` that starts `api-report`. Without them, it does nothing.
- An `api-report` with no command `semver` gives a notice.
- The step gives a warning before 2027-01-15, and it fails from that day.
- The `README.md` of `api-report` tells each class of a change ("The semver gate").

| Input | Default | What it sets |
|---|---|---|
| `scripts` | `format:check typecheck lint check:conventions test build check:boundaries check:api lint:ste` | The scripts, in sequence. `check:conventions` is the conventions check of `@mark1russell7/conventions`. `check:boundaries` is the import check of `@mark1russell7/boundaries`. `check:api` is the check of the public API of `@mark1russell7/api-report`. |
| `recursive-scripts` | `build` | The scripts that run in each package when the root `package.json` does not have them. |
| `node-versions` | `["26"]` | The Node.js versions of the matrix, as JSON. |
| `os` | `["ubuntu-latest"]` | The runners of the matrix, as JSON. |
| `runners` | (empty) | Own runners for the jobs, as a JSON object from a runner of GitHub to its labels or to the run label (refer to "Own runners"). The names of the checks do not change. |
| `setup` | (empty) | A command after the install, before the scripts. |
| `cue-version` | (empty) | The version of the cue CLI, for example `0.15.1`. The action `setup-cue` installs it before the install, with retries and a sha256 check. Do not download the CLI in `setup` (the rule `setup-cue`). |
| `run` | (empty) | A command after the scripts. |
| `env` | `{}` | The environment variables of the job, as a JSON object. |
| `working-directory` | `.` | The folder of `package.json`. |
| `fetch-depth` | `2` | The commits of the checkout. `0` gets the whole history. With `2`, the checkout of a pull request has the parents of its merge commit. On a pull request, and on a dispatched run of a pull request, the job then deepens the checkout to the merge base, so `check:conventions` reads each commit of the change and the versions at the merge base. On a push to the default branch, the job fetches the commit before the push, for the rule `unreleased-change`. |
| `timeout-minutes` | `15` | The time limit of each job of the matrix. The job `coverage` has its own limit. |
| `changesets` | `true` | The changeset check on a pull request, and on a dispatched run of a pull request (refer to "The changeset check"). |
| `changeset-ignore` | (empty) | More globs of files that need no changeset, for example `{bench,docs}/**`. |
| `coverage` | `false` | The job `coverage` starts the tests of each package with Vitest again, with coverage. A failure fails the CI (refer to "Coverage"). |
| `coverage-floor` | `0` | The lowest percent of each measure of each package. `0` is no floor. |
| `coverage-on-main` | `true` | With `coverage: false`, a push to the default branch of a public repository still gives the coverage, not strict. It does not fail the CI (refer to "Coverage"). |
| `coverage-timeout-minutes` | `30` | The time limit of the job `coverage`. Each step of the job stops 2 minutes before it. |
| `coverage-scripts` | (empty) | The scripts before the tests in the job `coverage`. The default takes each `build` or `build:*` script before `test` in `scripts`. |
| `coverage-node-version` | (empty) | The Node.js version of the job `coverage`. The default takes `release-node-version`. The action `coverage` needs Node.js 22.18 or later. |
| `release-check` | `true` | The release check on a pull request, and on a dispatched run of a pull request (refer to "The release check of a pull request"). `false` turns it off. |
| `release-check-private` | `false` | The release check also starts in a private repository. A private repository pays for each job start, so the default skips the job there. |
| `release-build` | (empty) | The input `build` of the `release.yml` of the repository, for the release check. |
| `release-node-version` | `26` | The input `node-version` of the `release.yml` of the repository, for the release check. |
| `release-window` | `true` | A pull request that changes a workflow or `scripts/release/` fails while a release of its base branch is open (refer to "The release window"). |
| `pull-request-private` | `false` | In a private repository, the job `pull` finds the pull request of a dispatched run. The caller also gives `pull-requests: read` (refer to "A dispatched run of a pull request"). |

### Coverage

With `coverage: true`, the job `coverage` starts `vitest run` with coverage in each package whose `test` script starts Vitest. The job has the first runner of the matrix and the Node.js version of `coverage-node-version`. It starts at the same time as the job `checks`, so the coverage does not make the checks slower.

- The root of a workspace with packages is a package of the list when its `test` script starts Vitest. A root whose Vitest config declares `projects` is not in the list, because its run starts the tests of the packages again.
- Before the tests, the job installs, starts the command `setup` and the build scripts. These are each `build` or `build:*` script before `test` in `scripts`, or the scripts of `coverage-scripts`.
- A `test` script can do work before its last command `vitest run`, for example `pnpm run table && vitest run`. The job then starts that script with the arguments of the coverage, so the tests find the files of that work.
- The job has its own time limit, `coverage-timeout-minutes` (30). The install, the command `setup`, the scripts and the tests stop at a deadline 2 minutes before that limit. Each package that the deadline stopped fails the step, and the message names it.
- A job that reaches its time limit gets the result `cancelled`, also with `continue-on-error`, and the CI fails. A step that stops at the deadline fails only the step. Thus the job ends with its summary and its artifact.
- The script `deadline.ts` of the action `coverage` holds the deadline. At the deadline, it sends `TERM` to the processes of the step, and `KILL` 10 seconds later. It works on Linux, macOS and Windows.
- Node.js starts `deadline.ts` and `coverage.ts` from 22.18. With an older version in `coverage-node-version`, the steps have no deadline and give a warning. The step `Coverage` measures nothing: strict, it fails, and not strict, it gives a warning.
- The summary gives the time of the job and its limit. A time above 80 % of the limit gives a warning.
- The workflow `limit-audit.yml` of the template finds each job of a default branch that stopped at its time limit. It examines the runs of the last 24 hours of each public repository, each day.
- The audit finds a job that reached its `timeout-minutes`, a step of the job `coverage` that stopped at the deadline, and the warning above 80 %.
- The audit also reads the limit of each job of `ci.yml` from the workflow files. A job that took more than 70 % of its limit in one of the 3 newest runs fails the audit. Make the job faster, or divide it: a higher limit only moves the day of the stop.
- The summary names each job whose limit the audit cannot read, for example a limit from a matrix.
- The scheduled run fails when the audit cannot read a repository. The summary has a table of the jobs, and the artifact `limit-audit` has `limit-audit.json`.
- Until the day `FAILS_FROM` of the workflow (2026-11-23), a job that stopped at a limit gives a warning. From that day, it fails the run.
- A job at its limit whose steps all ended a minute or more before the job ended is a job that GitHub did not end. The audit puts it in its own table, with the stall of each repository, and it does not fail the run. A longer `timeout-minutes` does not help this job. `limit-audit.json` has the stall of each job (`stallMs`) and of each repository (`stallMsByRepo`).

- The summary of the job gets a table: the statements, branches, functions and lines of each package.
- The artifact `coverage` has `coverage-summary.json` and `coverage-final.json` of each package, below the path of the package.
- A package with no summary fails the step. Its tests failed, or it does not have `@vitest/coverage-v8`.
- A package whose tests fail also fails the step, after the summary. The thresholds of its Vitest config can cause this. The message names the package and the exit code.
- With `coverage-floor`, a package with a measure under the floor fails the step. The message names the package and the measure.

With `coverage: false` and `coverage-on-main: true` (the default), a push to the default branch of a public repository also starts the job, not strict (a private repository pays for its minutes, so it uses `coverage: true`). It skips a package with no `@vitest/coverage-v8`, and it gives a warning for a failure. A package whose tests fail still gets its report (`coverage.reportOnFailure` of Vitest). Some tests stop at their time limit only with coverage, and the job `checks` gives the verdict of the tests. The job has `continue-on-error`, so a failure or a stop at the deadline does not fail the CI. The gate of `release.yml` does not start it, so a release does not wait for the coverage. So each repository has the artifact `coverage` on main, and a tool can read which exported functions no test starts.

Each package with Vitest needs `@vitest/coverage-v8` in its `devDependencies`, with the version of its Vitest. The configuration of the coverage in `vitest.config.ts` (for example `include` and `exclude`) stays. The action sets only the reporters and the folder `coverage`.

The secret `CONVENTIONS_PRIVATE_PATTERNS` is optional. It has private regular expressions, one on each line. The rule `no-local-paths` of `check:conventions` finds each of them in the files and in the commit messages of the change. It also finds them in the title and the body of the pull request. A break of a private pattern shows only the line of the pattern in the secret, not the text. The job also masks each line of the secret in the log. A caller gives the secret by name, or with `secrets: inherit`:

```yaml
jobs:
  ci:
    uses: mark1russell7/template/.github/workflows/reusable-ci.yml@<commit> # main
    secrets:
      CONVENTIONS_PRIVATE_PATTERNS: ${{ secrets.CONVENTIONS_PRIVATE_PATTERNS }}
```

A pull request from a fork gets no secret, so the private patterns are not examined there. In CI with no private pattern, the rule shows "no read" with its result, and a warning. It still finds the home folders. A local check shows no such note.

The secret `CONVENTIONS_PRIVATE_NAMES` is optional. It has the JSON text of a private name list, in the format of `packages/conventions/schema/private-names.schema.json`. The step "Private names of the change" of the job `checks` uses it on a pull request:

- The step starts the bundle `.github/actions/bundles/private-names.mjs` from the checkout of the shared actions. The bundle is the check of the git hook `pre-push` (`conventions pre-push --base <base> --head <head>`). It uses the same list, seeds, permitted files and common-word filter as the hook.
- It examines each commit of the change: its message, its paths and its added lines. It also examines the title and the body of the pull request.
- On a pull request, the base is the first parent of the merge commit, and the head is the second parent. On a dispatched run, the base comes from the job `pull`, and the head is the checkout.
- The step first masks each seed, each pattern and each id of the list in the log. It writes the list to a file under `$RUNNER_TEMP`, and removes the file at the end.
- A break shows the commit, the path, the line and the number of the name in the list. It does not show the text or the id.
- A break does not stop the install and the scripts. The step "Private names result" after the scripts fails the job.
- Only the first cell of the matrix starts the step.
- On the default branch of a public repository, the step reads each file of the tree (`conventions pre-push --tree HEAD`). It finds a name that came before the check of the changes. A match there is a `::warning`, and it does not stop a release. With no secret, the step writes only a line of the summary.
- With no secret, the step writes a `::warning` and a line of the job summary that tell "no read" and the reason. It does not fail. A pull request from a fork or from Dependabot gets no secret.
- A different run with no pull request, for example a run by hand on a branch with no pull request, does not start the step.
- The step comes before the install. It starts no command of the repository and no code of an installed package. A pull request of Renovate is not from a fork, so it gets the secret. A changed dependency cannot read the list.
- Each git start of the bundle has `-c core.hooksPath=/dev/null -c diff.external= -c core.fsmonitor=false`. Each command that gives a patch also has `--no-ext-diff --no-textconv`.
- Thus a git configuration starts no command: no hook, no external diff, no textconv driver and no file system monitor. A test of `pre-push.test.ts` sets each one, and fails when one starts.
- The test `scripts/workflows/private-names.test.ts` starts the step on a fixture with installed packages. It fails when the step starts `pnpm`, `npx`, `npm`, a bin or a package of the fixture.

A caller gives the secret by name, or with `secrets: inherit`:

```yaml
    secrets:
      CONVENTIONS_PRIVATE_NAMES: ${{ secrets.CONVENTIONS_PRIVATE_NAMES }}
```

### The job of the short checks

The job `release-check` of `reusable-ci.yml` has the three short checks of a pull request: the changeset check, the release window and the release check. GitHub bills each job by the rounded-up minute, and each check alone takes some seconds. In three jobs, each run waited for three runners and used three minutes.

- A check runs also when a check before it failed, so one run shows each failure. Only an open release stops the release check, because that check waits for the release.
- The release check is the last step, because it runs the code of the repository.
- The job starts when one of its checks applies. The inputs `changesets`, `release-window` and `release-check` turn each check on or off.
- The check has the name `release-check` only when the release check runs in it. Else its name is `changesets`. Thus a passed `release-check` always tells that the release build passed.
- A ruleset names only the summary jobs (refer to "The check of the ruleset"). A ruleset that names `ci / changesets` or `ci / release-window` blocks each merge after the move of the pin.

### The release window

GitHub refuses the tag of a release (HTTP 403) when a workflow file changes between the version merge and the tag job (`RELEASING.md`, "A tag that GitHub refuses").

Thus the step "No open release" examines each pull request that changes a file in `.github/workflows/` or `scripts/release/`. While a `release.yml` run of the base branch is queued, waiting or in progress, the step fails at once. The message names the run.

- The step does not wait, and the release check does not start after its failure. So the job holds no runner. Start the check again after the tag job of the release.
- The step reads the files of the change from the merge commit. A token with `contents: read` reads the runs of a public repository, so a caller gives no other permission.
- In a private repository, the token cannot read the runs with `contents: read`. Then the step gives a warning and passes.
- A repository with no `release.yml` passes.
- `release-window: false` turns the step off.

The step stops a merge only while its check is red. A check that passed before the release started stays green. Thus the release train merges the pins of the workflows, and it examines the open releases at the merge.

### The changeset check

On a pull request, the step "Changesets" examines the changesets (`.github/actions/changeset-check`). On a dispatched run of a pull request, it examines the change of that pull request (refer to "A dispatched run of a pull request"). A repository with no `.changeset/config.json` passes. The step fails in these cases:

- A published package changes, and no changeset names it. Markdown, tests, fixtures, lockfiles, the files of `.github`, `renovate.json` and a change of only `devDependencies` or `scripts` in `package.json` need no changeset.
- A changeset names a package that the repository does not have, or it does not parse.
- A changeset names a package that Changesets versions together with a package that it does not version. `changeset version` stops at such a file, and the release fails. The message tells how to split the file.
- A changeset names only packages that Changesets does not version. `changeset version` does not remove such a file. While it waits, the release run opens an empty version pull request and publishes nothing. The message names the `CHANGELOG.md` for its text.
- A changeset gives `major` to a `0.x` package. changesets makes `1.0.0` from it. Before `1.0`, a breaking change is a `minor`. A decided `1.0` release adds the label `release-1.0`.
- The pull request sets the version of a package by hand, and changesets of that package wait. A changeset on `main` counts too. The label `no-changeset` does not skip this case. Two repairs of a broken version pull request pass:
  - A version that goes down passes. It takes a wrong number back.
  - A branch that consumes the changesets of the package passes when the others came to `main` later. They wait for the next release.
- The pull request sets a version, and `main` got the same version or a higher one after the branch started. Two pull requests then set one version. The release publishes only the first one under that number. The label `no-changeset` does not skip this case. Merge `main` into the branch, and set a higher version or add a changeset.

Changesets does not version a package of the list `ignore` of `.changeset/config.json`. For a private package, the setting `privatePackages.version` decides. With no setting, Changesets 3 does not version private packages, and Changesets 2 does. The check reads the version of `@changesets/cli` from `pnpm-lock.yaml`, or else from the root `package.json`.

In a fixed group, a changeset of one member sets the version of all members. The other members that change get a note, not an error. The summary shows each package, its changeset and the release of each fixed group. Before `1.0`, a `minor` of a group is a breaking change, and the note asks for a migration note.

A change with no release has an empty changeset (`pnpm changeset --empty`) or the label `no-changeset`. The check reads the labels of the pull request with the GitHub API at run time, not from the event. A new label starts no run, so a label that you add after a failure needs two steps:

1. Add the label: `gh pr edit <number> --add-label no-changeset`.
2. Start only the failed job again: `gh run rerun <run> --failed`.

A push or a reopen of the pull request is not necessary. GitHub can refuse the read, for example in a private repository where the job has no `pull-requests: read`. Then the check uses the labels of the event and prints a warning.

The version pull request of changesets (`changeset-release/*`) is skipped. The check also knows a version pull request on each other branch, for example `release/<version>`: the pull request deletes changesets and adds none. In such a pull request, a `package.json` change of only the version and the ranges of the packages of the repository needs no changeset. Each other change of a package still needs a changeset. A pull request can also carry its own version. It adds its changeset and consumes it with `changeset version`, so its diff has no changeset file. A package passes with no label when two facts hold. Its `package.json` changes only the version and the ranges of the packages of the repository. Its `CHANGELOG.md` gets the heading of the new version in the same diff. Each change of that package in the pull request ships with that version. A version bump with no new `CHANGELOG.md` heading still needs a changeset.

A repository with more checks adds its own jobs next to the job `ci`. An example with inputs:

```yaml
jobs:
  ci:
    uses: mark1russell7/template/.github/workflows/reusable-ci.yml@<commit> # main
    with:
      scripts: build test typecheck
      node-versions: '["22", "24"]'
      os: '["ubuntu-latest", "windows-latest", "macos-latest"]'
      run: npm pack --dry-run
```

### The release check of a pull request

On a pull request, the job `release-check` starts the release build on the commit (`.github/actions/release-check`). It does the same steps as the build job of `reusable-release-build.yml`: the install with the lockfile, the build, `scripts/release/pack.ts` and `scripts/release/tags.ts`. Thus a pull request fails when its merge makes the release on `main` fail. An example: a shipped file of a package changes, and the version of that package is already on npm. The error names the package, its version and each file that differs.

- The job uses the merge commit of the pull request, not its head. That commit is the `main` of the release after the merge.
- After the build, the job starts the rule `pack-source-maps` of the conventions check. The rule reads built files, so the step `check:conventions` before the build skips it. A repository whose conventions package has no such rule passes.
- On a dispatched run of a pull request, the job uses the commit of the run, that is the head of the pull request.
- Before the comparison with npm, the job waits while a run of `release.yml` of the repository is queued or running (input `wait-minutes` of the action, default 10). Such a run can publish a version after the comparison. On 2026-11-24, a check read a version as new while the release of the pull request before it published that version. The check passed, and the release after the merge refused the version.
- A release run that is still open at the limit fails the check: start the check again after the release ends. A token of a private repository cannot read the runs. There the job gives a notice and compares with npm as it is at that time. The release itself still refuses a version that npm has.
- The job does not compare with the base branch. When `main` already has such a change, each pull request fails until a pull request raises the version.
- A repository with no published package passes at once, with a notice. The job does no install.
- In a private repository, the release check starts only with `release-check-private: true`. A private repository pays for the minutes of the job, also with no published package.
- In a repository with Changesets (`.changeset/config.json`), a pending changeset raises the version of a package later. Thus a change of that package passes, with a note. A changeset of one member of a `fixed` group raises each member. A shipped change of a different package at a version on npm fails. An empty changeset raises no version.
- In a repository with Changesets, a drift also passes, with a note (`scripts/release/drift.ts`). A drift is a shipped change of a package that the pull request changes only in its dependency files. These are `package.json`, `pnpm-lock.yaml`, `.npmrc`, `renovate.json` and the files of `.github` and `.changeset`. An example is a lock file update of Renovate that gives the bundler new chunk names. The release run of `main` writes a patch changeset for it (RELEASING.md, "Drift"). A change of a different file of the package, for example in `src/`, still needs a changeset. The job reads the changed paths from GitHub, and a failed read fails the job. On a dispatched run, the job reads the changed paths of the pull request that the job `pull` finds (input `pull-request` of the action). With no changed paths, a difference is not a drift, so a shipped change needs a changeset.
- The job uses the dependency cache of the job `checks`. The install still uses the lockfile only.
- A repository with its own `build` or `node-version` in its `release.yml` gives the same values in `release-build` and `release-node-version`.

The job is in `reusable-ci.yml`, so `CI OK` covers it. A repository needs no change other than the usual move of its pin. The rule `release-check-in-ci` of `@mark1russell7/conventions` finds a public repository that publishes a package with no such check.

### The check of the ruleset

Each workflow of the merge gate has one summary job, with the name `<Name> OK`. The template has two: `ci-ok` (name `CI OK`) of `ci.yml` and `security-ok` (name `Security OK`) of `security.yml`. A summary job needs each other job of its file (`Security OK` has no other job, and does the scans itself, as "Security" tells). It starts also after a failure (`if: ${{ !cancelled() }}`). After a cancel it does not ask for a runner. It concludes `cancelled`, which does not pass the ruleset, and the next run does not wait behind it.

A summary job passes only when each job passed. A job can be skipped only when the list `ALLOW_SKIP` of the summary job names it. For example, outside the template, the `if` of `presets` skips it. Each other skipped job fails the summary. An empty `needs` also fails it, because a job that did not start is not a pass.

The ruleset names only the summary checks. Thus it does not change when a job is added. `gh pr merge --auto` merges only after the whole gate. A ruleset that names only some jobs lets `--auto` merge before the other jobs end.

- Add each new job of the gate to `needs` of `ci-ok`.
- The conventions rule `summary-job` finds a gate (`ci.yml`, `security.yml`) with no summary job, and its fix adds one.
- The conventions rule `summary-fails-closed` finds a summary job that can pass with no pass of its jobs, in each workflow. Its fix writes the action `gate-summary` in place of the shell step.
- The conventions rule `security-gate` finds a repository with the gate `ci.yml` and no security gate, and its fix writes `security.yml` as the stamp writes it. Then add `Security OK` to the ruleset.
- `release.yml` uses `ci.yml` with `contents: read` only. A called job cannot get more permissions than its caller. Thus a gate job that needs more (the scans need `security-events: write`, a download of an artifact of another run needs `actions: read`) stays in its own workflow, with its own summary job.
- A gate workflow must start on each pull request, with no `paths` filter. Otherwise its summary check does not start, and the ruleset blocks the pull request. To skip the work, use the action `changes` and an `if` on the other jobs ("A gate with paths").
- Set the ruleset once with `node scripts/workflows/ruleset-ci-ok.ts <owner/repo> --apply`. Without `--apply`, it only prints the changes. It reads the checks of the newest of the last 5 pull requests into the default branch where "CI OK" passed. It adds each check with a name `<Name> OK` that passed there and that no ruleset names. It skips a repository where "CI OK" did not pass on any of the 5. A check that starts only on a push to `main` is not added, because it does not start on a pull request.
- To make the summary checks the only checks of the ruleset, add `--only-summary`. Then the script also removes each check that started in the same workflow run as that "CI OK", because "CI OK" covers it. It disables a ruleset with no rule left: the ruleset keeps its rules, so its owner can read it and turn it on again. Then a repository can join or split the jobs of its CI, and its ruleset stays correct.
- The default branch must stop a deletion and a force push. `--guard` reads the rules of the default branch of each repository that is not a fork. One GraphQL query reads 20 repositories. With `--apply`, it adds the ruleset "Main guard" with each missing rule and no bypass. It changes no other ruleset.
- Before a change, start `--guard --save <file>` without `--apply`. The file keeps each ruleset of each repository that gets the guard. After `--apply`, the file also gives the id of each new ruleset, so a person can undo the change.
- The workflow `rulesets.yml` starts the script with `--check` each day. The check changes nothing. It fails when a public repository has a summary check that passed and that no ruleset names. The summary of the red run gives the command that adds the ruleset.
- The daily run also fails for a public repository that is not a fork. The fault is a default branch with no deletion rule or no force-push rule. A rule of any ruleset counts. The summary gives the command `--guard --apply` for that repository. The run turns green when `--guard --apply` adds the ruleset "Main guard".
- The check also reads the settings of each repository that is not a fork ("The settings of a new repository"). It fails for a repository with `ci.yml` and no ruleset, also before its first merged pull request. The summary then gives the command of `scripts/stamp/settings.ts`. A repository with no "CI OK" that passed and no fault is a no read, not a pass.

### One run for each commit

A commit on a branch with an open pull request starts `push` and `pull_request`. Thus a workflow with no limit on `push` starts two times for each commit. The rule `push-main-only` of `@mark1russell7/conventions` stops this, and `pnpm exec conventions fix` writes the change. A workflow that starts on the two events has this form:

```yaml
on:
  push:
    branches: [main]
  pull_request:
  # A person starts a run on a branch with no pull request: gh workflow run ci.yml --ref <branch>
  workflow_dispatch:
```

`branches` names the default branch. The rule reads it from the event file of the run, and then from `origin/HEAD`. If it finds neither, it uses `main`.

| Trigger | What the rule does |
|---|---|
| `push` with no filter, or with only `paths` or `paths-ignore` | The fix adds `branches`. The path filter stays. |
| `push` with `branches: ["**"]` or `branches: ["*"]` | The fix writes the default branch. |
| `push` with `branches` and `tags` | The fix keeps `tags`, so a tag push stays. |
| `push` with only `tags` or `tags-ignore` | No break, because GitHub starts this trigger on no branch. |
| `push` with no filter in a workflow that reads `refs/tags` or `github.ref_type` | The fix adds `branches` and `tags: ["**"]`, so the tag run stays. The rule also reads the local workflows that the file calls. |
| `push` and `release` with no `pull_request` | No break. Only the two events together start a commit two times. |
| `pull_request.types` with no `synchronize` | No break. Such a trigger does not start on a new commit, so `push` gives the only run. |
| `pull_request_target` | No break. It uses the code of the base, so only `push` tests the branch. |
| `workflow_call` or `schedule` next to the triggers | They stay as they are. |
| `on: [push, pull_request]` | The fix writes the block form. A comment stays on its line. |
| A caller of a shared workflow | The same as each other workflow. The fix does not change the jobs. |

The fix gives a break with no edit, and a person chooses the change, in these cases:

- `push` has `branches-ignore`.
- `branches` names another branch, for example `[main, develop]`.
- The workflow reads another branch, for example `github.ref == 'refs/heads/develop'`.
- `on` or `push` has the flow form of a map, for example `on: { push: {}, pull_request: {} }`.
- The file is `release.yml`. The fix does not change this file.

For a long-lived branch, add its name to the option `branches` of the rule, with a reason. To keep a workflow out of the rule, use `ignore`, with a reason.

The limit has these results:

- A branch with no pull request gets no automatic run. Start a run with `gh workflow run`.
- GitHub does not start `pull_request` on a pull request with a merge conflict. Correct the conflict to get a run.
- A pull request into a branch that `on.pull_request.branches` does not name gets no run. Start a run with `gh workflow run`.
- A tag push no longer starts a CI that does not read the tag.
- The checks of a pull request do not change. `CI OK` and `Security OK` come from the run for `pull_request`, and the ruleset stays as it is.

A run from `workflow_dispatch` on the default branch is the same as a run from a push to `main`, with these points:

- The concurrency group of a run by hand is the group of the commit, and `cancel-in-progress` is `false`. A newer push does not cancel the run. A run of the same commit waits for the first run.
- The jobs `pull` and `release-check` skip, because the run has no pull request. The job `ci` stays green, as on a push to `main`.
- The steps "Deepen to the merge base" and "Fetch the commit before the push" skip.
- The action `changes` gives a match, because the run has no pull request.
- The rules of `conventions` that read a range of commits skip, because the run has no base.
- After a CI run of `workflow_dispatch` on `main`, a caller of `reusable-pages.yml` on `workflow_run` of CI deploys only the head of `main`.

A run from `workflow_dispatch` on another branch examines the open pull request of that branch (refer to the next section). A branch with no open pull request gives a notice. Then the run examines no change, as a run on the default branch.

### One run for a row of merges

The runs of `push` on `main` share one concurrency group. GitHub keeps the run in progress and the newest run that waits. Thus five merges in a row start at most two runs. No run that started stops, because `cancel-in-progress` is true only for a pull request. The tree of the last merge has the changes of the other merges, so its run tests them all.

```yaml
concurrency:
  group: ci-${{ github.workflow }}-${{ (github.event_name == 'pull_request' || github.event_name == 'push' && github.workflow != 'Release') && github.ref || github.sha }}
  cancel-in-progress: ${{ github.event_name == 'pull_request' }}
```

A commit between the first merge and the last merge can have a cancelled run, or no result. To find the commit that made `main` red, start a run by hand on that commit.

These runs keep the group of their commit:

- A run by hand and a scheduled run. A push does not take their place.
- The gates that `release.yml` calls. A newer release that waits does not always publish the version of an older one.
- A workflow with `push-files: "true"`. Each run examines only the files of its own push.
- A workflow of the option `eachCommit` of the rule `main-runs-finish`.

The rule `main-runs-finish` of `@mark1russell7/conventions` gives a warning for the old form until 2027-01-21, and `pnpm exec conventions fix` writes the new form. The release train starts the fix in each update of the package, so most repositories need no change by hand. The fix writes nothing when the new group gives two releases one group, or when it does not know the old group. Then the warning stays, and a person writes the group.

A workflow can cancel an older run by hand of the same branch. Then the pushes need a group with a name of their own, or a run by hand on `main` stops the run of a push. The fix writes this form:

```yaml
concurrency:
  group: lab-${{ github.event_name == 'push' && format('push-{0}', github.ref) || github.ref }}
  cancel-in-progress: ${{ github.event_name != 'push' }}
```

### A draft pull request of a private repository

A private repository pays for the minutes of each job. A draft gets many pushes, and GitHub does not merge a draft. Thus a draft of a private repository starts no job, and the run starts when the pull request becomes ready for review. The rule `draft-skips-ci` of `@mark1russell7/conventions` finds a workflow with a different form, and `pnpm exec conventions fix` writes the change:

```yaml
on:
  pull_request:
    types: [opened, synchronize, reopened, ready_for_review]
  workflow_dispatch:

jobs:
  ci:
    if: ${{ !github.event.pull_request.draft }}
    uses: mark1russell7/template/.github/workflows/reusable-ci.yml@<commit>

  ci-ok:
    name: CI OK
    if: ${{ !cancelled() && !github.event.pull_request.draft }}
    needs: [ci]
```

- Keep the type `ready_for_review`. With no such type, no run starts when the draft becomes ready. GitHub counts the check of a skipped job as a pass, so the pull request can then merge with no test.
- A summary job with `!cancelled()` starts after a skipped job. Thus it has the draft condition too. A job with `needs` and no status function is skipped with its need.
- An event with no pull request (`push`, `schedule`, `workflow_dispatch`) has no draft, so each job starts. A person can thus start a run on a draft from the Actions tab.
- The condition is in the workflow of the caller, not in `reusable-ci.yml`. A shared workflow cannot give its caller the type `ready_for_review`, and the summary job is a job of the caller.
- The rule reads the visibility from the event file of the run. On a computer there is no event file, so set the option `visibility` to `private` before `conventions fix`.
- A public repository does not pay for its minutes, so the rule skips it.

### A draft pull request of a public repository

A draft of a public repository can start only the fast checks. The `ci.yml` of the template has this form:

- A draft starts the job `ci`: the build, the types, the tests and the checks. The other jobs start when the pull request becomes ready for review, and on each push after that.
- The checks "Security OK" and "The map of homes against npm" start on a draft too. Each one is one job, and its workflow has no type `ready_for_review`. Thus the result of the last push still holds when the pull request becomes ready.
- The summary job of a draft has another name, for example "The fast checks of a draft". GitHub does not merge a draft, and a draft has no "CI OK". Thus no pull request merges before each gate ran:

```yaml
  ci-ok:
    name: ${{ github.event.pull_request.draft && 'The fast checks of a draft' || 'CI OK' }}
```

- Do not let the name of a draft end with `OK`. The tools take such a name as a check of the ruleset.
- The rule `site-check-in-ci` and `scripts/stamp/settings.ts` read the name after `||`.
- A gate workflow skips each job on a draft, and its summary job has the condition of a draft too (`actions-test.yml`).

### The jobs of one change

The gate `actions-test.yml` has 19 jobs. `scripts/workflows/job-plan.ts` starts only the jobs with a changed input:

- It computes the inputs of a job from the text of the job: its actions, their scripts and the imports of those. No person keeps a list.
- A change of the workflow starts the jobs whose text changes. A change of the title, the triggers or the concurrency starts none. A change of the permissions, the defaults or the job `changes` starts each job.
- A `package.json` whose change is only its `version`, `exports` or `publishConfig` starts no job. The release check of `ci.yml` packs with these fields.
- A push to `main` that changes a file of the gate starts each job.

Each job waits for a runner and does its setup. Thus tests that take some seconds are steps of one job. The jobs `setup-pnpm` and `release-check` start the action one time for each case, with `continue-on-error`. The last step examines each case and names the cases that failed. The job `results` reads the results of the other jobs. `scripts/workflows/joined-cases.test.ts` shows that one wrong case fails its job.

### A dispatched run of a pull request

A run from `workflow_dispatch` on a branch has no pull request in its event. The owner can start `ci.yml` on the branch of the pull request (`workflow_dispatch`, from the Actions tab of the repository). The job `pull` of `reusable-ci.yml` finds the pull request of the run (`.github/actions/pull-of-run`):

1. It lists the open pull requests whose head is the branch of the run. It keeps only those of the same repository.
2. It reads the pull request again until its head is the commit of the run, at most 3 more times, 10 s apart. GitHub can update the head some seconds after a push.
3. It reads the tip of the base branch. The change is from the merge base of that tip to the commit of the run.

Then the run examines that change, as a `pull_request` run does:

- The job `release-check` examines the changesets of the change, with the labels of the pull request.
- The same job starts the release build on the commit of the run. It reads the changed paths of the pull request for a drift (`scripts/release/drift.ts`).
- The job `checks` deepens the checkout to the merge base. It gives the tip of the base branch to `check:conventions` in the variable `CONVENTIONS_BASE`.
- The job `pull` saves the pull request as the artifact `pull-request-of-run`: its title, its body and its number of commits, in a JSON file. The job `checks` downloads it, and the variable `CONVENTIONS_PULL_REQUEST` gives its path. The job uses a file, not an output: a step gets an output of a job through an environment variable. On Windows, an environment variable takes at most 32,767 characters, and a body can be longer.
- Thus the rules `release-files`, `unreleased-change`, `home-package`, `home-shape`, `home-module`, `version-title` and `no-local-paths` examine the change. The README of `@mark1russell7/conventions` tells how.
- A gate with paths finds the pull request with the same action. It skips its jobs when no file of the gate changes (refer to "A dispatched run of a gate").

The job `pull` fails when it cannot tell the change, and a failure of the job `pull` fails `CI OK`:

- Two open pull requests have the branch as their head. The job cannot tell the base.
- The head stays different from the commit of the run. If the branch has a newer commit, the `pull_request` run of that commit examines it. Else start the run again.
- A read of the API is refused (HTTP 403 or 404), or the rate limit of the API stops it. The error tells which, and what to do.
- A read of the API fails for a time (HTTP 429 or 5xx, or no answer) after 3 more reads, 10 s apart. This limit is for all reads of the run together.
- The base branch of the pull request is not in the repository: it was deleted or renamed.

The job `checks` starts also after a failure of the job `pull`, so the run still shows its results. A run on the default branch does not start the job `pull`, for example the gate of `release.yml`.

The job `pull` has no `permissions` key, so it gets the permissions of the caller. A job of a called workflow cannot ask for more than its caller gives. A `permissions` key on the job stops each caller that gives only `contents: read`. In a public repository, each token can read the pull requests.

In a private repository, the job `pull` starts only with the input `pull-request-private: true`. A private repository pays for each job start. The job that calls `reusable-ci.yml` gives the input and `pull-requests: read`:

```yaml
jobs:
  ci:
    uses: mark1russell7/template/.github/workflows/reusable-ci.yml@<commit> # main
    permissions:
      contents: read
      pull-requests: read
    with:
      pull-request-private: true
```

Without the input, a dispatched run in a private repository examines no change, as a run on the default branch. The changeset check and the release check do not start. With the input and without the permission, the job `pull` fails, and its error names the permission.

### A gate with paths

A gate that is only about some files (a bench of the core, a corpus) starts on each pull request too. Two shared actions do the rest:

- `changes` reads the files of the pull request and gives `match`. It has the patterns of `on.pull_request.paths`: `*` does not match `/`, `**` matches each part of a path, and `!` takes files out. A different event is a match, but a run of `workflow_dispatch` can give its pull request (refer to "A dispatched run of a gate").
- A run of the merge queue (`merge_group`) reads the files that its group adds, from `github.event.merge_group.base_sha` to the commit of the run. The groups before it have their own runs. 300 files or more, or a failed read, gives a match.
- Two inputs of `changes` take out more runs. Their defaults keep the behavior above:
  - With `push-files: "true"`, a push run reads the files of its push, from `github.event.before` to the commit of the run. A new branch, a forced push, 300 files or more, or a failed read gives a match.
  - With `version-bumps: skip`, a `package.json` whose only change is its line `"version"` is not a file of the gate. The release of that version builds and packs the package.
    A gap: a test that reads the version of its own package does not run on a change of only the version. Keep such a test in a gate with no `version-bumps: skip`, or let the release check the version.
- `gate-summary` is the step of the summary job. It passes when each job passed. When `changes` gives `match: false`, a skipped gate job passes too. A failure, a cancel or another skip fails it.
- The input `gate` of `gate-summary` gives the kind of the gate: `mutation`, `property`, `speed` or `rigs`. It is a marker for the tools that read the gates of a repository:
  - A tool takes the name of the summary job as the check of the gate. It does not guess the gate from the words of a command.
  - Give `gate: speed` to the summary job of each bench of `@mark1russell7/rigor-bench`.
  - Another word fails the step. With no input, the step reads no kind.
- A skip is green only after a pass. Give each job that `allow-skip` names a line `<job id>=<check name>` in `last-result`, and give the summary job `checks: read`. A skip of that job then reads the last result of its check on the commit:
  - A pass passes, and a failure fails the summary.
  - With no result on the commit, the line says `no read` and the step writes a warning. A no read is not a pass.
  - The check of a matrix job is each entry, `<check name> <entry>`. A skip, a cancel or a run in progress decides nothing, so the read goes back to the last run that decided.

```yaml
on:
  pull_request:
  push:
    branches: [main]
    paths: ["packages/core/src/**"]
  workflow_dispatch:

jobs:
  changes:
    runs-on: ubuntu-latest
    permissions:
      contents: read
      pull-requests: read
    outputs:
      match: ${{ steps.changes.outputs.match }}
    steps:
      # A dispatched run on the branch of a pull request gives that pull request to changes
      - if: github.event_name == 'workflow_dispatch' && startsWith(github.ref, 'refs/heads/') && github.ref != format('refs/heads/{0}', github.event.repository.default_branch)
        uses: actions/setup-node@<commit> # v7.1.0
        with:
          node-version: "26"
      - id: pull
        if: github.event_name == 'workflow_dispatch' && startsWith(github.ref, 'refs/heads/') && github.ref != format('refs/heads/{0}', github.event.repository.default_branch)
        continue-on-error: true
        uses: mark1russell7/template/.github/actions/pull-of-run@<commit> # main
      - id: changes
        uses: mark1russell7/template/.github/actions/changes@<commit> # main
        with:
          pull-request: ${{ steps.pull.outputs.found == 'true' && steps.pull.outputs.number || '' }}
          paths: |
            packages/core/src/**
            packages/core/package.json
            pnpm-lock.yaml
            .github/workflows/bench.yml
          version-bumps: skip

  bench:
    needs: changes
    if: needs.changes.outputs.match == 'true'
    runs-on: ubuntu-latest
    steps:
      - run: pnpm bench

  bench-ok:
    name: Bench OK
    if: ${{ !cancelled() }}
    needs: [changes, bench]
    runs-on: ubuntu-latest
    permissions: {}
    steps:
      - uses: mark1russell7/template/.github/actions/gate-summary@<commit> # main
        with:
          needs: ${{ toJSON(needs) }}
          gate: speed
```

A `push` filter can stay, because the ruleset reads only pull requests. With the patterns of the old filter, the gate runs on the same pull requests as before. `changes` also reads the old name of a moved file, so a move out of the gate paths starts the gate too. A pull request with 3000 files or more always starts the gate, because the API gives no more files. The conventions rule `gate-trigger` finds a pull request trigger with `paths` or `paths-ignore`. `actions-test.yml` of the template is an example.

A gate that installs packages has two more files in its `paths`:

- `pnpm-lock.yaml`: a dependency update changes this file. The conventions rule `lock-in-gate-paths` finds a gate with no lock file in its `paths`.
- The `package.json` of each package whose code the gate has: a change of `exports`, `type` or `scripts` changes no lock file. The conventions rule `manifest-in-gate-paths` finds a gate without it. Give `version-bumps: skip` too, so a release pull request does not start the gate.

A gate that these files cannot change gets an entry in `ignore` of the rule, with its reason. `conventions fix` writes the lines of the two rules.

A gate that compares the base with the head reads a dependency only when each arm has its own install. With one install, a new version of a dependency is in the two arms, so the gate shows only that the code starts. These paired gates of the public repositories have one install for the two arms (2026-12-29):

| Repository | Gate | What the two arms share |
| --- | --- | --- |
| `mark1russell7/coeval` | `bench.yml` | The two arms are bundles, and each bundle takes its packages from the install of the head. Each arm builds with the `esbuild` of its own lock file. |
| `mark1russell7/client` | `ci.yml`, the speed gate of the store, and `stream-cost.yml`, only by `workflow_dispatch` | The source of the base is a folder in the package of the head. |
| `metrograph-labs/highways` | `scale.yml`, only by `workflow_dispatch` | The worktree of the base has a link to `node_modules` of the head. |

`speedGate` and `checkoutArm` of `@mark1russell7/rigor-bench` install each arm from its own lock file. The speed gates of rigor, headroom and visuals use them. The paired gates of vex, scheduler and packing install the base in a step of its own.

### A pass stamp of a timed gate

A timed gate costs many runner minutes. A rebase of a pull request starts it again, but often the timed code is the same. The action `pass-stamp` skips a run whose inputs already passed:

- The mode `check` makes the stamp: the SHA-256 of each tree entry that the patterns of `paths` keep, and of the lines of `extra`. A `pull_request` run stamps the merge commit and its base, so the checkout needs `fetch-depth: 2`.
- It reads the cache key `pass-<name>-<stamp>`. A hit gives `hit=true` and the URL of the passed run in `run`.
- Give each input of the timed code to `paths`. These are the code, the `package.json` of its packages, the lock file, the workflow and each limit file. Give the runner label and the Node.js major to `extra`. A missing input lets a slow change pass on an old pass.
- On a hit, the job `changes` gives `match: false` and the output `pass`. Then `gate-summary` passes the skipped jobs, and its verdict names the passed run.
- The summary job keeps the pass with the mode `save`, after `gate-summary`. Start it only when the gate jobs ran, not on a skip or a smoke run.
- Each fault gives no stamp, so the gate runs. A cache entry of a pull request is only for that pull request. An entry of the default branch is for each pull request.

```yaml
  changes:
    outputs:
      match: ${{ steps.changes.outputs.match == true && steps.pass.outputs.hit != true && true || false }}
      pass: ${{ steps.pass.outputs.run }}
      stamp: ${{ steps.pass.outputs.stamp }}
    steps:
      - uses: actions/checkout@<commit> # v7.0.1
        with:
          persist-credentials: false
          fetch-depth: 2
      - id: changes
        uses: mark1russell7/template/.github/actions/changes@<commit> # main
        with:
          paths: |
            packages/core/src/**
            packages/core/package.json
            pnpm-lock.yaml
            .github/workflows/bench.yml
          version-bumps: skip
      - id: pass
        if: steps.changes.outputs.match == true
        uses: mark1russell7/template/.github/actions/pass-stamp@<commit> # main
        with:
          mode: check
          name: bench
          paths: |
            packages/core/src/**
            packages/core/package.json
            pnpm-lock.yaml
            .github/workflows/bench.yml
          extra: ubuntu-26.04
  bench-ok:
    steps:
      - uses: mark1russell7/template/.github/actions/gate-summary@<commit> # main
        with:
          needs: ${{ toJSON(needs) }}
          gate: speed
      - if: needs.changes.outputs.match == true && needs.changes.outputs.stamp != 
        uses: mark1russell7/template/.github/actions/pass-stamp@<commit> # main
        with:
          mode: save
          name: bench
          stamp: ${{ needs.changes.outputs.stamp }}
```

### The records of a gate run

A verdict of a speed gate stays in the log of one job. A gate record (`gate-run/1` of `@mark1russell7/rigor-bench`) keeps the outcome, the value and the limit of each case as data. The action `gate-record` puts the records of a job into an artifact whose name starts with `gate-run`. A reader outside the job then gets the newest run of each gate.

Give the job that decides the verdict two steps, one before the bench and one after it:

```yaml
jobs:
  bench:
    runs-on: ubuntu-latest
    steps:
      - uses: mark1russell7/template/.github/actions/gate-record@<commit> # main
        with:
          mode: start
      - run: pnpm bench
      - uses: mark1russell7/template/.github/actions/gate-record@<commit> # main
        if: always()
        with:
          mode: upload
```

- The mode `start` sets `GATE_RECORD_DIR` to an empty folder. `writeGateRecord` and `rigor-gate-line` write there.
- A bench that uses `writeGateLine` also uses `writeGateRecord`, with `limitRecordCases` or `budgetRecordCases`. The field `gate` of a record does not change between runs.
- The step of the mode `upload` needs `if: always()`. Without it, a gate that blocks keeps no record.
- The artifact is `gate-run-<job>-<workflow file>-<matrix index>`. The input `name` gives the part after `gate-run-`.
- A job with no record uploads nothing and gives a notice.
- The conventions rule `gate-record` finds a gate program with a line and no record, and a job that runs the program with no such steps.
- A reader takes only the artifacts of the default branch. Thus the gate also starts on a push to `main`, or on a schedule. A gate that starts only on pull requests gives no reading.

### A dispatched run of a gate

A person can start the gates of a pull request with `workflow_dispatch`. Such a run has no pull request in its event. Without the input `pull-request`, `changes` gives a match, and each gate job runs. The steps `pull` and `changes` of the example give the pull request of the run to `changes`:

1. The action `pull-of-run` finds the open pull request of the branch of the run (refer to "A dispatched run of a pull request").
2. Its output `number` goes to the input `pull-request` of `changes`, when its output `found` is `true`.
3. `changes` reads the head of that pull request. When the head is the commit of the run, it reads the files, as on a `pull_request` run.
4. After the files, `changes` reads the head again. A push during the read can change the files.

The lookup fails open. Thus a gate skips only after a read of its files:

- A schedule, a run on `main` and a run on a branch with no open pull request give no number. Then the gate runs.
- A head that is not the commit of the run gives a match. A failed read gives a match too. The log gives the reason.
- `pull-of-run` fails when it cannot tell the pull request, for example with two open pull requests of one branch. The key `continue-on-error` keeps the job. With no number, the gate runs.
- A run by hand on the branch of an open pull request also reads the files of that pull request. When no file of the gate changes, the gate jobs skip. A run on `main` starts each gate job.

`pull-of-run` is TypeScript, so it needs Node.js 22.18 or later. Thus the job sets up Node.js before it. A composite action cannot start a different action of its repository with a path that works for a caller outside the repository. Thus the job of the caller has the two steps, and the template has one lookup of the pull request.

### A night run that GitHub drops

GitHub drops and delays schedule runs, the most at the top of the hour. On 2026-12-01 and 2026-12-04, the cron `35 7 * * *` of a gate gave no run. A night run that does not start makes the next run compare with an old base.

The action `nightly-tick` starts the night run at the first tick after its time. It does this only when no run of the same UTC day started the night job:

- Give the workflow an hourly cron, at the minute of the rule `runner-budget`.
- Put the action in the first job. Give it the time of the night run and the name of the night job.
- Give the night jobs the condition `due == 'true'`. The other ticks end after the first job.
- A night job counts when it passed, failed or is not complete. A skip or a cancel does not count, thus the next tick starts the night run again.
- Each event other than a schedule gives `due: true`. Thus a push, a pull request and a dispatch keep their jobs.
- A failed read of the runs fails the tick. The next tick reads again.

```yaml
on:
  schedule:
    - cron: "35 * * * *" # the minute that the rule runner-budget gives

jobs:
  tick:
    runs-on: ubuntu-latest
    permissions:
      actions: read
    outputs:
      due: ${{ steps.tick.outputs.due }}
    steps:
      - id: tick
        uses: mark1russell7/template/.github/actions/nightly-tick@<commit> # main
        with:
          after: "07:35"
          job: night

  night:
    needs: tick
    if: needs.tick.outputs.due == 'true'
    runs-on: ubuntu-latest
    steps:
      - run: pnpm bench
```

An hourly tick costs one runner minute. Thus 24 ticks cost 24 minutes each day, and a dropped cron costs one hour, not one day.

### The read of the CI minutes

The action `changes` skips a whole gate job when no file of the gate changes. A finer selector starts only the tests that a change can affect. The workflow `ci-minutes.yml` of the template measures what each part of a selector can save, before the selector exists. Each Monday it reads the pull-request runs of the last 7 days of each public repository.

- The read takes 10 completed runs of each repository, spread over the week. For each run, it reads the jobs with the time of each step, and the changed files of the pull request.
- Each step gets a class from its name: setup, install, build, test, check or other. The first rule that matches decides. Thus "Build and test" counts as test time, and the test time is an upper bound.
- Each pull request gets a kind from its files. The kinds are large (a full page of 100 files), docs only, lockfile, workflow, root file, packages and other. The first kind that applies decides.
- The summary gives the minutes of each class, each kind and each job by name. It also gives the minutes that each part of a selector can save. The part "packages" is an upper bound: the test time times the share of the packages that the change does not touch.
- The artifact `ci-minutes` has `ci-minutes.json` with each record of a job and of a pull request. A later study takes its quantiles from these records with no new read.
- The token of GitHub Actions has 1000 reads each hour. Before each repository, the read examines the limit. When too few reads are left, it waits for the next hour of the token, up to 65 minutes. Else it stops and names each repository that it did not read. The scheduled run fails when the read cannot read a repository.

### The runner image

The shared workflows run on `ubuntu-latest`. GitHub moves this label to a new image of Ubuntu from time to time. The issue [actions/runner-images 14748](https://github.com/actions/runner-images/issues/14748) gave the move to Ubuntu 26.04 (the plan was the weeks from 2026-10-19 to 2026-11-19). A job log shows the image in the group `Runner Image`, for example `Image: ubuntu-26.04`.

**The choice: `ubuntu-latest`, with a canary, and no pinned label.** A pinned label (`ubuntu-24.04`) does not remove the move. GitHub removes an old image later, and each repository then fails on its removal, at a day that GitHub chooses. The label `ubuntu-latest` moves at a day that GitHub announces, and the canary shows each break before that day. A job pins a label only when it needs a package of one image. That job names its reason in a comment, and it names the issue or the date that ends the pin. A pinned label also changes the name of each check, for example `checks (ubuntu-latest, node 26)`, and a ruleset needs that name.

- **The canary.** The workflow `runner-canary.yml` starts the CI matrix (`reusable-ci.yml`) each week on the label of the next image. The label comes from the repository variable `RUNNER_CANARY_LABEL`, or from the input `label` of a run by hand. With no label, no image is ahead of `ubuntu-latest`, and the run ends with a notice. Set the variable when the issue of the runner images announces the next image. Clear it after the move.
- **The report.** The job `report` of the canary starts `scripts/workflows/runner-canary.ts`. The script compares each job and each step of the canary with the same job and step of the CI run on the same commit. It names each difference in the summary and in an error annotation, and the job fails. A step that fails on both images is not a difference of the image. A job of the CI that is not a leg of the runner matrix is not part of the compare. When the label of the canary gives the image of `ubuntu-latest`, the canary tests no new image. The report then has a notice.
- **The browser setup.** The action `setup-playwright` reads the image from `/etc/os-release`. It stops at once, with the fix, when its Playwright version does not know the image (`FIRST_VERSION_OF_HOST`). The key of its cache holds the image (`ImageOS`), so a cache of one image does not restore on another image.

  The mode `fonts` of `install.ts` gives the font packages of the image (`FONTS_OF_HOST`). The test of `actions-test.yml` removes one of them. An image with no list stops with its name, and the list of another image does not replace it.
- **A new image.** Add its row to `FIRST_VERSION_OF_HOST` (the first Playwright version that knows it) and to `FONTS_OF_HOST` (the key `tools` of its row in the registry of Playwright). Then read the report of the canary.

### The tools of the runner images

Each bash step of an action or a workflow calls tools. On 2026-12-12 the image `windows-latest` had no `unzip`, and the action `setup-cue` failed there with exit 127. The check `scripts/workflows/runner-tools.ts` finds such a call before a pull request goes red.

- A bash parser (`scripts/workflows/bash-words.ts`) gives the command words of each run block. A word in a string, the code of `node -e`, the text of a here-document and a shell function are not commands.
- The OS set of a job comes from `runs-on` and its matrix. An input `os` gives each OS. An action gets the OS set of each caller in the repository.
- The condition `if` of a step with `runner.os` or `matrix.os` removes the other OS.
- The data file `scripts/workflows/runner-tools.json` lists the tools of each image. They come from the readme of the image in `actions/runner-images`, and from its base system.
- A `uses` step puts tools on the `PATH` for the later steps. For example, `setup-node` gives `node` and `npm`, `setup-pnpm` gives `pnpm`, and `setup-cue` gives `cue`.
- The list `own` of the data file has the tools that an own runner needs (refer to "Own runners"). It has no `gh`, no Node.js and no `sudo`. The check applies it to each action, and to each job whose `runs-on` reads the input `runners`.
- A call in a branch of one OS is an exception in the data, with its reason. An example is `cygpath` in the Windows branch of `setup-cue`.
- The test `scripts/workflows/runner-tools.test.ts` starts the check on the template in `pnpm test`. It also fails on the action `setup-cue` of commit `5adf787`.
- Each Monday, the workflow `runner-tools.yml` compares the data file with the current readme of each image. A line that a readme drops fails the run.

Start the check with `node scripts/workflows/runner-tools.ts check`. Start the compare with `node scripts/workflows/runner-tools.ts compare`.

### Own runners

The input `runners` moves the jobs to runners of your own, for example one new VM for each job on a computer that you own. Its value is a JSON object. Each key is a runner of GitHub. Each value is a label, a JSON array of labels or the run label (refer to "The run label"). The caller gives it from a repository variable:

```yaml
with:
  runners: ${{ vars.CI_RUNNERS }}
```

The variable `CI_RUNNERS` then has a value, for example `{"ubuntu-latest": ["self-hosted", "linux"]}`.

- Each job reads the object. The jobs `checks` and `coverage` use the runner of their matrix as the key. The other jobs use `ubuntu-latest`. A runner that the object does not name stays a runner of GitHub.
- The names of the checks do not change, for example `checks (ubuntu-latest, node 26)`. Thus the checks that the ruleset needs stay the same.
- A pull request from a different repository, for example a fork, runs on the runners of GitHub, also when the input is set. Thus your computers get no code from outside.
- An empty value or a missing variable keeps each job on the runners of GitHub. Thus the variable is also the switch back: delete it, and the next jobs go to GitHub.
- The jobs install Node.js and pnpm with their actions. The own runner needs bash, git, curl, jq, tar and a home folder that the job can write. It needs no `gh` and no Node.js: the actions read the API with the function `github_read` (`.github/actions/README.md`). No step uses sudo.
- The minutes of an own runner are free. A private repository then pays only for the jobs that stay on GitHub.

#### The run label

A dispatcher of one-job runners, for example `runner-dispatch`, makes one new VM for each queued job. Give it the run label, not a static label:

- The value `run` gives the label `run-<run_id>-<run_attempt>` of the run, from the context `github`. For example, `{"ubuntu-latest": "run"}`.
- The object `{"run": "<size>"}` gives the run label and one size label. For example, `{"ubuntu-latest": {"run": "large"}}` gives `["run-4242-1", "large"]`.
- The dispatcher reads the queued jobs of the runs that it trusts. It makes each VM with the run label of one run. Thus a VM takes only a job of its own run.
- A static label, for example `self-hosted`, lets each queued job take each idle runner, also a job of a different run. Do not give a static label to one-job runners.
- A pull request from a different repository stays on the runners of GitHub, also with the run label.
- The gate `scripts/workflows/own-runners.test.ts` evaluates the `runs-on` value of each job with the expression evaluator of GitHub (`@actions/expressions`), in each mode of the input.

### The selection

The selector reads the change of a pull request and the workspace. It tells which packages the change can affect, and which shared jobs read them. The default is the shadow mode: it writes a record, and each job still runs. A caller skips a job only with the input `selection-skip`, after the records show that the selector misses no failure.

- In the job `checks`, the first job of the matrix of a pull request starts the action `select`. The step comes after the deepen step and before the install.
- The action runs the bundle `.github/actions/bundles/select.mjs`. The bundle has each dependency in it and imports only modules of Node.js. Thus the step needs no install and runs no code of the repository.
- The change is the diff from the merge base to the head. A changed package selects itself and each package that depends on it, in each dependency field.
- The rules fail open. A global file selects everything: the root `package.json`, `pnpm-workspace.yaml`, a root config, a workflow of the run or a local action that the run uses. A new or removed `package.json` also selects everything.
- A change of the lockfile selects only the packages whose resolved dependencies changed, at each depth (`src/select-lockfile.ts`). A manifest that changes only in versions has its effect in the lockfile.
- A root dependency selects everything, but a known tool of the checks (`TOOL_JOBS`, for example `oxlint`) selects only its jobs. A setting of the lockfile, or a new version of pnpm in it, also selects everything.
- A workflow that this run does not load selects only the job `checks` and the jobs that read its path. The config of a root lint selects only the job `checks`.
- A file outside the folder of the workspace selects everything. When the selector cannot read the change, the record is "no read", not a smaller selection.
- For each job, the record gives the choice and its cause (`because`). The cause is a global file, a file that the selector cannot place, the packages, the paths or none.
- The record has the format `selection/1`, the commit of the shared actions (`ref`) and the time of the step (`durationMs`). The artifact `selection` keeps it for 14 days.
- The summary of the run shows a table of the jobs, with the choice and the cause of each job.
- The step has `continue-on-error`, so its failure does not change the result of the CI.
- To stop the step in a repository, set the repository variable `CI_SELECTION` to `off`.

The selector is the entry `src/select.ts` of the package `conventions`. Each change of its source needs a new bundle in the same commit:

```sh
pnpm build:actions
```

The bin of `site-pages` has a bundle too, `site-pages.mjs`. The actions `site-pages`, `site-check`, `data-stamps` and `pages-build` start it. The script `packages/site-pages/src/check/main.ts` of the site audit starts it too. Thus its source can import an npm package, and a Pages build needs no install of it. A change of `packages/site-pages/src` or of `scroll-cue.css` can need a new bundle.

The script `check:actions` builds the bundles again and fails when a committed bundle is not current. The script `test` of the root starts it.

### The shadow read

The workflow `ci-minutes.yml` also compares each selection with the jobs that ran (`scripts/ci-minutes/selection.ts`). For each run of its sample, it reads the artifact `selection` and the jobs:

- The saved minutes are the time of each job that the selection skips. For a job with a choice of the test files, the test time times the share of the skipped files is an estimate.
- A miss is a job or a test file that failed and that the selection skips. The read gives an error for each miss, and the summary has its run, its base and its head. One miss fails the read, also when the read is not strict.
- Make each miss a case of `select.test.ts` or `select-tests.test.ts`, and then correct the selector.
- With 0 misses in n runs, the upper bound of the miss rate at 95 % is 3/n. With a miss, the read gives no bound.
- A repository can turn a skip on after 300 runs of all repositories and 30 of its own, each with 0 misses. The summary names these repositories.
- A flaky test or a broken runner also gives a miss. A person reads the run before the change of the selector. The read stays red while the run of the miss is in its sample.

The artifact `ci-minutes` has the records in `selection.json`. For more runs of one repository, start the workflow by hand with the inputs `repos` and `sample`.

### The skip of a job

With the input `selection-skip: true`, a pull request does not start the jobs that its change cannot affect. The job `selection` reads the change first. Its output `skip` has the list of these jobs, and the jobs `release-check` and `coverage` read it.

- Turn the input on only when the shadow read names the repository. The shadow read needs 300 runs of all repositories and 30 of its own, each with 0 misses.
- The job `checks` always starts, because each change can break one of its scripts.
- The job `release-check` has the changesets, the release window and the release check. The selection skips it only when the change affects none of the three.
- A push, a schedule and a dispatched run start each job. Thus the default branch finds a failure that a pull request skipped.
- The rules fail open. A selection with no read, a selection of everything and a failure of the job `selection` skip no job.
- The repository variable `CI_SELECTION` with the value `shadow` or `off` turns the skip off, with no commit.
- GitHub counts a skipped job of a call as a pass, so the job of the ruleset passes.
- In a private repository, the job `selection` costs one paid minute. Turn the input on there only when the saved minutes of the shadow read are more than that.

### The rules of other jobs

With the input `jobs-file`, the action `select` also gives the choice of the jobs of your repository. The file is a JSON list. Each rule has these fields:

- `workflow` and `job` name the job. A job has one rule.
- `packages` tells which packages the job reads: `all`, `published` or `none`.
- `paths` is the list of the globs that the job reads, from the root of the repository.

The rules fail open, as for the shared jobs. When the selector cannot read the file, the record is "no read". Then the caller runs each job. A rule that reads no package and no path is an error, because its job does not start.

The action changes no job. A workflow reads the field `jobs` of the record and starts the jobs with `run: true`.

### The cut of the tests

With the input `selection-tests`, the selector also tells which test files the change can affect. The entry `src/select-tests.ts` of the package `conventions` makes this choice. The record gets the field `tests`.

- The selector reads the text of each file of the tree that is not inert, with one git process. It follows the files that load each changed file, up to the test files.
- A code file loads the files of its import paths and of its string literals. A named import of a barrel loads only the module of each name.
- A page loads its scripts. A test that names the address of a page opens it. The input `selection-routes` gives the address of each page.
- A change of only a page with an address selects the readers of that page. These tests name its address or its path, or they list its folder. A test that loads a module, a script or another page that reads the page also counts.
- A test that lists the folder of a changed file reads it. Such a test runs for each change in its folder.
- A change of the lockfile selects each test of a package with new dependencies, and each test that loads a file with a changed dependency. A test that reads the lockfile also runs. A new root dependency selects each test.
- A scan gate is a test that reads files as text. It gives their globs in a mark, and a changed file that a glob matches selects it (refer to "The scan gates").
- The rules fail open. A global file selects each test: a config of the test runner, a `package.json` or a glob of `selection-global`. A changed file that is not code and not inert also selects each test, for example a style. A deleted page and a page with no address in `selection-routes` do the same.
- A config of the test runner that loads a changed file selects each test, and so does a `package.json` field `imports` that names it.

#### The scan gates

A test can read files of the repository by paths that it makes. The selector cannot see such a read. The test gives the globs of the files in a mark at the start of a line:

```ts
// @scans src/**/*.ts docs/*.md !src/generated/**
```

- A glob is relative to the folder of the workspace. A glob with `!` takes its files out.
- The mark can have the name of a project, as in `// @site-scans`.
- The mark `// @scans none: <reason>` tells that the test reads no file of the repository.
- A mark `// @inputs` gives the inputs of a test. Its globs are scan globs too. The selector does not read a token `@<set>`.
- The field `tests.scans` of the record has each scan gate of the change, with the changed file and the glob. It is there also when each test runs. The log and the summary of the step show the same list.

With the input `selection-cut: true`, a `pull_request` run gives the list of the selected test files to the scripts. The list is in the file of the variable `CI_SELECTED_TESTS`. The test runner of the repository reads it. With no such variable, the runner runs each test.

- A push and a schedule always run each test.
- A dispatched run also runs each test. With the input `selection-cut-by-hand: true`, a dispatched run of an open pull request has the cut too. A dispatched run with no pull request still runs each test.
- The repository variable `CI_SELECTION` with the value `shadow` turns the cut off. The selection still writes its record.
- The value `off` turns the selection off, and the cut with it.

The cut skips the shadow period of the selection, because of the cost of private CI. Its end is the bound of the shadow read. Until then, each repository with a cut has a miss gate. The miss gate examines each red run of the default branch. When a merged pull request skipped a failed test file, the gate sets `CI_SELECTION` to `shadow`.

A caller with a cut:

```yaml
with:
  selection-cut: true
  selection-tests: |
    **/*.test.ts
  selection-inert: |
    **/*.md
    docs/**
  selection-routes: |
    site/*/index.html /a/*/
```

### The traced inputs of a test

The import graph does not have each file that a test reads. For example, a test reads a fixture with a computed name, or it starts a script that reads a config. With the input `selection-traced: true`, the shared CI records these files:

- A push to the default branch runs each test. The variable `CI_TEST_INPUTS` gives a folder to the test runner, and each process of a test writes one record to it.
- The record has the format `test-inputs/1`: the test file (`test`), the files that the process reads (`files`) and the folders that it lists (`folders`). Each path starts at the root of the workspace.
- A cache of the default branch keeps the folder. The selection of a pull request reads the newest one. A changed file that a test read selects the test, also when the file is inert.
- A new or a removed file also selects each test that listed its folder.
- The trace only adds tests. With no cache, or with a record that is not in the format, the selection stays the choice of the import graph.
- The trace has only the reads of Node.js processes. It does not have the files that another program reads, for example `git`.

### The key of a test result

The function `testKeys` of the entry `@mark1russell7/conventions/select` gives a content hash for each test file. Two runs with the same key have the same inputs, on each branch. At this time no job reads the keys: a skip by a key comes only after the skip of the jobs has data.

- The inputs are the files whose change selects the test, by the rules of the cut. Thus a change that selects a test also changes its key.
- The lockfile is an input by the resolved dependencies of the packages that the test loads.
- The caller declares the environment, for example the version of Node.js and the system. A fact that is not in the declaration is not in the key.

#### The store of the results

The same entry has a store of the results by their keys, in the format `test-results/1`. At this time no job reads or writes it.

- `resultsOfRun` gives the store of one run, and `joinResults` joins stores. The order of the runs does not change the result.
- `knownPasses` gives each test with a known pass. A key with a pass and a failure is not a known pass. Its test is flaky, or the key does not have one of its inputs.
- A pass ends at the age limit of the caller, because the environment can have a change that the caller does not declare.
- `resultShadow` compares the store with a run that started each test. It gives the time that a skip saves, and each miss: a test that failed and that had a known pass.
- The read fails open. A store that is not in the format has no results, so each test runs.
- A run that a stranger can change must not write the store. Take only the results of trusted runs.

### The script selection

A git hook can start the checks of CI before a push, and only the checks that the push can break. The function `selectScripts` of the entry `@mark1russell7/conventions/select` gives them. The scripts are data of the caller:

- A script has a name and the globs of the files that can change its result (`paths`). The field `not` has the exceptions.
- A package script is one script for each package, for example `typecheck`. Its globs start at the folder of the package. The field `reads` gives the files that the script of a package reads outside that folder.
- The result has each script, its choice and its cause: the changed files that select it.

This choice does not fail open: a file that no rule names selects no script. Thus only an early check uses it, and CI starts each script. The function `selectWork` fails open for the scripts too.

### The choice of a change

One call answers the whole question: which jobs, which scripts and which test files can this change affect? The function `selectWork` of the entry `@mark1russell7/conventions/select` takes only data, and it reads no file. Its input has these parts:

- The changed files, and the graph of the packages with their dependents, as `select` reads them.
- The rules of the jobs. A job names the packages and the paths that it reads.
- The rules of the scripts, as `selectScripts` reads them. The field `unread` names the files that no script reads.
- The tests, in one of two forms. The form `tree` has the paths and the texts of the head, and `selectTests` makes the graph of the names. The form `reach` has an import graph of the caller, and `selectReach` reads it.

The result has each job and each script with its cause. It also has each selected test file with the change that selects it (`via`) and the way from the one to the other (`way`). A way is the test itself, its snapshot, an import or a user of the changed part. It is also a folder, a declared input, a scan or a word.

The choice fails open:

- A file has a place when it is in a package, or when a rule of a job, a script or a test names it. The folder of the root package gives no place. The glob of a scan gate gives no place, because the gate reads each file as text.
- A file with no place selects everything: each job, each script and each test. The field `unplaced` names it.
- A file with a place that no script rule names selects each script. A config with no known effect on the tests selects each test.
- The order of the files changes nothing, and one more file does not take a job, a script or a test out. Property tests hold these two laws.

A caller with a more exact graph gives its facts to `selectReach`:

- `users` has the tests that use the changed part of a file, from a graph of the exports. The import closures then have no effect for that file.
- `configFacts` reads the two texts of a changed config. It gives the changed dependencies, scripts and fields of a `package.json`, the changed dependencies of the lockfile, and the name of a workflow file. A text that it cannot read selects each test. A changed dependency with no `users` also selects each test, because the import closures do not show it.
- `reachTable` turns the closures and the globs around one time, as plain JSON data. A process can save it, and `reachOfTable` then answers for one path without the graph.

### The change selection

One slow test can read files that the graph of the test selection cannot see. An example is a test that starts the compiler on each project. The function `pullRequestSkip` of the entry `@mark1russell7/conventions/select` decides if such a test runs:

```ts
import { test } from "node:test";
import { pullRequestSkip } from "@mark1russell7/conventions/select";

const skip = pullRequestSkip([
  { paths: ["**/tsconfig*.json"], because: "a config of the compiler" },
  { added: /\bfrom\s*["']\.\.\//, because: "an import of a parent folder" },
]);
test("each project compiles", { skip }, () => {});
```

- A rule has the globs of the files that the test reads (`paths`, with the exceptions in `not`), or a pattern of an added line (`added`).
- A pull request that no rule matches skips the test. The test report has the reasons of the rules.
- The rules fail open. The test runs in each run with no pull request, and when git or the event has no answer. Thus a run of `main` finds each miss.
- The checkout is the merge commit of the pull request, and it needs a depth of 2.

## The queue

Several writers merge into one `main` with `gh pr merge --auto`. Two pull requests can each pass their gate alone and break `main` together. For example, two pull requests set the same version, or one pull request removes an export that the other starts to use.

Strict status checks in the ruleset stop this. With strict on, GitHub merges a pull request only when its branch has the newest `main`. The checks of the ruleset must also pass on that head. But then a pull request with auto-merge stops each time that a different merge makes it behind. The merge queue of GitHub is not available to a personal account, so the queue does not use `merge_group`.

`reusable-queue.yml` keeps these pull requests up to date. A repository uses it in its `queue.yml`:

```yaml
on:
  push:
    branches: [main]
  pull_request:
    types: [auto_merge_enabled]
  workflow_dispatch:

permissions: {}

concurrency:
  group: queue
  cancel-in-progress: false

jobs:
  queue:
    uses: mark1russell7/template/.github/workflows/reusable-queue.yml@<commit> # main
    permissions:
      contents: write
      pull-requests: write
      actions: write
```

A run of the queue does these steps (`scripts/workflows/queue.ts`):

1. It reads the checks that the rules of the default branch need (`GET /repos/{owner}/{repo}/rules/branches/{branch}`).
2. It reads the open pull requests into the default branch. It takes only a pull request with auto-merge on, not a draft, and not from a fork. When GitHub did not compute a merge state (`UNKNOWN`), it reads them again, at most 6 times, 5 s apart.
3. It merges `main` into each pull request with the merge state `BEHIND`. It uses `PUT /repos/{owner}/{repo}/pulls/{number}/update-branch` with `expected_head_sha`.
4. It waits for the new heads, at most `wait-seconds` (90 s). A push with `GITHUB_TOKEN` makes the `pull_request` runs of the new head, but GitHub holds each one. A held run has the conclusion `action_required`, and it starts no job.
5. It reads the `pull_request` runs of each new head until the set is stable (`GET /repos/{owner}/{repo}/actions/runs?head_sha=`). It starts each held run with `POST /repos/{owner}/{repo}/actions/runs/{id}/approve`. When approve refuses, it uses `POST /repos/{owner}/{repo}/actions/runs/{id}/rerun`. These runs give the checks on the new head, as a push of a person does.
6. It reads the runs of the head of each other queued pull request one time. It starts each held run of that head in the same way.

- The queue starts only a held run of the repository itself, on the head that it read, whose actor is `github-actions[bot]`. Each other held run is a no read in the summary. A held run of a fork waits for a person.
- The documents of GitHub name approve only for a run of a fork. The queue uses it for a run of its own token. A measurement found that approve gave HTTP 201 and started such a run at once. Rerun also started such a run.
- When GitHub changes this behavior, approve and rerun refuse, and the job fails with the id of each held run. Thus the change shows as a failed run, not as a pull request that waits with no sign.
- A push to `main` makes the other pull requests behind. A pull request can be behind when it gets auto-merge (`auto_merge_enabled`). A person can start a run from the Actions tab. The queue does not use `pull_request_target`.
- One run at a time operates in a repository (`cancel-in-progress: false`). GitHub keeps only the newest run that waits. Each run reads all the pull requests, so the newest run does the work of a cancelled run.
- A refused update (HTTP 422, for example a merge conflict) skips only that pull request, with a warning. Each other pull request gets its turn. A pull request with a merge conflict (`DIRTY`) waits for a person.
- The job fails for a different failure of an update, for a failed read and for a held run that approve and rerun both refuse. It also fails when a head does not change in the wait time. It also fails when GitHub makes no `pull_request` run on a new head in the wait time.
- The queue tries a read again after HTTP 502, 503 or 504 and after a network fault. It makes 3 more tries at most, with a pause of up to 2 s, 5 s and 15 s. All the failed tries of a run take 2 minutes at most. Each new try shows as a notice of the run. A write gets one try.
- A failed read of the rules or of the pull requests changes nothing and fails the job.
- GitHub can make a run after the end of the wait. That run stays held until the next run of the queue starts it (step 6).
- With strict off, GitHub merges a pull request that is behind. Then no pull request is `BEHIND`, and the queue updates no branch. Set strict in the ruleset to use the queue.
- In a private repository, the job starts only when the caller gives the input `private: true`. A private repository pays for each job start, and the queue starts on each push to `main`, also when no pull request is behind. When the input is false, the job skips, and a skipped job costs nothing.
- An example: two pull requests set the same version, and the first one merges. The queue merges `main` into the second one. Then its change sets no version that `main` does not have. Its gate fails when its title names the version (`version-title`). It also fails when npm has the version and the repository sets `versionEachChange` (`unreleased-change`).

The queue does not do these things:

- `GITHUB_TOKEN` cannot write a workflow file. When the new commits of `main` change a file of `.github/workflows`, GitHub can refuse the update. Then a person updates the branch.
- When the head does not change in the wait time, the queue starts no run. The next run of the queue does not see that pull request as `BEHIND`, but it starts the held runs of its head (step 6).
- Each merge updates each other pull request that is behind, and starts its gates again. With N pull requests in the queue, the merge of all of them starts about N × N / 2 runs of each gate.

## A tree that passed CI

`release.yml` starts `verify`, the gates of `ci.yml`, on the commit on `main`. When the pull request passed CI on the same tree, `verify` does the same work again. `scripts/workflows/verified-tree.ts` tells if the tree of a commit already passed CI in its pull request. The job `tree` of `release.yml` starts it through `reusable-release-tree.yml`, and `verify` starts only when the answer is not yes.

```sh
node scripts/workflows/verified-tree.ts [--sha <commit>] [--workflow <file>] [--job <name>]...
```

| Input | Default |
|---|---|
| The repository | `GITHUB_REPOSITORY` |
| `--sha` | `GITHUB_SHA` |
| `--workflow` | `WORKFLOW_FILE`, else `ci.yml` |
| `--job`, one time for each job that must pass | The lines of `REQUIRED_JOBS`, else `CI OK` |
| The token | `GH_TOKEN`, else `GITHUB_TOKEN` |

`reusable-release-tree.yml` gets the script from the template commit of the workflow, so a repository needs no copy. Its inputs are `workflow` (default `ci.yml`) and `jobs` (default `CI OK`, one name on each line). Its outputs are `verified` and `reason`. The caller job gives it `actions: read`, `contents: read`, `issues: read` and `pull-requests: read`. The timeline of a pull request is an issue endpoint.

The script writes `verified=true` or `verified=false`, and `reason=<code>`, to `GITHUB_OUTPUT`. It writes one line to the step summary and the same line to stdout. The exit code is 0 for a yes and for a no. A no is not an error. Then the caller starts the full checks.

The answer is yes only when each rule holds. Each rule that fails has its own reason code. The cheap rules come first:

1. The commit has one parent, or it is a merge commit with two parents (`parent-count`).
2. Exactly one merged pull request has this commit as its merge commit (`no-pull`, `many-pulls`). Its base is the default branch (`pull-base-not-default`). Its head is a branch of the same repository (`pull-head-fork`). The second parent of a merge commit is that head (`merge-not-of-head`).
3. The tree of the commit is the tree of the head of the pull request (`tree-differs`).
4. The first parent of the commit is the head, or an ancestor of the head (`head-behind-parent`). The compare of the parent and the head gives `behind_by` 0.
   Rules 3 and 4 have a second way, for a head that is behind `main`. See the text after this list.
5. Of the runs of the workflow with the event `pull_request` on the head commit, the newest run passed. Each run must be from the head branch of the same repository. Its status is `completed` (`run-not-completed`), and its conclusion is `success` (`run-not-success`). The newest run has the highest `run_number`, then the highest `run_attempt`. With no such run, the answer is no (`no-run`).
6. GitHub made the newest run before the merge (`run-after-merge`). Its `created_at` is at least one second before `merged_at`.
7. At the second of the newest run, no other pull request of the head branch was open (`other-pull-at-run`). Also, no other pull request of the head branch has the head commit (`many-pulls-of-head`).
8. No base change of the pull request came in the second of the newest run or after it (`base-changed-after-run`). The timeline events are `base_ref_changed`, `automatic_base_change_succeeded` and `base_ref_force_pushed`.
9. Each job that must pass is in that run (`job-missing`) with the conclusion `success` (`job-not-success`). A skipped job is not a pass.

A pull request that is behind `main` at its merge fails rule 3 or rule 4. The answer is still yes when `main` did not move between the newest run and the merge:

- The run of a pull request tests a merge commit, and the API gives its sha. The run has it for each workflow file of its own repository that it called (`referenced_workflows`, with the ref `refs/pull/<number>/merge`).
- That merge commit has two parents, and the second one is the head. Else the facts do not agree (`no-read-merge`).
- The tree of the merge commit is the tree of the release commit. Else the reason of rule 3 or rule 4 stays.
- Rules 5 to 9 apply with no change.

The `created_at` of a run is the time of its event. A rerun keeps that time. Thus rules 6, 7 and 8 also apply to a rerun.

For rule 7, the script reads the pull requests of the head branch in each state:

- Another pull request was open at the second of the run when two conditions are true. Its `created_at` is at that second or earlier. Its `closed_at` is empty, or at that second or later.
- An older pull request of the same branch, closed before the run, is a yes. A release tool that uses its branch again gives this case.
- The pull request of rule 2 must be in the list, with the head commit. Its `created_at` must be at the second of the run or earlier. Else the facts do not agree (`no-read-head-pulls`).

The rules prove that CI tested the tree of the release:

- A `pull_request` run tests the merge of its base branch into the head. The base commit is the newest commit of the base branch at the time of the event.
- Rule 5: the run is a run of the head branch of this pull request.
- Rule 7: at the second of the newest run, no other pull request of the head branch was open. Thus the run is a run of this pull request.
- A workflow with the type `closed` can make a run after the close of a pull request. That pull request keeps the head of its close. Thus the check of the head commit in rule 7 stops that run.
- Rule 8: no base change came after the run. Thus the base of the run is the base of the merge, the default branch. A stacked pull request that GitHub retargeted before its newest run is a yes.
- Rule 6: the run is older than the merge. Thus the base commit is a commit of `main` before the merge.
- `main` only moves forward. Thus that base commit is the first parent of the release commit, or an ancestor of it.
- Rule 4 makes the first parent an ancestor of the head. Thus the base commit is also an ancestor of the head.
- The merge of an ancestor into the head gives the tree of the head. Rule 3 makes that tree the tree of the release commit.
- A merge commit has the same proof, because its second parent is the head. A merge of a different commit can hold a change with no run.
- The second way needs no such step. The run tested the merge commit, and its tree is the tree of the release commit.

Each HTTP error, each missing or malformed field and each fact that the script cannot read gives `verified=false`. Its reason starts with `no-read-`. A no read is not a pass at any time.

- Each sha must match `^[0-9a-f]{40}$` before the script puts it in a URL or an output.
- Each time must be an ISO time in UTC, for example `2026-11-16T12:02:47Z`. The script compares times to the second.
- Each value in the outputs is a fixed text of the script, a checked sha or a number. A text of the API, for example a branch name, does not go to an output.
- The head branch goes only into a URL, through `encodeURIComponent`.
- The script imports only the built-in modules of Node.js, so it needs no install.

The script has these limits:

- The run of the pull request has the event `pull_request`. `verify` of a release has the event `push` or `workflow_dispatch`. A job of `ci.yml` with a condition on the event is not the same in the two runs. For example, `ci / changesets` starts only for a pull request. The list of jobs is the tool for this: the owner of the release names each job that must pass.
- The proof needs a `main` that only moves forward. A ruleset that blocks a force push gives this.
- The second way needs a gate workflow that calls a workflow file of its own repository (`./.github/workflows/...`). For each other gate workflow the API gives no merge commit. There, a pull request behind `main` stays a no.
- Rules 6, 7 and 8 compare the times of GitHub to the second. A change in the time between an event and its run is not seen.

## The lockfile of a branch

A dependency update needs a new `pnpm-lock.yaml`. On a computer with low memory, a local install can fail. `reusable-lockfile.yml` makes the file on a runner. A repository uses it in its `lockfile.yml`:

```yaml
on:
  workflow_dispatch:

permissions: {}

concurrency:
  group: lockfile-${{ github.ref }}
  cancel-in-progress: true

jobs:
  lockfile:
    uses: mark1russell7/template/.github/workflows/reusable-lockfile.yml@<commit> # main
    permissions:
      contents: read
```

To make the lockfile of a branch:

```sh
gh workflow run lockfile.yml -R <owner/repo> --ref <branch>
gh run download <run id> -R <owner/repo> -n lockfile -D <folder>
git merge <commit of merge.txt>
cp <folder>/pnpm-lock.yaml pnpm-lock.yaml && git add pnpm-lock.yaml && git commit --no-edit
```

A run does these steps:

1. A dispatch on the default branch fails. The file is for a branch, and a person merges that branch.
2. It merges the default branch into the branch, with no commit. It stops when a file other than `pnpm-lock.yaml` conflicts.
3. It takes the lockfile of the default branch, then starts `pnpm install --lockfile-only --no-frozen-lockfile --ignore-scripts`. No script of a package starts, and nothing is built.
4. It fails when the install changes a file other than `pnpm-lock.yaml`.
5. It uploads the artifact `lockfile`: `pnpm-lock.yaml` and `merge.txt`, with the commit of the default branch.

- In CI, pnpm makes a frozen install by default. A frozen install does not write the file, so the job gives `--no-frozen-lockfile`.
- The job has only `contents: read`, and it pushes nothing. A push with the token of a run starts no checks.
- After the commit of the new file, the CI of the branch does a frozen install. That install fails when the file does not agree with the `package.json` files.
- No input names a branch. The run uses the code of its own branch, so the cache of the default branch stays out of reach.
- GitHub starts a `workflow_dispatch` workflow only when its file is on the default branch. Add `lockfile.yml` to the default branch first, in its own pull request.
- The branch also needs the file. Merge the default branch into it first.
- The caller has no `pull_request` trigger. A trigger with `paths` fails the rule `gate-trigger` of `@mark1russell7/conventions`.
- The stamp gives each new repository this `lockfile.yml`.

## The stamp on a runner

The stamp (`scripts/stamp/main.ts`) needs an install of the template. On a computer with low memory, `reusable-stamp.yml` makes the repository on a runner. The workflow `stamp.yml` of the template starts it:

```sh
gh workflow run stamp.yml -R mark1russell7/template -f name=<name> -f description="<one line>" -f owner=<owner>
gh run download <run id> -R mark1russell7/template -n stamp-<name> -D <folder>
tar -xzf <folder>/<name>.tgz -C <parent folder>
```

- `owner` is the GitHub owner of the new repository. The default is `mark1russell7`. The site, its links and the minute of each schedule name that owner. The script `main.ts` has the same option, `--owner`.
- `npm` is optional. The stamp copies the template at the commit of the workflow.
- The artifact `stamp-<name>` has one file, `<name>.tgz`. It holds the folder `<name>` with its `.git` folder and the staged files. A tar file keeps the hidden files that an artifact drops.
- The job has only `contents: read`. It pushes nothing and makes no repository on GitHub. After the download, start `gh repo create <owner>/<name> --push`. Then set the settings ("The settings of a new repository").
- The job gives each input to the stamp in an environment variable, so an input cannot add a command.
- The job `stamp-runner` of `actions-test.yml` tests the workflow. It stamps the commit with the owner `acme-labs`, and the job `results` examines the artifact.
- The release train of the new repository starts with no `keep` entry. The `keep` entries of the template name its packages, and the new repository has none of them.

## The bisect of a grouped update

A bot pull request (Renovate) can move many packages in one `pnpm-lock.yaml`. When its check fails, `update-bisect.yml` finds the update that makes it fail. It tests each update alone, in a job of its own. Start it from a checkout of the template:

```sh
node scripts/workflows/update-bisect.ts start --repository <owner/name> --pr <number> \
  --command "pnpm exec tsc -p tsconfig.build.json"
```

- The options `--max-units <n>`, `--group false` and `--node-version <v>` are optional.
- The command pushes a branch `bisect/<owner>-<name>-<number>-<time>`. The branch is `main` with the file `bisect-request.json`.
- The push of that branch starts the workflow. The output gives the link of the runs.
- The same push deletes each branch of a request that is older than 7 days.

The workflow has no trigger of `main`, and it must not get one. Its jobs install and start the code of the pull request. A run of `main` writes caches that each run of `main` reads. For example, `workflow_dispatch` and `schedule` runs are runs of `main`. A run of a different branch writes caches only for its branch. Thus the code of the pull request cannot change a cache of `main`.

- The job `plan` reads the lockfiles of the merge base and of the head. `scripts/workflows/update-bisect.ts` compares them.
- A move is one package that goes from the versions of one release line to one new version.
- Examples of lines: `^2.0.0` for 2.x, `^0.4.0` for 0.4.x, and `~0.0.0` for 0.0.x.
- By default, the moves of one family to one version are one update. With `--group false`, each move is one update.
- The family is the scope of the name, or the part of the name before the first hyphen. Thus `vitest` and `@vitest/spy` at 5.1.2 are one update.
- The updates with a direct dependency come first. The option `--max-units` (40) sets the largest count.
- A new package, a package that goes, and a line with two new versions get no test. The summary lists them.

Each job of an update does these steps:

1. It starts from the merge base. It adds one override of pnpm for each move to `pnpm-workspace.yaml`.
2. The key of an override is the name. When the lockfile has two or more versions of the name, the key is `name@<line>`.
3. It installs with `--no-frozen-lockfile`, because the overrides changed.
4. It makes sure that the lockfile has each new version. A range of a dependent outside the line can stop an override.
5. It starts the check. The job is red when the check fails. That is a result, not a fault of the workflow.

- The two controls are the merge base and the head, with a frozen install.
- The job `report` writes the verdict to the summary of the run and to the artifact `bisect-report`.
- `cause`: the merge base passes, the head fails, and the verdict names each update that fails alone.
- `together`: no update fails alone. Two or more updates together, or a change with no test, make the check fail.
- `base`: the merge base fails too. `head`: the head passes. `incomplete`: a job has no result.
- The job `report` fails only for a job with no result. Each job has only `contents: read`, and the workflow pushes nothing.

## The flip tests

A gate that cannot fail holds nothing, and a green run does not show that it can fail. A flip test starts the check of a gate on the clean copy, which must pass. Then it starts the check with each fault of a stated size, in the same job. Each fault must turn the check red.

A repository keeps its flips in `flips.json`, and its workflow uses the action `flip-tests` after the install:

```yaml
      - run: pnpm install --frozen-lockfile
      - uses: mark1russell7/template/.github/actions/flip-tests@<commit> # main
        with:
          testkit-version: <the exact version of @mark1russell7/rigor-testkit>
```

- Each fault states the reason that its red run must print. A crash, a failed build and a wrong filter are also red, and they do not hold the flip.
- The input `only` selects one gate, for a job of a matrix.
- The first version of the testkit with the bin `rigor-flip` is the version after 0.2.17.
- The README of `@mark1russell7/rigor-testkit` has the format of the file and each verdict ("Flip tests of a gate").

## The clock-forward run

A test that reads the real day can pass today and fail from a later day. An example is a test of a rule that fails from a date. Such a test is a date bomb: it stops each pull request on that day. `reusable-clock-forward.yml` finds it before its day. A new repository gets the caller `clock-forward.yml` from the stamp:

```yaml
on:
  workflow_dispatch:
    inputs:
      at:
        type: string
        default: ""
  schedule:
    - cron: "20 7 * * *"

permissions: {}

jobs:
  tests:
    uses: mark1russell7/template/.github/workflows/reusable-clock-forward.yml@<commit> # main
    permissions:
      contents: read
    with:
      at: ${{ inputs.at || '' }}
```

Each leg installs the repository and starts its tests one time, with the clock moved forward by the days of the leg:

- The leg of 0 days has the real clock. The CI of `main` starts only on a push, so this leg finds a `main` that broke with no push.
- The legs of 1, 30 and 365 days find the date bombs. The error names the time of the clock.
- The run is not a gate of pull requests. To examine one time, start the workflow by hand with the input `at`.
- The clock moves in Node.js only. A shell step, or a program with a built environment, keeps the real time. A test that gives such a program a date takes it from `realNow` of `scripts/workflows/real-now.ts`.
- `.github/actions/clock-forward.test.ts` starts each test of an action that reads the clock, at 1 and at 365 days. Thus a pull request finds this fault before the daily run.

| Input | Default | What it sets |
|---|---|---|
| `days` | `[0, 1, 30, 365]` | The days of the legs, as a JSON array. |
| `at` | (empty) | One time in ISO 8601. With a value, the run has one leg, and its clock starts at this time. |
| `setup` | (empty) | A command after the install and before the tests, with the real clock. |
| `command` | `pnpm run test` | The command that starts the tests. |
| `working-directory` | `.` | The folder of `package.json`. |
| `node-version` | `26` | The version of Node.js, 22.18 or later. |
| `timeout-minutes` | `30` | The time limit of each leg. |
| `in-private` | `false` | The run also starts in a private repository. A private repository pays for each minute, so the default skips the run there. |

The file `.github/actions/clock-forward/clock.ts` moves the clock. Node.js loads it first in each process and in each worker thread of the tests (`NODE_OPTIONS`). These parts have the later time:

- `Date.now()`, `new Date()` and `Date()`
- the functions of `Temporal.Now`

### The clocks that keep the real time

A date bomb in one of these places stays hidden in this run. A test that compares one of them with `Date.now()` fails in this run. Give such a test an explicit clock.

| Clock | What to do |
|---|---|
| Timers, `performance.now()` and `performance.timeOrigin` | They give a length, so they do not need the clock. |
| A child process or a worker thread with its own `env` | Keep `NODE_OPTIONS` and `CLOCK_FORWARD_MS` in its environment. |
| `Date` in a context of `node:vm`, also in the `vmThreads` and `vmForks` pools of Vitest | Give the context a `Date`, or use the `forks` pool. |
| `Intl.DateTimeFormat` with `format()` or `formatToParts()` and no date | Give it `new Date()`. |
| The times of files | Set them with `utimes`. |
| A shell, git and each program that is not Node.js | Give the date as an input. git reads `GIT_COMMITTER_DATE`. |
| The clock of SQLite, for example `unixepoch()` | Give the time as a parameter. |
| The check of a certificate by TLS | Compare `validTo` of `X509Certificate` with `new Date()`. |
| A browser | Set the time in the page, for example with the clock of Playwright. |

`.github/actions/clock-forward.test.ts` holds each row, except timers, SQLite and the browser. A run by hand on 2026-12-29 showed that SQLite keeps the real time. No run measured a browser.

## The rig records

A repository with test rigs keeps the file `docs/rigs.json`. The file names each rig and the cells that the rig covers: environment, fault, layer and load. The map of the rigs in `mark1russell7/rigor` joins the files of the repositories, and a daily gate there holds the coverage. `reusable-rigs.yml` checks a change of the file before it lands. A repository uses it in its `rigs.yml`:

```yaml
on:
  pull_request:
  workflow_dispatch:

permissions: {}

concurrency:
  group: rigs-${{ github.event_name == 'pull_request' && github.ref || github.sha }}
  cancel-in-progress: ${{ github.event_name == 'pull_request' }}

jobs:
  rigs:
    uses: mark1russell7/template/.github/workflows/reusable-rigs.yml@<commit> # main
    permissions:
      contents: read
      pull-requests: read
```

The job "Rig records" does these steps:

1. It reads the files of the pull request with the action `changes`. A pull request that changes no file of the check passes with no check.
2. It installs `@mark1russell7/rigor-testkit` at the version of the input `testkit-version`, 0.2.8 or later. The testkit brings `@mark1russell7/rigor-generators`.
3. The bin `rigor-rigs check` reads the map and the file of each source from GitHub, and compares the coverage with and without the change.

- The check fails on a problem of the file: a bad format, an unknown word, or a cell that cannot exist.
- The check fails on a change that makes a combination worse, loses a combination or adds a gap.
- A gain passes. The log tells the next step: add the gain to `docs/rig-baseline.json` of rigor.
- The file must be a source of the map. Add it to the field `sources` of `docs/rigs.json` of rigor first.
- The token of the run reads the map and the sources, so each source is a public repository.
- The input `paths` adds the files that make the file of rig records, for example a generator.
- The caller has no `paths` on its trigger. A trigger with `paths` fails the rule `gate-trigger` of `@mark1russell7/conventions`.

## The study refresh

A page that states a measured number needs a new measurement at regular times. `reusable-study-refresh.yml` measures again, checks the result and gives the change to a person. It does not push to the base branch. A repository calls it from its own scheduled workflow, and states the size of the run:

```yaml
on:
  schedule:
    - cron: "<minute> 6 2 * *"
  workflow_dispatch:

permissions: {}

concurrency:
  group: study-monthly
  cancel-in-progress: false

env:
  STATED_JOBS: 3
  STATED_JOB_MINUTES: 30
  STATED_REASON: one measurement of the page and the checks of the site

jobs:
  study:
    uses: mark1russell7/template/.github/workflows/reusable-study-refresh.yml@<commit> # main
    permissions:
      contents: write
      pull-requests: write
      issues: write
      actions: write
    with:
      refresh: pnpm --filter ./packages/site run study
      check: pnpm --filter ./packages/site run test && pnpm --filter ./packages/site run build
      paths: |
        packages/site/data/
```

The run has these jobs:

1. `refresh` starts the command `refresh`, then the command `check`. It runs the code of the repository, so it has only read permissions.
2. `branch` commits the data on the branch `study/<YYYY-MM>` and pushes it. A second run in the same month replaces the branch.
3. `deliver` opens the pull request, or updates the open one. The setting "Allow GitHub Actions to create and approve pull requests" can refuse it. Then the job opens one issue with the label `study-refresh` and the compare link. A later run edits that issue, and opens no second one.
4. `ci` starts the workflow of the input `ci-workflow` on the branch. A push with the token of GitHub Actions starts no workflow, but a `workflow_dispatch` does.
5. `report` opens or updates one issue with the label `study-refresh-failed` when a job fails.

The run refuses a refresh, and gives no change, in these cases:

- The tree has a change before the command. The data is then not of the commit.
- The command changes a file outside `paths`.
- A changed JSON file has the field `dirty`, and its value is not `false`. The report is then of a tree with changes, or of a tree with no git status.
- The command changes no file.

The command `refresh` gets these variables:

- `STUDY_COMMIT` is the commit of the run. `STUDY_STARTED` is the start time in UTC, and `STUDY_DAY` is its day.
- `STUDY_BODY` is a file. The Markdown that the command writes there goes into the text of the pull request or the issue.
- `STUDY_ARTIFACTS` is a folder. It has the artifacts of the input `artifacts`, for a study that measures in jobs of its own before this workflow.

| Input | Default | What it sets |
|---|---|---|
| `refresh` | (none) | The command that measures again and writes the data files. |
| `paths` | (none) | The files that the refresh can change, one on each line. A folder has a slash at its end. |
| `check` | (empty) | The checks of the new data, for example the tests and the build of the site. |
| `artifacts` | (empty) | A name pattern of the artifacts of earlier jobs of the same run. |
| `branch` | `study` | The first part of the name of the branch. Two studies of one repository have two names. |
| `deliver` | `auto` | `auto`, `pull-request` or `issue`. |
| `ci-workflow` | (empty) | The workflow that the run starts on the branch, for example `ci.yml`. It needs `workflow_dispatch`. |
| `timeout-minutes` | `45` | The time limit of the job `refresh`. |
| `node-version` | `26` | The Node.js version. |

`STATED_JOBS` counts the jobs `refresh`, `branch`, `deliver` and, with `ci-workflow`, `ci`. The inputs `refresh` and `paths` have no default, so give each of them.

## Release

The `release.yml` of a repository keeps four jobs:

1. `verify` uses the `ci.yml` of the repository.
2. `build` uses `reusable-release-build.yml`.
3. `publish` is a job of `release.yml`. Its one step is the action `npm-publish`.
4. `tag` uses `reusable-release-tag.yml`.

A repository with Changesets has a fifth job, `version`. It uses `reusable-release-version.yml` (`RELEASING.md`, "Changesets").

```yaml
  publish:
    name: Publish to npm
    needs: build
    runs-on: ubuntu-latest
    timeout-minutes: 20
    permissions:
      id-token: write
    outputs:
      published: ${{ steps.publish.outputs.published }}
    steps:
      - id: publish
        uses: mark1russell7/template/.github/actions/npm-publish@<commit> # main
```

### Why the publish job stays in `release.yml`

The trusted publisher of each package on npm names the repository and the workflow file `release.yml`. A change to a trusted publisher needs the 2FA of the owner.

- npm compares the trusted publisher with the calling workflow, not with the shared workflow that holds `npm publish` ([npm docs, trusted publishers](https://docs.npmjs.com/trusted-publishers)).
- The npm docs do not tell how npm accepts a shared workflow of a different repository. The question is open ([npm/documentation#1755](https://github.com/npm/documentation/issues/1755)).
- A composite action operates in the job that uses it. Thus the OIDC token and the provenance statement stay the same as before.

Thus the job that holds `id-token: write` stays in `release.yml`, and only its steps are shared. The other jobs need no OIDC token. They are shared workflows.

### The security of the release

- `release.yml` starts with `permissions: {}`. Each job gets only the permissions that it needs.
- The jobs `build` and `verify` run the code of the repository with `contents: read` only.
- The job `build` stops the run before the checkout when the commit is not on `main`. Thus a manual run on a different branch publishes nothing (`RELEASING.md`).
- The job `publish` holds `id-token: write`. It does no checkout and no install. It starts only the pinned action.
- The job `tag` holds `contents: write`, from its caller job. It starts no code of the repository.
- Renovate does not change `release.yml`. The release session moves its pins (`RELEASING.md`).

### Inputs of the release

Most repositories need no inputs. A repository with more release steps uses these inputs. Each default keeps the standard release.

| Workflow or action | Input | Default | What it sets |
|---|---|---|---|
| `reusable-release-build.yml` | `require-main` | `true` | The check that the commit is on `main`. Only `actions-test.yml` sets `false`. |
| `reusable-release-build.yml` | `node-version` | `26` | The Node.js version of the build. |
| `reusable-release-build.yml` | `node-version-file` | (empty) | A file with the Node.js version, for example `.nvmrc`. It replaces `node-version`. |
| `reusable-release-build.yml` | `build` | (empty) | The build command. Empty starts the root `build` script, or else the `build` script of each published package and its dependencies. |
| `reusable-release-build.yml` | `mode` | `auto` | `auto`: the pending changesets give the mode. `publish`: the run packs also when changesets wait (RELEASING.md, "The input mode"). |
| `reusable-release-build.yml` | `after-pack` | (empty) | A command after `pack.ts` and `tags.ts`, before the upload of the artifacts. |
| `npm-publish` | `new-packages` | `error` | `warning`: a package that is not on npm gives a warning, and the step does not fail. With each value, the step also skips the dependents of that package. |
| `npm-publish` | `node-version` | `26` | The Node.js version of npm. |
| `npm-publish` | `time-limit-minutes` | `17` | The time after which the step starts no publish and no wait (`RELEASING.md`, "A release that stops at its time limit"). Set it 3 minutes below `timeout-minutes` of the job. |
| `reusable-release-tag.yml` | `published` | (empty) | The versions that the job `publish` published. |

The command `after-pack` operates in the build job, with `contents: read` only:

- `RELEASE_DIR` is the folder of `packages.txt` and the tarballs. `TAGS_FILE` is the plan of the tags.
- The command can test the tarballs, add files to the artifact `release`, and change the plan.
- Each line `name=value` that it writes to `GITHUB_OUTPUT` goes into the output `after-pack` of the workflow. This output is a JSON object.
- A later job reads a value with `fromJSON(needs.build.outputs.after-pack).<name>`.

Each entry of the plan of the tags has `name`, `version`, `tag`, `prerelease` and `notes`. The job `tag` also reads three optional fields:

- `title`: the title of the GitHub release. The default is the tag.
- `tarballs`: an array of package names. The release gets the tarball of each package as a file.
- `latest`: `true` makes the release of this entry the latest release of the repository (`--latest`). The other releases of the run get `--latest=false`.

At most one entry sets `latest`. A prerelease does not become the latest release. When no entry sets `latest`, the job gives no `--latest` flag, the same as before.

The `tags.ts` of the template does not write these fields. The `tags.ts` of a repository can write them. The command `after-pack` can also add them.

### More jobs in `release.yml`

A step that needs `id-token: write` stays in `release.yml`, for example a publish to the MCP registry. It does not go into a shared workflow:

- Put it in a job after the job `publish`, with only the permissions that it needs.
- The job does no checkout and no install. It reads its files from the artifact `release`.
- The output `published` of the job `publish` and the output `after-pack` of the job `build` tell the job when to operate.

## Mutation

The workflow `reusable-mutation.yml` starts the mutation tests of a repository with [Stryker](https://stryker-mutator.io) and `@mark1russell7/rigor-mutation`. A mutation test changes the source a little (a mutant) and starts the tests. The score is the percent of the mutants that the tests detect.

The lane file `mutation.json` of the repository names the packages, their globs, their parts and their gates. The README of `@mark1russell7/rigor-mutation` tells its format. The repository has these `devDependencies`: `@mark1russell7/rigor-mutation`, `@stryker-mutator/core` and `@stryker-mutator/vitest-runner`, 10.1.0 or later. Stryker 10.0 started no test on each mutant with Vitest 5. The workflow needs `@mark1russell7/rigor-mutation` 0.1.8 or later. The job `plan` fails with an older version.

The job `plan` checks the disabled mutants (`rigor-mutation disables`) and the relative paths of each package (`rigor-mutation load-check`). Then it gives the selections. Stryker copies the folder of each package, so a relative path that leaves the folder finds no file in the copy. A test file that does not load fails no test, so the plan fails before any runner starts. The job `mutate` starts Stryker for each selection on its own runner. Then it applies the gate of the package. A selection under its gate fails, and the message names it. The artifact `mutation-<selection>` has the HTML and JSON reports.

Stryker stops after `stop-minutes`, before the time limit of the job. Then the job writes "no score" to the summary, uploads the report and fails. The job `gate` starts after each `mutate` job, also after a failure. It reads the reports of all the selections in one `scores` command (`--reports`) and applies the gate again. A selection with no report fails, and the gate names it. The command of the gate stops after 10 minutes. A stopped gate fails, also with `report-only`. GitHub cancels a job at its time limit, and a cancelled run is not a red run, so nobody gets a notice. Thus each step of the job `gate` has its own time limit, and their sum is below the limit of the job. A step that stops at its limit fails the job.

The gate of a package with parts applies to each part. With `"gateOver": "package"` in the lane, the job `gate` applies it to the sum of the mutants of all the parts. A part that has no report makes the package a no read. The job `mutate` of a part then applies no gate (`--alone`).

A score is a read of the tests only when the run read all of them. Thus `Score` and the job `gate` also fail a selection when its report does not read a test file on the disk (`--test-files`). The field `notRead` of the package in the lane names each exception, with its reason.

Five inputs change a run.

- `test-counts` names a file with the last good count of the tests of each selection. A count that fell by more than `maxTestFall` percent of the lane fails the selection. The default is 20. The job `gate` uploads the new counts as the artifact `mutation-test-counts`. Commit the file after a good run.

- `dry-run` starts only the tests of each selection under Stryker, with no mutant. Start it on a pull request that changes the lane files or the test config. A selection whose tests fail under Stryker then fails before the long run. A dry run has no score, so `Score` and the job `gate` do not run.
- `changed` names the changed files, from the folder of the lane file. Only the runs with a changed file start, and each run mutates only its changed files. A plan with no run starts no job `mutate`.
- `report-only` writes the scores, but a score under the gate fails nothing. A run of the changed files of a night is a sample of the package, so it is report only. The weekly run of all files keeps the gate.
- `plan-only` starts only the job `plan`. No job `mutate` and no job `gate` start. The plan takes some minutes, so a pull request that does not change the lane files starts it.

The parts of the lane must hold each source file. A pull request that adds a source file in no part must fail. Thus each pull request starts the job `plan`, also when it does not change the lane files. The job `changes` decides only between a dry run and a plan only:

```yaml
jobs:
  changes:
    runs-on: ubuntu-latest
    permissions:
      pull-requests: read
    outputs:
      match: ${{ steps.changes.outputs.match }}
    steps:
      - id: changes
        uses: mark1russell7/template/.github/actions/changes@<commit> # main
        with:
          paths: |
            mutation.json
            mutation-disables.json
            pnpm-lock.yaml
            .github/workflows/mutation.yml
  mutation:
    needs: changes
    uses: mark1russell7/template/.github/workflows/reusable-mutation.yml@<commit> # main
    with:
      dry-run: ${{ github.event_name == 'pull_request' && needs.changes.outputs.match == 'true' }}
      plan-only: ${{ github.event_name == 'pull_request' && needs.changes.outputs.match != 'true' }}
```

The job `mutation` has no `if`. An `if` with the output `match` skips the plan, and then a new source file in no part merges green. The conventions rule `mutation-plan` finds such an `if` in each caller.

A mutation run is long. Thus a repository starts it from a scheduled workflow, not from each pull request. The workflow states its size in its `env`. A check compares the real run with these values:

```yaml
on:
  schedule:
    - cron: "<minute> 4 * * 1"
  workflow_dispatch:
env:
  STATED_JOBS: 3
  STATED_JOB_MINUTES: 90
  STATED_REASON: one runner for each part of the package
jobs:
  mutation:
    uses: mark1russell7/template/.github/workflows/reusable-mutation.yml@<commit> # main
```

`STATED_JOBS` is the number of jobs, with the job `plan`. `STATED_JOB_MINUTES` is the sum of the minutes of the jobs.

A package can import the build of a different package of the same repository. A checkout has no build, so the tests of the package fail before the first mutant. The input `build` gives the command of the build:

- The step `Build` of each job `mutate` starts the command with bash, before Stryker copies the folder of the package. Thus the copy also has the build of the package.
- The variable `DIR` has the folder of the package of the selection. Thus `pnpm --filter "{$DIR}..." build` builds only the package and the packages that it imports.
- A command that fails stops the job before Stryker starts.

| Input | Default | What it sets |
|---|---|---|
| `selections` | (empty) | The packages or parts to mutate, separated by spaces or commas. Empty gives each part of each package with parts, and each other package. |
| `lane` | `mutation.json` | The lane file. |
| `concurrency` | `4` | The test processes of Stryker on each runner. |
| `timeout-minutes` | `120` | The time limit of each selection. Divide a package into parts when one selection needs more. |
| `stop-minutes` | `0` | The time after which Stryker stops. `0` gives `stopMinutes` of the lane, at most `timeout-minutes` minus 10. |
| `dry-run` | `false` | Start only the tests, with no mutant and no gate. |
| `plan-only` | `false` | Start only the job `plan`: the checks of the disables, the relative paths and the parts. |
| `changed` | (empty) | The changed files, separated by commas or lines. Only their runs start. It takes an empty `selections`. |
| `report-only` | `false` | Write the scores, but do not fail a score under the gate. |
| `test-counts` | (empty) | The file of the last good test counts. A fall of a count fails the selection. Empty compares no count. |
| `build` | (empty) | The command of the build before Stryker. `DIR` has the folder of the package of the selection. Empty starts no build. |
| `node-version` | `26` | The Node.js version. |
| `working-directory` | `.` | The folder of the root `package.json`. |
| `runners` | (empty) | Own runners for the jobs, as in `reusable-ci.yml` (refer to "Own runners"). A private repository gives its own runners here. |

The gates are in the lane file, not in an input. Thus a local run and CI use the same gate.

## Pages

`reusable-pages.yml` has five jobs. The job `ref` decides if the commit of the event builds and deploys. It starts no code of the repository.

The job `build` checks out the commit of the event, with no ref of its own. It installs, builds the site, adds the pages of `site-pages` and uploads the Pages artifact. It gets only read permissions. The job `deploy` deploys the artifact. It starts no code of the repository. Its action cancels a deployment after 606 s, before the job limit of 26 minutes. The job `deploy` uses the action `deploy-retry`. When GitHub refuses the first try with a server error (HTTP 5xx), the job waits 60 s and tries one more time. The summary of the job tells it, and the log tells which try passed. A 4xx, a timeout and a failed deployment fail at once. An error with no status fails at once too. The status comes from the errors that `deploy-pages` prints, which the action keeps in a file. The log pages of the runner cannot give it, because the runner holds them in a buffer until the action ends. No run on GitHub has shown the second try yet. The folder `notes/deploy-retry-runner` has the job that shows it, as a patch. From 2026-10-29 to 2026-12-29, five Pages deploys of 95 public repositories failed with a 5xx. Four had a 500, and one had a 502. The job `indexnow` calls the search engines.

The job `failure-issue` opens an issue when a run on the default branch fails ("The issue of a failed run").

The job `build` uses two actions. `site-config` reads the site config, and `pages-build` builds the site. The check of a pull request uses the same two actions ("The site config").

The site values are in `.github/site.json`:

```json
{
  "build": "pnpm --filter @crawler/site run build",
  "out": "packages/site/dist",
  "env": { "SITE_BASE": "/{repo}", "ASTRO_TELEMETRY_DISABLED": "1" },
  "roadmap": "docs/ROADMAP.md",
  "packages": "polite-crawler,polite-crawler-mcp",
  "site-check": true
}
```

The caller `pages.yml` gives only the permissions:

```yaml
on:
  push:
    branches: [main]
  # After a release, so that the Releases page has the new version (the rule pages-after-release)
  workflow_run:
    workflows: [Release]
    types: [completed]
    branches: [main]
  schedule:
    - cron: "17 */3 * * *"
  workflow_dispatch:

permissions: {}

# A deployment in progress always ends. A newer run replaces only a run that waits (the rule main-runs-finish).
concurrency:
  group: pages
  cancel-in-progress: false

jobs:
  pages:
    uses: mark1russell7/template/.github/workflows/reusable-pages.yml@<commit> # main
    permissions:
      contents: read
      actions: read
      # The job failure-issue opens an issue when a run on main fails
      issues: write
      pull-requests: read
      checks: read
      statuses: read
      pages: write
      id-token: write
```

The job `site` of `ci.yml` checks the site of each pull request, and "CI OK" needs it:

```yaml
  site:
    uses: mark1russell7/template/.github/workflows/reusable-pages-check.yml@<commit> # main
    permissions:
      contents: read
```

- A repository that publishes a package also starts Pages after a release, with `workflow_run` of `Release`, and on each day. A release starts no Pages run by itself, so the Releases page is behind npm until the next build. The rule `pages-after-release` of `@mark1russell7/conventions` examines both triggers, and `conventions fix` writes them.
- The job `ref` writes its decision and the reason to the step summary of the run.
- A push to `main` deploys its commit. A pull request and a push to a different branch only build.
- A schedule, a run by hand, a repository dispatch and a run after a release build the head of `main`. They deploy it when its CI passed, or while its CI runs and `pending` is `head`.
- A red head of `main` deploys nothing. The site keeps its last deploy and does not go back to an older commit.
- A run after CI deploys only when the commit of CI is the head of `main`. Else the CI run of the newer commit deploys it.
- A caller on `workflow_run` after CI is also correct. A failed CI run, a CI run of a pull request and a CI run of a push to a different branch build nothing. The job `build` examines the branch, so the filter `branches: [main]` of the caller is not necessary.
- The input `pending` is `head` by default. With `pending: green`, a head whose CI runs deploys nothing.
- The inputs of `site-pages` go to the action: `site-pages-version`, `roadmap`, `base`, `packages`, `changesets`, `group`, `css`, `site-name` and `data-only`.
- An empty `site-pages-version` (the default) builds the Releases page and the Status page with the bundle of site-pages at the template commit of the workflow. A version range installs that version from npm.
- `site-pages: false` builds the site without the Releases page and the Status page.
- Without `roadmap`, the Status page shows only the open pull requests and issues. The rule `roadmap-parses` of `@mark1russell7/conventions` thus needs `roadmap` in the site config or in each call, or `site-pages: false`.
- `site-check: true` checks the built pages in a headless Chromium before the upload. A failed check stops the deploy. The next list tells the check.
- The check opens each page of `site-check-pages` (default: the home) at the widths 360, 400 and 1280, in light and dark.
- A page fails when it is wider than the screen, or an element goes past the right edge.
- A page also fails when it shows no text, or a text area hides its text.
- A page also fails when a box with `overflow-x: hidden` or `clip` cuts text.
- A page also fails when a table in a box that scrolls goes out of view at a phone width.
- The attribute `data-overflow-ok` marks a box that is meant to scroll or to clip. The `README.md` of `site-pages` tells the rule and what does not count.
- A console error, an exception or a failed request also fails the page.
- A page that links to other sites of its origin names their paths in the meta tag `site-check-other-paths`. The `README.md` of `site-pages` tells the rule.
- `site-check-probe` is a JavaScript or TypeScript file that tests the interactive core of the home. Its checks run at each width. The check removes the types of a `.ts` file, so the site needs no build step for its probe. `site-pages check --help` tells its functions.
- `site-check-probe` also takes a probe for other pages, as `<page>=<file>` pairs separated by commas, for example `test-probe.js, /structures/=src/structures-probe.ts`. A file with no page is the probe of the first page. A page with no probe has none.
- `site-check-bare-errors` is `fail` or `report`. With `fail`, a text with the shape of an error outside an error view fails its view. Empty reads the field `sitePages.bareErrors` of `package.json`.
- `site-check-wide-font` is `fail`, `report` or `off`. With `fail`, a view that fits in its own fonts but not in a wide font fails. Empty reads the field `sitePages.wideFont` of `package.json`. No field gives `report` before 2027-01-25, and `fail` from that day.
- `site-check-main` is `fail`, `report` or `off`. With `fail`, a view with no `main` element fails, and so does one whose `main` shows no text. Empty reads the field `sitePages.mainText` of `package.json`. Only the file `.github/site.json` has this key.
- A repository with one package sets `site-check-bare-errors`, `site-check-wide-font` and `site-check-main`, not the fields. A field changes the `package.json` of its npm release.
- The check uses the Chromium of `playwright-core` at `site-check-playwright`, from the action `setup-playwright`. The artifact `site-check` has the screenshots and `report.json`.
- `playwright-browsers` names the Playwright browsers that the build needs, for example `chromium`. The action `setup-playwright` installs them before the build.
- `playwright-command` is the Playwright CLI of the repository, for example `pnpm --filter @vex/site exec playwright`. Its version is the version of the build.
- On a Linux runner with no passwordless sudo, the action installs only the browsers. The image of the runner must have their system packages, or the action fails and names the missing ones.
- The install has a cache, a time limit and one more try. Thus the build command needs no `playwright install` of its own. The rule `playwright-install` of `@mark1russell7/conventions` finds such an install.
- Two calls of `reusable-pages.yml` in one run need two values of `artifact-prefix`. The prefix goes before the names `github-pages` and `site-check` of the artifacts.
- A download by name gets only the latest artifact of the name. `download-artifact` also finds by ID only the latest artifact of each name. Thus two artifacts of one name in one run are a fault.
- The check starts from the bundle `.github/actions/bundles/site-pages.mjs` of the template commit of the workflow. It needs Node.js 22.13 or later.
- A site with its own Pages workflow uses the action `site-check` before the upload of the Pages artifact. The inputs have the same names, and `out` is the built site.
- A site with its own Pages workflow uses the action `data-stamps` for the freshness gate. Its input `stamps` is the file of stamps in the built site.
- The input `base` of the action `data-stamps` checks a change against its base. The action `pages-build` gives it as `data-stamps-base`. With `auto`, the base of a pull request is the first parent of the merge commit. On another branch, it is the merge base with the default branch. After a fault, the action builds the base in a second worktree. The fault fails the check only when the change causes it, so old data on the default branch does not fail each pull request.
- With no `base`, and on the default branch, the gate checks all the rules. So the scheduled build of the default branch fails on old data. When the base does not build, the check of the change also has all the rules.
- A scheduled build or a build after a release can build an older green commit. When that commit does not have the file of stamps yet, the gate warns and skips. When the build is of the commit of the workflow, a missing file fails the gate.
- The workflow `site-audit.yml` of the template checks the live home of each public site each Monday. Start it by hand from the Actions tab.
- The audit reads each public site. The input `skip` takes a site out, and each entry has its reason: `name=reason`. An entry with no reason, or with a name that no owner has, fails the run. The log and the summary name each skipped site with its reason.
- The audit does not fail for a bad site. Its artifact `site-audit` has the screenshots, `report.json` of each site and `audit.json`.
- The job `nav` of the audit starts `site-pages nav` on each site. Its artifact `site-nav` has the screenshots, `report.json` of each site and `nav.json`.
- The command `node scripts/workflows/bar-patches.ts --out <folder>` writes the patch that turns the bar on for each public site. The repair of the old header is one step of it. A site with no patch has the reason in the table.
- The query `node scripts/workflows/live-bars.ts` reads each live site and counts its bars at 1280 and at 390 pixels. With `--check`, a site fails if the shared bar is not its one bar. No workflow starts it. The check `oneBar` holds the deploy of a site only when its repository sets `fail`.
- The field `sitePages` of this repository is also the setting of the audit. Thus a site with two bars, or with no bar, has a failed view in the audit.
- The audit does not read the mode that a site chose for the wide font. So `wideFont` is `report` in that field, and a site with the mode `report` or `off` has no failed view for it. The site of the template has `fail` in its own `.github/site.json`. The job `compare` gives each site the mode of its config.
- The query `node scripts/workflows/bar-sites.ts --report nav.json` gives the state of the site bar on each public site. A site has it, can have it, needs a repair first, or has no read. The query needs a run that also crawled the sites with the bar (the input `preview-bar`).
- The job `nav` has one job for each shard of 8 sites or fewer, not one job for each site. Each job waits for a runner of the account.
- Each site has its own time limit: 5 minutes in the job `audit`, and 12 minutes in the job `nav` (10 minutes for each crawl). The step stops a site at its limit, names it in an error and goes on with the next site. The result is red.
- A shard of the job `nav` stops after 40 minutes, before the job limit of 45 minutes. The step names each site that had no time left.
- Each pull request starts `site-audit.yml`, so its check "Site audit OK" is always there. A pull request that changes the crawl starts the job `nav`. A pull request that changes the site check starts the job `compare`. A change of `site-audit.yml` starts only the jobs whose text changes.
- `site-bar: true` writes the shared site bar into each built HTML page. `site-bar-pages` names the pages of the bar, for example `Demo=demo/,Docs=docs/`. `site-bar-npm` gives the npm link.
- The first stop of the keyboard on each page with the bar is a skip link. The bar comes after the skip link of the page. A page with no skip link gets one in the bar.
- The site of an owner is at the root of its host. Its home page names the paths of the other sites in the meta tag `site-check-other-paths`. The bar shows such a page of `site-bar-pages` under "Other sites", and the crawl does not open it.
- With `site-bar: true`, the crawl `site-pages nav` examines the built site. A page with no bar, a page more than 2 clicks from home or a page with no way back stops the deploy. The crawl reads each page at 1280 px and at 360 px. A bar wider than the screen is a warning first, and then a failure. The same applies to a bar that covers a control of the page, from 2027-01-25.
- A site with a header that is fixed to the top gives the bar a place below that header: an empty `<div data-site-bar-place></div>`.
- A header of the site that shows a link of the bar again also stops the deploy. Remove the links of the bar from the header of the site in the same change. Give each control of the header, for example a theme button, the attribute `data-site-bar-tool`. The bar then holds it.
- `scroll-cue` (default `true`) gives each code block of each built HTML page the scroll cue of `site-pages cue`. A block wider than its box shows a fade at the edge with more content. The policy of a page with a CSP `meta` gets the hashes of the inline style and script. Thus a page needs no `'unsafe-inline'` for the cue or the site bar.
- A code block with `data-overflow-ok` keeps no cue. `scroll-cue: false` stops the step.
- `deploy: false` builds and uploads the artifact, with no deploy.
- `indexnow-key` sends the URLs of `sitemap.xml` to the IndexNow engines after each deploy that is not scheduled.
- The site must serve `<key>.txt` with the key. The key is public. A failure of the job `indexnow` does not fail the deploy.
- `github-token: true` gives the build `GITHUB_TOKEN`, with the read permissions of the build job.
- The workflow gets the actions of the same template commit as the workflow file. A second checkout gets them.
- Each public repository has a site. The rule `pages-site` of `@mark1russell7/conventions` needs a call of this workflow without `deploy: false`.
- The Pages source of the repository is "GitHub Actions". `scripts/stamp/settings.ts` sets it ("The settings of a new repository").

### The compare of the site check

A change of the site check can fail a page that passed before. The site sees the failure only when its pin moves. Thus the job `compare` of `site-audit.yml` examines each change of the check before it merges.

- The job starts on a pull request that changes `packages/site-pages/src/check`, `bar`, `render/html.ts`, `scripts/workflows/site-compare.ts` or the text of the job.
- For each public site with a site check, `scripts/workflows/site-compare.ts` reads the pages and the widths of its site config.
- The config is `.github/site.json`, the inputs of the call of `reusable-pages.yml` without `deploy: false`, or the inputs of the action `site-check`.
- The script reads the config of each site of its shard before the first check. A read after a long check can fail on a closed connection.
- The script starts the check of the base and the check of the pull request on the live pages. Then it compares the problems of each view.
- A view is a page at one width in one color scheme. A problem that only the new check finds is a new problem.
- A site with a new problem gets a second pair of checks. Only a new problem of both pairs fails the job. A problem of one pair is a warning.
- A site that the script cannot read fails the job, because a no read is not a pass at any time. The summary names each such site with its error.
- The script cannot read a site when its config gives an error or when the check of the base gives no report.
- A site with a report of the base and no report of the pull request fails.
- A site with no site check is out of scope, because no change of the check fails its deploy. The probes of the sites are not part of the compare.
- One check has a limit of 15 minutes, and all checks of a site have 30 minutes. A shard stops after 80 minutes, before the job limit. A site with no time left fails with its name.
- The job has 4 shards. Two shards start at one time, after the job `nav`. One check of all sites is approximately 1000 views, or 65 minutes.
- The artifact `site-compare-<shard>` has `compare-<shard>.json`, and the report and the log of each check. Only a site with a new problem keeps its screenshots.

### The compare of the conventions rules

A change of a rule of `@mark1russell7/conventions` can fail a repository that passed before. The repository sees the failure only when its pin moves. Thus the job `rules` of `ci.yml` examines each change of the rules before it merges.

- The job starts on a pull request of the template that changes `packages/conventions/src`, `scripts/workflows/rule-compare.ts`, `scripts/lib/gh.ts` or `ci.yml`. A change of a test file only does not start it.
- The job asks only for `contents: read`. The job `verify` of `release.yml` uses `ci.yml` with that grant, and a job that asks for more stops each release run at its start. The test `scripts/workflows/call-permissions.test.ts` holds this for each call of a workflow of the template.
- `scripts/workflows/rule-compare.ts` lists the public repositories that are not archived, of each owner of `packages/conventions/src/owners.ts`. Thus a repository that moves to another owner stays in the compare.
- The list comes from `publicRepos` of `scripts/lib/gh.ts`, with its retry after a transient error. The script clones each repository at its default branch, with one commit.
- A repository with no dependency on `@mark1russell7/conventions` in its root `package.json` is out of scope. The template is out of scope, because its own CI examines it.
- In each clone, the script starts `conventions check --json --no-base` of the base and then of the pull request.
- The two checks get the event file of a dispatched run of that repository. Thus no rule reads the pull request of the template, and a rule that examines a change skips.
- The checks do not get the secret `CONVENTIONS_PRIVATE_PATTERNS`. Thus no private name goes into the report.
- A place is a rule with a file and a line. A failure is a break of a rule with the status `break`, or a rule that threw.
- A place with more failures in the check of the pull request than in the check of the base has new failures.
- A place with the same count and a different text has a changed text. A changed text is not a new failure, and the summary counts it.
- A failure of the base at a place with fewer failures in the pull request is a gone failure. The summary counts and lists them, so a fix shows each repository that it changes.
- A repository with a new failure gets a second pair of checks. Only a new failure of both pairs fails the job. A new failure of one pair is a warning.
- A repository with no result of the base is a no read, with a warning. A repository with a result of the base and no result of the pull request fails.
- A pull request that moves a day `failsFrom` after today needs a row in `MOVED_DAYS` of `scripts/conventions-audit/moved-days.ts`. With no row, the job fails.
- The summary names each rule that skips in each repository with a result. The compare cannot read such a rule.
- The artifact `rule-compare` has the folder `conventions`. It has `rule-compare.json`, and the output, the log and the event file of each check.
- The fix of a new failure merges with its migration. An example is a sync rule of the release train that changes each repository before the rule fails.

### The audit of the conventions check

A rule holds only in a repository whose CI starts the full check. The workflow `conventions-audit.yml` of the template finds each public repository that does not, each day.

- `scripts/conventions-audit/main.ts` lists the public repositories that are not archived, of each owner of `packages/conventions/src/owners.ts`. It reads the root `package.json` and the workflow files of the default branch.
- A workflow counts only when a push, a pull request or the merge queue starts it. A job with `if: false` does not count.
- A job that calls `reusable-ci.yml` starts the check when its input `scripts` has `check:conventions`. A job with no input `scripts` gets the default list of this file.
- A step starts the check when its script starts the command `conventions check`, or a script of `package.json` that starts it. A loop over script names also counts.
- A check with `--rule` is partial: it does not count. A job that calls a workflow of the same repository starts the check of that workflow.
- The verdict of a repository is one of these. "covered": a workflow starts the full check. "no dependency": the root `package.json` has no `@mark1russell7/conventions`.
- "no script": the repository has no script `check:conventions`. "partial script": the script has `--rule`. "not in CI": the script exists, and no workflow starts it.
- A fork and a repository with no `package.json` are out of scope.
- An entry of `scripts/conventions-audit/exceptions.json` covers a gap of one repository. It has the repository, the reason and its last day (`until`).
- The summary has a table of the gaps and the baselines of the rule `no-console` of each repository. The artifact `conventions-audit` has `conventions-audit.json`.
- The scheduled run fails when the audit cannot read a repository. Until the day `FAILS_FROM` of the workflow (2026-12-16), a gap gives a warning. From that day, it fails the run.
- The audit also runs each rule whose day `failsFrom` is in the next 30 days over the files of each repository (`scripts/conventions-audit/upcoming.ts`). Each rule runs as on its day.
- A rule with the function `decide` holds the day of each new kind of break itself. The audit finds the first day of the window on which the breaks of such a rule fail.
- A step of a reusable workflow can also have a day, in its variable `FAILS_FROM`. The audit examines each such step of the window in each repository (`scripts/conventions-audit/shared-steps.ts`).
- Each dated step needs a check in `STEP_CHECKS` of that file. A test fails for a step with no check, and the audit then reports a no-read.
- The check of the step "Version bump of the API change" compares each API report with itself. An export that does not fit itself makes a correct change red.
- The audit installs no packages. A fault that can come from a missing package is thus no break. The state is then "not read", and the summary names the export.
- The audit reads the step at the pin of each repository. An `api-report` older than 0.7.0 is red when the pin has the step without its repair.
- The checks of a built site also have days (`scripts/conventions-audit/site-days.ts`). The audit builds no site, so it lists each such check and the repositories that start it as "not examined".
- The check uses the compare of the template. An older installed version can find a fault that this compare does not find. On 2027-01-01, 40 of 41 ready repositories also fit with version 0.7.3.
- The summary gives the state of that step in each repository: ready, red for a correct change, no gate (the installed `api-report` is older than 0.7.0), not started or not read.
- The artifact has the file `dated-items.json` in the format `dated-items/1`. It has one item for each repository that turns red in the window, with the first day, the rules and the first places.
- `scripts/conventions-audit/issue.ts` writes these items into one open issue with the label `dated-rules`. It closes the issue when no repository is left. A repository with no read, or a check that the audit does not examine, keeps the issue open.
- The folder `notes/dated-rules-issue` has the job that starts this script, as a patch of the workflow. Until a person applies it, no issue opens.
- A repository runs the rules of its lockfile. When the day of a rule moves, a repository with an older version keeps the older day. `scripts/conventions-audit/moved-days.ts` has each move, and the audit uses the day of the version in `pnpm-lock.yaml` of the repository.
- A new rule protects a repository only from the bump that installs it. The summary lists each installed version with its repositories, the oldest first (`scripts/conventions-audit/versions.ts`).
- The summary lists the repository, the rule, the file and the line of each break. These breaks turn the CI of the repository red on the day.
- From 7 days before the day, such a break fails the scheduled run. An error names the repository, and GitHub sends its notice of a failed run.
- The input `today` starts a replay. The audit takes that day as its day, and it reads the last commit of each default branch up to that day. The rules are the rules of the checkout.
- The audit is not a gate of pull requests. To test a change, start the workflow by hand on its branch, with `strict` false.

### The compare of the import boundaries

A change of `@mark1russell7/boundaries` can also fail a repository that passed before. The same job `rules` examines it with `rule-compare.ts --tool boundaries`.

- The step starts on a pull request that changes `packages/boundaries/src`, `scripts/workflows/rule-compare.ts`, `scripts/lib/gh.ts` or `ci.yml`. A change of a test file only does not start it.
- The step starts also after a failure of the compare of the rules. Thus the summary has the result of each compare.
- A repository is in scope when its root `package.json` has a dependency on `@mark1russell7/boundaries` and the script `check:boundaries`.
- The script is a list of commands with `&&`, and one command starts with `depcruise`. The compare starts only that command. The other commands are other checks.
- A word is plain, or text in quotes with no space, variable or escape. A glob in quotes goes to `depcruise` as it is. Each other script is a no read, with a warning.
- The script installs each clone with `pnpm install --frozen-lockfile --ignore-scripts`. A failed install is a no read.
- Before each check, the script links the package of the base, or of the pull request, into the `node_modules` of the clone.
- Each check starts the words of `check:boundaries` with a JSON output. The clone gets no build, so an import that resolves only after a build gets the same result in both checks.
- Each rule of the rule set is a rule of the result. A violation of a rule with the severity `error` is a failure. A violation of each other severity warns.
- A place is a rule and the file of the import. The text of a failure tells the target of the import.
- New failures, changed texts and gone failures follow the rules of the compare of the conventions rules.
- Each check also counts the excluded files: the tracked source files of the clone that the option `exclude` of the JSON output removes. The summary has a table of the counts of the base and of the pull request. A pull request that excludes more files of a repository gives a warning. Before 0.4.0, the boundaries excluded each file of a package folder with the name `bench`, and no check told about it.
- The artifact `rule-compare` has the folder `boundaries`. It has `rule-compare.json`, the install log of each clone, and the result and the log of each check.

### The issue of a failed run

A failed run of a push or of a schedule has no reader, and the site keeps its old deploy. The job `failure-issue` thus opens the issue "The Pages build of main fails".

- The issue has the link of the run, the commit, the event, the time and the result of each job.
- One fault has one issue. The next failed run writes its values into the open issue. Close the issue when a run passes again.
- A pull request, a push to a different branch and a cancelled run open no issue.
- The caller job gives `issues: write`. Without it, the job fails and its error names the permission. A run that passes needs no change.
- The job asks for no permission itself. GitHub stops a caller at its start when a called job asks for more than the caller gives.
- The job starts no code of the repository.
- `failure-issue: false` turns the job off.
- A repository with its own alert job deletes that job when its pin has this workflow. Else one fault opens two issues.

### The site config

The file `.github/site.json` is the one home of the values of the site. The deploy of `main` and the check of each pull request read it. Thus a pull request checks the site that `main` deploys.

- The keys of the file are the site inputs of `reusable-pages.yml`, with the same names and the same defaults. The file needs `build` and `out`.
- Three keys are only in the file: `site-check-main`, `artifacts` and `artifacts-path`. `artifacts` is a glob of artifact names, and `artifacts-path` is their folder (default `artifacts`).
- With `artifacts`, the build gets the reports of earlier jobs of the same run. See "A site with reports of other jobs".
- The inputs `pending`, `deploy`, `failure-issue`, `fetch-depth`, `ci-workflow`, `artifact-prefix`, `page-url` and `timeout-minutes` stay in the call. They are not keys of the file.
- In each string value, `{owner}` is the owner of the repository and `{repo}` is its name. For example, `"SITE_BASE": "/{repo}"`.
- A boolean key takes `true` or `false`. The key `env` is an object of strings.
- An unknown key, a value of the wrong type or a file that is not JSON stops the build with a message.
- When the repository has the file, a call that also gives a site input with a value different from its default fails. Give each site value in one place.
- A repository with no file keeps its site inputs in the call of `reusable-pages.yml`. The check of a pull request needs the file.
- The job `site` of `ci.yml` uses `reusable-pages-check.yml`. "CI OK" needs the job, so a pull request with a bad site does not merge.
- The check builds the site and starts the site check and the probe, as the deploy does. It uploads the artifacts and deploys nothing.
- GitHub counts the permissions of a called workflow against the grant of the caller job. A CI job of a pull request has no write permission.
- Thus `reusable-pages-check.yml` gets only `contents: read`. On a public repository, each read of `site-pages` works with this token.
- The rule `roadmap-parses` of `@mark1russell7/conventions` reads the file. It reports a bad file on the pull request, before the deploy reads it.
- The rule `site-check-in-ci` of `@mark1russell7/conventions` holds this form. It needs the file and a job that checks the site, in the needs of "CI OK".
- The job starts the page check only when the file has `"site-check": true`. The key `site-bar` starts only the navigation crawl. The rule `site-check-on` needs this value, and it fails from 2027-01-25.
- When `ci.yml` has a job `site` of its own, the check job gets the first free id of `site-check`, `site-check-2` and the next ones. The rule finds the check job by its workflow, not by its id.
- The rule also finds a site input in the call of the deploy. It finds a deploy that a pull request starts, directly or through a call.
- The preset `site` of `template-cli` writes `.github/site.json`, and the stamp writes the job `site` into `ci.yml`.

### A site with reports of other jobs

A site can show the results of jobs that need their own runners, for example one browser job for each engine. Each of these jobs uploads its report as an artifact. Then the shared Pages workflow builds the site with the artifacts:

```yaml
jobs:
  browser:
    # ... a matrix of engines. Its last step uploads the artifact reports-${{ matrix.engine }}
  pages:
    needs: [browser]
    # The site also builds after a failed browser job, but not after a cancel
    if: ${{ !cancelled() }}
    uses: mark1russell7/template/.github/workflows/reusable-pages.yml@<commit>
```

```json
{ "build": "pnpm site:build", "out": "dist", "artifacts": "reports-*", "artifacts-path": "browser-reports" }
```

- The step is before `build`. The artifact `reports-firefox` goes to the folder `browser-reports/reports-firefox`.
- A run with no such artifact passes the step. Thus the check of a pull request builds the site with no report. The build command decides what the site then shows.
- An artifact that does not download stops the build.
- The jobs with the reports use the runners. `timeout-minutes` of the call limits only the build of the site.

## Security

The action `security-scan` has three scans in one job. On a pull request, a scan fails only for a new finding at or above `fail-on-severity`. On a push, a schedule or a manual run, the scans upload their findings to code scanning. Then they do not fail. Thus the Security tab shows the old findings, and the old findings do not block a pull request.

| Scan | On a pull request | On a push, a schedule or a manual run |
|---|---|---|
| `dependency-review` | GitHub compares the dependencies of the base and of the pull request. The scan fails for a new dependency with a known vulnerability. | The scan does not start. |
| `osv-scanner` | The scan reads the lockfiles of the base and of the pull request. It fails for a vulnerability that only the pull request has. | The scan reads all the lockfiles and uploads the results. |
| `codeql` | CodeQL analyzes the source with no build. The scan fails for a new alert on a line that the pull request adds or changes. | CodeQL analyzes the source and uploads the results. |

CodeQL first downloads the bundle of the version of `codeql-action`. If that download fails (for example, GitHub gave HTTP 504 again and again on 2026-11-08), the action waits 60 seconds. Then it starts CodeQL again, with a second download of the same bundle. If the second start also fails, the scan fails. The step summary names the bundle and the start that passed. A start with no download is not possible, because `codeql-action` ignores `tools: toolcache` in a run of a push or a pull request.

An alert of CodeQL that is already open on the base branch is not new. The step groups the alerts by rule, file and message. A group is new only when the pull request has more alerts of it than the base branch has open. Thus a second alert of a known group fails. The step reads the open alerts of the base branch from the code-scanning API, with `security-events: read`. If it cannot read them, the step fails.

To accept one alert of CodeQL, write the comment `codeql[<rule id>]` on the line above the alert. Write the reason in the same comment:

```ts
// codeql[js/disabling-certificate-validation] The probe reads the certificate and does not send data.
const socket = connect({ host, port, rejectUnauthorized: false });
```

The step `Languages` gives CodeQL the query `AlertSuppression.ql` of each language that has one (`codeql-config.ts`). Then the SARIF result of the alert has `suppressions`, and the step skips it. The languages `actions` and `rust` have no such query. Thus a comment in a workflow file changes nothing.

### A private repository

In a private repository, the dependency review and the code-scanning API need GitHub Advanced Security. A personal account cannot buy it. Thus the inputs `dependency-review`, `codeql` and `osv-upload` have the default `auto`:

- In a public repository, `auto` starts the part.
- In a private repository, `auto` skips the part. osv-scanner runs, and its pull request check stays the same.
- `true` and `false` keep their meaning. A private repository with GitHub Advanced Security sets `true`.
- The first step reads the visibility from the event. The event of a schedule has no repository, so then the step reads the API.

A skip is not a pass. The last step gives a warning for each scan that `auto` skips, and the table of the summary shows `skip`. On a push, a schedule or a manual run, osv-scanner does not upload its results. Then a warning gives the count, and the summary of the run lists the vulnerable packages.

Each scan starts also when an earlier scan failed. The last step of the action fails when a scan fails, and its error names that scan. The summary of the run shows a table of the scans. If the inputs start a scan and no step of it starts, the last step also fails.

The job is the summary job `Security OK` ("The check of the ruleset"). One job asks for one runner. Before, the scans had three jobs and a summary job, and each job waited in the queue for its runner. The scans start one after the other, so a run takes approximately 15 seconds more.

The job of the caller gives the permissions and the time limit. A composite action cannot set `timeout-minutes` for its job:

```yaml
on:
  pull_request:
  push:
    branches: [main]
  schedule:
    - cron: "<minute> 5 * * 1" # the minute that the rule runner-budget gives
  workflow_dispatch:

permissions: {}

concurrency:
  group: security-${{ (github.event_name == 'pull_request' || github.event_name == 'push') && github.ref || github.sha }}
  cancel-in-progress: ${{ github.event_name == 'pull_request' }}

jobs:
  security-ok:
    name: Security OK
    runs-on: ubuntu-latest
    timeout-minutes: 30
    permissions:
      contents: read
      security-events: write
      actions: read
    steps:
      - uses: mark1russell7/template/.github/actions/security-scan@<commit> # main
```

| Input | Default | What it sets |
|---|---|---|
| `fail-on-severity` | `high` | A pull request fails for a new finding at or above this severity: `low`, `moderate`, `high` or `critical`. |
| `dependency-review` | `auto` | The scan `dependency-review`: `true`, `false` or `auto` ("A private repository"). |
| `dependency-review-scopes` | `runtime, development, unknown` | The scopes of the dependencies that the dependency review examines. |
| `osv` | `true` | The scan `osv-scanner`. |
| `osv-upload` | `auto` | The upload of the results of osv-scanner to code scanning: `true`, `false` or `auto`. |
| `osv-lockfile` | (empty) | The lockfiles of osv-scanner, separated by spaces. Empty scans each lockfile of the repository. |
| `codeql` | `auto` | The scan `codeql`: `true`, `false` or `auto`. |
| `codeql-languages` | `javascript-typescript,actions` | The CodeQL languages. The scan skips a language with no files in the repository. |
| `codeql-build-mode` | `none` | The CodeQL build mode. |

- The action checks out the repository. On a pull request, the checkout is the merge commit, with its base as the first parent.
- `security-events: write` lets the scans upload the results. `actions: read` lets CodeQL and the upload read the run in a private repository. The dependency review needs only `contents: read`.
- No step installs or starts the code of the repository.
- The severity of a finding is its CVSS score or its CodeQL `security-severity`. `high` is 7.0 or more, and `critical` is 9.0 or more.
- A file `osv-scanner.toml` next to a lockfile tells osv-scanner which vulnerabilities to ignore.
- A repository with the default setup of code scanning sets `codeql: false`, because the default setup refuses the results of a CodeQL workflow.
- The last step starts `verdict.ts` with the Node of the runner. Node 22.18 or later runs TypeScript with no build, and the `ubuntu-latest` image has such a Node.

### The old workflow

`reusable-security.yml` is deprecated. It has the same scans in three jobs, and a repository that pins it continues to work. To change to the action, replace the jobs `security` and `security-ok` of the caller with the one job above. Keep the job name `Security OK`, because the ruleset needs that check. A later release of the template removes the workflow.

## Pins and Renovate

A repository pins each shared workflow and action to a commit of `main`:

```yaml
uses: mark1russell7/template/.github/workflows/reusable-ci.yml@<full commit SHA> # main
```

- The template sync of the release train moves the pins to the newest commit of `main` (the rule `pins` of `mark1russell7/release-train`). Renovate does not move them (`renovate/README.md`, "The pins of the template").
- The train moves the pins only when the files of a pin changed since its commit, and all the pins of a repository move together.
- The train keeps the pins of `release.yml` while a version is in flight. A workflow change during a release makes the tag job fail with HTTP 403 (`RELEASING.md`).
- In the template repository, which the train does not sync, Renovate moves the pins: one group, "template workflows and actions", on Monday before 06:00 (New York time).
- A change of the template that must not wait for the next sync of the train goes out with `bump-pins.ts --file <workflow>` (`RELEASING.md`).

### The packages of the workflow scripts

Some workflow scripts import a package of the template, for example `@mark1russell7/text`. The workflow installs that package with npm, outside pnpm. It does not pin a version of its own.

- The install step starts `.github/actions/pull-of-run/locked-version.ts`. The script reads the version that `pnpm-lock.yaml` of the template gives for the root package.
- The script is in the folder of the action. Thus each checkout of the action has it, also a sparse checkout of `.github/actions`.
- Thus a bump of the lockfile, for example by the release train, also moves each such install. No pin in a workflow stays behind.
- `reusable-queue.yml` and the action `pull-of-run` install `@mark1russell7/text` in this way.
- The job `rules` of `ci.yml` installs `@mark1russell7/text` and `@mark1russell7/service` in this way, into `scripts`. Thus `scripts/workflows` and `scripts/lib` both find them.
- The job `compare` of `site-audit.yml` installs `@mark1russell7/text` and `yaml` in this way. The site compare imports the workflow reader of conventions, and that reader imports `yaml`.
- Thus the job puts the two packages in a temporary folder, and `next/node_modules` is a link to it. The script and `packages/conventions` both find them there.
- A test of `scripts/workflows/locked-version.test.ts` fails when a workflow or an action installs a package of the lockfile at a version in its text.
- The script imports only Node.js modules, because it starts before the install.

The scripts read the GitHub REST API through one reader, `scripts/workflows/rest.ts`. It imports nothing, so it also starts from a sparse checkout with no install. It gives a 404 as no value, a time limit for each call, and the pages of a list. A script with an install uses `restReader` of `scripts/lib/gh.ts`, which adds the token and the retry.

## The template and new repositories

The workflows of the template call the shared workflows and actions by a local path, for example `./.github/workflows/reusable-ci.yml`. Thus each pull request of the template tests them:

- `ci.yml` tests `reusable-ci.yml`.
- `security.yml` tests the action `security-scan`. The tests of `scripts/workflows/security-scan.test.ts` start no scan. They examine the choice of the scans, the last step, the step that finds the new CodeQL alerts and the query of the suppression comments.
- Before the action, `security.yml` checks out the folder `.github/actions` of the template. This step operates only in the template. In a private repository, its partial clone makes the checkout of the base fail.
- `actions-test.yml` tests the actions, `reusable-pages.yml` and the release workflows, with `dry-run`. It publishes nothing. On a pull request, it sets the input `require-main` of the release build to `false`.
- On each pull request, the job `site` of `ci.yml` uses `reusable-pages-check.yml`. It builds the site of the template and starts its probe, with no deploy.
- "CI OK" needs the job `site`. Thus `gh pr merge --auto` waits for the probe of the site.
- `release.yml` uses `ci.yml` with only `contents: read`. The job `site` needs no more permissions.
- The job `pages` of `actions-test.yml` uses `reusable-pages.yml` with no site config. It tests the site inputs of a repository with no `.github/site.json`.
- The template has no AI review workflows. On 2026-12-21, no repository called them, so the template deleted them. The rule `retired-files` of conventions finds an old caller.
- `queue.yml` uses `reusable-queue.yml`, so each push to `main` of the template starts the queue. The tests of `scripts/workflows/queue.test.ts` examine the plan, the calls of the API, the summary and the two workflow files, with a fake API.
- `clock-forward.yml` uses `reusable-clock-forward.yml` each day. The tests of `.github/actions/clock-forward.test.ts` start its step on a test that fails from the day 10 days later. That test passes at 0 days and at 1 day, and fails at 30 days.
- The job `clock-forward` of `actions-test.yml` starts the workflow with one leg of 30 days and examines the clock of Node.js.
- The job `lockfile` of `actions-test.yml` tests `reusable-lockfile.yml`. It merges `main`, makes the file and uploads the artifact, with no dispatch.

The job `publish` of `release.yml` uses the pinned form of `npm-publish`, also in the template. A local action needs a checkout, and that job does no checkout.

The stamp (`scripts/stamp/main.ts`, started by `new-repo.ps1`) copies only the files that its list `KEEP` names. It does not copy the shared workflows, the actions or `actions-test.yml`. It changes each local path and each pin of the template to the pinned form, with the commit of the template that it copies. It removes each step that runs only in the template, for example the first checkout of `security.yml`. The job `presets` of `ci.yml` makes a repository. With no hand edit, that repository must pass its install, its checks, its Pages build and the site check.

The job starts the stamp with `--link`. Then each package of the template in that repository is a `link:` to its folder in the commit, not a range from npm. Thus a pull request can change a rule and the files that the stamp writes together. Without `--link`, the repository gets the rule from npm, which does not have the change before the release.

The stamp gives the MIT license only with `--public`. A private repository gets no `LICENSE`, because the license gives rights to each reader, and nobody chose that. Each of its manifests has the license field `UNLICENSED`. When the repository becomes public later, the rule `license-file` breaks and writes no text. Write the license that you choose into the field, then `conventions fix` writes the file. The option `--check` asks for a `LICENSE` only with `--public` too.

The rule `template-current` of conventions compares each older repository with the files of `KEEP`, and it warns of each missing part. `node scripts/stamp/main.ts --check <folder>` gives the same compare at a commit of the template.

### The settings of a new repository

Some settings of a repository are on GitHub, not in its files. The stamp cannot write them. After `gh repo create` with the push of the first commit, start:

```sh
node scripts/stamp/settings.ts <owner>/<name> --from <folder> --apply
```

Without `--apply`, the script only prints the steps. The default of `--from` is the folder `<name>` next to the template. The script sets four settings, in this order:

1. The dependency graph. Without it, the dependency review fails on each pull request.
2. A ruleset of the default branch. It names each summary check of the workflows of the folder that start on a pull request: `CI OK` first, then `Security OK`. Only GitHub Actions can give the checks.
3. The Pages source "GitHub Actions", when the folder has `pages.yml`.
4. Auto-merge. It comes last, because before the ruleset `gh pr merge --auto` merges with no check.

- The script keeps each setting that the repository has. A second start changes nothing.
- The script refuses a repository with no commit on its default branch. The ruleset stops a push without its checks, so push the first commit first.
- The daily check of `rulesets.yml` reads the settings that anyone can read: the ruleset, the dependency graph and the Pages source. A repository that misses one fails the check. Auto-merge needs the admin role to read, so the check does not read it.
- The check reads the dependency graph from the SBOM request. HTTP 404 is a fault. A different error is a no read.
