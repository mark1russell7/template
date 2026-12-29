# Four small ends of the shared checks

This note has the counts of 2026-12-29. Each scan reads the default branch of the 66 public repositories with TypeScript or JavaScript as their main language.

## Test files that no runner reads

The rule is `test-files-run`. It fails from 2027-01-05. The 66 repositories have 7,530 files with a name that looks like a test: 7,493 with `.test`, 26 with `.spec` and 11 with `.e2e`. No file has the name `*.unit.*` or `*.integration.*`.

| Repository | File | A read by hand |
| --- | --- | --- |
| `mark1russell7/visuals` | `packages/visuals/test/less-motion.test.ts` | A true break. The `include` of the package has `src`, `tools` and `bench`, but not `test`. No script and no workflow names the file. Its 9 tests pass when a person starts them. |
| `mark1russell7/rigor` | `packages/mutation/test/stryker/pair/user/double.test.ts` | A sample project of the mutation tests. It needs an exception with this reason. |
| `mark1russell7/rigor` | `packages/mutation/test/stryker/pair/user/half.test.ts` | The same. |
| `mark1russell7/rigor` | `packages/mutation/test/stryker/parts/src/add.test.ts` | The same. |
| `mark1russell7/rigor` | `packages/mutation/test/stryker/parts/src/sign.test.ts` | The same. |
| `mark1russell7/rigor` | `packages/mutation/test/stryker/pkg/src/count.test.ts` | The same. |

These two repositories need a change before 2027-01-05:

- `visuals`: add `test/**/*.test.ts` to `include` in `packages/visuals/vitest.config.ts`.
- `rigor`: add this entry to the field `conventions` of the root `package.json`.

```json
"test-files-run": {
  "ignore": ["packages/mutation/test/stryker/**"],
  "reason": "Sample projects. The scripts of packages/mutation/test/stryker start Stryker on them, and Stryker starts their tests."
}
```

Before the change of this pull request, the rule also reported 4 files of `mark1russell7/pairrank`. Those 4 were wrong hits, because a script of the package starts each file by its name.

The rule gives "no read" for the runners of 251 files. A person read their configs:

| Repository | Files | Why the rule has no read | What the config reads |
| --- | --- | --- | --- |
| `mark1russell7/AsyncBrowserContext` | 83 | Functions make the projects of the root, and the config of `tools/ste-lint` sets a root. | Each folder of `src`, `test` and `tools/ste-lint` with tests. |
| `mark1russell7/template` | 87 | A variable holds the list of the browser tests. | Each `.test` file and each `.spec` file of `src`. |
| `mark1russell7/wirelab` | 44 | A condition selects one of two lists. | Each `.test` file and each `.spec` file of `src`. |
| `mark1russell7/lag` | 29 | The script names projects with `--project`. | Each folder of `src` with tests has a project. |
| `mark1russell7/render` | 8 | Playwright has `testIgnore`. | The projects together read each file of `e2e`. |

## Gates with paths that miss the lock file or a manifest

Two rules read the input `paths` of the actions `changes` and `pass-stamp`. A person read each break below with its workflow, and each one is a true break.

### The lock file

The rule is `lock-in-gate-paths`. It fails from 2027-01-11. It has 28 breaks in 17 repositories:

| Repository | Workflows |
| --- | --- |
| `mark1russell7/algebra` | `bench-integer.yml`, `site-shots.yml` |
| `mark1russell7/coeval` | `lean.yml`, `mutation.yml` |
| `mark1russell7/collections` | `mutation.yml` |
| `mark1russell7/geo` | `mutation.yml` |
| `mark1russell7/guidebook` | `quotes.yml` |
| `mark1russell7/optional` | `mutation.yml` |
| `mark1russell7/rigor` | `mutation.yml`, `rig-map.yml`, `stryker-stop.yml` |
| `mark1russell7/scheduler` | `mutation.yml` |
| `mark1russell7/system-stack` | `debian-image.yml`, `install-image.yml`, `windows-machine.yml` |
| `mark1russell7/text` | `mutation.yml` |
| `mark1russell7/visuals` | `ci.yml` (the job `mutation-changes`), `focus-ring.yml` |
| `metrograph-labs/codeatlas` | `catalog.yml` |
| `metrograph-labs/ireko` | `bench-modules.yml` |
| `metrograph-labs/layout-contract` | `text-bench.yml` |
| `metrograph-labs/packing` | `coverage-method.yml`, `portfolio-sets.yml`, `skyline-width.yml` |
| `metrograph-labs/systems` | `bgp.yml`, `page.yml` |
| `metrograph-labs/typeset` | `bench.yml`, `fonts.yml` |

