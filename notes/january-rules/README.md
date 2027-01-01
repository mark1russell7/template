# The rules that start to fail in January 2027

This list is of 2026-12-25. The scan ran each rule as on 2027-01-12, over the default branch of 22 public repositories.

## One cure for each rule

`conventions fix` corrects the breaks of these five rules. The release train starts this command in each update of `@mark1russell7/conventions`. So the next release of the package brings the cure to each repository. One file stays for a person: `release.yml` of `client`.

| Rule | First day | Breaks | The change that `conventions fix` writes |
| --- | --- | --- | --- |
| `context-range` | 2027-01-05 | 7 | The range of `@mark1russell7/service` in the root `package.json` becomes the version of the index of the homes. |
| `lock-in-gate-paths` | 2027-01-11 | 8 | The input `paths` gets `pnpm-lock.yaml`. |
| `dispatch-check-name` | 2027-01-11 | 2 | The summary job gets the name `<Name> part` in a smaller run by hand. |
| `skip-says-why` | 2027-01-11 | 13 | The workflow gets the job `skip-reasons`, which writes each skipped job and its condition. |
| `mutation-plan` | 2027-01-11 | 2 | The call starts on each pull request, and `plan-only` has the opposite of its old condition. |

After the fix and the patch of `client`, the five rules have no break in the 22 repositories, and the count of breaks of each other rule stays the same.

The version 0.74.10 has a fault in the fix of `lock-in-gate-paths`. With a comment before the next job, it writes the new line after that comment. The two workflows of `visuals` then do not parse. Do not start that fix there with 0.74.10 or an older version.

## The patches

Each patch has the changes of the workflow files of one repository. Use a patch only when the update of the train is late. Start `git apply <file>` in the root of the repository.

| Repository | Commit | Rules | Patch |
| --- | --- | --- | --- |
| `mark1russell7/client` | `889ded1` | `skip-says-why`, in `release.yml` | `mark1russell7-client.patch` |
| `mark1russell7/geo` | `7a4b95e` | `lock-in-gate-paths` | `mark1russell7-geo.patch` |
| `mark1russell7/guidebook` | `0a476ea` | `lock-in-gate-paths` | `mark1russell7-guidebook.patch` |
| `mark1russell7/render` | `65ac458` | `mutation-plan` | `mark1russell7-render.patch` |
| `mark1russell7/system-stack` | `05ac8b9` | `lock-in-gate-paths`, `dispatch-check-name` | `mark1russell7-system-stack.patch` |
| `mark1russell7/text` | `9d118d1` | `lock-in-gate-paths` | `mark1russell7-text.patch` |
| `mark1russell7/visuals` | `6818d20` | `lock-in-gate-paths` | `mark1russell7-visuals.patch` |
| `mark1russell7/wirelab` | `d53c0b5` | `skip-says-why` | `mark1russell7-wirelab.patch` |
| `metrograph-labs/highways` | `0f1e090` | `skip-says-why` | `metrograph-labs-highways.patch` |

## The patch of `client`

`conventions fix` does not edit a release workflow, so `client` needs its patch for the jobs `ci` and `latest`. The owner of the releases decides it.

## The breaks with no patch

`context-range` in `backup`, `board`, `cartography`, `guidebook`, `package-id`, `stock` and `ontology`. The range changes together with the lockfile, so a patch of one file breaks the install. Start `conventions fix` and then `pnpm install`.

## The other rules of these days

- `pnpm-install` has 75 breaks. Their patches are in `notes/pnpm-install-day`.
- `generated-files` has 2 breaks in `geo`. The files `admin1-data.ts` and `fips-data.ts` have no entry in `generated-files.json`.
- `test-ports` has 3 breaks: `proxy.test.ts` and `auto-warm.e2e.test.ts` of `client`, and `peer-route.test.ts` of `wirelab`.
- `job-install` has 1 break: the job `plan` of `sections-bisect.yml` in `highways` starts a script before an install.
