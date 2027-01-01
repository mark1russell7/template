# Shared actions

These composite actions are shared by the repositories of mark1russell7. A repository uses them from GitHub. `new-repo.ps1` does not copy them. `CI.md` tells about the shared workflows that use them.

| Action | What it does |
|---|---|
| `site-pages` | Writes `releases/index.html`, `status/index.html`, `data/releases.json` and `data/status.json` into the built site (`@mark1russell7/site-pages`). |
| `apt-install` | Installs Ubuntu packages with `apt-get`. Each command has a time limit (`limit`, 240 seconds), and the install has a count of tries (`tries`, 5). With `recommends: "false"`, it leaves out the recommended packages. |
| `green-main` | Gives the commit for a scheduled build: the newest commit of `main`, or the newest commit that passed CI when the newest one failed. The site does not get a red commit at any time. It does not step back behind a push deploy at any time. `pending: green` waits for CI in place of the newest commit. With `commit`, it reads the CI state of that commit. |
| `give-way` | Counts the open runs of a heavy workflow that come before this run. A late schedule gives way to the runs of pull requests (`clear=false`). A run waits for a slot while `slots` earlier runs are open. The wait has a limit (`wait-minutes`, 60): at the limit, the run goes on with `timed-out=true` and a notice. A failed read gives `clear=true`. The script `give-way.ts` uses `waitWhileOpen` of `release-check`. |
| `build-ref` | Decides if `reusable-pages.yml` builds and deploys the commit of the event. The job build checks out that commit with no ref. The action reads the event file and fails closed: it stops the job for an event or a field that it does not know. A `workflow_run` takes only a passed run of a push or of `workflow_dispatch`, on the default branch, of the same repository. Thus a run of a fork does not deploy at any time. |
| `npm-publish` | Publishes the tarballs of the release build to npm, with trusted publishing (OIDC) and provenance. The publish job of `release.yml` uses it (`RELEASING.md`). |
| `setup-playwright` | Installs the Playwright browsers first and their system packages second, for a browser job. The browsers and the downloaded `.deb` files come from a cache with a key on the runner image and the Playwright version, so only the first run of a version downloads from the package mirror. apt waits for the dpkg lock and tries a failed download again. Each install has 2 tries, and each try has a time limit (12 minutes). At its limit, the step stops each process of the try and repairs the package database (`dpkg --configure -a`). The input `packages` tells what a failure of the system packages does (the list below tells its values). The output `packages` is `installed` or `missing`, and the output `packages-cause` tells why they are missing. The log tells the time and the exit code of each try. Before the cache, the step reads the runner image from `/etc/os-release`. When the Playwright version is older than the first version for that image, the step stops with the fix. Ubuntu 26.04 needs Playwright 1.61.0 or later. The logic is in `install.ts`, so the step needs Node.js 22.18 or later. The step saves the cache only when the output is `installed`. On a Linux runner with no passwordless sudo, the step installs no system package, and it checks the packages of the image (the rules are below). Use it in place of `playwright install --with-deps`. When a job can run in a container, the Playwright image (`mcr.microsoft.com/playwright:v<version>-noble`) is faster still: it needs no install. |
| `setup-electron` | Installs the Electron binary of the package `electron` of a folder before the first start of the app. The zip comes from a cache with a key on the runner and the Electron version, so only the first job of a version downloads it. A failed download gets one more try after 15 s (the input `attempts`). The job `presets` of `ci.yml` uses it. The probe `scripts/workflows/binary-downloads.ts` names each job whose log shows a download of Electron or of a Playwright browser. |
| `setup-pnpm` | Installs pnpm at the version of `packageManager` in `package.json`, with `pnpm/action-setup`. Then it starts pnpm. When the install fails or its pnpm does not start, it removes the install and tries one more time. The output `tries` is 1 or 2. `pages-build` uses it from its folder of shared actions. Each other use gives the pinned form `mark1russell7/template/.github/actions/setup-pnpm@<commit> # main`. A reusable workflow, `release-check` and the release jobs operate in the checkout of the caller. That checkout has no `.github/actions/setup-pnpm`, so a local path fails there. |
| `pnpm-install` | Starts `pnpm install` with a time limit on each try (the input `timeout-minutes`, 3 by default). When a try fails or reaches its limit, the step stops its processes. Then the next try starts (the input `attempts`, 3 by default). Thus a stalled fetch from the npm registry costs minutes, not the job. The input `args` gives the words after `pnpm install` (`--frozen-lockfile` by default), and the input `working-directory` gives the folder. The output `tries` is the number of the try that passed. The logic is in `install.ts`, so the tries need Node.js 22.18 or later. With an older Node.js, the step starts one install with no limit. Each use gives the pinned form `mark1russell7/template/.github/actions/pnpm-install@<commit> # main`. |
| `setup-cue` | Installs the cue CLI of one version (the input `version`). The archive comes from a cache, or from the release of `cue-lang/cue`. Each request has 8 more tries, 15 s apart, and each try stops after 60 s. Each run checks the sha256 of the archive, also on a cache hit. The sha256 comes from the input `sha256`, or from the table `sums.txt` of the action. Thus a release asset that changes fails the job. A version that is not in the table gives a warning, and its sha256 comes from the API of the release. `node scripts/actions/cue-sums.ts <version>` adds a version to the table. The summary of the job tells if the archive came from the cache or from a download. The action has no post step. The input `cue-version` of `reusable-ci.yml` uses it. |
| `nightly-tick` | Tells if an hourly schedule tick starts the night run of its workflow: the first tick after its UTC time, when no run of that day started the night job. GitHub drops and delays schedule runs (`CI.md`, "A night run that GitHub drops"). |
| `changes` | Tells if a pull request changes a file of a gate, with the patterns of `on.pull_request.paths`. A gate workflow starts on each pull request, and its jobs run only on a match (`CI.md`, "A gate with paths"). A different event is a match. A dispatched run on the branch of a pull request gives the number of that pull request in the input `pull-request`, from `pull-of-run`. Then the action reads its files when the head of the pull request is the commit of the run. A different head or a failed read gives a match (`CI.md`, "A dispatched run of a gate"). With `push-files: "true"`, a push run reads the files of its push. A run of the merge queue (`merge_group`) reads the files that its group adds. With `version-bumps: skip`, a change of only the version of a `package.json` is not a file of the gate. With no match, the action writes the reason and the patterns to the step summary, so a green run with skipped jobs says why. |
| `stamp-gate` | Tells if the bench of a pull request runs. It installs the merge base in a second checkout, and it compares the stamp of the timed code at the head and at the merge base. The bin `rigor-stamp` of `@mark1russell7/rigor-bench` (0.3.10 or later) makes the stamps from a config file. The same stamp gives `match=false`. A change of a path of the input `always`, another event and each fault of a step give `match=true`, so a fault can skip no bench. The job after it runs the bench only on a match. Its summary job gives `changes: <the job of the stamp gate>` to `gate-summary`. |
| `pass-stamp` | Keeps a pass of a timed gate, keyed by the stamp of its inputs. The mode `check` hashes each tree entry that the patterns of `paths` keep, with the meaning of `on.pull_request.paths` (the module `changes/patterns.jq`). A `pull_request` run hashes the merge commit and its base. The stamp also holds the lines of `extra`. A cache entry of a passed run with the same stamp gives `hit=true` and its `run`. Then the job `changes` gives `match=false` and the output `pass`, and the gate does not run. The summary job keeps a pass with the mode `save`, after `gate-summary`. Each fault gives no stamp, so a fault skips no gate. Give each input of the timed code: the code, the lock file, the workflow and the limits. |
| `gate-summary` | The step of a summary job `<Name> OK`. It passes when each job passed, or when `changes` found no file of the gate and the gate jobs were skipped. When the job `changes` gives the output `pass` (from `pass-stamp`), the verdict names that run as the cause of the skip. A skip of a job of `last-result` reads the last result of its check on the commit. |
| `gate-record` | Keeps the records of a speed gate (`gate-run/1` of `@mark1russell7/rigor-bench`). The mode `start` sets `GATE_RECORD_DIR` to an empty folder. The mode `upload` puts the records of the folder into an artifact whose name starts with `gate-run`, also when the gate blocks (`CI.md`, "The records of a gate run"). A job with no record uploads nothing and gives a notice. |
| `upload-retry` | Uploads an artifact with `actions/upload-artifact`, in 3 tries. The first two failures do not fail the job: the step waits (`wait-seconds`, 15, then 3 times as long), warns and tries again. The third failure fails the step. The output `tries` is 1, 2 or 3. `overwrite` is `false` by default, so two jobs with one artifact name do not delete the records of each other. |
| `site-config` | Reads `.github/site.json`, the one home of the values of the site, and gives them as JSON (`CI.md`, "The site config"). A repository with no file gets the inputs of the workflow. A file and a site input together fail. |
| `pages-build` | Builds the site from the JSON of `site-config`: the install, the build, the pages of `site-pages`, the site bar, the scroll cue, the site check and the upload. `reusable-pages.yml` and `reusable-pages-check.yml` use it. |
| `deploy-retry` | Deploys the Pages artifact with `actions/deploy-pages`. When GitHub refuses the first try with a server error (HTTP 5xx), the action waits (`wait-seconds`, 60) and tries one more time. The script `keep-errors.ts` keeps the errors of the first try in a file, and `classify.ts` reads the HTTP status in that file. Each other failure fails at once: a 4xx, a timeout, a failed deployment, and an error with no status. The log tells which try passed. The summary of the job says that it tried again, and the output `tries` is 1 or 2. `reusable-pages.yml` uses it. The action needs Node.js 22.18 or later. |
| `site-check` | Checks a built site in a browser at each width and scheme, and uploads the screenshots. `reusable-pages.yml` uses it. A site with its own Pages workflow uses it before the upload of the Pages artifact. |
| `data-stamps` | Checks the data stamps of the measured pages of a built site. `reusable-pages.yml` uses it. A site with its own Pages workflow uses it before the upload of the Pages artifact. A build of an older commit with no file of stamps warns and skips the gate. With the input `base` (`auto` or a commit) and `build`, it builds the base in a second worktree after a fault. Then it fails only on a fault that the change causes. |
| `security-scan` | Runs the dependency review, osv-scanner and CodeQL in one job. The last step fails when a scan fails, and names that scan. It replaces the three jobs of `reusable-security.yml` (`CI.md`, "Security"). |
| `merge-parents` | Gives the two parents of the merge commit of a `pull_request` run: the base (the tip of the base branch when GitHub made the merge commit) and the head. Use the base in place of `github.event.pull_request.base.sha`: GitHub does not update that field when the base branch moves, so a compare from it counts the newer commits of the base branch as changes of the pull request. It reads the commit object, so a checkout of depth 1 is enough. A commit with no two parents stops the job. |
| `changeset-check` | Fails a pull request when a published package changes with no changeset, or when a changeset makes a `0.x` package into `1.0.0`. The job `release-check` of `reusable-ci.yml` uses it (`CI.md`). |
| `coverage` | Starts the tests of each package with Vitest again, with coverage, and writes a table of each package to the summary. An optional floor fails the step. With `deadline`, the step stops the tests in time and names each package that it stopped. The script `deadline.ts` is the one home of the deadline. The job `coverage` of `reusable-ci.yml` uses it (`CI.md`). |
| `env-json` | Sets the environment variables of a JSON object for the next steps. The jobs `checks` and `coverage` of `reusable-ci.yml` use it with the input `env`. |
| `flip-tests` | Runs the flip tests of the gates of a repository, from a JSON file. The clean copy passes, and each fault turns the check red for its stated reason (`CI.md`, "The flip tests"). The bin `rigor-flip` of `@mark1russell7/rigor-testkit` runs them, at the exact version of the input `testkit-version`. |
| `repeat-tests` | Starts each test file that a pull request adds or changes 5 times, each time in a new process. It fails when one run fails. It finds the command of each file (Vitest or `node --test`) in the scripts that the CI starts. |
| `release-check` | Starts the release build on the commit of a pull request: the install, the build, `pack.ts` and `tags.ts` of `scripts/release`. It fails when the release build fails on the same commit, for example when a shipped file changes at a version that npm has. A repository with no published package passes at once. In a repository with Changesets, a package that a pending changeset raises passes. So does a drift: a package that the pull request (`pull-request`) changes only in its dependency files. With no changed paths, a difference is not a drift. Before the comparison with npm, it waits up to `wait-minutes` (10) while a release run of the repository is open. The job `release-check` of `reusable-ci.yml` uses it (`CI.md`). |
| `pull-of-run` | Finds the open pull request of the branch of a run that `workflow_dispatch` starts, for example a run by hand. It gives the tip of the base branch, the head, the labels and the pull request as JSON. When the head of the pull request is not the commit of the run, it reads again 3 times, 10 s apart, and then fails. Two pull requests of one branch, or a refused read, also fail the step. A branch with no pull request gives `found=false`. The job `pull` of `reusable-ci.yml` uses it (`CI.md`, "The queue"). The job `changes` of a gate with paths uses it too, with `continue-on-error`, and gives its number to `changes`. |

