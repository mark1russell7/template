---
"@mark1russell7/conventions": patch
---

The new rule `no-raw-loop` finds a raw background loop in a server package. A raw loop is a call of `setInterval`, a `setTimeout` that starts its own function again, or a loop that awaits a timer. Each loop is a schedule of the loop core of `@mark1russell7/service/loop`. A necessary raw loop gets the comment `no-raw-loop: <reason> (ends <end>)`. The option `packages` adds more packages, and the option `known` is a ratchet. The rule warns until 2027-01-11.
