# A fault of an outside server is not a fault of the change

A check that reads a server of others has three results: equal, different and no read.
This folder has the workflow change that a person applies, and the list of the other checks that read such a server.

## The workflow change

`workflows.patch` changes two workflow files and one test. Apply it from the root of the repository:

```sh
git apply notes/outside-source-retry/workflows.patch
node --test scripts/workflows/presets-job.test.ts
```

- **`ci.yml`, job `presets`, the published packages:** after the last try, the job starts `npm-read.ts explain` with the log of `pnpm add`. A version that npm published less than 10 minutes before is a no read. The job then gives a warning. Each other fault stays red.
- **`ci.yml`, job `presets`, the Renovate validator:** the command starts through `npm-read.ts run`. The script starts it again after a late release, with a wait between the tries.
- **`reusable-ci.yml`:** two steps keep the record of the outside reads in the cache of GitHub. The rule for linked blocks reads the day of the last good read from this record. The key of the cache has the number of the run, so the newest record is always the last one.
- **`presets-job.test.ts`:** the test fails when `ci.yml` does not have these steps.

Without the patch, each CI run starts with an empty record. Then a linked block with no read is always a warning, and it does not become red after seven days.

GitHub deletes a cache entry that no run used for seven days. In a repository with no run in that time, the count of the days starts again. The result is then a warning for a longer time.

## The sources of the limits

| Limit | Value | Source |
| --- | --- | --- |
| Tries of a linked block | 5, with waits of 1, 2, 4 and 8 s less a jitter | A choice of this change. No run measured it. The rules had 3 tries before, with waits of 0.5 and 2 s. The limit of the whole time (20 or 30 s) did not change. |
| Days with no good read | 7 | The request for this change |
| Time after a publish in which a missing version is a no read | 10 minutes | The action `npm-publish` looks 20 times, with 30 s between two looks |

In CI run 52372739357, the validator asked for `@aws-sdk/types@^3.975.3` at 19:53:08 UTC on 2026-12-28. The registry has the publish time 19:53:14 UTC for that version. That release published its packages in about 9 minutes, from 19:52:03 to 20:01:08 UTC.

## The other checks that read an outside server

The list comes from a read of the code at commit `e9f14f1`. No test with a false server started for these checks. The column "Tries" gives the tries and the waits in the code. One try has no wait. "npm" means the retries of npm itself.

### A 5xx is red after one try

These checks stop a pull request or a release at the first bad answer.

| Check | Reads | Result at a 5xx |
| --- | --- | --- |
| `scripts/release/pack.ts:69` | npm, the data of each package | Red: "The registry gave HTTP 503". It has no limit of time. It stops a release and the release check. |
| `scripts/release/unchanged.ts:155` | npm, the published tarball | Red at once. Only a 404 has more tries. It stops a release and the release check. |
| `.github/workflows/reusable-release-tag.yml:116` | npm, the provenance of a version | Red. It stops the tags of a release. It has no limit of time. |
| `scripts/homes/npm-drift.ts:29` | npm, each name of the map | Red, with the result "no read" |
| `scripts/homes/exports.ts:83` | npm, the version and the tarball | Red. It has no limit of time. |
| `.github/actions/changes/action.yml:147` | GitHub, the files of a request | Red |
| `.github/actions/release-check/action.yml:144` | GitHub, the files of a request | Red, with the text "Start the check again" |
| `.github/actions/gate-summary/action.yml:110` | GitHub, the last result of a job | Red |
| `.github/actions/green-main/action.yml:84` | GitHub, the last green run | Red, with no message. It stops a deploy of Pages. |
| `.github/actions/nightly-tick/action.yml:94` | GitHub, the last runs | Red. The next tick reads again. |
| `.github/actions/security-scan/choice.ts:67`, `new-alerts.ts:164` | GitHub, the visibility and the alerts | Red |
| `.github/workflows/reusable-ci.yml:547`, `homes-npm.yml:62` | GitHub, `git fetch` of the base | Red |
| `.github/workflows/reusable-security.yml:365` | GitHub, the CodeQL bundle | Red. The action `security-scan` starts this step two times. The workflow starts it one time. |
| `scripts/workflows/site-list.ts:101`, `site-compare.ts:259` | GitHub, the repositories and their Pages | Red |
| `scripts/workflows/ruleset-ci-ok.ts:76`, `runner-tools.ts:527` | GitHub, on a schedule | Red |

