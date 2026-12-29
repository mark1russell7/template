#!/usr/bin/env node
// The step of the action site-config, as a script with no install: `node packages/site-pages/src/config/main.ts`.
// It needs Node.js 22.18 or later, for the type stripping. The files of this folder import only Node.js and each other.
// The command `site-pages config` of the bundle does the same work. step.ts tells the environment.
import { runSiteConfigStep } from "./step.ts";

process.exitCode = runSiteConfigStep(process.env, (line) => process.stdout.write(`${line}\n`));
