---
"@mark1russell7/site-pages": patch
---

The offline worker sends a navigation to a kept page to the network first. Thus a page with data from the build does not go old. A good answer replaces the kept copy. The worker gives the kept copy when the network fails, gives an error status, or is slower than the new option `pageWaitMs`. Its default `PAGE_WAIT_MS` is 3 seconds.
