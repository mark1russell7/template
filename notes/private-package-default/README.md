# The default of private packages in the release mode

The patch `mark1russell7-template.patch` changes `scripts/release/mode.ts` and its test. Apply it at the root of the repository:

```sh
git apply notes/private-package-default/mark1russell7-template.patch
node --test scripts/release/mode.test.ts
```

Then delete this folder in the pull request that applies the patch.

## The fault

`mode.ts` counts a private package as versioned when `.changeset/config.json` has no setting `privatePackages`. This is the default of Changesets 2. Changesets 3 does not version private packages. So a changeset of only a private package gives the mode `version`, the version pull request is empty, and the run publishes nothing. visuals PR 308 (2026-12-29) was such a pull request.

The real Changesets 3.2.0 gave these results on a repository with a published package and a private package:

| `privatePackages` | Changeset | Exit | Result |
| --- | --- | --- | --- |
| No setting | Both packages | 1 | `Found mixed changeset`, and no version changes. |
| No setting | Only the private package | 0 | No version changes, and the file stays. |
| `version: true` | Both packages | 0 | Both versions go up. |
| `version: true` | Only the private package | 0 | The private version goes up. |

## Why the check comes first

The changeset check of the pull request now refuses both forms. So no new file of this kind comes to `main`, and the person who writes the file reads the message. The patch is the second line: a file that is already on `main` then holds no release. Without the patch, such a file still stops the publish.

## The test

With the patch, the 15 tests of `mode.test.ts` pass. With the new test and the old `mode.ts`, one test fails: it gets `version` in place of `publish`.

## The callers

On 2026-12-29, 54 public repositories have `.changeset/config.json`. Each one starts the changeset check on a pull request: 53 through `reusable-ci.yml`, and the template through its own workflow. A repository gets the new check with its next pin of the template. No changeset that waits on a `main` branch has one of the two forms.
