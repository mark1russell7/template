// The one-time setup of the version App in each repository with a release workflow. The owner starts it.
//
//   node scripts/release/version-app-setup.ts --key <file.pem> (--app-id <id> | --from <owner/repo>) [options]
//
// In a repository with Changesets, the version job of the release (reusable-release-version.yml) opens
// the version pull request. With the workflow token, GitHub holds each check run of that pull request
// until a person approves it. With the token of a GitHub App, the checks start at once. The job uses an
// App when the repository has the variable VERSION_PR_APP_ID and the secret VERSION_PR_APP_KEY.
//
// Before the script, install the App on the repositories of each owner ("All repositories" is the
// easiest choice, because a new repository then has the App too). The script then sets the variable
// and the secret in each repository of each owner that has .github/workflows/release.yml. It does not
// show the key: it gives the key to `gh secret set` on stdin, and it writes only the names of the
// repositories. Delete the .pem file after the script.
//
// Options:
//   --key <file>       The private key of the App (a .pem file from the settings of the App).
//   --app-id <id>      The ID of the App. Or --from <owner/repo>: copy the variable of that repository.
//   --owner <login>    An owner whose repositories get the setup. Repeat it for each owner. The default
//                      is the owner of this repository.
//   --only <a,b>       Only these repositories (names without the owner).
//   --dry-run          Shows the repositories. It changes nothing.

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { githubRepository } from "./workspace.ts";

/** The name of the variable that holds the ID of the App. */
export const APP_ID_VARIABLE = "VERSION_PR_APP_ID";

/** The name of the secret that holds the private key of the App. */
export const APP_KEY_SECRET = "VERSION_PR_APP_KEY";

/** One repository as the GraphQL query gives it. */
export interface RepositoryNode {
  readonly name: string;
  readonly isArchived: boolean;
  readonly release: { readonly id: string } | null;
}

/** This function gives the names of the repositories that get the setup: not archived, with a release workflow. */
export function setupTargets(nodes: readonly RepositoryNode[], only?: readonly string[]): string[] {
  return nodes
    .filter((node) => !node.isArchived && node.release !== null)
    .filter((node) => only === undefined || only.includes(node.name))
    .map((node) => node.name)
    .sort();
}

/** This function tells if a text has the form of a PEM private key. It does not show the text. */
export function isPrivateKey(text: string): boolean {
  const trimmed = text.trim();
  return /^-----BEGIN [A-Z ]*PRIVATE KEY-----\r?\n/u.test(trimmed) && /\r?\n-----END [A-Z ]*PRIVATE KEY-----$/u.test(trimmed);
}

/** This function tells if a text is a GitHub App ID: digits only. */
export function isAppId(text: string): boolean {
  return /^\d+$/u.test(text);
}

const QUERY = `query($owner:String!,$endCursor:String){repositoryOwner(login:$owner){repositories(first:100,after:$endCursor,isFork:false){pageInfo{hasNextPage endCursor} nodes{name isArchived release:object(expression:"HEAD:.github/workflows/release.yml"){id}}}}}`;

/** This function starts gh with arguments and no shell, and gives its output. */
function gh(args: readonly string[], input?: string): string {
  const stdio: ["ignore" | "pipe", "pipe", "pipe"] = [input === undefined ? "ignore" : "pipe", "pipe", "pipe"];
  return execFileSync("gh", args, { encoding: "utf8", stdio, ...(input === undefined ? {} : { input }) });
}

/** This function reads the repositories of one owner. */
function repositoriesOf(owner: string): RepositoryNode[] {
  const text = gh(["api", "graphql", "--paginate", "-f", `owner=${owner}`, "-f", `query=${QUERY}`, "--jq", ".data.repositoryOwner.repositories.nodes[]"]);
  return text
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as RepositoryNode);
}

if (import.meta.main) {
  const argv = process.argv.slice(2);
  const value = (name: string): string | undefined => {
    const index = argv.indexOf(name);
    return index === -1 ? undefined : argv[index + 1];
  };
  const values = (name: string): string[] => argv.flatMap((arg, i) => (arg === name && argv[i + 1] !== undefined ? [argv[i + 1] as string] : []));
  const fail = (text: string): never => {
    process.stderr.write(`${text}\n`);
    process.exit(2);
  };

  const dryRun = argv.includes("--dry-run");
  const keyFile = value("--key");
  if (keyFile === undefined && !dryRun) fail("usage: node scripts/release/version-app-setup.ts --key <file.pem> (--app-id <id> | --from <owner/repo>) [--owner <login>]... [--only <a,b>] [--dry-run]");
  if (keyFile !== undefined && !existsSync(resolve(keyFile))) {
    const folder = dirname(resolve(keyFile));
    const found = existsSync(folder) ? readdirSync(folder).filter((name) => name.endsWith(".pem")) : [];
    fail(`${resolve(keyFile)} does not exist.${found.length > 0 ? ` The .pem files in ${folder}: ${found.join(", ")}` : ""}`);
  }
  const key = keyFile === undefined ? "" : readFileSync(resolve(keyFile), "utf8");
  if (keyFile !== undefined && !isPrivateKey(key)) fail(`${keyFile} is not a PEM private key. Download a private key in the settings of the App.`);

  const from = value("--from");
  const appId = value("--app-id") ?? (from === undefined ? undefined : gh(["variable", "get", APP_ID_VARIABLE, "-R", from]).trim());
  if (appId === undefined || !isAppId(appId)) fail("Give the ID of the App with --app-id <digits>, or --from <owner/repo> of a repository that has the variable.");

  const owners = values("--owner");
  if (owners.length === 0) owners.push(githubRepository().split("/")[0] ?? fail("This repository has no GitHub owner. Give --owner."));
  const only = value("--only")?.split(",").map((name) => name.trim());

  let count = 0;
  for (const owner of owners) {
    const targets = setupTargets(repositoriesOf(owner), only);
    process.stdout.write(`${owner}: ${targets.length} repositories with a release workflow\n`);
    for (const name of targets) {
      const repo = `${owner}/${name}`;
      if (dryRun) {
        process.stdout.write(`  ${repo}: would set ${APP_ID_VARIABLE} and ${APP_KEY_SECRET}\n`);
        continue;
      }
      gh(["variable", "set", APP_ID_VARIABLE, "--body", appId as string, "-R", repo]);
      gh(["secret", "set", APP_KEY_SECRET, "-R", repo], key);
      count += 1;
      process.stdout.write(`  ${repo}: done\n`);
    }
  }
  process.stdout.write(dryRun ? "Dry run: nothing changed.\n" : `Done: ${count} repositories. Delete the .pem file now.\n`);
}
