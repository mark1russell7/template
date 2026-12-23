---
"@mark1russell7/conventions": minor
---

The entry `/select` has a store of test results by their keys, in the format `test-results/1`. `resultsOfRun`, `joinResults` and `pruneResults` make it, and `resultsText` and `readResults` write and read it. `knownPasses` gives each test that has a pass with the same inputs. `resultShadow` compares the store with a run that started each test, and gives each miss.
