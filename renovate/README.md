# Renovate presets

These presets hold the shared Renovate settings of the repositories of mark1russell7. Each repository extends one preset in its `renovate.json`, and adds only its own rules.

| Preset | What it gives |
|---|---|
| `github>mark1russell7/template//renovate/default` | `base` and `automerge`. Most repositories use it. |
| `github>mark1russell7/template//renovate/base` | The schedule, the groups and the release-age waits, with no automerge. |
| `github>mark1russell7/template//renovate/automerge` | Only the automerge rules. |
| `github>mark1russell7/template//renovate/weekly` | Pull requests only on Monday before 06:00, for a repository that pays for its CI minutes. It goes after `default` or `base`. |
| `github>mark1russell7/template//renovate/expo` | No major or minor update of a package that an Expo SDK decides, except a security fix. A new SDK shows on the Dependency Dashboard. An Expo repository extends it after `default` and names the owner who moves the SDK. |

## What the settings do

- Renovate opens pull requests each day before 06:00 (New York time), with 5 open pull requests at most. A repository that pays for its CI minutes extends `weekly` too, and then gets them only on Monday (refer to "The weekly schedule").
- Renovate rebases and updates an open pull request only in the window of its schedule (`updateNotScheduled` is `false`). Most repositories set a window of one day each week. Refer to "The window of updates".
- `rangeStrategy` is `update-lockfile`: Renovate changes the lockfile, and the ranges of a published package stay the same.
- Renovate waits 3 days after a release.
- Renovate does not update the npm packages `@procedures/*` and `@mark1russell7/*`. The release train (mark1russell7/release-train) updates them, with no wait. `pnpm-workspace.yaml` excludes them from the age gate of pnpm.
- A security update comes at any time, with no wait.
- The release train can add a commit to a pull request of Renovate, for example the version raise that a release needs. `gitIgnoredAuthors` names the app of the train, so Renovate does not read the pull request as changed by a person. Outside the window, Renovate does not touch the pull request, so the commit of the train stays until the merge. In the window, a rebase can remove the commit, and the train adds it again.
- The groups:
  - The npm patch updates: one pull request.
  - The minor updates of the development dependencies and of pnpm (also the field `packageManager` of `package.json`): one pull request.
  - The minor updates of the runtime dependencies: one pull request.
  - A minor update before 1.0.0 can break (SemVer). These updates get a group of their own, for a review.
  - A major of Vite and the majors of the plugins `@vitejs/plugin-*`: one pull request. A new major of a plugin needs the new major of Vite, so each update alone fails.
  - The GitHub Actions (minor, patch, digest): one pull request. A major update gets a pull request of its own.
  - The Playwright packages and the Playwright image of a CI job (`mcr.microsoft.com/playwright`): one pull request. The two must have the same version, or the browser tests fail. Renovate pins the package to an exact version, so a lockfile refresh does not move it alone.
  - The shared workflows and actions of the template: no pull request. The release train moves these pins ("The pins of the template").
  - The Claude Code CLI of a workflow (`CLAUDE_CODE_VERSION`): one pull request, "Claude Code CLI", for a review.
- Renovate opens no pull request for a range in `peerDependencies`. It lists each new version on the Dependency Dashboard, and a person ticks it there or changes the range by hand. A range is a promise to the users.
- Renovate does not change `.github/workflows/release.yml` or `scripts/release/`. These files change only from `~/git/template` (`RELEASING.md`).

## The pins of the template

A repository pins each shared workflow and action of the template to a commit of `main` (`CI.md`):

```yaml
uses: mark1russell7/template/.github/workflows/reusable-ci.yml@<full commit SHA> # main
```

