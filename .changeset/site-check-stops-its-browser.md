---
"@mark1russell7/site-pages": patch
---

The site check stops its browser at each end of its process: an uncaught error, `process.exit`, `SIGINT`, `SIGTERM` and `SIGHUP`. A browser that refuses `SIGTERM` for 5 seconds gets `SIGKILL`. Before, such a browser stayed after the check and kept its memory.
