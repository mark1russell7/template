---
"@mark1russell7/template-cli": patch
---

The `vitest.config.ts` of a new package starts the setup `@mark1russell7/rigor-testkit/property-limit/setup`. A property test that fails then stops after 10 seconds with its counterexample, and the CI job does not time out in a long shrink.