The folder `clock-forward` holds no action. Its file `clock.ts` is the clock of `reusable-clock-forward.yml` (`CI.md`, "The clock-forward run").

An own runner can have no `gh` (`CI.md`, "Own runners"). So each action that reads the GitHub API in bash has the shell function `github_read`. The function takes the arguments of `gh api`. It uses `gh` when the runner has it, and `curl` with `jq` when not:

```bash
files=$(github_read --paginate "repos/$REPO/pulls/$NUMBER/files?per_page=100" --jq '.[].filename')
```

- A failed read gives an exit code that is not 0 and no output, also when a later page fails. The token comes from `GH_TOKEN`.
- The function is in the `run` block of each step, because the rule `typed-scripts` refuses a new shell file. The test `github-read.test.ts` holds all copies to the same text. Copy the function from `changes/action.yml`.

The actions `apt-install`, `build-ref`, `deploy-retry`, `give-way`, `security-scan` and `site-config` start a script with Node.js. Each one installs Node.js only when the runner has none, and `security-scan` installs it on each own runner.

A heavy workflow uses `give-way` as the first step of the job that plans its matrix. The schedule gives way, and each other run waits for one of 3 slots:

```yaml
    permissions:
      actions: read
    steps:
      - uses: actions/setup-node@<commit> # v7
        with:
          node-version: 26
      - id: way
        uses: mark1russell7/template/.github/actions/give-way@<commit> # main
        with:
          workflow: lab.yml
          events: ${{ github.event_name == 'schedule' && 'pull_request' || 'pull_request,workflow_dispatch' }}
          slots: ${{ github.event_name == 'schedule' && '1' || '3' }}
          earlier: ${{ github.event_name != 'schedule' }}
          wait-minutes: ${{ github.event_name == 'schedule' && '0' || '60' }}
```

