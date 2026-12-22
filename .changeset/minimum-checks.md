---
"@mark1russell7/conventions": patch
---

Three new rules find a check that is not there. `package-tested` (fails from 2027-01-12) breaks a package with source files and no test, or with tests that no script starts. `library-mutated` (fails from 2027-02-09) breaks a repository with a tested public library and no mutation lane, or with a lane that no workflow starts. `app-browser-test` (fails from 2027-02-09) breaks an app with a page that no test opens in a browser. Before its day, each rule gives a warning. Each rule is a ratchet (the option `known`).
