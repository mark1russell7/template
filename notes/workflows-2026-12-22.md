# The workflow changes that wait

The file `workflows-2026-12-22.patch` holds the workflow changes of the branches that came to `main` in one merge on 2026-12-22. The token of that merge could not push a file of `.github/workflows`. A person or a session with that scope applies the patch:

```sh
git apply --index notes/workflows-2026-12-22.patch
git rm notes/workflows-2026-12-22.patch notes/workflows-2026-12-22.md
```

Then start the tests of `scripts/workflows`, `scripts/stamp`, `.github/actions` and `packages/conventions`.

## What the patch holds

| Part | Files |
|---|---|
| The shared clock-forward run | `reusable-clock-forward.yml` (new), `clock-forward.yml`, the clock in `.github/actions/clock-forward`, the stamp |
| The shared study refresh | `reusable-study-refresh.yml` (new) and its tests |
| The issue of a failed Pages build | `reusable-pages.yml`, `pages.yml`, the preset `site` and the tests |
| The end of the AI review | `reusable-ai-review.yml`, `reusable-codex-review.yml` and `scripts/ai-review` go |
| The read of each file for private names | The step in `reusable-ci.yml` and its tests |
| One job for the checks of a pull request (#821) | `reusable-ci.yml`, the changeset check, the check of a verified tree and their tests |
| The skip of a job and the traced inputs of a test (#837) | `reusable-ci.yml`, `CI.md`, the selector and its tests |
| The tools of a runner image (#780) | `runner-tools.yml` (new) |
| The second try of a deploy (#793) | The use of the action `deploy-retry` in `reusable-pages.yml` |
| The input mode of a release build (#796) | `reusable-release-build.yml`, `actions-test.yml`, `RELEASING.md` |
| The stamp on a runner (#799) | `reusable-stamp.yml` and `stamp.yml` (new) |
| The canary of the next runner image (#800) | `runner-canary.yml` (new) |
| Other workflow changes | `actions-test.yml`, `ci.yml`, `reusable-pages-check.yml`, `reusable-release-tree.yml`, `rulesets.yml`, `site-audit.yml` |

The parts that are not workflow files fail their tests, or tell something false, without the workflow files. Thus the patch holds them too. `CI.md` already tells about the parts of #780, #793, #799 and #800, before the patch gives their workflow files.

## What the patch does not hold

One step comes after a release of `@mark1russell7/site-pages` with the entry `/mdx`. Add `docs` to the preset matrix of `ci.yml`, and remove `docs` from `NO_JOB_YET` in `packages/cli/src/commands/package/add.test.ts`.
