/**
 * This file keeps the errors of `actions/deploy-pages` for the script `classify.ts` (action.yml). Node.js loads it before the
 * action (`--require` in NODE_OPTIONS). Each error command that the action prints goes to the file of `DEPLOY_RETRY_ERRORS`
 * at once, and the log of the job stays the same.
 *
 * The log pages of the runner are not a source. The runner writes them through a buffer and flushes it only at the end of the
 * step (`src/Runner.Common/Logging.cs` of `actions/runner`). A composite action is one step, so its page is still empty
 * when the next step in it reads the page.
 *
 * The file keeps only the error commands. The action also prints its OIDC token, in the command that hides the token in the log.
 */
import { appendFileSync } from "node:fs";

const file = process.env["DEPLOY_RETRY_ERRORS"] ?? "";

if (file !== "") {
  const write = process.stdout.write.bind(process.stdout) as (...args: unknown[]) => boolean;
  process.stdout.write = ((...args: unknown[]): boolean => {
    try {
      const chunk = args[0];
      const text = typeof chunk === "string" ? chunk : Buffer.from(chunk as Uint8Array).toString("utf8");
      const errors = text.split("\n").filter((line) => line.startsWith("::error"));
      if (errors.length > 0) appendFileSync(file, `${errors.join("\n")}\n`);
    } catch {
      // A file that takes no text must not stop the deploy. With no text, classify.ts tries no more and tells it.
    }
    return write(...args);
  }) as typeof process.stdout.write;
}
