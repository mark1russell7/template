# Time limits of the network commands

The rule `network-step-limit` fails from 2027-01-18. On 2026-12-31 it found 130 commands with no time limit in 30 of the public repositories. Forks and archived repositories are not in the count. On 2026-12-29 the count was 156 commands in 40 repositories.

| State | Commands with no limit | Repositories |
| --- | --- | --- |
| The default branches of 2026-12-31 | 130 | 30 |
| After `conventions fix` in each repository | 64 | 9 |
| After `conventions fix` and the patches of this folder | 2 | 1 |

The functions of the rule gave each number, on the workflow files and the local actions of each repository.

## The repair that needs no hand

`conventions fix` writes `--max-time 30` into each `curl` that asks the site that the job deployed. That step came from one source, and 22 repositories have it. The fix removes 66 of the 130 commands.

The release train runs `conventions fix` when it updates `@mark1russell7/conventions`. The fix is in version 0.75.0 and later. So 21 repositories need no change by hand: the update carries it.

## The patches

Each patch applied on the default branch of 2026-12-31. A patch can land before or after the update: the result is the same. Each patch has only workflow files. After a patch, run `pnpm exec conventions fix` in the same request. It lowers the count of the rule in `package.json`.

Three patches use the shared action `apt-install`: alerts, client and system-stack. Write a commit of `main` in place of the marker. The commit must have the input `recommends` of the action:

```sh
sed "s/TEMPLATE_COMMIT/<commit>/" <patch> | git apply
```

The file of a patch has the name `<owner>-<repository>.patch`.

| Repository | Commands today | After the fix | After the patch |
| --- | --- | --- | --- |
| `mark1russell7/system-stack` | 24 | 24 | 0 |
| `mark1russell7/grafana-infra` | 16 | 16 | 0 |
| `mark1russell7/client` | 10 | 10 | 0 |
| `mark1russell7/algebra` | 7 | 3 | 0 |
| `mark1russell7/crawler` | 3 | 3 | 0 |
| `mark1russell7/mark1russell7.github.io` | 3 | 3 | 0 |
| `metrograph-labs/alerts` | 2 | 2 | 0 |
| `mark1russell7/runner-gate-test` | 1 | 1 | 0 |

The patches of 13 other repositories are on their default branches, so this folder does not keep them.

## The repositories that the update repairs

| Repositories | Commands today | After the fix |
| --- | --- | --- |
| `mark1russell7/otel-ts` | 4 | 0 |
| `metrograph-labs/layout-contract`, and these of `mark1russell7`: `Funk`, `Logger`, `Meds`, `TinyImages`, `concat-src`, `cue`, `docker-mongo`, `docker-sqlite`, `headroom`, `lag-hud`, `optional`, `pr-opener`, `release-train`, `splay`, `splay-react`, `ste-lint`, `ts-base` | 3 in each | 0 |
| `mark1russell7/rigor`, `metrograph-labs/codeatlas` | 2 in each | 0 |

## What stays

- `metrograph-labs/packing`: two `curl` commands of `circles.yml` read the tables of a site of another person. That workflow has no run in CI, so no measured time gives a limit. Start it one time, and then set the limit.
- The patch of `mark1russell7/crawler` changes only `release.yml`, so the owner of the releases applies it.
- Some `apt-get` commands get a limit and no second try: the containers of system-stack with no `sudo`, and a command inside a shell condition (client). Such a command failed at the time limit of its job before. Now it fails after 120 s.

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
