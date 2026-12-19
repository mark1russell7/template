---
"@mark1russell7/conventions": patch
---

The new rule `test-ports` finds a test that makes its own port: a port from `process.pid`, or a fixed number after `--port` or to `listen`. Such a port can be the port of a different process, and the bind then gives `EADDRINUSE`. A test binds port 0. A line with a fixed port as data gets the comment `test-ports: <reason>`. The rule warns until 2027-01-02.
