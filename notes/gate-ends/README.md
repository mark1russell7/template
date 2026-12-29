# Four small ends of the shared checks

This note has the counts of 2026-12-29. Each scan reads the default branch of the 66 public repositories with TypeScript or JavaScript as their main language.

## Test files that no runner reads

The rule is `test-files-run`. It fails from 2027-01-05. The 66 repositories have 7,530 files with a name that looks like a test: 7,493 with `.test`, 26 with `.spec` and 11 with `.e2e`. No file has the name `*.unit.*` or `*.integration.*`.

| Repository | File | A read by hand |
| --- | --- | --- |
| `mark1russell7/visuals` | `packages/visuals/test/less-motion.test.ts` | A true break. The `include` of the package has `src`, `tools` and `bench`, but not `test`. No script and no workflow names the file. Its 9 tests pass when a person starts them. |
| `mark1russell7/rigor` | `packages/mutation/test/stryker/pair/user/double.test.ts` | A sample project of the mutation tests. It needs an exception with this reason. |
| `mark1russell7/rigor` | `packages/mutation/test/stryker/pair/user/half.test.ts` | The same. |
| `mark1russell7/rigor` | `packages/mutation/test/stryker/parts/src/add.test.ts` | The same. |
| `mark1russell7/rigor` | `packages/mutation/test/stryker/parts/src/sign.test.ts` | The same. |
| `mark1russell7/rigor` | `packages/mutation/test/stryker/pkg/src/count.test.ts` | The same. |

These two repositories need a change before 2027-01-05:

- `visuals`: add `test/**/*.test.ts` to `include` in `packages/visuals/vitest.config.ts`.
- `rigor`: add this entry to the field `conventions` of the root `package.json`.

```json
"test-files-run": {
  "ignore": ["packages/mutation/test/stryker/**"],
  "reason": "Sample projects. The scripts of packages/mutation/test/stryker start Stryker on them, and Stryker starts their tests."
}
```

Before the change of this pull request, the rule also reported 4 files of `mark1russell7/pairrank`. Those 4 were wrong hits, because a script of the package starts each file by its name.

The rule gives "no read" for the runners of 251 files. A person read their configs:

| Repository | Files | Why the rule has no read | What the config reads |
| --- | --- | --- | --- |
| `mark1russell7/AsyncBrowserContext` | 83 | Functions make the projects of the root, and the config of `tools/ste-lint` sets a root. | Each folder of `src`, `test` and `tools/ste-lint` with tests. |
| `mark1russell7/template` | 87 | A variable holds the list of the browser tests. | Each `.test` file and each `.spec` file of `src`. |
| `mark1russell7/wirelab` | 44 | A condition selects one of two lists. | Each `.test` file and each `.spec` file of `src`. |
| `mark1russell7/lag` | 29 | The script names projects with `--project`. | Each folder of `src` with tests has a project. |
| `mark1russell7/render` | 8 | Playwright has `testIgnore`. | The projects together read each file of `e2e`. |
