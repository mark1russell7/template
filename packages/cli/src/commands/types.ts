// The types of the commands. This module is a leaf: the command groups import it, so they do not import the list of the groups.

export type CommandHandler = (args: string[]) => Promise<void> | void;
export type CommandGroup = Record<string, CommandHandler>;
