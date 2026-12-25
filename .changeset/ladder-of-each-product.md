---
"@mark1russell7/conventions": patch
---

The new rule `ladder-file` asks each product of the list of ladders for its scale ladder. The ladder is a file `ladders/<subject>.json` of the format `rigor-ladder/1`. A test calls `checkLadder` of `@mark1russell7/rigor-bench` on it. The option `files` adds a file, and the option `known` holds a file that waits. The rule fails from 2027-01-18.