- A schedule run with `clear=false` plans no job. The next schedule starts the work again.
- The waiting run holds one runner, not the runners of its matrix. The run with the lowest id goes first, so the wait ends.
- Only a step with `wait-minutes: 0` gives `clear=false`. A slot step gives `clear=true` also at its limit, so a gate on `clear` does not drop the work.
- Each read lists the queued runs and the runs in progress, with all their pages. A run that waits for its concurrency group holds no runner, so it does not count.
- Each read is 2 requests or more, and a waiting run reads every 120 seconds: 60 requests in an hour.
- The token of a job has 1,000 requests in an hour for each repository, and `release-check` uses the same limit. So 8 waiting runs use approximately half of it.
- Before you change the slots, the poll time or the queries, calculate the requests again.

A job that needs a package of Ubuntu uses `apt-install`, and not a raw step with `apt-get`:

```yaml
      - uses: mark1russell7/template/.github/actions/apt-install@<commit> # main
        with:
          packages: tshark iperf3
```

- A command that passes its limit counts as a failure. The action then waits (`wait`, 30 seconds), and the next try starts.
- With the defaults, the longest time is approximately 23 minutes with no `update`. Set the time limit of the job above it, or give fewer tries.
- `limit: 0` is an error, because the program `timeout` reads 0 as no limit.
- The name in `packages` can also be the path of a `.deb` file. The action starts `sudo`, so a job in a container with no `sudo` cannot use it. There, `timeout 120 apt-get` starts each command.
- The values come from systems. There a normal install uses 20 to 40 seconds, and one install without a limit used 45 minutes (run 52578551157).

