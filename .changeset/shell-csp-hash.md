---
"@mark1russell7/site-pages": patch
---

The Vite plugin `siteShell` adds the `sha256` hash of its theme script to the CSP `meta` of each built page that has one. Before, a page with a policy of hashes only refused the theme script, so it needed `'unsafe-inline'`.