- The release train moves these pins, in its template sync (the rule `pins` of `mark1russell7/release-train`). Renovate does not move them. One owner gives one pull request for each change of the template.
- The train moves the pins only when the files of a pin changed since its commit. A change of the docs of the template thus moves no pin, and starts no CI in each repository.
- All the pins of a repository move together, so they stay one commit.
- The train keeps the pins of `release.yml` while a version is in flight. A workflow change during a release makes its tag job fail with HTTP 403 (`RELEASING.md`).
- The train does not move a pin to a file that `main` does not have. The sync pull request names that pin under "Needs a hand".
- The train does not sync the template repository. Thus in that repository only, Renovate moves the pins of the template:
  - A rule with `matchRepositories` in `base` gives the update in that repository. Thus a new repository that copies `renovate.json` of the template does not move its pins with Renovate.
  - The comment `# main` tells Renovate the branch. Renovate 43.84.0 and later read a comment that is not a version as a branch or a tag ([renovatebot/renovate#40225](https://github.com/renovatebot/renovate/pull/40225)). The datasource `github-digest` then gives the newest commit of that branch.
  - All the pins come in one pull request, "template workflows and actions" (branch `renovate/template-workflows`), on Monday before 06:00 (New York time).
  - A commit of a branch has no release date. Thus the rule sets no release-age wait. Without it, Renovate holds these updates with no end (`minimumReleaseAgeBehaviour` is `timestamp-required`).

## The Claude Code CLI

`reusable-ai-review.yml` installs the Claude Code CLI from npm at a fixed version:

```yaml
env:
  CLAUDE_CODE_VERSION: 2.1.307
```

- A regex manager of `base` reads each line `CLAUDE_CODE_VERSION: <x.y.z>` in `.github/workflows/`. It gets the versions of `@anthropic-ai/claude-code` from npm.
- The update comes in a pull request of its own, "Claude Code CLI", after the release-age wait of 3 days.
- Renovate does not merge it, also with `default`. The CLI operates with the API key, so a person reviews each new version.

## Automerge

With `default`, Renovate merges these updates when CI passes:

- the npm patch updates,
- the minor updates of the runtime and the development dependencies,
- the minor and patch updates of pnpm, also in the field `packageManager`. The release check of a package ignores this field.

It does not merge a major update, a minor update before 1.0.0, or an update of the Claude Code CLI. With `rangeStrategy` `update-lockfile`, a range that holds the new version stays the same, and only the lockfile changes.

The minor, patch and digest updates of the GitHub Actions, with the pins of the template, get the label `train-merge`. The release train merges them when CI passes and no release of the repository is open. A workflow change during a release makes GitHub refuse its tag (HTTP 403).

Renovate merges the pull request itself (`platformAutomerge` is `false`). Thus it waits for CI also in a repository with no branch protection.

A repository with no automerge extends `base` in place of `default`.

## Rebases

Renovate rebases a branch only when the branch has a conflict (`rebaseWhen` is `conflicted`). With the default of Renovate, an automerge branch gets a rebase each time `main` moves. Each rebase starts CI again, so a long CI can stop the merge for days.

Two updates can merge with no test of the two together. The CI of `main` tests them after the merge.

If up-to-date branches are necessary in a repository, that repository changes this setting to `behind-base-branch`. If it does not, Renovate cannot merge a branch that is behind `main`.

## Lock file maintenance

Each Monday before 06:00 (New York time), Renovate deletes the lockfile and makes it again with the package manager: one pull request, "Lock file maintenance". With `default`, Renovate merges it when CI passes, and the window ends at 11:00 ("The end of the window"). With `weekly`, the window ends at 06:00.

- Most security advisories are for an indirect dependency, for example a dependency of a development tool. Renovate does not update an indirect dependency of a pnpm lockfile alone. A new lockfile takes the newest version in each range, and thus the fixed version.
- The ranges in `package.json` stay the same. Only the lockfile changes.
- The release-age wait of Renovate does not apply to a new lockfile. The wait of pnpm applies: since pnpm 11, pnpm installs no version newer than 1 day (`minimumReleaseAge`, default 1440 minutes), also for an indirect dependency. Each install of pnpm has this wait, so the maintenance adds no new risk.
- A dependency can pin an exact version, for example `minimatch: 10.2.3`. Then a new lockfile keeps that version. An `overrides` entry in `pnpm-workspace.yaml` replaces it, with the reason and the end of the override in a comment.
- A new lockfile can change a build tool, and thus the built files of a package. Then the release check (`scripts/release/unchanged.ts`) names the files, and the package gets a new PATCH version.

## The window of updates

The schedule gives the window when Renovate opens a pull request. With `updateNotScheduled` set to `false`, Renovate also rebases and updates an open pull request only in that window. A security update comes at any time.

Each repository has one day in its own `renovate.json`, for example `"schedule": ["before 6am on tuesday"]`. The presets `default` and `base` have a daily schedule, so a repository with no day opens its updates each morning. The template sync of the release train gives each repository its day, and it spreads the CI load over the week. A new repository starts with Monday, from the `renovate.json` of the template. The rule `renovate-schedule` of the conventions check reports a repository with no day.

The reason is the queue of the runners. On 2026-12-02, Renovate pushed to `metrograph-labs/capacity#68` 14 times in 2 days, outside the window of that repository (Tuesday). Each push started CI again. A push of a new lockfile also removed the PATCH that a release needed (refer to "The release check of a lockfile").

The cost:

- An open pull request that is behind `main` waits for the next window. The automerge rules merge only a branch that is up to date, so an update can wait up to one week.
- A fix on `main` gets into a red pull request only in the next window.

### The end of the window

Renovate also merges only in the window. Outside it, Renovate stops at the branch before it tries the merge. An automerge thus needs two runs of Renovate in one window:

1. The first run brings the branch up to date with `main`, and CI starts.
2. A later run merges the branch, if CI passed and `main` did not move.

When the window ends between the two runs, the branch waits for the next window. Then it is behind `main` again, and the two steps start again.

The numbers of 2026-12-22, over the repositories that use these presets:

- Renovate merged 22.6 pull requests each day before the window, and 5.1 each day in the second week with it. For the lockfile, the numbers are 7.3 and 0.4.
- Renovate made 91 of its 93 merges after 12-03 before 06:00.
- 69 pull requests with automerge had a green CI and no conflict, and stayed open. 67 of them were behind `main`.
- Renovate pushed 33 of the 69 branches after 04:00. The time from the last push to the merge has a median of 85 minutes and a 90th percentile of 253 minutes.

Thus the window of the lockfile ends at 11:00 with `automerge`. A branch that Renovate updates at 06:00 then has more than 253 minutes for its merge. The rule for an up-to-date branch stays, because a text merge of a lockfile can break `main`.

A repository that sets its own `schedule` replaces the window of the npm groups. For that window, 11:00 is also the better end:

```json
{ "schedule": ["before 11am on wednesday"] }
```

### The release check of a lockfile

A new lockfile can change the shipped files of a published package. Then the release check fails until the package gets a PATCH. The version fix of the release train adds the PATCH, as the commit of its app.

Outside the window, Renovate does not push again, so the PATCH stays until the merge. In the window, a new lockfile can remove the PATCH, and the train adds it again at its next run.

## The weekly schedule

Each day, Renovate can open a pull request that waited for its 3 days of release age. Thus a new version arrives approximately 3 days sooner than with one run on Monday. Each pull request and each merge starts CI, and a public repository gets its Actions minutes free.

A repository that pays for its CI minutes extends `weekly` after `default` or `base`:

```json
{ "extends": ["github>mark1russell7/template//renovate/default", "github>mark1russell7/template//renovate/weekly"] }
```

The reason is the cost of CI. When the CI of the repository operates on its own runners, it removes `weekly`. A security update comes at any time, also with `weekly`.

## The validator

The CI of the template starts the validator of Renovate (`renovate-config-validator --strict`) on each file of `renovate/` (the job `renovate-presets` of `ci.yml`). Each repository extends these presets, so a fault in one of them stops Renovate in each repository. A custom manager of `base` updates the version of the validator (`RENOVATE_VERSION` in `ci.yml`).

## The rules of a repository

Add the rules of a repository after `extends` in its `renovate.json`. For example:

```json
{
  "$schema": "https://docs.renovatebot.com/renovate-schema.json",
  "extends": ["github>mark1russell7/template//renovate/default"],
  "ignorePaths": [
    "**/node_modules/**",
    "**/bower_components/**",
    "**/vendor/**",
    "**/examples/**",
    "**/__tests__/**",
    "**/test/**",
    "**/tests/**",
    "**/__fixtures__/**",
    "packages/harness/image/**"
  ],
  "packageRules": [
    {
      "description": "This package has a pnpm patch for its exact version: update it by hand.",
      "matchPackageNames": ["@stryker-mutator/core"],
      "enabled": false
    }
  ]
}
```

- Leave `ignorePaths` out, unless the repository has paths of its own to ignore. Renovate does not merge `ignorePaths`: the list of a repository replaces the default list of `config:recommended`. Thus a repository list repeats the eight default paths of the example, and then adds its own paths.
- The release files stay out in all cases, because a package rule (not `ignorePaths`) excludes them.
- Renovate adds the `packageRules` of a repository after the rules of the preset, so a rule of the repository wins.

## Move a repository to the preset

1. Replace its `renovate.json` with an `extends` of the preset, and keep only its own rules.
2. Remove `.github/dependabot.yml`, if it exists. Dependabot and Renovate open the same updates twice.
3. Close the open pull requests of Dependabot. Renovate opens them again at its first start, in the groups.
4. Check the file with the validator (below).

## Check a change

Put the file as `renovate.json` in an empty folder, and start the validator in that folder:

```bash
npx -p renovate renovate-config-validator --strict
```

With no file argument, the validator checks the file as the configuration of a repository.
