---
"@mark1russell7/template-cli": patch
---

The presets `node` and `ts` of `package add` write a build for npm: `tsdown.config.ts`, the script `build` and `sideEffects: false`. The build has one file for each source file (`unbundle: true`), so a bundler drops each file that a user does not import. In a library of 48 source files, a bundle of one small function went from 731 to 337 bytes with esbuild.
