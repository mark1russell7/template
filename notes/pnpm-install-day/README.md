# The repositories that the rule `pnpm-install` fails on 2026-12-28

This list is of 2026-12-25. The rule `pnpm-install` stops a workflow that starts `pnpm install` in its own step.

## Why the day is 2026-12-28

The rule moved its day from 2026-12-28 to 2027-01-11 in version 0.72.0 of `@mark1russell7/conventions`. A repository runs the version of its lockfile. Each repository of this list still has 0.70.1 or an older version, so its check fails from 2026-12-28.

The daily audit did not show this, because it read the day of the template. It now reads the day of the installed version (`scripts/conventions-audit/moved-days.ts`).

## The two cures

Each cure is sufficient on its own:

- Apply the patch of the repository. The break is then gone.
- Raise `@mark1russell7/conventions` to `^0.72.0` or a newer version. The day is then 2027-01-11, and the break stays until the patch.

## The list

22 public repositories have 75 breaks. The numbers are lines at the commit of the table. Each file is in `.github/workflows/`.

| Repository | Commit | Installed version | Lines | Patch |
| --- | --- | --- | --- | --- |
| `mark1russell7/backup` | `27a3543` | 0.70.1 | `ci.yml`: 136, 240, 241 | `mark1russell7-backup.patch` |
| `mark1russell7/board` | `3d72c38` | 0.70.1 | `ci.yml`: 59, 74, 127, 134, 238, 239 | `mark1russell7-board.patch` |
| `mark1russell7/cartography` | `4ff1c17` | 0.70.1 | `ci.yml`: 59, 74, 127, 134, 231, 232 | `mark1russell7-cartography.patch` |
| `mark1russell7/client` | `4bf7336` | 0.69.1, 0.70.1 | `release.yml`: 307 | `mark1russell7-client.patch` |
| `mark1russell7/cluster-design` | `e4d57e1` | 0.70.1 | `ci.yml`: 112 | `mark1russell7-cluster-design.patch` |
| `mark1russell7/desktop` | `c8ce65d` | 0.69.1, 0.70.1 | `ci.yml`: 112 | `mark1russell7-desktop.patch` |
| `mark1russell7/files` | `5371185` | 0.69.1, 0.70.1 | `ci.yml`: 104 | `mark1russell7-files.patch` |
| `mark1russell7/geo` | `bc0fa16` | 0.70.1 | `ci.yml`: 137 | `mark1russell7-geo.patch` |
| `mark1russell7/guidebook` | `1b711eb` | 0.69.1, 0.70.1 | `ci.yml`: 136, 233, 234 | `mark1russell7-guidebook.patch` |
| `mark1russell7/market` | `3c84ec9` | 0.70.1 | `ci.yml`: 112 | `mark1russell7-market.patch` |
| `mark1russell7/package-id` | `712bf37` | 0.69.1, 0.70.1 | `ci.yml`: 136, 240, 241 | `mark1russell7-package-id.patch` |
| `mark1russell7/render` | `3c61e9f` | 0.70.1 | `nightly.yml`: 53 | `mark1russell7-render.patch` |
| `mark1russell7/room-view` | `623ae2c` | 0.70.1 | `ci.yml`: 59, 74, 105, 110 | `mark1russell7-room-view.patch` |
| `mark1russell7/runner-gate-test` | `6548104` | 0.70.1 | `round.yml`: 61 | `mark1russell7-runner-gate-test.patch` |
| `mark1russell7/stock` | `e416137` | 0.69.1, 0.70.1 | `ci.yml`: 136, 233, 234 | `mark1russell7-stock.patch` |
| `mark1russell7/strategy-space` | `ee67a09` | 0.70.1 | `ci.yml`: 104 | `mark1russell7-strategy-space.patch` |
| `mark1russell7/system-stack` | `1a677cf` | 0.70.1 | `ci.yml`: 136 | `mark1russell7-system-stack.patch` |
| `mark1russell7/text` | `4354e24` | 0.70.1 | `ci.yml`: 112 | `mark1russell7-text.patch` |
| `mark1russell7/visuals` | `d516735` | 0.70.1 | `ci.yml`: 59, 74, 127, 134<br>`focus-ring.yml`: 59<br>`thread-bundle.yml`: 37 | `mark1russell7-visuals.patch` |
| `mark1russell7/wirelab` | `1734247` | 0.68.7 | `ci.yml`: 59, 74, 105, 110<br>`lockfile.yml`: 36<br>`measures.yml`: 59<br>`rig-arms.yml`: 180<br>`rig.yml`: 51, 105, 158<br>`suite-autobahn.yml`: 73<br>`suite-connect.yml`: 65<br>`suite-engineio.yml`: 48, 84<br>`suite-graphql-http.yml`: 46<br>`suite-mqtt.yml`: 75, 141<br>`suite-socketio.yml`: 47, 83<br>`suite-sockjs.yml`: 48, 84<br>`transports.yml`: 77, 80 | `mark1russell7-wirelab.patch` |
| `metrograph-labs/highways` | `3e87ac6` | 0.70.1 | `profile.yml`: 68 | `metrograph-labs-highways.patch` |
| `metrograph-labs/ontology` | `57b52fe` | 0.70.1 | `ci.yml`: 59, 74, 127, 134, 238, 239 | `metrograph-labs-ontology.patch` |

The scan read 67 public repositories of the two owners, with no fork. Each other one has no break of this rule at its default branch of that day. The template has two such installs on the path of its releases, with the later day.

## The template

`mark1russell7-template.patch` changes the action `release-check` and the workflow `reusable-release-build.yml`. Each release goes through them, so the owner of the releases decides about this patch. The day of the template is 2027-01-11. The patch also changes the test `release-check.test.ts`: it reads the default arguments of the action. With the patch, this test and the types pass, and the rule gives no break.

## How to apply a patch

1. Go to a clean checkout of `main` of the repository, and make a branch.
2. Start `git apply <template>/notes/pnpm-install-day/<patch>`.
3. Start `pnpm check:conventions`. The rule `pnpm-install` gives no break.
4. Commit the change and open a pull request.
5. After the merge of the last patch, remove this folder from the template.

`<template>` is the path of a checkout of this repository.

## What the patches change

- A step with one `pnpm install` becomes a step of the action `pnpm-install`. The function `useInstallAction` of the rule wrote these steps, as `conventions fix` does.
- The jobs `stamp` and `rules` in `ci.yml` of the young repositories are copies of the template. The patch gives them the steps that the template has now. These jobs run only in the template.
- The patch of `mark1russell7/render` divides one step of `nightly.yml` into three steps: the checkout of the other commit, its install and its bench.
- The patch of `metrograph-labs/highways` keeps a loop, because the count of the commits is an input of the run. Each try has the limits of the action: 3 minutes and 3 tries. The patch also adds `profile.yml` to `ignore` of the rule in `package.json`, with the reason.
- The patch of `mark1russell7/client` edits `release.yml`. Its commit needs a line `Release-Edit: <reason>`, and the owner of the releases decides about it.

The pin of the action is the pin that the repository already has. A repository with no pin gets the commit that `conventions fix` writes.

## The checks of the patches

Each patch applies to the commit of the table (`git apply --check`). After the patch, the rule gives no break on a later day, and the other workflow rules give no new break. No workflow of these repositories ran with its patch.
