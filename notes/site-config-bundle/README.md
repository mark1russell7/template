# The action site-config starts the bundle

Five shared actions start a command of `site-pages`. Four of them start the bundle `.github/actions/bundles/site-pages.mjs`, which has each dependency in it. The action `site-config` starts the source `packages/site-pages/src/config/main.ts` with no install, so that source cannot import an npm package.

The patch `site-config.patch` changes actions and workflows, so a person applies it. Apply it at the root of the repository, and make the bundle again:

```sh
git apply notes/site-config-bundle/site-config.patch
pnpm build:actions
pnpm --filter @mark1russell7/site-pages exec vitest run src/cli.test.ts src/bar/site-paths.test.ts
node --test scripts/workflows/job-plan.test.ts scripts/workflows/site-audit-checkout.test.ts
```

Then delete this folder in the same pull request.

## What the patch changes

| File | Change |
| --- | --- |
| `.github/actions/site-config/action.yml` | The step starts `site-pages.mjs config`. The bundle has the command `config` already. |
| `reusable-pages.yml`, `reusable-pages-check.yml` | The checkout of the shared actions needs only `.github/actions`. |
| `site-audit.yml` | The report imports `scrollGaps` from `check/audit-parts.ts`, a file with no npm import. |
| `src/check/check.ts`, `src/check/serve.ts` | They use the URL path functions of `@mark1russell7/files`. |
| `src/config/main.ts` | The patch deletes it, because nothing starts it. |

The two files of the check must wait for `site-audit.yml`. That workflow imports `check/check.ts` from a checkout with no install, and `check/check.ts` imports `check/serve.ts`.

## The tests

The patch has its tests. With only the tests of the patch and the old action file, `src/cli.test.ts` has two failed tests:

- `starts in each shared action as the bundle` reads `site-config/action.yml` and finds no start of the bundle.
- `finds the entries of the site audit and the job indexnow` finds no `check/audit-parts.ts` in a workflow.

`src/bar/site-paths.test.ts` compares the new paths with the paths of the old code, for each text of at most six characters from `/`, `a`, `.` and `-`.

No run on GitHub has shown the patched action. The jobs `pages` and `pages-check` of `actions-test.yml` start it.
