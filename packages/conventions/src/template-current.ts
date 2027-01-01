/**
 * The structural compare and merge of a file of the template and the same file of a repository. A repository adds its own
 * jobs, sections and lines to a file, so the two texts are not equal. The compare finds the parts of the template that the repository does
 * not have.
 *
 * - JSON and YAML: each key of the template is in the file with the same value. Each entry of a list is in the list.
 * - Markdown: each `##` section of the template is in the file, with each line of the template.
 * - `.gitignore` and `.gitattributes`: each line of the template is in the file.
 * - Each other file: the text is equal.
 *
 * The functions are pure. The rule `template-current`, the check of the stamp and a sync of the files use them.
 */
import { isMap, isSeq, parse, parseDocument, type Document, type YAMLMap, type YAMLSeq } from "yaml";
import { isObject } from "./config.ts";
import { pinWorkflow } from "./pin-workflow.ts";
import { rootScripts } from "./template-files.ts";

/** A part of the template that a file of a repository does not have, or has with a different value. */
export interface TemplateGap {
  /** The place of the part: a path of keys, the title of a section or a line. */
  readonly place: string;
  readonly state: "missing" | "differs";
}

/** This function tells if the repository has a file, by its path from the root. */
export type HasFile = (path: string) => boolean;

/** The kind of a file, which selects its compare. */
type Kind = "json" | "yaml" | "markdown" | "lines" | "text";

const WORKFLOW_FILE = /^\.github\/workflows\/[^/]+\.ya?ml$/;

/** This function gives the kind of a file from its path. */
export function kindOf(path: string): Kind {
  if (/\.json$/.test(path)) return "json";
  if (/\.ya?ml$/.test(path)) return "yaml";
  if (/\.md$/.test(path)) return "markdown";
  if (/(?:^|\/)\.git(?:ignore|attributes)$/.test(path)) return "lines";
  return "text";
}

/**
 * The fields of the root `package.json` that belong to the repository. The version of pnpm and of each package moves with the
 * update tools. The fields `conventions` and `releaseTrain` hold exceptions of the template, which name its own files.
 */
const OWN_ROOT_FIELDS: ReadonlySet<string> = new Set(["name", "packageManager", "devDependencies", "conventions", "releaseTrain"]);

/**
 * This function gives the field `apiReport` of the template with no `undocumented`. The limits of that field name the
 * packages of the template, and a different repository does not have them.
 */
export function sharedReports(apiReport: unknown): unknown {
  if (!isObject(apiReport)) return apiReport;
  const { undocumented: _ownLimits, ...shared } = apiReport;
  return shared;
}

/** A condition that is true in the template only. Its job or step is not a part of another repository. */
const TEMPLATE_ONLY = /github\.repository\s*==\s*'[\w.-]+\/template'/;

/** A job of `ci.yml` that a repository has only with a file: the job `site` checks the site of `.github/site.json`. */
const JOB_FILES: Readonly<Record<string, string>> = { site: ".github/site.json" };

/** The keys of a job or a step that each repository sets for its size. They are a time limit and the jobs that a run can skip. */
const OWN_JOB_KEYS: ReadonlySet<string> = new Set(["timeout-minutes", "ALLOW_SKIP"]);

/** This function tells if a job or a step of the template runs in the template only. */
const templateOnly = (part: unknown): boolean => isObject(part) && typeof part["if"] === "string" && TEMPLATE_ONLY.test(part["if"]);

/**
 * This function gives a workflow text with no part that changes from one repository to another. These parts are the commit
 * of each pin and the minute of each schedule. The fix runner-budget sets the minute for each repository.
 */
