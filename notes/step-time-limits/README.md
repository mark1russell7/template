# Time limits of the network commands

The rule `network-step-limit` fails from 2027-01-18. On 2026-12-29 it found 156 commands with no time limit in 40 of the 67 public repositories. Forks and archived repositories are not in the count.

| State | Commands with no limit | Repositories |
| --- | --- | --- |
| The default branches of 2026-12-29 | 156 | 40 |
| After `conventions fix` in each repository | 90 | 21 |
| After `conventions fix` and the patches of this folder | 2 | 1 |

The check itself gave each number, on a copy of each repository with the date 2027-01-18.

## The repair that needs no hand

`conventions fix` writes `--max-time 30` into each `curl` that asks the site that the job deployed. That step came from one source, and 22 repositories have it. The fix removes 66 of the 156 commands.

The release train runs `conventions fix` when it updates `@mark1russell7/conventions`. So 29 repositories need no change by hand: the update carries it. The same run repairs the breaks of `lock-in-gate-paths`, `manifest-in-gate-paths` and `skip-says-why`.

## The order of the merges

1. Merge the change of this repository, and release `@mark1russell7/conventions`.
2. Let the release train update the repositories.
3. Apply the patches. A patch can also land before the update: the result is the same.

Each patch has only workflow files, and the patch of systems also removes the local action. After a patch, run `pnpm exec conventions fix` in the same request. It lowers the count of the rule in `package.json`.

Five patches use the shared action `apt-install`: alerts, client, system-stack, systems and typeset. Write a commit of `main` in place of the marker. The commit must have the input `recommends` of the action:

```sh
sed "s/TEMPLATE_COMMIT/<commit>/" <patch> | git apply
```

## The repositories with a patch

"Other breaks" counts the breaks of the three rules above. The file of a patch has the name `<owner>-<repository>.patch`.

| Repository | Commands before | After the fix | After the patch | Other breaks before | Other breaks after |
| --- | --- | --- | --- | --- | --- |
| `mark1russell7/system-stack` | 24 | 24 | 0 | 3 | 0 |
| `mark1russell7/grafana-infra` | 16 | 16 | 0 | 0 | 0 |
| `mark1russell7/client` | 10 | 10 | 0 | 2 | 2 |
| `mark1russell7/algebra` | 7 | 3 | 0 | 2 | 0 |
| `metrograph-labs/systems` | 7 | 7 | 0 | 12 | 0 |
| `mark1russell7/headroom` | 4 | 1 | 0 | 1 | 0 |
| `metrograph-labs/packing` | 4 | 4 | 2 | 7 | 0 |
| `mark1russell7/crawler` | 3 | 3 | 0 | 3 | 1 |
| `mark1russell7/mark1russell7.github.io` | 3 | 3 | 0 | 0 | 0 |
| `mark1russell7/rigor` | 3 | 1 | 0 | 0 | 0 |
| `mark1russell7/sqlite` | 3 | 3 | 0 | 0 | 0 |
| `mark1russell7/lag` | 2 | 2 | 0 | 0 | 0 |
| `metrograph-labs/alerts` | 2 | 2 | 0 | 0 | 0 |
| `metrograph-labs/canon` | 2 | 2 | 0 | 0 | 0 |
| `metrograph-labs/highways` | 2 | 2 | 0 | 10 | 0 |
| `metrograph-labs/typeset` | 2 | 2 | 0 | 7 | 0 |
| `mark1russell7/coeval` | 1 | 1 | 0 | 2 | 0 |
| `mark1russell7/guidebook` | 1 | 1 | 0 | 2 | 0 |
| `mark1russell7/runner-gate-test` | 1 | 1 | 0 | 0 | 0 |
| `mark1russell7/template` | 1 | 1 | 0 | 0 | 0 |
| `mark1russell7/wirelab` | 1 | 1 | 0 | 2 | 0 |

## The repositories that the update repairs

