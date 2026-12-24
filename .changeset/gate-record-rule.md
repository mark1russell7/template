---
"@mark1russell7/conventions": patch
---

The new rule `gate-record` finds a speed gate that keeps no record of its run. A program that calls `writeGateLine` also calls `writeGateRecord`. A job that runs the program has the action `gate-record` before the run and after it. The rule warns until 2027-01-22.

A step of `parseWorkflow` has the new field `directory`: its `working-directory`, or an empty text.
