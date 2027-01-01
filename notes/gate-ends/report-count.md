# The count line of the API report

Version 0.3.3 or earlier of `@mark1russell7/api-report` wrote the count of names in the heading of each entry, for example `## . (build/index.d.ts): 1513 names`. Commit `53017680` removed that count in version 0.4.0, on 2026-11-05. No public repository has it in a report now.

## What the count cost

The Git history of two repositories shows which pull requests changed the count. The API of GitHub gives the time when each one started. A pull request that is open while a different one changes the same count needs a join and one more run of CI.

| Repository | Pull requests that changed a count | Open during a change of the same count | Changes that they met |
| --- | --- | --- | --- |
| `metrograph-labs/highways` | 8 | 6: #330, #331, #332, #333, #334, #360 | 14 |
| `mark1russell7/rigor` | 35 | 7: #18, #23, #74, #84, #86, #87, #96 | 13 |

- So the count cost approximately 13 to 27 more runs of CI. The lower number is one join for each pull request, and the upper number is one join for each change.
- The history does not show each run, because a squash merge drops the joins of a branch.
- One pull request exists only for the count. In highways, #353 and #354 each added 3 names, and each changed 1510 to 1513. Git merged the two equal lines with no conflict, so the report check failed on main. Pull request #370 wrote 1516.

## The second count

The heading of the commands had a count too: `## bin: 1 commands`. 24 reports in 14 public repositories have it (2026-12-29). It has the same fault as #353 and #354. The new heading is `## bin: commands`, and the check accepts the old one. So no repository must change a report.

The test `packages/api-report/src/merge.test.ts` joins two branches that each add one export or one command.
