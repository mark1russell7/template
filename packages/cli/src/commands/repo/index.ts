import type { CommandGroup } from "../types.ts";
import { renameRepo } from "./rename.ts";

export const repoCommands: CommandGroup = {
  rename: renameRepo,
};
