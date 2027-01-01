# The procedure of the fix of a repository

The patch `mark1russell7-client.patch` is a change of the repository `mark1russell7/client`, from its commit `76bc9204f`.
It makes the procedure `conventions.fixRepository` from the function `fixRepository` of `@mark1russell7/conventions`.
Its input is `{ folder, options }`. The options have the rules (`only`) and the dry run (`dryRun`).
Its output is the report of the command `conventions fix --json`.

The patch stands on the patch of the folder [`selector-procedures`](../selector-procedures/README.md). Apply that patch first.

## How to apply it

1. Wait for the npm release of `@mark1russell7/conventions` that has `fixRepository`.
2. In `mark1russell7/client`, apply the patch of `selector-procedures`, and then this patch, with `git apply`.
3. In `packages/conventions/package.json`, raise the range of `@mark1russell7/conventions` to that release, and start `pnpm install`.
4. Start `node scripts/wraps.ts generate --package conventions`. It writes the manifests, which the patch does not have.
5. Start `node scripts/wraps.ts check`, and the tests of the package.

## What a trial showed

The trial used a build of this branch in place of the release. The type check passed, and the 44 tests of the package passed.
The two new tests call the procedure through a `Client`:

- A dry run names the file and writes nothing. The next call writes the file.
- Each rule has a span in the trace of the call. A rule that throws has an error record with the id of its span.

The trial did not complete `wraps.ts check`, because that command reads the installed packages of the full repository.

## What the raise still needs

- The package has 176 procedures with this build. Another function in the release changes that number in `module.test.ts` and in the README file.
- The README file of `selector-procedures` names the other steps of the raise: the new entries, and the output fields with no description.
