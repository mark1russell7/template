/**
 * The kinds of failure of the commands `check`, `update` and `semver`, each with its day. A new version of this package
 * reaches each repository through an update pull request. A new check that fails at once blocks that pull request in each
 * repository that breaks it. Thus a new kind warns first, as a new rule of `@mark1russell7/conventions` does.
 */

/** One kind of failure. */
export interface FailureKind {
  /** What is wrong, in one sentence. */
  readonly title: string;
  /**
   * The first day (`YYYY-MM-DD`, UTC) on which a failure of this kind fails the command. Before that day, the failure is a
   * warning: the output shows it, and the command passes. Each new kind gives this field, a day at least 14 days after its
   * release (`RULE_WARN_DAYS` of `@mark1russell7/conventions`).
   */
  readonly failsFrom?: string;
  /**
   * The field of `apiReport` that turns the kind on. An update of this package cannot give such a failure to a repository,
   * because the repository sets the field itself. Thus the kind needs no day.
   */
  readonly onlyWith?: "undocumented";
}

/** The id of a kind of failure. */
export type FailureId =
  | "report-changed"
  | "report-missing"
  | "report-stale"
  | "package-error"
  | "page-missing"
  | "page-reference"
  | "page-names"
  | "doc-missing"
  | "doc-limit"
  | "bump-too-small"
  | "bump-error";

/** The kinds of failure by id. */
export type FailureKinds = Readonly<Record<FailureId, FailureKind>>;

/** Each kind of failure. Each failure of a command names one of these ids. */
export const FAILURE_KINDS: FailureKinds = {
  "report-changed": { title: "The report differs from the built .d.ts files." },
  "report-missing": { title: "The package has no report." },
  "report-stale": { title: "A report is of a package that the command does not read." },
  "package-error": { title: "The command did not make the report." },
  "page-missing": { title: "A page of the API does not exist." },
  "page-reference": { title: "The page of each export differs from the report." },
  "page-names": { title: "A name on a page is not a name of the report." },
  "doc-missing": { title: "More exports than the limit have no doc comment.", onlyWith: "undocumented" },
  "doc-limit": { title: "The limit of the exports with no doc comment is too high.", onlyWith: "undocumented" },
  "bump-too-small": { title: "The version bump is too small for the change of the API." },
  "bump-error": { title: "The command did not check the version bump." },
};

/** The day and the kinds that decide if a failure is a warning. */
export interface FailureDays {
  /** The day of the check (`YYYY-MM-DD`, UTC). The default is the day of the clock. */
  readonly today?: string;
  /** The kinds with their days. The default is `FAILURE_KINDS`. */
  readonly kinds?: FailureKinds;
}

/** This function gives the day from which a kind fails the command, when that day is not here yet. Else it gives undefined. */
export function warnsUntil(id: FailureId, days: FailureDays = {}): string | undefined {
  const { failsFrom } = (days.kinds ?? FAILURE_KINDS)[id];
  const today = days.today ?? new Date().toISOString().slice(0, 10);
  return failsFrom !== undefined && today < failsFrom ? failsFrom : undefined;
}

/** This function gives the text of a warning with its day. */
export const warningText = (text: string, failsFrom: string): string => `${text} It fails from ${failsFrom}.`;
