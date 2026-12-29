// The step of the action apt-install. It installs Ubuntu packages, and it tries again after a failure. It reads
// PACKAGES, RECOMMENDS, UPDATE, TRIES, WAIT and LIMIT from the environment.
//
// Each command has a time limit. A command that hangs counts as a failure, thus the next try starts.
import { spawnSync } from "node:child_process";
import { env, exit, stdout } from "node:process";

const { PACKAGES = "", RECOMMENDS = "true", UPDATE = "false", TRIES = "5", WAIT = "30", LIMIT = "240" } = env;
const packages = PACKAGES.split(/\s+/u).filter((name) => name !== "");

/** This function writes an error annotation and ends the step. */
function fail(why: string): never {
  stdout.write(`::error title=Apt install::${why}\n`);
  exit(1);
}

if (packages.length === 0) fail('the input "packages" names no package');
// timeout reads 0 as "no limit", so a limit of 0 would bring the fault back
for (const [name, value] of [["tries", TRIES], ["limit", LIMIT]] as const) {
  if (!/^[1-9]\d*$/u.test(value)) fail(`the input "${name}" is "${value}", and it must be a whole number of 1 or more`);
}
if (!/^\d+$/u.test(WAIT)) fail(`the input "wait" is "${WAIT}", and it must be a whole number of seconds`);
for (const [name, value] of [["recommends", RECOMMENDS], ["update", UPDATE]] as const) {
  if (value !== "true" && value !== "false") fail(`the input "${name}" is "${value}", and it must be "true" or "false"`);
}
const tries = Number(TRIES);
const options = RECOMMENDS === "false" ? ["--no-install-recommends"] : [];

/** The exit codes of timeout: 124 when the limit passes, and 137 when it stops the command with KILL. */
const LIMIT_CODES: readonly number[] = [124, 137];

/**
 * This function starts a command as root with the time limit, and gives its exit code. The limit applies as root,
 * because the signal must reach apt-get and its child programs.
 */
const limited = (...command: readonly string[]): number => spawnSync("sudo", ["timeout", "-k", "10", LIMIT, ...command], { stdio: "inherit" }).status ?? 1;

/** This function does one try. It gives the first exit code that is not 0, or 0. */
const install = (): number => (UPDATE === "true" ? limited("apt-get", "update", "-qq") : 0) || limited("apt-get", "install", "-y", "-qq", ...options, ...packages);

for (let current = 1; ; current += 1) {
  const code = install();
  if (code === 0) break;
  const reason = LIMIT_CODES.includes(code) ? `passed its limit of ${LIMIT} s` : `failed with exit code ${code}`;
  if (current >= tries) fail(`the install of ${packages.join(" ")} ${reason}, and this was try ${current} of ${tries}`);
  stdout.write(`::warning title=Apt install::the install of ${packages.join(" ")} ${reason} (try ${current} of ${tries}), so the action waits ${WAIT} s\n`);
  // A stopped install can leave a package that is not configured
  limited("dpkg", "--configure", "-a");
  spawnSync("sleep", [WAIT], { stdio: "inherit" });
}
