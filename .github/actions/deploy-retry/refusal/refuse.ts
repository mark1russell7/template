/**
 * This program stands for `actions/deploy-pages` in a test on a real runner. It shows that the runner gives NODE_OPTIONS to an
 * action, so that `keep-errors.ts` gets the errors. With a status of 400 or more, it prints the lines of a refused deploy and
 * fails. With a lower status, it gives the URL of a page and passes.
 */
import { appendFileSync } from "node:fs";

const status = process.env["INPUT_STATUS"] ?? "500";
process.stdout.write("Creating Pages deployment with payload:\n");
if (Number(status) >= 400) {
  process.stdout.write(`::error::Error: Failed to create deployment (status: ${status}) with build version 0000000. This is a test.\n`);
  process.exitCode = 1;
} else {
  appendFileSync(process.env["GITHUB_OUTPUT"] ?? "/dev/null", "page_url=https://example.com/\n");
  process.stdout.write("Reported success!\n");
}
