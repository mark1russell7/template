---
"@mark1russell7/conventions": minor
---

The rule `workspace-protocol` asks for `workspace:^` in the `dependencies` and `peerDependencies` of a public package. The npm package has an exact version for `workspace:*`, so its user gets no later patch. The new breaks are warnings until 2027-01-15, and `conventions fix` corrects them. Dev dependencies and private packages keep `workspace:*`. An option `prefix` that refuses `workspace:^` turns the check off.
