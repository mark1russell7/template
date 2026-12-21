/**
 * The permission gap of a call of a shared workflow. GitHub refuses a called workflow that asks for more permissions than
 * its caller job grants: the run stops at its start (`startup_failure`). On 2026-11-26, the pins of a release workflow
 * moved to a template commit whose `reusable-release-version.yml` asked for `actions: write`. Then each release run of that
 * repository failed. The release train finds such a gap before it pushes the pins, and the rule `call-permissions` finds
 * it in the checks of each repository. The two use the functions of this file (entry `@mark1russell7/conventions/permissions`).
 *
 * The rules of GitHub: the `permissions` of the caller job cap the called workflow. A caller job with no `permissions`
 * gets the `permissions` of its workflow. `write` covers `read`. `read-all` and `write-all` set each scope. In the called
 * workflow, a job with no `permissions` gets the `permissions` of its file. With none of the two, it asks for nothing more.
 */
import { parse as parseYaml } from "yaml";
import { escapeRegExp as escapeRe } from "@mark1russell7/text";

/** The access of one permission scope. */
export type Access = "none" | "read" | "write";

/** The permissions of a job: the access of each named scope, and the access of each other scope. */
export interface Grant {
  /** The access of each scope that the block does not name. `read-all` gives `read`, `write-all` gives `write`, a map gives `none`. */
  readonly base: Access;
  readonly scopes: Readonly<Record<string, Access>>;
}

/** One scope that a called job asks for and that its caller does not grant. */
export interface MissingPermission {
  readonly scope: string;
  readonly asked: Access;
  readonly granted: Access;
}

/** One gap of the permission gate: a caller job, the called workflow, and the scopes of one called job that its caller does not grant. */
export interface PermissionGap {
  /** The job of the caller workflow. */
  readonly job: string;
  /** The path of the called workflow in the template. */
  readonly workflow: string;
  /** The commit of the called workflow. */
  readonly sha: string;
  /** The job of the called workflow that asks, with the jobs of the nested calls before it (`a > b`). Null for the file of the caller job. */
  readonly calledJob: string | null;
  readonly missing: readonly MissingPermission[];
  /** This value is true when the train cannot read the called file (`workflow` at `sha`). Then the gate cannot check it, so it holds. */
  readonly unread: boolean;
}

/** This function reads a file of the template at a commit, or gives null. */
export type ReadAt = (path: string, sha: string) => Promise<string | null>;

/** The scopes of the `GITHUB_TOKEN`. The report of a `write-all` ask names each of them. */
export const PERMISSION_SCOPES: readonly string[] = [
  "actions",
  "attestations",
  "checks",
  "contents",
  "deployments",
  "discussions",
  "id-token",
  "issues",
  "models",
  "packages",
  "pages",
  "pull-requests",
  "repository-projects",
  "security-events",
  "statuses",
];

/** The most levels of nested called workflows that the gate follows. GitHub lets a run have four levels. */
const CALL_DEPTH = 4;

const RANK: Readonly<Record<Access, number>> = { none: 0, read: 1, write: 2 };

function access(value: unknown): Access {
  return value === "write" || value === "read" ? value : "none";
}

/**
 * This function reads a `permissions` value of a workflow or of a job. It gives null when the value is absent: then the
 * job inherits. `{}` gives no access. An unknown text gives no access.
 */
export function grantOf(value: unknown): Grant | null {
  if (value === undefined || value === null) return null;
  if (value === "write-all") return { base: "write", scopes: {} };
  if (value === "read-all") return { base: "read", scopes: {} };
  if (typeof value !== "object" || Array.isArray(value)) return { base: "none", scopes: {} };
  const scopes: Record<string, Access> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) scopes[k] = access(v);
  return { base: "none", scopes };
}

function level(g: Grant, scope: string): Access {
  return g.scopes[scope] ?? g.base;
}

/**
 * This function gives each scope that `asked` asks for and that `granted` does not cover, in the order of the scope names.
 * `write` covers `read`. An empty list is a pass.
 */
export function missingPermissions(granted: Grant, asked: Grant): MissingPermission[] {
  const names = new Set([...Object.keys(asked.scopes), ...Object.keys(granted.scopes)]);
  if (asked.base !== "none") for (const s of PERMISSION_SCOPES) names.add(s);
  const out: MissingPermission[] = [];
  for (const scope of [...names].sort()) {
    const a = level(asked, scope);
    const g = level(granted, scope);
    if (RANK[a] > RANK[g]) out.push({ scope, asked: a, granted: g });
  }
  return out;
}

interface WorkflowDoc {
  permissions?: unknown;
  jobs?: unknown;
}

interface JobDoc {
  permissions?: unknown;
  uses?: unknown;
}

