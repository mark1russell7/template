---
"@mark1russell7/conventions": patch
---

The rule `test-ports` finds the pick of a free port. A function listens on port 0, reads the port, closes the server and gives the port away. Another process can take the port before the later server listens.

- The rule reads the syntax tree and no name of a helper. It reads each script that git keeps, because such a helper is often not in a test file.
- An import of `get-port`, `get-port-please`, `portfinder`, `detect-port` or `find-free-port` is a pick too.
- A test that needs a port with no server keeps its helper with a comment `test-ports: <reason>` on the line of the close.
- A pick is a warning until 2027-01-13. The day of the other shapes does not change.
- The new export `portPicks` gives the picks of one script.

PATCH: a new check that warns first, before 1.0.0.
