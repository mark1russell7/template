---
"@mark1russell7/conventions": patch
---

The new rule `job-install` finds a workflow job that starts a script with `node` and has no install step before it. It checks only a script that imports a package. The job has no `node_modules` folder, so the import fails with `ERR_MODULE_NOT_FOUND`. The rule reads the imports of the script and of the files that it imports with a relative path. It warns until 2027-01-05.
