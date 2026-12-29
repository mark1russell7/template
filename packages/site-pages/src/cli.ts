#!/usr/bin/env node
// The bin `site-pages`. The work is in build.ts, bar/bar.ts, bar/cue.ts, check/check.ts, check/freshness.ts, check/nav.ts and config/step.ts, so a test can run the same CLI with its own fetch.
import { runBarCli } from "./bar/bar.ts";
import { runCueCli } from "./bar/cue.ts";
import { runCli } from "./build.ts";
import { runCheckCli } from "./check/check.ts";
import { runFreshnessCli } from "./check/freshness.ts";
import { runNavCli } from "./check/nav.ts";
import { noScriptProblems } from "./check/noscript.ts";
import { runConfigCli } from "./config/step.ts";

const argv = process.argv.slice(2);
const io = {
  cwd: process.cwd(),
  env: process.env,
  stdout: (text: string) => process.stdout.write(text),
  stderr: (text: string) => process.stderr.write(text),
  noScriptProblems,
};
(argv[0] === "check" ? runCheckCli(argv.slice(1), io) : argv[0] === "freshness" ? runFreshnessCli(argv.slice(1), io) : argv[0] === "nav" ? runNavCli(argv.slice(1), io) : argv[0] === "bar" ? Promise.resolve(runBarCli(argv.slice(1), io)) : argv[0] === "cue" ? Promise.resolve(runCueCli(argv.slice(1), io)) : argv[0] === "config" ? Promise.resolve(runConfigCli(argv.slice(1), io)) : runCli(argv, io)).then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    process.stderr.write(`site-pages: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`);
    process.exitCode = 1;
  },
);
