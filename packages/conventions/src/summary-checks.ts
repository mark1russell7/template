/**
 * The summary checks of a gate and the rules that name them. The script `scripts/workflows/ruleset-ci-ok.ts` (the
 * daily run of `rulesets.yml`) and the rule `summary-check-required` (the conventions check in a pull request) both use
 * these functions, so a pull request and the daily run give the same answer. The script re-exports them.
 */

/** The summary check that each repository has: the job `CI OK` of the workflow `ci.yml`. */
export const CHECK = "CI OK";

/** The name of a summary job: one word or more, the first with a capital letter, then " OK" ("Joint bench OK"). */
export const SUMMARY: RegExp = /^[A-Z][A-Za-z0-9]*( [A-Za-z0-9]+)* OK$/;

/**
 * This function gives the summary check of a job name: the name itself, or the check that an expression gives. A job can
 * have the name of the check only for a full run, for example `${{ inputs.only != '' && 'Cells part' || 'Cells OK' }}`.
 * Then the check is the one text of the expression with the form `<Name> OK`. Another name gives undefined.
 */
export function summaryNameOf(name: string): string | undefined {
  if (!name.includes("${{")) return SUMMARY.test(name) ? name : undefined;
  if (!/^\$\{\{[^}]*\}\}$/.test(name)) return undefined;
  const checks = new Set([...name.matchAll(/'([^']*)'/g)].map((match) => match[1] ?? "").filter((text) => SUMMARY.test(text)));
  return checks.size === 1 ? [...checks][0] : undefined;
}

/**
 * The summary checks that no ruleset needs, for each repository, with the reason. A speed gate can read red from the
 * noise of a shared runner. A ruleset that names a speed gate can then block a pull request with no fault in its code.
 * A bench that fails only when it cannot end is not a speed gate, so it can be necessary in the ruleset.
 * The check names each one in its report, so a person sees it. A pull request adds a line here, with its reason.
 */
export const OPTIONAL: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  "mark1russell7/algebra": { "Bench integer OK": "a speed gate" },
  "mark1russell7/client": { "MongoDB speed OK": "a speed gate" },
  "mark1russell7/otel-ts": { "Measure CPU OK": "a speed gate", "Measure profiles OK": "a size reading, not a gate" },
};

/**
 * This function gives the summary checks that the ruleset must name ("CI OK" first), and the ones that no rule of the
 * branch names. A check in `optional` is not wanted: it goes to `optional` with its reason, also when a rule names it.
 */
export function missingChecks(
  passed: ReadonlySet<string>,
  required: readonly string[],
  optional: Readonly<Record<string, string>> = {},
): { wanted: string[]; missing: string[]; optional: string[] } {
  const sorted = [...passed].sort((a, b) => (a === CHECK ? -1 : b === CHECK ? 1 : a.localeCompare(b)));
  const isOptional = (c: string): boolean => c !== CHECK && Object.hasOwn(optional, c);
  const wanted = sorted.filter((c) => !isOptional(c));
  return {
    wanted,
    missing: wanted.filter((c) => !required.includes(c)),
    optional: sorted.filter(isOptional).map((c) => `${c} (${optional[c]})`),
  };
}
