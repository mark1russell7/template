# @mark1russell7/conventions

## 0.57.5

### Patch Changes

- 11d14ba: The rule `changesets-config` breaks when the root package goes to npm and the globs of `pnpm-workspace.yaml` do not name the root. Changesets takes only the folders of the globs as packages, so it did not see the root: `changeset add` stopped with "No versionable packages found", and `changeset version` did not raise the version. `conventions fix --rule changesets-config` adds the glob `"."` as the first item of the list.
- e737b55: The fix text of the rule `changesets-config` names the option that the CLI knows: `conventions fix --rule changesets-config`, not `--only`. A new test runs each `conventions check|fix` command that the text of a rule names through the parser of the CLI.
