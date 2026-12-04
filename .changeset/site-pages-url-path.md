---
"@mark1russell7/site-pages": patch
---

The URL path helpers of `site-pages` come from `@mark1russell7/files/url-path`, and the class-name join comes from `@mark1russell7/text/class-names`. The local copies are gone. A base with a run of slashes at an end, for example `//repo//`, gives `/repo/`. Before, it gave `//repo/`, which a browser reads as a different host.
