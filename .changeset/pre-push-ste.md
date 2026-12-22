---
"@mark1russell7/conventions": minor
---

The command `conventions pre-push` also lints the prose files of a push. It starts only when the root `package.json` has the script `lint:ste`. It uses the ste-lint, the `ste.config.json` and the arguments of that script. It reads the text at the tip of the push, not the working tree. An error stops the push, as it stops CI. When the command cannot lint, it writes one line and the push continues. The check of a change in CI (`--base`) does not lint.