| Repository | Commands before | After the fix | After the patch | Other breaks before | Other breaks after |
| --- | --- | --- | --- | --- | --- |
| `mark1russell7/otel-ts` | 4 | 0 | 0 | 0 | 0 |
| `mark1russell7/Funk` | 3 | 0 | 0 | 0 | 0 |
| `mark1russell7/Logger` | 3 | 0 | 0 | 0 | 0 |
| `mark1russell7/Meds` | 3 | 0 | 0 | 0 | 0 |
| `mark1russell7/TinyImages` | 3 | 0 | 0 | 0 | 0 |
| `mark1russell7/concat-src` | 3 | 0 | 0 | 0 | 0 |
| `mark1russell7/cue` | 3 | 0 | 0 | 0 | 0 |
| `mark1russell7/docker-mongo` | 3 | 0 | 0 | 0 | 0 |
| `mark1russell7/docker-sqlite` | 3 | 0 | 0 | 0 | 0 |
| `mark1russell7/lag-hud` | 3 | 0 | 0 | 0 | 0 |
| `mark1russell7/optional` | 3 | 0 | 0 | 1 | 0 |
| `mark1russell7/pr-opener` | 3 | 0 | 0 | 0 | 0 |
| `mark1russell7/release-train` | 3 | 0 | 0 | 0 | 0 |
| `mark1russell7/splay` | 3 | 0 | 0 | 0 | 0 |
| `mark1russell7/splay-react` | 3 | 0 | 0 | 0 | 0 |
| `mark1russell7/ste-lint` | 3 | 0 | 0 | 0 | 0 |
| `mark1russell7/ts-base` | 3 | 0 | 0 | 0 | 0 |
| `metrograph-labs/layout-contract` | 3 | 0 | 0 | 6 | 0 |
| `metrograph-labs/codeatlas` | 2 | 0 | 0 | 1 | 0 |
| `mark1russell7/collections` | 0 | 0 | 0 | 1 | 0 |
| `mark1russell7/geo` | 0 | 0 | 0 | 1 | 0 |
| `mark1russell7/pairrank` | 0 | 0 | 0 | 1 | 0 |
| `mark1russell7/render` | 0 | 0 | 0 | 2 | 0 |
| `mark1russell7/scheduler` | 0 | 0 | 0 | 1 | 0 |
| `mark1russell7/text` | 0 | 0 | 0 | 2 | 0 |
| `mark1russell7/visuals` | 0 | 0 | 0 | 3 | 0 |
| `metrograph-labs/capacity` | 0 | 0 | 0 | 4 | 0 |
| `metrograph-labs/ireko` | 0 | 0 | 0 | 2 | 0 |
| `metrograph-labs/vex` | 0 | 0 | 0 | 1 | 0 |

The other 17 repositories have no break of the four rules.

## What stays

- `metrograph-labs/packing`: two `curl` commands of `circles.yml` read the tables of a site of another person. That workflow has no run in CI, so no measured time gives a limit. Start it one time, and then set the limit.
- `mark1russell7/client` and `mark1russell7/crawler`: three breaks of `skip-says-why` are in `release.yml`. The fix does not change that file. The owner of the releases decides.
- The patch of `mark1russell7/crawler` changes only `release.yml`, so the owner of the releases applies it.
- Some `apt-get` commands get a limit and no second try: the containers of system-stack with no `sudo`, the `.deb` file of systems, and a command inside a shell condition (client and guidebook). Such a command failed at the time limit of its job before. Now it fails after 120 s.

## How each limit was set

The times come from the steps of the last good runs in CI, read on 2026-12-29. A limit for a download is three times the longest step. The smallest limit of a download is 120 s, as in the action `npm-publish`. The next limits are 240 s and 600 s.

| Command | Longest step in CI | Limit |
| --- | --- | --- |
| A probe of a server on the runner, for each try | 1 s or less for one probe | 5 s |
| A question to the sink of `grafana-infra` | 1 s, after a wait of 15 s | 30 s |
| A request to a deployed site | 7 s for the 6 requests of a step (66 runs, 22 repositories) | 30 s |
| Lean (coeval) | 17 s | 120 s |
| MongoDB and its tools (sqlite) | 18 s | 120 s |
| Git for Windows (headroom) | 12 s | 120 s |
| The Debian ISO (system-stack) | 11 s | 120 s |
| The Proxmox ISO (system-stack) | 53 s | 240 s |
| The model (client) | 12 s for 0.5 GB | 240 s, because an input can name a larger model |
| containerlab, the download and the install (systems) | 29 s | 120 s for each |
| An image of Docker (canon) | 22 s | 120 s |
| The other downloads | 9 s | 120 s |
| QEMU with `apt-get` (system-stack) | 194 s | 600 s |
| The other `apt-get` steps on a runner | 10 s | 240 s, the default of the action |

These limits have no run of their own:

- `rigor`: `bench-docker.yml` has no run. The limit comes from the pull of the image of canon.
- `packing`: `near-rects.yml` and `raster-nofit.yml` have no run. The limit comes from the larger downloads from GitHub.
- `client`: the step of `stream-cost.yml` that installs a kernel module did not start in a run. It uses 120 s for each command.

## The template: one raw command

The patch `mark1russell7-template.patch` gives the `curl` of `reusable-release-tag.yml` the limits of the `curl` of `npm-publish`. Both ask the npm registry. It also sets the count of the template in `network-step-counts.ts` to 0. Apply it at the root of this repository:

```sh
git apply notes/step-time-limits/mark1russell7-template.patch
```

A `curl` that passes its limit gives the same error as a refused connection. The step reads that error today.

## systems: the shared action

The patch `metrograph-labs-systems.patch` is for the commit `2526360b` of `metrograph-labs/systems`. With the limits, it does these things:

- It changes the 6 `uses` lines of `cells.yml`, `k3s.yml`, `kind.yml`, `shadow.yml`, `vm.yml` and `vm-run.yml`. The inputs stay the same.
- It removes the local action `.github/actions/apt-install`.
- It removes the test `packages/harness/src/apt-install.test.ts`. The template has that test now, in `.github/actions/apt-install.test.ts`.

Merge it before 2027-01-18. From that day, the rule `shared-ci` fails on a local copy of the action.
