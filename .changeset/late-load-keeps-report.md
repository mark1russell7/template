---
"@mark1russell7/site-pages": patch
---

`site-pages check` writes its report when a page answers after the time limit. The wait for an event of the page had no handler while its command ran, so a late answer ended the check with no report. The late page gets the problem `no Page.loadEventFired after <ms> ms`, and the check goes on.
