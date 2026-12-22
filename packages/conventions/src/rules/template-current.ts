/**
 * The rule `template-current`: each file that the stamp gave to the repository has each part of the file of the template.
 * The template is at the commit of the version of this package.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { mergeTemplate, templateGaps, templatePin, type TemplateGap } from "../template-current.ts";
import { templateTexts } from "../template-files.ts";
import { pinWorkflow } from "../pin-workflow.ts";
import type { Break, Edit, Rule } from "../rule.ts";

/** The most places that the message of a break names. */
const MAX_PLACES = 8;

/** The name of the root package of the template, which is the home of the files. */
const TEMPLATE_ROOT = "template-monorepo";

/** This function gives a list of places as text, with the count of the places that it leaves out. */
function placesText(gaps: readonly TemplateGap[]): string {
  const shown = gaps.slice(0, MAX_PLACES).map((gap) => `${gap.place}${gap.state === "differs" ? " (differs)" : ""}`);
  const more = gaps.length - shown.length;
  return `${shown.join(", ")}${more > 0 ? ` and ${String(more)} more` : ""}`;
}

/** This function makes the rule with the texts of the template. The tests give their own texts. */
export function templateCurrentRule(texts: () => Readonly<Record<string, string>> = templateTexts): Rule {
  return {
    id: "template-current",
    title: "Each file that the stamp gives (`TEMPLATE_FILES`) has each part of the file of the template. The parts that the repository adds do not count.",
    reason:
      "The stamp copies the files of the template one time, at the first commit of a repository. After that, no check told a repository of a new section, job or script of the template. On 2026-11-08, none of 38 repositories had all the files, and one guide did not have the section that tells where code lives.",
    fix: "Start `conventions fix --rule template-current`: it adds the missing sections, keys and lines. Then examine each value that differs. To keep a choice of the repository, give its place in the option `own`.",
    sources: [
      { repo: "template", rule: "stamp --check", doc: "scripts/stamp/stamp.ts" },
      { repo: "private", rule: "stamp-sync", doc: "a decision of 2026-11-08: one compare of the parts, after a read of 38 repositories with old files" },
    ],
    options: {
      own: {
        type: "strings",
        default: [],
        description: 'The places that the repository keeps as they are: `<file>` for a whole file, or `<file>#<place>` for one place and each place under it, for example `.github/workflows/ci.yml#jobs.site`.',
      },
    },
    // The day does not apply while `decide` gives a reason: an update of this package brings a new text of the template
    // to each repository at one time, so a break only warns
    failsFrom: "2027-01-31",
    decide: () => "The rule only warns, because each update of this package can bring a new part of the template.",
    check(context, options) {
      if (context.rootPackage.manifest["name"] === TEMPLATE_ROOT) return { skipped: "This repository is the template, the home of the files." };
      const own = options["own"] as readonly string[];
      const kept = (file: string, place: string): boolean =>
        own.some((entry) => entry === file || entry === `${file}#${place}` || [".", "["].some((next) => `${file}#${place}`.startsWith(`${entry}${next}`) && entry.includes("#")));
      const has = (path: string): boolean => existsSync(join(context.root, path));
      const read = (path: string): string => readFileSync(join(context.root, path), "utf8");
      const all = texts();
      const workflows = Object.keys(all).filter((path) => path.startsWith(".github/workflows/") && has(path));
      const pin = workflows.map((path) => templatePin(read(path))).find((sha) => sha !== undefined);
      const breaks: Break[] = [];
      for (const [file, text] of Object.entries(all)) {
        if (own.includes(file)) continue;
        if (!has(file)) {
          const workflow = file.startsWith(".github/workflows/");
          const after = workflow ? (pin === undefined ? undefined : pinWorkflow(text, pin)) : text;
          breaks.push({ file, message: `The template gives ${file} to each repository, and this repository does not have it.`, ...(after === undefined ? {} : { edits: [{ file, before: "", after }] }) });
          continue;
        }
        const before = read(file);
        let gaps: readonly TemplateGap[];
        let edits: readonly Edit[] = [];
        try {
          gaps = templateGaps(file, text, before, has).filter((gap) => !kept(file, gap.place));
          if (gaps.some((gap) => gap.state === "missing") && !own.some((entry) => entry.startsWith(`${file}#`))) {
            const merged = mergeTemplate(file, text, before, has);
            if (merged.text !== before) edits = [{ file, before, after: merged.text }];
          }
        } catch (error) {
          breaks.push({ file, message: `The file does not parse, so the rule cannot compare it: ${error instanceof Error ? error.message : String(error)}` });
          continue;
        }
        if (gaps.length > 0) breaks.push({ file, message: `The file does not have these parts of the template: ${placesText(gaps)}.`, ...(edits.length > 0 ? { edits } : {}) });
      }
      return breaks;
    },
  };
}

export const templateCurrent: Rule = templateCurrentRule();
