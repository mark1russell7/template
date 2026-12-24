#!/usr/bin/env node
// The check as a script with no install: `node packages/site-pages/src/check/main.ts --out <dir> ...`.
// The navigation crawl is `node packages/site-pages/src/check/main.ts nav --url <url> ...`.
// The site audit and the compare of the site check start it from a checkout with no install. The source imports npm
// packages, so this file starts the committed bundle of the bin, which has each package in it. The checkout needs the
// folder .github/actions. The script check:actions fails when the bundle is not current.
if (process.argv[2] !== "nav") process.argv.splice(2, 0, "check");
await import(new URL("../../../../.github/actions/bundles/site-pages.mjs", import.meta.url).href);

export {};
