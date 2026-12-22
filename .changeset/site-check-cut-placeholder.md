---
"@mark1russell7/site-pages": patch
---

The text probe of `site-pages check` finds a third fault: a placeholder that is wider than its field. The visitor then sees only the start of the hint. The field `placeholder` of `TextLayout` gives each one with the two widths. The mode is `sitePages.textLayout`, as for the other two faults, and the default only reports. A field with `text-overflow: ellipsis` or `data-overflow-ok` does not count.
