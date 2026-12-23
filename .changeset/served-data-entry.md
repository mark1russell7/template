---
"@mark1russell7/site-pages": patch
---

New entry `@mark1russell7/site-pages/served-data` for a site that serves files of a data branch. `overlayFolder` puts a file of the branch on the committed file only when its record is later. `readServedSet` reads each served file through the reader of the page, so the build fails before the page gets a file that it cannot read. `servedSetTelemetry` writes the result as log records and a metric.
