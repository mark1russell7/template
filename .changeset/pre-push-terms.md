---
"@mark1russell7/conventions": patch
---

`conventions pre-push` reads plain terms from a private name list: the new field `terms`. A term is a hit in any case, as a whole word, in each text of a push. A break shows only the index of the term.

The check is also stricter. It examines the author and the committer of each new commit. It examines the name, the tagger and the message of an annotated tag. The push stops when git cannot read the path of a list in the git configuration. Before, such a setting looked like no setting. The hook starts a local conventions only from 0.74.2.
