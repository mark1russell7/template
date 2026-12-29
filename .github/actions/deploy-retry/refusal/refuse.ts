/**
 * This program stands for `actions/deploy-pages` in a test on a real runner. It shows that the runner gives NODE_OPTIONS to an
 * action, so that `keep-errors.ts` gets the errors. It prints the lines of a refused deploy and fails.
 */
const status = process.env["INPUT_STATUS"] ?? "500";
process.stdout.write("Creating Pages deployment with payload:\n");
process.stdout.write(`::error::Error: Failed to create deployment (status: ${status}) with build version 0000000. This is a test.\n`);
process.exitCode = 1;