function jobsOf(text: string): { doc: WorkflowDoc; jobs: [string, JobDoc][] } | null {
  let doc: unknown;
  try {
    doc = parseYaml(text);
  } catch {
    return null;
  }
  if (doc === null || typeof doc !== "object") return null;
  const jobs = (doc as WorkflowDoc).jobs;
  if (jobs === null || typeof jobs !== "object") return { doc: doc as WorkflowDoc, jobs: [] };
  return { doc: doc as WorkflowDoc, jobs: Object.entries(jobs as Record<string, unknown>).map(([id, j]) => [id, (j ?? {}) as JobDoc]) };
}

/** One job of a caller workflow that calls a shared workflow of the template. */
export interface TemplateCall {
  readonly job: string;
  readonly path: string;
  readonly sha: string;
  /** The cap of the call: the `permissions` of the job, else of the workflow. Null when the file sets none: the cap is the default of the repository. */
  readonly grant: Grant | null;
}

/**
 * This function gives each job of a workflow text that calls a shared workflow of the template at a commit. A ref of a
 * composite action (`.github/actions/...`) has no permissions, so it is not in the list.
 */
export function templateCalls(text: string, owner: string, template = "template"): TemplateCall[] {
  const parsed = jobsOf(text);
  if (!parsed) return [];
  const re = new RegExp(`^${escapeRe(owner)}/${escapeRe(template)}/([^@\\s]+)@([0-9a-f]{40})$`);
  const top = grantOf(parsed.doc.permissions);
  const out: TemplateCall[] = [];
  for (const [job, j] of parsed.jobs) {
    if (typeof j.uses !== "string") continue;
    const m = re.exec(j.uses.trim());
    if (!m?.[1] || !m[2] || m[1].startsWith(".github/actions/")) continue;
    out.push({ job, path: m[1], sha: m[2], grant: grantOf(j.permissions) ?? top });
  }
  return out;
}

/**
 * The commit mark of a file of the same repository. A local call (`uses: ./.github/workflows/<file>`) runs the file of the
 * caller commit, so the file has no pin. The walk keys it as `<path>@local`.
 */
export const LOCAL = "local";

/** The text of a `uses:` value that names a workflow file of the same repository. */
const LOCAL_USES = /^\.\/(\.github\/workflows\/[^/@\s]+\.ya?ml)$/;

/**
 * This function gives each job of a workflow text that calls a workflow file of the same repository
 * (`uses: ./.github/workflows/<file>`). Its `sha` is `LOCAL`. A ref of a composite action has no permissions, so it is
 * not in the list. The cap is the `permissions` of the job, else of the workflow, else null.
 */
export function localCalls(text: string): TemplateCall[] {
  const parsed = jobsOf(text);
  if (!parsed) return [];
  const top = grantOf(parsed.doc.permissions);
  const out: TemplateCall[] = [];
  for (const [job, j] of parsed.jobs) {
    if (typeof j.uses !== "string") continue;
    const m = LOCAL_USES.exec(j.uses.trim());
    if (m?.[1]) out.push({ job, path: m[1], sha: LOCAL, grant: grantOf(j.permissions) ?? top });
  }
  return out;
}

/** A file of the template at a commit. */
export interface TemplateFile {
  readonly path: string;
  readonly sha: string;
}

/** This function gives the key of a file of the template at a commit in a map of known files: `<path>@<sha>`. */
export const fileKey = (file: TemplateFile): string => `${file.path}@${file.sha}`;

/**
 * The files of the template that a walk knows: the text of each key of `fileKey`, or null when the file cannot be read.
 * A key that is not in the map is a file that the walk needs.
 */
export type KnownFiles = ReadonlyMap<string, string | null>;

/** The result of a walk over the known files: the gaps, and the files that the walk needs and does not know. */
export interface GapWalk {
  readonly gaps: readonly PermissionGap[];
  /** The files to read before the next walk. When it is empty, `gaps` is the full result. */
  readonly needs: readonly TemplateFile[];
}

/**
 * This function gives the gaps of calls over the files that `known` gives. A gap is a job of a called workflow, or of
 * its nested calls, that asks for more than the cap of its call. A called file that is null in `known` is one gap
 * with no missing permission (`unread`), so a gate holds. A called file that is not in `known` goes to `needs`. The walk
 * reads no file, so a synchronous rule and an asynchronous reader use it the same way: read the needs, then walk again.
 * Each walk goes one level of calls further, so the needs are empty after `CALL_DEPTH` reads at the most.
 */
