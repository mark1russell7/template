---
"@mark1russell7/site-pages": patch
---

The site check counts the words, controls, links and label words of the first screen of each page. The first screen is the view at the top, before a scroll. The field `sitePages.screenBudget` of package.json and the option `--screen-budget` give a budget for each page. A count over its limit fails the check. With `exact`, a count under its limit also fails, so the budget goes down with each gain. In `checkSite`, the option `screenBudgets` gives the budgets. The field `screen` of a view gives its counts, and the field `screens` of the result gives the result of each budget.
