---
"@mark1russell7/conventions": patch
---

The new rule `pack-source-maps` examines the source map comment of each built file that npm packs. The rule breaks when the map is not in the same pack. It reads the files of the last build, so it is skipped when no package has a built file. It fails from 2027-01-10.
