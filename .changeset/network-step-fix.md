---
"@mark1russell7/conventions": patch
---

- `conventions fix` corrects two breaks of the rule `network-step-limit`. A `curl` that asks a deployed site gets `--max-time 30`. Such a step has a variable with the output `page-url` of the shared Pages workflow. On 2026-12-29 this fix removed 66 of the 156 commands with no limit in the public repositories.
- After a fix, `conventions fix` sets the option `baseline` of the rule in the root `package.json` to the lower count. It does not raise a count.
