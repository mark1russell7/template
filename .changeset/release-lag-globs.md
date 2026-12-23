---
"@mark1russell7/site-pages": patch
---

The option `paths` of `githubReleaseLag` takes globs. An entry can be a file, a folder or a glob, for example `packages/*/src` or `!packages/*/src/**/*.test.ts`, with the syntax of `matchesGlob` of `@mark1russell7/files/glob`. So a repository can count only the files that npm ships, from the field `files` of each package. An entry with no glob character reads as before.
