// The step of the action site-config. The command `site-pages config` starts it, and main.ts starts it with no install.
//
// The environment: CONFIG_ROOT (the folder of the checkout), CONFIG_PATH (the path of the file in it), INPUTS (the
// inputs of the workflow as JSON, or empty), GITHUB_REPOSITORY and GITHUB_OUTPUT. The step writes the outputs config
// (one line of JSON) and source ("file" or "inputs").
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { resolveSiteConfig, SITE_CONFIG_PATH } from "./site-config.ts";

/** The help text of the command `site-pages config`. */
export const CONFIG_HELP: string = `Usage: site-pages config

Reads the site config of a repository, or the inputs of a workflow when the repository has no
such file. The step of the shared action site-config starts it. It has no options and reads the
environment:
  CONFIG_ROOT        The folder of the checkout (default: this folder)
  CONFIG_PATH        The path of the file in it (default: ${SITE_CONFIG_PATH})
  INPUTS             The inputs of the workflow as JSON
  GITHUB_REPOSITORY  The repository as owner/name
  GITHUB_OUTPUT      The file that gets the outputs config and source (necessary)
`;

/** The output streams and the environment of `runConfigCli`. */
export interface ConfigIo {
  readonly env: NodeJS.ProcessEnv;
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
}

/** This function starts the command `config` with its arguments, without the word `config`. It gives the exit code. */
export function runConfigCli(argv: readonly string[], io: ConfigIo): number {
  if (argv.length === 1 && (argv[0] === "--help" || argv[0] === "-h")) {
    io.stdout(CONFIG_HELP);
    return 0;
  }
  if (argv.length > 0) {
    io.stderr(`site-pages config: the command has no options, not "${argv.join(" ")}"\n\n${CONFIG_HELP}`);
    return 2;
  }
  if (!io.env["GITHUB_OUTPUT"]) {
    io.stderr(`site-pages config: GITHUB_OUTPUT must name the file that gets the outputs\n\n${CONFIG_HELP}`);
    return 2;
  }
  return runSiteConfigStep(io.env, (line) => io.stdout(`${line}\n`));
}

/** This function starts the step, and gives its exit code. */
export function runSiteConfigStep(env: NodeJS.ProcessEnv, log: (line: string) => void): number {
  const path = env["CONFIG_PATH"] || SITE_CONFIG_PATH;
  const full = join(env["CONFIG_ROOT"] || ".", path);
  let inputs: Record<string, unknown> | undefined;
  if (env["INPUTS"] !== undefined && env["INPUTS"] !== "") {
    try {
      inputs = JSON.parse(env["INPUTS"]) as Record<string, unknown>;
    } catch (error) {
      log(`::error::The inputs are not JSON: ${(error as Error).message}`);
      return 1;
    }
  }
  const result = resolveSiteConfig({
    file: existsSync(full) ? readFileSync(full, "utf8") : undefined,
    path,
    inputs,
    repository: env["GITHUB_REPOSITORY"] ?? "",
  });
  if ("error" in result) {
    log(`::error::${result.error}`);
    return 1;
  }
  log(result.source === "file" ? `The site config is ${path}.` : `The repository has no ${path}, so the site config is the inputs of the workflow.`);
  // JSON.stringify gives one line, because it escapes each line break of a value.
  appendFileSync(env["GITHUB_OUTPUT"] ?? "", `config=${JSON.stringify(result.config)}\nsource=${result.source}\n`);
  return 0;
}