A browser job uses `setup-playwright` after the install of its dependencies:

```yaml
      - uses: mark1russell7/template/.github/actions/setup-playwright@<commit> # main
        with:
          browsers: chromium firefox webkit
          command: pnpm --filter @vex/site exec playwright
```

The input `packages` has two values:

- `required` (the default): the system packages get the tries of `attempts` and `timeout-minutes`. A failure of the last try fails the step.
- `best-effort`: the system packages get one try of `playwright install-deps`, with the time limit `best-effort-minutes` (default 5). When that try fails or reaches its limit, the step starts each browser (a screenshot of `about:blank`, 120 seconds at most). When each browser starts, the step writes a warning, sets the output `packages` to `missing` and passes. When a browser does not start, the step fails.

The browsers always come first, with the tries of `attempts`, in the two modes. The rule is the same on each OS. Only the repair of the package database is for Linux.

The verdict of `best-effort` is the result of the real install inside the limit, with no probe before it. Thus a warm cache can give `installed` during an outage of the mirror, and a hung mirror gives `missing` at the limit.

The default of `best-effort-minutes` comes from one measured run. During an outage of the package mirror, a try with a cache hit installed the packages in 207 seconds. It is one sample, so give a different limit when your jobs need it.

The output `packages-cause` is empty with `installed`. With `missing`, it is `failed` when the try ended with an error, and `time-limit` when the try reached `best-effort-minutes`. It is `no-sudo` when the runner has no passwordless sudo.

