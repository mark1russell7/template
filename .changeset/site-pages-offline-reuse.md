---
"@mark1russell7/site-pages": patch
---

The service worker of `siteOffline` does not download the unchanged files of a new build again. The plugin gives the worker the content hash of each kept file. At the install, the worker copies a file from the old cache of its base when the old copy has the same hash, and downloads only the other files. The new function `contentHashes` gives these hashes, and the header `CONTENT_HASH_HEADER` holds the hash of each copy that the install keeps. A copy that a navigation puts in the cache has no hash, so a later install does not copy it.
