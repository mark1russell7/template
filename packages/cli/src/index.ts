#!/usr/bin/env node
import { commands } from "./commands/index.ts";
import * as p from "@clack/prompts";

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  // The help comes before each command: `package add` reads an unknown word as the name of the new package
  if (args.includes("--help") || args.includes("-h")) {
    printHelp();
    return;
  }
  const [groupName, subName, ...rest] = args;

  if (!groupName) {
    printHelp();
    process.exit(1);
  }

  const group = commands[groupName];
  if (!group) {
    p.log.error(`Unknown command: ${groupName}`);
    printHelp();
    process.exit(1);
  }

  if (!subName) {
    p.log.error(`Missing subcommand for "${groupName}". Available: ${Object.keys(group).join(", ")}`);
    process.exit(1);
  }

  const sub = group[subName];
  if (!sub) {
    p.log.error(`Unknown "${groupName}" subcommand: ${subName}. Available: ${Object.keys(group).join(", ")}`);
    process.exit(1);
  }

  await sub(rest);
}

function printHelp(): void {
  const lines: string[] = ["Usage: pnpm <group> <subcommand> [args]", "", "Groups:"];
  for (const [g, subs] of Object.entries(commands)) {
    lines.push(`  ${g}: ${Object.keys(subs).join(", ")}`);
  }
  p.log.info(lines.join("\n"));
}

main().catch((err: unknown) => {
  p.log.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
