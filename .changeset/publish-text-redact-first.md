---
"@mark1russell7/conventions": patch
---

The rule `publish-text-safe` reads each line and each string of the manifest with its tokens as `[secret]`, and then finds the attack shapes. Before, the matched text of an attack that ended inside a token showed the first part of the token in the message. An attack that needs the text of a token now gives only the break of the token.
