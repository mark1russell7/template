---
"@mark1russell7/site-pages": patch
---

The entry `/chrome` gets `followHash` and `hashText`. `followHash` gives the hash of the address to a listener at the load and at each change of the hash. A second link to the same page in the same tab changes only the hash. A page that reads the hash only at its load thus keeps the old view. The releases page follows each change of the hash.
