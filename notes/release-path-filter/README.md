# Release workflows that a changeset does not start

This list is of 2026-12-23. The conventions rule `release-mode` now finds this fault (`missesChangesets`).

## The fault

The filter `paths` of `on.push` in `release.yml` has no `.changeset/*.md`. Then the merge of a changeset starts no release run, and no pull request "Version the packages" opens.

## How the list was made

The GitHub API gave the `release.yml` and the `.changeset/config.json` of each public repository of `mark1russell7` and `metrograph-labs`. The function `missesChangesets` then read each file.

| Repositories | Count |
|---|---|
| Public repositories | 133 |
| Forks, which keep the release of their source | 28 |
| Own repositories with a `release.yml` | 58 |
| Of these, callers of `reusable-release-build.yml` of the template | 56 |
| Callers with Changesets | 52 |
| Callers with Changesets and the fault | 1 |

## The repositories with the fault

| Repository | Commit | Filter | Patch |
|---|---|---|---|
| `metrograph-labs/systems` | `481f794` | `["packages/*/package.json"]` | `metrograph-labs-systems.patch` |

The patch is the output of `conventions fix`. It applies to a clone of that commit, and the rule then passes. To apply it, start `git apply <patch>` in the root of that repository. The change edits `release.yml`, so its commit needs a line `Release-Edit: <reason>`.

## A filter that has no patch

The filter of `mark1russell7/client` is `[packages/client/package.json]`. That repository has its own release and does not call the build of the template. Its first job stops each push that does not change the version. Its text tells that a person starts the version pull request by hand. A new path alone changes nothing there, so the owner decides.

## The source of the filter

The `release.yml` of the template has `.changeset/*.md` in `paths`, so a new copy does not have the fault. A test of the rule and a test of the release hold this.
