---
"@mark1russell7/site-pages": patch
---

The browser launch of the check takes its wait from one setting, `SITE_CHECK_LAUNCH_MS` (30 seconds by default). A start with no DevTools port tries one more time with a new profile folder, and a second start with no port still fails. The error of a launch has the last lines that the browser wrote.
