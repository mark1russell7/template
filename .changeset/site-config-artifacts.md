---
"@mark1russell7/site-pages": patch
---

The site config has two new keys: `artifacts` and `artifacts-path`. With them, the build of the site gets the artifacts of earlier jobs of the same run. The type `SiteConfigKeySpec` has the new optional field `fileOnly`.
