# Time limits of the network commands

The rule `network-step-limit` fails from 2027-01-18. This folder has two patches that need a merge first, and the counts of the rule.

## The template: one raw command

The patch `mark1russell7-template.patch` gives the `curl` of `reusable-release-tag.yml` the limits of the `curl` of `npm-publish`. Both ask the npm registry. It also sets the count of the template in `network-step-counts.ts` to 0. Apply it at the root of this repository:

```sh
git apply notes/step-time-limits/mark1russell7-template.patch
```

A `curl` that passes its limit gives the same error as a refused connection. The step reads that error today.

## systems: the shared action

The patch `metrograph-labs-systems.patch` moves systems to the shared action `apt-install`. It is for the commit `78a75609` of `metrograph-labs/systems`. It does three things:

- It changes the 6 `uses` lines of `cells.yml`, `k3s.yml`, `kind.yml`, `shadow.yml`, `vm.yml` and `vm-run.yml`. The inputs stay the same.
- It removes the local action `.github/actions/apt-install`.
- It removes the test `packages/harness/src/apt-install.test.ts`. The template has that test now, in `.github/actions/apt-install.test.ts`.

Write the commit of the template in place of the marker. Use a commit of `main` that has the action:

```sh
sed "s/TEMPLATE_COMMIT/<commit>/" metrograph-labs-systems.patch | git apply
```

Merge it before 2027-01-18. From that day, the rule `shared-ci` fails on a local copy of the action.

## The counts of 2026-12-29

The rule read the default branch of the 67 public repositories that are not forks and not archived. It found 156 commands with no limit in 40 repositories. The other 27 repositories have the count 0.

| Count | Repositories |
| --- | --- |
| 24 | `mark1russell7/system-stack` |
| 16 | `mark1russell7/grafana-infra` |
| 10 | `mark1russell7/client` |
| 7 | `mark1russell7/algebra`, `metrograph-labs/systems` |
| 4 | `mark1russell7/headroom`, `mark1russell7/otel-ts`, `metrograph-labs/packing` |
| 3 | `mark1russell7/Funk`, `mark1russell7/Logger`, `mark1russell7/Meds`, `mark1russell7/TinyImages`, `mark1russell7/concat-src`, `mark1russell7/crawler`, `mark1russell7/cue`, `mark1russell7/docker-mongo`, `mark1russell7/docker-sqlite`, `mark1russell7/lag-hud`, `mark1russell7/mark1russell7.github.io`, `mark1russell7/optional`, `mark1russell7/pr-opener`, `mark1russell7/release-train`, `mark1russell7/rigor`, `mark1russell7/splay`, `mark1russell7/splay-react`, `mark1russell7/sqlite`, `mark1russell7/ste-lint`, `mark1russell7/ts-base`, `metrograph-labs/layout-contract` |
| 2 | `mark1russell7/lag`, `metrograph-labs/alerts`, `metrograph-labs/canon`, `metrograph-labs/codeatlas`, `metrograph-labs/highways`, `metrograph-labs/typeset` |
| 1 | `mark1russell7/coeval`, `mark1russell7/guidebook`, `mark1russell7/runner-gate-test`, `mark1russell7/template`, `mark1russell7/wirelab` |

- Many of these commands ask a server on the runner itself (`localhost`). Such a server can also hang, so the rule counts them.
- 18 repositories have the same step `The site has the home page and the site pages` in `pages.yml`, with 3 or 4 commands `curl`. The limit `--max-time` in that step removes 55 of the 156.
- No step of the 67 repositories has `timeout-minutes` with a network command today.

After a fix, set the new count in `conventions.rules` of the root `package.json`:

```json
"network-step-limit": { "baseline": 0, "reason": "Each network command of a step has a time limit." }
```
