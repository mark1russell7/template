# The procedures of the choice of a change

The patch `mark1russell7-client.patch` is a change of the repository `mark1russell7/client`, from its commit `97481087d`.
It makes procedures from the entry `/select` of `@mark1russell7/conventions`: 57 functions in `conventions.select`.
`conventions.select.selectWork` gives the jobs, the scripts and the test files of a change, each with its reason.

## How to apply it

1. Wait for the npm release of `@mark1russell7/conventions` that has `selectWork`.
2. In `mark1russell7/client`, apply the patch with `git apply`.
3. In `packages/conventions/package.json`, raise the range of `@mark1russell7/conventions` to that release, and start `pnpm install`.
4. Start `node scripts/wraps.ts generate --package conventions`. It writes the manifests, which the patch does not have.
5. Start `node scripts/wraps.ts check`, and the tests of the package.

## What a trial showed

The trial used a build of this branch in place of the release. The type checks passed, and the 42 tests of the package passed.
The tests of the entry also examine the span, the metrics and the log record of a call.

## What the raise still needs

The wrapper package uses `^0.69.1` now. So `wraps.ts check` also fails for changes of later releases that are not in this patch:

- The home has seven more entries: `./commit-gate`, `./home-shape-measure`, `./hot-spots`, `./import-closure`, `./missing-package`, `./source-scan` and `./workflow-value`.
  Each entry needs a wrap, or a decision in `wraps.entries.json`.
- The root entry has 19 output fields with no description, and the ratchet of the wrapper holds 15. Four fields need a doc comment in the home.
