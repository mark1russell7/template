---
"@mark1russell7/api-report": patch
---

The heading of the commands in a report has no count: `## bin: commands`. Before, two pull requests that each added a command wrote the same new count. Git merged the two lines with no conflict, the count was wrong, and the check failed on main. The check accepts the old heading, so no committed report must change. `api-report update` writes the new heading.
