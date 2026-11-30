import type { CommandGroup } from "../types.ts";
import { addPackage } from "./add.ts";

export const packageCommands: CommandGroup = {
  add: addPackage,
};
