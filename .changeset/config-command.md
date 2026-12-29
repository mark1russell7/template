---
"@mark1russell7/site-pages": patch
---

The new command `site-pages config` reads the site config of a repository (`.github/site.json`), or the inputs of a workflow. It writes the outputs `config` and `source` to the file of `GITHUB_OUTPUT`. A shared action can start it from the bundle, with each dependency in it.

The commands `build`, `bar` and `nav` read their base paths and page paths with the URL path functions of `@mark1russell7/files`. Each path stays the same, with two exceptions. A run of slashes at the end of a path becomes one slash. For `build`, a base that starts with two slashes gets one slash, so a link does not go to a different host.
