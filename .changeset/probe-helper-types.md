---
"@mark1russell7/site-pages": patch
---

The new entry `/probe` has the types of the helpers that the site check gives to a probe. The helpers are `check`, `wait`, `until`, `$`, `$$`, `type` and `click`. A TypeScript probe takes them with one line, `declare const { check, until }: ProbeHelpers;`, and keeps no copy of the types.
