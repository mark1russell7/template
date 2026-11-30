import { packageCommands } from "./package/index.ts";
import { repoCommands } from "./repo/index.ts";
import type { CommandGroup } from "./types.ts";

export type { CommandGroup, CommandHandler } from "./types.ts";

export const commands: Record<string, CommandGroup> = {
  package: packageCommands,
  repo: repoCommands,
};
