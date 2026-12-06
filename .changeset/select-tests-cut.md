---
"@mark1russell7/conventions": patch
---

The selector of precise CI also selects test files (src/select-tests.ts). With test rules, the record selection/1 gets the field `tests`: the test files that the change can affect, or each test with its cause. The action `select` writes the list of the selected test files, and reusable-ci gives it to the scripts of a pull_request run in `CI_SELECTED_TESTS` when the caller sets `selection-cut: true`.

The cut skips the shadow period because of the cost of private CI (Q15). Its end is d41-shadow, d41-zero-miss-gate and d41-enforce. Until then, the miss gate of each repository with a cut turns it off.