export function walkGaps(calls: readonly (TemplateCall & { readonly grant: Grant })[], owner: string, known: KnownFiles, template = "template"): GapWalk {
  const out: PermissionGap[] = [];
  const needs = new Map<string, TemplateFile>();
  const nested = new RegExp(`^${escapeRe(owner)}/${escapeRe(template)}/(\\.github/workflows/[^@\\s]+)@([0-9a-f]{40})$`);
  const walk = (call: TemplateCall, cap: Grant, path: string, sha: string, chain: string, depth: number): void => {
    const key = fileKey({ path, sha });
    if (!known.has(key)) {
      needs.set(key, { path, sha });
      return;
    }
    const text = known.get(key) ?? null;
    const parsed = text === null ? null : jobsOf(text);
    if (!parsed) {
      out.push({ job: call.job, workflow: path, sha, calledJob: chain === "" ? null : chain, missing: [], unread: true });
      return;
    }
    const top = grantOf(parsed.doc.permissions);
    for (const [id, j] of parsed.jobs) {
      const name = chain === "" ? id : `${chain} > ${id}`;
      const own = grantOf(j.permissions) ?? top;
      if (own !== null) {
        const missing = missingPermissions(cap, own);
        if (missing.length > 0) out.push({ job: call.job, workflow: call.path, sha: call.sha, calledJob: name, missing, unread: false });
      }
      if (typeof j.uses !== "string" || depth >= CALL_DEPTH) continue;
      const uses = j.uses.trim();
      // A local ref of a called workflow names a file of the same repository and commit.
      const local = uses.startsWith("./.github/workflows/") ? { path: uses.slice(2), sha } : null;
      const m = local ? null : nested.exec(uses);
      const next = local ?? (m?.[1] && m[2] ? { path: m[1], sha: m[2] } : null);
      // The own permissions of the job cap its nested call. A job with none passes the cap of its caller.
      if (next) walk(call, own ?? cap, next.path, next.sha, name, depth + 1);
    }
  };
  for (const call of calls) walk(call, call.grant, call.path, call.sha, "", 1);
  return { gaps: out, needs: [...needs.values()] };
}

/** This function gives the calls of a workflow text that a gap walk examines: each template call with a cap in the file. */
export function checkedCalls(text: string, owner: string, template = "template"): (TemplateCall & { readonly grant: Grant })[] {
  // A call whose cap is the default of the repository (no `permissions` in the job or in the workflow) is not examined,
  // because the default is not known.
  return templateCalls(text, owner, template).filter((call): call is TemplateCall & { readonly grant: Grant } => call.grant !== null);
}

/**
 * This function gives the local calls of a workflow text that a gap walk examines: each local call with a cap in the
 * file. A call with no `permissions` in the job or in the workflow gets the default of the repository. The walk does not
 * know this default, so it does not examine such a call.
 */
export function checkedLocalCalls(text: string): (TemplateCall & { readonly grant: Grant })[] {
  return localCalls(text).filter((call): call is TemplateCall & { readonly grant: Grant } => call.grant !== null);
}

/** This function walks the calls, and reads the needs of each walk with `read`, until the walk needs no file. */
async function readAndWalk(calls: readonly (TemplateCall & { readonly grant: Grant })[], owner: string, read: ReadAt, template: string): Promise<PermissionGap[]> {
  const known = new Map<string, string | null>();
  for (;;) {
    const { gaps, needs } = walkGaps(calls, owner, known, template);
    if (needs.length === 0) return [...gaps];
    const texts = await Promise.all(needs.map((file) => read(file.path, file.sha).catch(() => null)));
    needs.forEach((file, i) => known.set(fileKey(file), texts[i] ?? null));
  }
}

/**
 * This function gives the gaps of one call: each job of the called workflow (and of its nested calls) whose permissions
 * the cap of the call does not cover. A called file that `read` cannot give is one gap with no called job, so the gate holds.
 */
export async function callGaps(call: TemplateCall & { readonly grant: Grant }, owner: string, read: ReadAt, template = "template"): Promise<PermissionGap[]> {
  return readAndWalk([call], owner, read, template);
}

/** This function gives the gaps of each template call of a workflow text (refer to `checkedCalls`). */
export async function workflowGaps(text: string, owner: string, read: ReadAt, template = "template"): Promise<PermissionGap[]> {
  return readAndWalk(checkedCalls(text, owner, template), owner, read, template);
}

/** This function gives one line of a gap for the report: the caller job, the called workflow and each missing permission. */
export function gapLine(path: string, g: PermissionGap): string {
  const at = g.sha === LOCAL ? `\`${g.workflow}\`` : `\`${g.workflow}\` at \`${g.sha.slice(0, 7)}\``;
  if (g.unread) {
    const through = g.calledJob === null ? "" : ` (through its job \`${g.calledJob}\`)`;
    return `\`${path}\` job \`${g.job}\` calls ${at}${through}, but its file cannot be read, so the permission check cannot examine it.`;
  }
  const list = g.missing.map((m) => `\`${m.scope}: ${m.asked}\` (the caller grants \`${m.granted}\`)`).join(", ");
  return `\`${path}\` job \`${g.job}\` calls ${at}. Its job \`${g.calledJob}\` asks for ${list}. GitHub refuses such a run at its start. Add the permissions to the caller job, or remove them from the called workflow.`;
}