The browsers are the requirement of a browser job, and the system packages are a means. With `best-effort`, a package mirror that does not answer does not stop the job for more than `best-effort-minutes`. Fonts and other system packages can be missing. A job that needs them (a pixel comparison, a text measure) refuses `missing`:

```yaml
      - id: playwright
        uses: mark1russell7/template/.github/actions/setup-playwright@<commit> # main
        with:
          packages: best-effort
      - if: steps.playwright.outputs.packages == 'missing'
        run: |
          echo "::error::The fonts are missing, so the pixel comparison cannot run."
          exit 1
```

A self-hosted Linux runner can have a user with no passwordless sudo. The step starts `sudo -n true` to find this. With no passwordless sudo, these rules apply:

- The step does not change the apt sources and does not start `playwright install-deps`. The browsers install as before, because their download needs no sudo.
- The step reads the names of the system packages from `playwright install-deps --dry-run`, and checks each one with `dpkg-query`.
- When each package is installed, the output `packages` is `installed`.
- When a package is missing, `required` fails and names it. Add the package to the image of the runner.
- When a package is missing, `best-effort` starts each browser. When each one starts, the output `packages` is `missing`.
- A read that fails gives no list, and the step handles it as a missing package.
- The cache of these runs has a key of its own, because it holds no `.deb` files.

A long timed job uses `upload-retry` for its records. A network fault of the artifact service then does not lose the measured work:

```yaml
      - name: The records of the run
        if: ${{ !cancelled() }}
        uses: mark1russell7/template/.github/actions/upload-retry@<commit> # main
        with:
          name: lab-${{ matrix.plan }}-${{ matrix.run }}-${{ github.run_attempt }}
          path: ${{ runner.temp }}/lab-records
          # Only this job uses the name, so a try can replace what an earlier try left behind.
          overwrite: true
```

## Add the pages to a site

The shared workflow `reusable-pages.yml` uses `green-main` and `site-pages` (`CI.md`). Replace the `pages.yml` of the repository with a caller of that workflow:

```yaml
on:
  push:
    branches: [main]
  # After a release, so that the Releases page has the new version (the rule pages-after-release)
  workflow_run:
    workflows: [Release]
    types: [completed]
    branches: [main]
  # Every 3 hours, so that the Status page shows the open pull requests and issues of now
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
      # green-main reads the Actions runs. site-pages reads the pull requests, the issues and their checks.
      actions: read
      # The job failure-issue opens an issue when a run on main fails
      issues: write
      pull-requests: read
      checks: read
      statuses: read
      # Only the deploy job uses these two
      pages: write
      id-token: write
    with:
      build: pnpm --filter @my/site run build
      out: packages/site/dist
      roadmap: docs/ROADMAP.md
```

Then add the links `releases/` and `status/` to the navigation of the site.

- Pin the workflow to a commit, as for the other actions (`@<commit> # main`). Renovate updates the pin.
- `roadmap` is optional. The parser reads each Markdown table with an `ID` column and a `Status` column.
- A site with its own pages sets `data-only: true` and reads the two JSON files.
- A monorepo with one version for a fixed group sets `group` to the npm name of one package of the group.
- The standard `release.yml` makes a git tag and a GitHub release for each version that it publishes (`RELEASING.md`). The Releases page reads them.
- The inputs of `site-pages` and their defaults are in `site-pages/action.yml`. The options of the CLI are in the README of `packages/site-pages`.

A workflow with its own build job can also use the two actions directly, as steps. Pin each one to a commit: `mark1russell7/template/.github/actions/site-pages@<commit> # main`.

## Test

The workflow `actions-test.yml` tests the three actions and the shared workflows on this repository. It keeps the pages as an artifact. The test of `npm-publish` uses `dry-run: "true"` and publishes nothing. `security.yml` starts `security-scan` on each pull request of this repository, and `scripts/workflows/security-scan.test.ts` tests its last step.
