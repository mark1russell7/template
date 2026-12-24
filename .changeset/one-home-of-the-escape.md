---
"@mark1russell7/site-pages": patch
---

The function `escapeHtml` is a re-export of `escapeAttribute` of `@mark1russell7/text`, with no copy of its code. The script `check/main.ts` starts the bundle of the bin, so it still starts with no install, and it has the check `--no-script` too.
