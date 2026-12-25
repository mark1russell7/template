---
"@mark1russell7/conventions": patch
---

The rule `gate-record` finds a gate record that an imported function of the same repository writes. Before, it gave a break for a program that keeps its record through such a function. The rule then also reads the workflow job of that program.