- Eight of these gates decide on a mutation run. Seven of the eight have the lines of the example in `CI.md`, and the example had no lock file. The example has it now.
- `fonts.yml` of typeset reads the lock file of the base in a step of its own. That step can be the reason of an exception.

### The manifest of a package

The rule is `manifest-in-gate-paths`. It is new, and it fails from 2027-01-15. It has 24 breaks in 10 repositories:

| Repository | Workflows |
| --- | --- |
| `mark1russell7/guidebook` | `quotes.yml` |
| `mark1russell7/headroom` | `speed.yml` |
| `mark1russell7/pairrank` | `bench.yml` |
| `mark1russell7/render` | `mutation.yml`, `page-loader-speed.yml` |
| `mark1russell7/template` | `ci.yml`, two steps. The root `package.json` now has an exception with its reason. |
| `mark1russell7/visuals` | `focus-ring.yml` |
| `metrograph-labs/capacity` | `lab.yml` |
| `metrograph-labs/ireko` | `bench-modules.yml` |
| `metrograph-labs/systems` | `disk.yml`, `k3s.yml`, `kind.yml`, `rabbitmq.yml`, `redis.yml`, `shadow.yml`, `shares.yml`, `vm-run-test.yml`, `vm.yml` |
| `metrograph-labs/typeset` | `bench.yml` (two steps), `bidi-order.yml`, `fonts.yml`, `hyphen-train.yml` |

`conventions fix` writes the lines for all 24. The rule reads no gate whose `paths` come from an expression. It also reads no pattern that names one file.

## Browser starts of the site check

The check starts its browser a second time when the first start gives no DevTools port in 30 seconds. The script `scripts/browser-starts/main.ts` counts the starts in the logs of the last 20 completed runs of `ci.yml`.

- First starts: 40 checks started a browser, two in each run (the jobs `stamp` and `site`). All 40 gave a result.
- Second starts: 0.
- Runs red from a browser start: 0, so there is no run id to name. The one red run, 52437130591, failed in the jobs `presets` and `release-check`.
- With 0 of 40, the 95% upper limit of the rate of a second start is 7.2%. This count does not show that the retry has no use.

| Run | Started | Event | Result | Checks with a started browser | Second starts | Jobs with a failed start |
| --- | --- | --- | --- | --- | --- | --- |
| 52453290821 | 2026-12-29T05:02 | pull_request | success | 2 | 0 | 0 |
| 52451878676 | 2026-12-29T04:51 | pull_request | success | 2 | 0 | 0 |
| 52449559011 | 2026-12-29T04:33 | pull_request | cancelled | 2 | 0 | 0 |
| 52449228003 | 2026-12-29T04:30 | pull_request | success | 2 | 0 | 0 |
| 52444982207 | 2026-12-29T03:57 | push | success | 2 | 0 | 0 |
| 52443332391 | 2026-12-29T03:44 | pull_request | success | 2 | 0 | 0 |
| 52443123451 | 2026-12-29T03:43 | push | success | 2 | 0 | 0 |
| 52441408899 | 2026-12-29T03:30 | pull_request | success | 2 | 0 | 0 |
| 52439225944 | 2026-12-29T03:13 | pull_request | success | 2 | 0 | 0 |
| 52437130591 | 2026-12-29T02:57 | pull_request | failure | 2 | 0 | 0 |
| 52436785668 | 2026-12-29T02:55 | push | success | 2 | 0 | 0 |
| 52434690059 | 2026-12-29T02:38 | pull_request | cancelled | 2 | 0 | 0 |
| 52429734192 | 2026-12-29T02:01 | pull_request | success | 2 | 0 | 0 |
| 52427388195 | 2026-12-29T01:43 | pull_request | success | 2 | 0 | 0 |
| 52427215261 | 2026-12-29T01:42 | push | success | 2 | 0 | 0 |
| 52422908176 | 2026-12-29T01:10 | pull_request | success | 2 | 0 | 0 |
| 52422716693 | 2026-12-29T01:09 | push | success | 2 | 0 | 0 |
| 52419968700 | 2026-12-29T00:49 | pull_request | success | 2 | 0 | 0 |
| 52414481069 | 2026-12-29T00:09 | pull_request | success | 2 | 0 | 0 |
| 52413869427 | 2026-12-29T00:05 | push | success | 2 | 0 | 0 |

What the count does not have:

- A first start that works writes no line. The count of first starts is thus the count of the checks with a result.
- The browser tests of `site-pages` also start a browser. Their first starts are not in the count, but a second start or a failed start there is.
- The tests make 26 faults on purpose with a script in the place of the browser. The script counts them apart.
- `site-audit.yml` keeps the output of its checks out of the log, so this script cannot count its starts.
