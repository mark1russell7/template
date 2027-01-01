---
"@mark1russell7/conventions": minor
---

The index of the rule `home-shape` holds the key of each home body (the count of its tokens, its weight and a rolling hash), not its tokens. Thus it keeps bodies of 16 to 400 tokens, not 16 to 50, and the rule finds a copy of a longer body. The rule compares the hash of each run of the tokens of a function with the keys (`windowHashes` of `@mark1russell7/code-shape`). The index stays under 300 KB: when it is too big, its script removes the longest bodies first. When a function contains more than one home body, the rule names the longest one. `HomeShape` has `key` and `weight` in place of `tokens`, and each function of `HOME_SHAPES` is a tuple. This change of the API is a MINOR before 1.0.0.