### A 5xx is red after more tries

| Check | Tries | Result at a 5xx |
| --- | --- | --- |
| `pnpm-install`, `setup-pnpm` | 3 and 2, with no wait | Red. Almost each job starts with them. |
| `npm install` and `npx` in `ci.yml`, `site-check`, `site-pages`, `flip-tests`, `pull-of-run`, `site-audit.yml`, `actions-test.yml`, `reusable-queue.yml` and `reusable-rigs.yml` | npm | Red. The patch changes only the validator. |
| `ci.yml:86`, the published packages | 5, with 60 s | Red at once for a 5xx of the package data. The patch does not add a try for it. |
| `npm-publish`, the package data and the publish | 6 with 30 s, 3 with 60 and 120 s | Red |
| `setup-cue`, `setup-electron`, `setup-playwright` | 9, 2 and 2 | Red. Each one reads its cache first. |
| `build-ref`, `pull-of-run`, `upload-retry`, `deploy-retry`, `release-check/fixture.ts` | 3, 4, 3, 2 and 3 | Red |
| `reusable-release-build.yml:110`, `reusable-release-tag.yml:188`, `reusable-release-version.yml:96` | 3, with 5 and 15 s | Red, with the text that GitHub gave an error |
| `scripts/workflows/queue.ts:178` | 4, with 2, 5 and 15 s | Red: "it changes nothing" |
| `rule-compare.ts:523`, `runner-canary.ts:164`, `refresh-pr.ts:124` | 4, with 2, 4 and 8 s | Red |
| `limit-audit`, `ci-minutes`, `conventions-audit` | 4, with 2, 4 and 8 s | Red for the list of the repositories. One repository with no read is red only with the strict option. |

### A 5xx is a warning, or the check goes on

| Check | Tries | Result at a 5xx |
| --- | --- | --- |
| Rule `call-permissions` | 5, with 1, 2, 4 and 8 s | The rule skips, and it gives the reason. A 404 is a break. |
| Rules `unreleased-change` and `published-minor` | the same | The rule skips with a note. The note does not show when the rule has another break. |
| Rule `summary-check-required` | the same | A warning "No read" |
| Rule `security-bumps` | the same | The break is there for another reason. Only its automatic repair goes away. |
| `changeset-check/check.ts:422`, `give-way.ts:106`, `release-runs.ts:127` | 1, 4 and 4 | A warning, and the check goes on |
| `scripts/workflows/verified-tree.ts:483` | 1 | No verified tree, so a release starts all its gates |
| `changes/action.yml:132`, `reusable-ci.yml:325`, `stamp-gate/action.yml:87` | 1 | All jobs start |
| `rule-compare.ts:539` | 1 | The repository is not in the comparison, with a warning |
| `packages/site-pages/src/data/github.ts:102`, `data/npm.ts:42` | 1 | A page with less data, with a warning. The freshness gate prints "Not run", and it passes. |
| `packages/site-pages/src/indexnow/indexnow.ts:82` | 12 with 15 s | The step fails, and the job stays green |

### A 5xx looks like "nothing there"

These places are the most dangerous, because the reader does not see the cause.

| Place | What occurs at a 5xx |
| --- | --- |
| `reusable-release-version.yml:103` | The download of the drift list fails, and the next step prints "No drift." The release goes on. |
| `scripts/homes/exports.ts:175` | The publish time is absent, so a new version has no extra time. The check is red with an incorrect cause. |
| `packages/site-pages/src/check/nav.ts:365` | The sitemap is an empty list |
| `scripts/workflows/runner-canary.ts:172` | The image of the runner is absent |
| `scripts/release/released.ts:94` | A log line only. A version with a tag looks new. |
| `scripts/workflows/ruleset-ci-ok.ts:428` | The table shows "no read", and the run is green |
| `npm-publish/action.yml:280` and `:318` | "Not served" and "not there yet", as for a 404 |
| `security-scan/action.yml:126`, `reusable-security.yml:144` | The base has an empty list, so an old vulnerability can look new and become red |
| `conventions-audit.yml:78` | The text says that the last run has no artifact |
| `reusable-ci.yml:465` | The text gives the permission as the cause |
| `data-stamps/action.yml:93` | The check has no base, so an old fault can become red |

### Not read

The behavior at a 5xx is not known for the actions of others (`checkout`, `cache`, `setup-node`, `osv-scanner` and `dependency-review-action`).
The scripts that only a person starts are not in this list.
