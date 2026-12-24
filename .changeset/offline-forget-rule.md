---
"@mark1russell7/conventions": patch
---

The new rule `offline-forget` finds a site that builds with `siteOffline` and does not call `watchOfflineForget`. The offline worker of such a site can remove the offline copy of a visitor with no log record and no count. The rule warns until 2027-01-15.
