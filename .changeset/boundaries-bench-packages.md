---
"@mark1russell7/boundaries": minor
---

A package folder with the name of a test folder (for example `packages/bench`) is no longer excluded, so the rules read its files.

Breaking: `boundaries()` throws an error if the exclude patterns remove a source folder of a package. A config that passes on 0.3.4 throws when a pattern of `options.exclude` matches `<package>/src/index.ts`, for example `^packages/tool/`. To fix it, make the pattern match only the files to exclude. Or remove the package from the globs of the option `packages`. The error names each source folder.
