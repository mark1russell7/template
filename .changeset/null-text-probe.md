---
"@mark1russell7/site-pages": patch
---

`site-pages check` has a probe of the word "null" or "undefined" in the visible text of a page. The probe is off until a site asks for it. Set `sitePages.nullText` in `package.json`, or give `--null-text report` or `--null-text fail`. A text in code does not count, and `data-null-ok` accepts an element.
