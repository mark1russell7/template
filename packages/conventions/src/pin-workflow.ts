/**
 * The pins of the shared workflows and actions of the template in the text of a workflow file. The template uses its
 * own shared workflows and actions by a local path (`./.github/...`). Another repository uses them at a commit of the
 * template. The stamp gives each new repository its workflows with these pins. A tool that adds a workflow file of the
 * template to an older repository uses the same function, so the two give the same text.
 */
import { escapeRegExp } from "@mark1russell7/text";

/** The account of the template when a caller gives none. */
const TEMPLATE_OWNER = "mark1russell7";

/** A local path of a shared workflow or action, in a `uses:` line. */
const LOCAL_USE = /^([ \t]*(?:-[ \t]*)?uses:[ \t]*)\.\/(\.github\/(?:workflows\/reusable-[\w.-]+\.ya?ml|actions\/[\w.-]+))[ \t]*(?:#[^\r\n]*)?$/gm;

/** A pin of a shared workflow or action of the template of `owner`, in a `uses:` line. */
const remoteUse = (owner: string): RegExp =>
  new RegExp(`^([ \\t]*(?:-[ \\t]*)?uses:[ \\t]*)${escapeRegExp(owner)}\\/template\\/(\\.github\\/(?:workflows|actions)\\/[\\w./-]+)@[0-9a-f]{40}[ \\t]*(?:#[^\\r\\n]*)?$`, "gm");

/** The form of a full commit id. A branch or a short id is not a pin. */
const COMMIT = /^[0-9a-f]{40}$/;

/**
 * This function gives the text of a workflow, with each shared workflow and action of the template of `owner` pinned to
 * the commit `sha`. A local path of a shared workflow or action gets the pin, and an old pin moves to `sha`. A comment
 * line and a local path of another kind stay as they are. The function throws when `sha` is not a full commit id.
 */
export function pinWorkflow(text: string, sha: string, owner: string = TEMPLATE_OWNER): string {
  if (!COMMIT.test(sha)) throw new Error(`pinWorkflow: "${sha}" is not a full commit id (40 hexadecimal characters in lower case).`);
  const repo = `${owner}/template/`;
  const pinned = `@${sha} # main`;
  const pin = (_all: string, start: string, path: string): string => `${start}${repo}${path}${pinned}`;
  return text.replace(LOCAL_USE, pin).replace(remoteUse(owner), pin);
}
