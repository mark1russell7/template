---
"@mark1russell7/site-pages": minor
---

The offline worker tells the page when it removes the offline copy. It does not remove the copy at the first final status of the home page. The worker posts a record for each removal (`forget` and `retire`) and for each kept copy (`hold`) to the open pages. The register script sends it as the event `site-offline-forget` and sets the new state `gone`. `watchOfflineForget` and `offlineForgetTelemetry` of the `chrome` entry read the record and write a log record and the counter `site.offline.removals`. A short 404 of the home page, for example during a deploy, only notes its time. The next final status of the home page, after `forgetGraceMs`, removes the copy. The default `FORGET_GRACE_MS` is 10 minutes. Give `forgetGraceMs: 0` to `siteOffline` or `serviceWorkerSource` for the old behavior.
