---
"@mark1russell7/site-pages": patch
---

The URL path helpers of the site URL functions, the entry `./offline` and the entry `./react` come from `@mark1russell7/files/url-path`. The class-name join of `./react` comes from `@mark1russell7/text/class-names`. A base with a run of slashes at an end, for example `//repo//`, gives `/repo/`. Before, it gave `//repo/`, which a browser reads as a different host. `pageSlug` takes linear time for a page with many slashes.
