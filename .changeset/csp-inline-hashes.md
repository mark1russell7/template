---
"@mark1russell7/site-pages": patch
---

The commands `site-pages cue` and `site-pages bar` read the CSP `meta` of a page. They add the `sha256` hash of each inline style and script that they write to its policy. Before, a page with a policy of hashes only refused the scroll cue and the site bar, so the site check failed.
