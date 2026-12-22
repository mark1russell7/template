---
"@mark1russell7/site-pages": patch
---

The command `site-pages check` finds each control whose label leaves out its visible text, by the rule `label-content-name-mismatch` of axe-core 4.14. By default, it only reports them. The field `sitePages.labels` or the option `--labels fail` makes them fail the check. The field `sitePages.labelsAccept` gives the accepted controls, each with a selector and a reason.
