---
"@mark1russell7/conventions": patch
---

The command `conventions pre-push` examines the name of each branch, tag or other ref that a push writes on the remote. A name of the private name list, or a match of a private pattern, stops the push. The break shows the number of the ref and the index of the name, not the name. The name of the local branch and the delete of a ref do not count.
