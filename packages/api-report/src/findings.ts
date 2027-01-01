/**
 * The findings of the TypeScript checker in the declarations of a report, by their effect on the semver gate.
 *
 * The gate puts the declarations of a report into a module of source, because the checks of the gate are
 * source. A user of the package reads the same declarations from a `.d.ts` file. The checker has rules for
 * source that it does not apply to a `.d.ts` file. A finding of such a rule tells nothing about the API.
 *
 * Each other finding is an error. The checker gives the type `any` or an empty type to a part that it cannot
 * read, and `any` fits each type. Thus a comparison after such an error can hide a break.
 */

/**
 * The effect of a finding on the comparison:
 * - `note`: no type changes, so the comparison continues, and the output shows the finding.
 * - `unknown`: a type of the declaration can be unknown. No change that uses the declaration gets a verdict.
 * - `whole`: the finding can change a type outside its declaration. No change gets a verdict.
 */
export type FindingRole = "note" | "unknown" | "whole";

/**
 * The codes that are only notes, each with the reason why it changes no type. A code that is not in this
 * list is an error. A new code needs a case in `semver.test.ts`, which proves three facts:
 * - The checker gives the code for source and not for a `.d.ts` file.
 * - A break next to the finding is still a break.
 * - An equal type next to the finding still fits.
 */
export const NOTE_CODES: Readonly<Record<number, string>> = {
  2842: "The new name of a field in the pattern of a parameter is only a name in the text. The type of the parameter comes from its annotation, so no type changes.",
};

/** The codes of a limit of the checker, each with its reason. The checker stops the work on a type at the limit, and it can keep the result for a different declaration. */
export const LIMIT_CODES: Readonly<Record<number, string>> = {
  2321: "The comparison of two types is too deep.",
  2589: "The type of an instantiation is too deep.",
  2590: "A union type has too many members.",
};

/** This function gives the role of the finding with the code `code`, for example 2842. The codes below 2000 are syntax errors: the text after one of them can be lost. */
export function findingRole(code: number): FindingRole {
  if (code < 2000 || Object.hasOwn(LIMIT_CODES, code)) return "whole";
  return Object.hasOwn(NOTE_CODES, code) ? "note" : "unknown";
}
