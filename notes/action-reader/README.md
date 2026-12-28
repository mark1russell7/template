# The action reader in the release train

The patch `mark1russell7-release-train.patch` is a change of the repository `mark1russell7/release-train`, from its commit `acda774`.
`summary-forms.ts` reads the steps of an `action.yml` with `parseAction` of `@mark1russell7/conventions`. The direct read with the package `yaml` goes away.

## How to apply it

1. In `mark1russell7/release-train`, apply the patch with `git apply`.
2. Start `pnpm install`. It writes the lockfile, which the patch does not have.
3. Start the type check, and the tests of `summary-forms.test.ts`.

`parseAction` is on npm from the release `0.72.0`. The patch raises the range from `^0.69.1` to `^0.74.9`.

## What changes

- A YAML fault gives the text `<file> has a fault: <line, column and message>`. This is the same text as for a workflow file.
- `parseAction` gives steps only for an action with `runs.using: composite`. The old read did not examine `runs.using`.

## What a trial showed

The trial used the release `0.74.13` in a temporary clone. The two type checks passed. The 123 tests of `summary-forms.test.ts` and of the two files that import the package passed.
With the old `summary-forms.ts`, the new assertion failed.

## What the raise still needs

`conventions check` of the release `0.74.13` breaks two rules in that repository:

- `runner-budget` has 5 breaks.
- `push-main-only` has 3 breaks.
