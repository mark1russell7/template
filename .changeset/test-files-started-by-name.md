---
"@mark1russell7/conventions": patch
---

The rule `test-files-run` reads more forms of a runner, and its message names the list that misses a file.

- A file that a script starts by its name (`node src/e2e/page.e2e.ts`) is read. A script for work (`dev`, `debug`, `watch`) or with `--watch` does not count. The entry of a build is read too, when the same script starts the output of that build. Before, the rule reported four such files of `pairrank`.
- The `include` of `css` and of `optimizeDeps` is not a list of tests. Before, this block gave "no read" for all of `visuals`, and one test file there had no runner.
- `projects` can have a glob of folders next to an inline project. Each folder gives its own config. A project that matches no folder gives "no read".
- `mergeConfig` with a base that has no tests is read.
- The globs of a config in another folder start in the folder of the command, as in Vitest.

The new rule `manifest-in-gate-paths` finds a gate that has the code of a package in its `paths`, but not the `package.json` of that package. A change of `exports`, `type` or `scripts` changes no lock file, so it skips such a gate. `conventions fix` adds the line, and `version-bumps: skip` for the action `changes`. The rule warns until 2027-01-15.

The message of `lock-in-gate-paths` says that a dependency update does not start the full gate. Before, it said that the gate has no run, and that was wrong for a gate with a smaller run.
