---
"@mark1russell7/site-pages": minor
---

`site-pages check` fails a view that fits only by the width of its fonts, from 2027-01-25. Before that day, it only reports the problem. This changes a default, thus the version is a MINOR. To keep the report after that day, use `--wide-font report` or set the field `sitePages.wideFont` of `package.json` to `"report"`. In `.github/site.json`, the key is `site-check-wide-font`. The new export `WIDE_FONT_FAILS_FROM` gives the day.
