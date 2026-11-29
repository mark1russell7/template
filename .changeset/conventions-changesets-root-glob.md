---
"@mark1russell7/conventions": patch
---

The rule `changesets-config` breaks when the root package goes to npm and the globs of `pnpm-workspace.yaml` do not name the root. Changesets takes only the folders of the globs as packages, so it did not see the root: `changeset add` stopped with "No versionable packages found", and `changeset version` did not raise the version. `conventions fix --rule changesets-config` adds the glob `"."` as the first item of the list.
