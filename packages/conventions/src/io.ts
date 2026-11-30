// The input and output of the bin. This module is a leaf: run.ts and pre-push.ts import it, so they do not import each other.

/** The input and output of `runCli`. */
export interface CliIo {
  readonly cwd: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
  /** The standard input. The bin reads it only for the command `pre-push`, which reads the refs of the push from git. */
  readonly stdin?: string;
}
