---
"@mark1russell7/conventions": patch
---

The new rule `one-server`: each app uses the one server.

A package with a server framework in its `dependencies` is a break. In a server package, an import of a framework is a break. A request handler of a `node:http` server and a listener of a stop signal are breaks too.

The option `known` lists the packages that break it today, each with its item. The rule warns until 2027-01-26. The list of the shared actions of `shared-ci` has the new action `flip-tests`. PATCH: a new rule that warns first, before 1.0.0.
