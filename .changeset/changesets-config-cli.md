---
"@mark1russell7/conventions": patch
---

The fix of the rule changesets-config writes `.changeset/config.json` only when the root has `@changesets/cli`. A config with no CLI turned the release of cue to its Changesets path, and its version job failed.
