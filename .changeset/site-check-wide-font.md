---
"@mark1russell7/site-pages": patch
---

The command `site-pages check` finds a page that fits a phone only by the width of its fonts. After the measure of a view, it gives the text a wide font (Verdana, else DejaVu Sans) and measures the view again. The mode `report`, the default, gives the problems in the field `wideFont` of the view. The field `sitePages.wideFont` of package.json, the option `--wide-font` and the key `site-check-wide-font` set the mode to `fail`, `report` or `off`.