export function workflowShape(text: string): string {
  return pinWorkflow(text, "0".repeat(40)).replace(/(cron:[ \t]*["'])[\d,*/-]+([ \t])/g, "$1M$2");
}

/** The place of a step in a text: the offset of its first key and the offset after its last value. */
interface StepRange {
  readonly start: number;
  readonly end: number;
}

/** This function gives the place of each step that runs in the template only, in the order of the text. */
function templateSteps(text: string): StepRange[] {
  const jobs = parseDocument(text).get("jobs");
  if (!isMap(jobs)) return [];
  return jobs.items.flatMap(({ value: job }) => {
    const steps = isMap(job) ? job.get("steps") : undefined;
    // A job with no step is not a workflow that GitHub starts. The steps of such a job stay, and each run skips them
    if (!isSeq(steps) || steps.items.every((step) => isMap(step) && templateOnly(step.toJSON()))) return [];
    return steps.items.flatMap((step): StepRange[] => (isMap(step) && step.range && templateOnly(step.toJSON()) ? [{ start: step.range[0], end: step.range[1] }] : []));
  });
}

/**
 * This function removes each step of a workflow that runs in the template only, with the comment lines directly above it.
 * Such a comment has the indent of the step. A line with a larger indent can be a line of the script above, so it stays.
 */
function withoutTemplateSteps(text: string): string {
  let out = text;
  // From the last step to the first, so each earlier place stays correct
  for (const { start, end } of templateSteps(text).reverse()) {
    let from = out.lastIndexOf("\n", start) + 1;
    const comment = `${/^ */.exec(out.slice(from))?.[0] ?? ""}#`;
    while (from > 0) {
      const above = out.lastIndexOf("\n", from - 2) + 1;
      if (!out.slice(above, from).startsWith(comment)) break;
      from = above;
    }
    // The value of a block text ends after its line end. Each other value can have a comment on its line
    const next = out[end - 1] === "\n" ? end : out.indexOf("\n", end) + 1;
    out = out.slice(0, from) + (next === 0 ? "" : out.slice(next));
  }
  return out;
}

/**
 * This function gives a workflow file of the template as a different repository has it. The text has no step that runs in
 * the template only. Each shared workflow and action has a pin to the commit `sha` (`pinWorkflow`). The stamp and the
 * rules write this text. A job that runs in the template only stays, because the summary job names it.
 */
export function repositoryWorkflow(text: string, sha: string, owner?: string): string {
  return pinWorkflow(withoutTemplateSteps(text), sha, owner);
}

/** This function removes the commit of each pin of an action. The update tools move these pins. */
const withoutPins = (text: string): string => text.replace(/^([ \t]*(?:-[ \t]*)?uses:[ \t]*[^\s@#]+)@[0-9a-f]{40}[^\r\n]*$/gm, "$1");

/** This function removes the jobs, the steps and the keys of a workflow that are not a part of another repository. */
function sharedWorkflow(workflow: unknown, has: HasFile): unknown {
  if (!isObject(workflow) || !isObject(workflow["jobs"])) return workflow;
  const jobs = Object.entries(workflow["jobs"]).filter(([name, job]) => {
    const file = JOB_FILES[name];
    return !templateOnly(job) && (file === undefined || has(file));
  });
  const names = new Set(jobs.map(([name]) => name));
  const clean = (value: unknown, key: string): unknown => {
    if (Array.isArray(value)) return value.filter((entry) => !templateOnly(entry) && (key !== "needs" || names.has(String(entry)))).map((entry) => clean(entry, ""));
    if (!isObject(value)) return value;
    return Object.fromEntries(Object.entries(value).flatMap(([name, entry]) => (OWN_JOB_KEYS.has(name) ? [] : [[name, clean(entry, name)]])));
  };
  return { ...workflow, jobs: Object.fromEntries(jobs.map(([name, job]) => [name, clean(job, name)])) };
}

/** This function gives the data of a JSON or YAML file of the template, with only the parts that another repository has. */
function templateData(path: string, text: string, has: HasFile): unknown {
  if (path === "package.json") {
    const root = parse(text) as Readonly<Record<string, unknown>>;
    const shared = Object.fromEntries(
      Object.entries(root).flatMap(([field, value]) => (OWN_ROOT_FIELDS.has(field) ? [] : [[field, field === "apiReport" ? sharedReports(value) : value]])),
    );
    return isObject(root["scripts"]) ? { ...shared, scripts: rootScripts(root["scripts"] as Record<string, string>) } : shared;
  }
  return WORKFLOW_FILE.test(path) ? sharedWorkflow(parse(withoutPins(workflowShape(text))), has) : parse(text);
}

/** This function gives the data of a JSON or YAML file of a repository, in the form of `templateData`. */
const ownData = (path: string, text: string): unknown => parse(WORKFLOW_FILE.test(path) ? withoutPins(workflowShape(text)) : text);

/** This function gives a short name of an entry of a list. */
function nameOfEntry(entry: unknown): string {
  if (!isObject(entry)) return String(entry);
  const name = entry["name"] ?? entry["id"] ?? entry["uses"] ?? entry["run"] ?? Object.keys(entry)[0] ?? "";
  return (String(name).split("\n")[0] ?? "").slice(0, 60);
}

/** A gap of a data file, with its path of keys for the merge. The last key of a list entry is its index in the template. */
interface DataGap extends TemplateGap {
  readonly keys: readonly (string | number)[];
}

/** This function gives each part of `template` that `own` does not have. An empty value of the template (`pull_request:`) needs only its key. */
function dataGaps(template: unknown, own: unknown, place: string, keys: readonly (string | number)[]): DataGap[] {
  const differs: DataGap[] = [{ place, state: "differs", keys }];
  if (isObject(template)) {
    if (!isObject(own)) return differs;
    return Object.entries(template).flatMap(([key, value]): DataGap[] => {
      const at = place === "" ? key : `${place}.${key}`;
      return Object.hasOwn(own, key) ? dataGaps(value, own[key], at, [...keys, key]) : [{ place: at, state: "missing", keys: [...keys, key] }];
    });
  }
  if (Array.isArray(template)) {
    if (!Array.isArray(own)) return differs;
    return template.flatMap((entry: unknown, index): DataGap[] =>
      own.some((other) => dataGaps(entry, other, "", []).length === 0) ? [] : [{ place: `${place}[${nameOfEntry(entry)}]`, state: "missing", keys: [...keys, index] }],
    );
  }
  if (template === null || template === own) return [];
  // A script of a repository starts more commands than the template: it needs each command of the template
  if (keys.length === 2 && keys[0] === "scripts" && typeof template === "string" && typeof own === "string") {
    const parts = new Set(own.split(" && "));
    if (template.split(" && ").every((part) => parts.has(part))) return [];
  }
  return differs;
}

/** A `##` section of a Markdown file. The part before the first section has the title `""`. */
interface Section {
  readonly title: string;
  readonly lines: readonly string[];
}

/**
 * This function gives the mark of the code fence that is open after a line, or undefined. `fence` is the mark before the line.
 * A fence closes at a mark of the same character that is as long or longer and has no text after it, as CommonMark says.
 */
function fenceAfter(fence: string | undefined, line: string): string | undefined {
  const [, mark, after = ""] = /^\s*(```+|~~~+)(.*)$/.exec(line) ?? [];
  if (mark === undefined) return fence;
  if (fence === undefined) return mark;
  return mark.startsWith(fence) && after.trim() === "" ? undefined : fence;
}

/** This function gives the `##` sections of a Markdown text. A line of a code fence is not a heading. */
function sectionsOf(text: string): Section[] {
  const sections: { title: string; lines: string[] }[] = [{ title: "", lines: [] }];
  let fence: string | undefined;
  for (const line of text.split("\n")) {
    fence = fenceAfter(fence, line);
    if (fence === undefined && line.startsWith("## ")) sections.push({ title: line.slice(3).trim(), lines: [line] });
    else sections.at(-1)?.lines.push(line);
  }
  return sections;
}

const lf = (text: string): string => text.replace(/\r\n/g, "\n");
const filled = (lines: readonly string[]): string[] => lines.map((line) => line.trim()).filter((line) => line !== "");

/** This function gives the gaps of a Markdown file. The part before the first section is the introduction of the repository, so it does not count. */
function sectionGaps(template: string, own: string): TemplateGap[] {
  const sections = new Map(sectionsOf(own).map((section) => [section.title, new Set(filled(section.lines))]));
  return sectionsOf(template)
    .filter((section) => section.title !== "")
    .flatMap((section): TemplateGap[] => {
      const lines = sections.get(section.title);
      if (lines === undefined) return [{ place: `## ${section.title}`, state: "missing" }];
      return filled(section.lines).every((line) => lines.has(line)) ? [] : [{ place: `## ${section.title}`, state: "differs" }];
    });
}

/** This function gives the lines of a file of patterns, with no comment and no empty line. */
const patterns = (text: string): string[] => filled(text.split("\n")).filter((line) => !line.startsWith("#"));

/**
 * This function gives each part of a file of the template that the same file of a repository does not have. An empty list
 * means that the file is current. A part that the repository adds is not a gap.
 *
 * @throws Error when a JSON or YAML file does not parse
 */
export function templateGaps(path: string, template: string, own: string, has: HasFile = () => true): TemplateGap[] {
  const [a, b] = [lf(template), lf(own)];
  switch (kindOf(path)) {
    case "json":
    case "yaml":
      return dataGaps(templateData(path, a, has), ownData(path, b), "", []).map(({ place, state }) => ({ place, state }));
    case "markdown":
      return sectionGaps(a, b);
    case "lines": {
      const lines = new Set(patterns(b));
      return patterns(a).flatMap((line): TemplateGap[] => (lines.has(line) ? [] : [{ place: line, state: "missing" }]));
    }
    case "text":
      return a.trimEnd() === b.trimEnd() ? [] : [{ place: "the text", state: "differs" }];
  }
}

/** The result of `mergeTemplate`. */
export interface TemplateMerge {
  /** The text of the file of the repository, with each missing part that the merge can add. The line ends stay. */
  readonly text: string;
  /**
   * The gaps that stay. A value that differs stays, because the merge cannot tell an old value of the template from a
   * choice of the repository. A step of a job stays too, because its place in the job has a meaning.
   */
  readonly left: readonly TemplateGap[];
}

/** This function gives the commit of the first pin of the template in a workflow text, or undefined. */
export const templatePin = (text: string): string | undefined => /\/template\/\.github\/(?:workflows|actions)\/[\w./-]+@([0-9a-f]{40})\b/.exec(text)?.[1];

/** This function adds the lines of `template` that `own` does not have, each one after the line that comes before it in the template. */
function mergeLines(template: string, own: string): string {
  const out = own.split("\n");
  const at = (line: string): number => out.findIndex((other) => other.trim() === line);
  let last = -1;
  for (const line of patterns(template)) {
    const found = at(line);
    if (found >= 0) {
      last = found;
      continue;
    }
    // With no earlier line, the new line comes first, so a later `!` line of the repository still has its effect
    out.splice(last + 1, 0, line);
    last += 1;
  }
  return out.join("\n");
}

/** This function adds the sections of `template` that `own` does not have, each one after the section that comes before it in the template. */
function mergeSections(template: string, own: string): string {
  const out: Section[] = sectionsOf(own);
  let last = 0;
  for (const section of sectionsOf(template)) {
    if (section.title === "") continue;
    const found = out.findIndex((other) => other.title === section.title);
    if (found >= 0) {
      last = found;
      continue;
    }
    const before = out[last];
    // An empty line stays between two sections, also after a last line with one line end. An open code fence closes first,
    // or the new section is a part of the code
    if (before !== undefined) {
      const fence = before.lines.reduce(fenceAfter, undefined as string | undefined);
      out[last] = { ...before, lines: [...before.lines.join("\n").trimEnd().split("\n"), ...(fence === undefined ? [] : [fence]), ""] };
    }
    last += 1;
    out.splice(last, 0, { title: section.title, lines: [...section.lines.join("\n").trimEnd().split("\n"), ""] });
  }
  return out.map((section) => section.lines.join("\n")).join("\n");
}

/** This function gives the node at a path of keys, or undefined. */
const nodeAt = (document: Document, keys: readonly (string | number)[]): unknown => (keys.length === 0 ? document.contents : document.getIn(keys, true));

/** This function adds the part at `keys` of the template to a YAML or JSON document. It gives false when the place has another form. */
function addPart(own: Document, template: Document, keys: readonly (string | number)[]): boolean {
  const parent = keys.slice(0, -1);
  const key = keys.at(-1);
  if (parent.at(-1) === "steps") return false;
  const from = nodeAt(template, parent);
  const to = nodeAt(own, parent);
  if (typeof key === "number" && isSeq(from) && isSeq(to)) {
    (to as YAMLSeq).items.push((from.items[key] as { clone(): unknown }).clone());
    return true;
  }
  if (isMap(from) && isMap(to)) {
    const pair = from.items.find((item) => String((item.key as { value?: unknown }).value ?? item.key) === key);
    if (pair === undefined) return false;
    const copy = pair.clone();
    // The parser gives the comment above the first key to the map
    if (pair === from.items[0] && typeof from.commentBefore === "string") (copy.key as { commentBefore?: string }).commentBefore = from.commentBefore;
    (to as YAMLMap).items.push(copy);
    return true;
  }
  return false;
}

/**
 * This function adds the parts of a file of the template that the same file of a repository does not have. It removes
 * nothing and changes no value: `left` gives the parts that a person must examine. A workflow part gets the pin of the
 * template that the file has. The merge adds all parts of a workflow or none. It adds none when the file has no pin. It also
 * adds none when a value of the workflow differs.
 *
 * @throws Error when a JSON or YAML file does not parse
 */
export function mergeTemplate(path: string, template: string, own: string, has: HasFile = () => true): TemplateMerge {
  const [a, b] = [lf(template), lf(own)];
  const kind = kindOf(path);
  let text = b;
  if (kind === "lines") text = mergeLines(a, b);
  else if (kind === "markdown") text = mergeSections(a, b);
  else if (kind !== "text") {
    const pin = templatePin(b);
    // A new root script needs its package and a new lockfile, so a person or the update tool adds it
    const gaps = path === "package.json" || (WORKFLOW_FILE.test(path) && pin === undefined) ? [] : dataGaps(templateData(path, a, has), ownData(path, b), "", []).filter((gap) => gap.state === "missing");
    if (gaps.length > 0) {
      const options = { keepSourceTokens: false } as const;
      const document = parseDocument(b, options);
      // The index of a list entry comes from the data with no part of the template only, so the source has the same parts
      const source = sharedDocument(path, pin === undefined ? a : pinWorkflow(a, pin), has);
      const added = gaps.filter((gap) => addPart(document, source, gap.keys)).length;
      if (added > 0) text = kind === "json" ? `${JSON.stringify(document.toJS(), null, 2)}\n` : document.toString({ lineWidth: 0, flowCollectionPadding: false });
    }
  }
  let left = templateGaps(path, a, text, has);
  // The jobs of a workflow name each other. With one part at an old value, a new `if` can read a job that is not in `needs`.
  if (left.length > 0 && WORKFLOW_FILE.test(path)) {
    text = b;
    left = templateGaps(path, a, b, has);
  }
  return { text: own.includes("\r\n") ? text.replace(/\n/g, "\r\n") : text, left };
}

/** This function gives the document of a file of the template, with only the jobs, the needs and the steps that another repository has. */
function sharedDocument(path: string, text: string, has: HasFile): Document {
  const document = parseDocument(text);
  if (!WORKFLOW_FILE.test(path)) return document;
  const data = document.toJS() as { jobs?: Record<string, { needs?: unknown; steps?: unknown }> };
  const shared = sharedWorkflow(data, has) as typeof data;
  for (const [name, job] of Object.entries(data.jobs ?? {})) {
    const kept = shared.jobs?.[name];
    if (kept === undefined) {
      document.deleteIn(["jobs", name]);
      continue;
    }
    if (Array.isArray(job.needs)) {
      const needs = new Set(kept.needs as unknown[]);
      for (let index = job.needs.length - 1; index >= 0; index -= 1) if (!needs.has(job.needs[index])) document.deleteIn(["jobs", name, "needs", index]);
    }
    if (Array.isArray(job.steps)) for (let index = job.steps.length - 1; index >= 0; index -= 1) if (templateOnly(job.steps[index])) document.deleteIn(["jobs", name, "steps", index]);
  }
  return document;
}
