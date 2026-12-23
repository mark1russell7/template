---
"@mark1russell7/conventions": patch
---

The rule `release-mode` reads each path filter of `on.push` in a repository with `.changeset/config.json`. A filter that leaves `.changeset/*.md` out starts no release run after the merge of a changeset. Before, the rule read only a filter with the root `package.json`. `conventions fix` adds the path. This check warns until 2027-01-18.
