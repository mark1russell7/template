---
"@mark1russell7/conventions": minor
---

The rules know a file `*.unit.ts` as a test file, next to `*.test.ts`, `*.spec.ts` and the folder `__tests__`. The rules `tsconfig-test` and `tests-required` examine a package that has only such files. The rule `telemetry-tested` accepts such a file as a test. The rules `no-raw-loop`, `service-otel` and `service-run-main` do not read it as source code.
