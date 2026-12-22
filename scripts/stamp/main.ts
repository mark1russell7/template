/** The command of the stamp. `stamp.ts` has the work, and its test does not start this file. */
import { execFileSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { DEFAULT_OWNER } from "../../packages/cli/src/commands/package/add.ts";
import { checkStamp, stamp } from "./stamp.ts";

/** This function gives the newest version of an npm package, from the registry. */
function npmLatest(name: string): string {
  return execFileSync("npm", ["view", name, "version"], { encoding: "utf8", shell: process.platform === "win32" }).trim();
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    description: { type: "string" },
    npm: { type: "string" },
    out: { type: "string" },
    ref: { type: "string", default: "origin/main" },
    check: { type: "string" },
    link: { type: "boolean", default: false },
    public: { type: "boolean", default: false },
    owner: { type: "string", default: DEFAULT_OWNER },
  },
});
const template = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

// --check <folder>: one JSON line for each file that the stamp would change, and exit code 1 if there is one.
// It writes nothing and uses no network, so it does not fetch the ref either.
if (values.check !== undefined) {
  const { sha, files } = checkStamp({ repo: resolve(values.check), template, ref: values.ref, publicRepo: values.public });
  const behind = files.filter((file) => file.state !== "same");
  for (const file of behind) console.log(JSON.stringify({ ...file, template: sha }));
  process.exit(behind.length > 0 ? 1 : 0);
}

const [name] = positionals;
if (!name || !values.description) {
  throw new Error('Usage: node scripts/stamp/main.ts <name> --description "<one line>" [--npm <package>] [--out <folder>] [--owner <github owner>] [--ref <commit>] [--link] [--public], or --check <folder> [--ref <commit>] [--public]');
}
const out = resolve(values.out ?? join(template, "..", name));
// The default takes the newest main, whichever branch the clone has.
// --link gives each package of the template from this clone, for the test of ci.yml with --ref HEAD.
if (values.ref === "origin/main") execFileSync("git", ["-C", template, "fetch", "-q", "origin", "main"], { stdio: "inherit" });
// The repository of --link is the test of ci.yml. It has the name of a public repository, so it gets the files of one.
const publicRepo = values.public || values.link;
const sha = await stamp({ name, description: values.description, npm: values.npm, template, out, ref: values.ref, latest: npmLatest, link: values.link, publicRepo, owner: values.owner });
console.log(`Created ${out} from the template commit ${sha}.`);
if (!publicRepo) console.log("It has no LICENSE, because an MIT license gives rights to each reader. For a public repository, start the stamp with --public.");
console.log("Next: pnpm install, then commit. Then gh repo create with --push, and set the settings of the repository:");
console.log(`  node ${join(template, "scripts", "stamp", "settings.ts")} ${values.owner}/${name} --from ${out} --apply`);
console.log("It turns on the dependency graph, adds the ruleset of the summary checks, sets the Pages source and turns on auto-merge.");
