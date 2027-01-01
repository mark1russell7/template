/**
 * The checks of `site-pages check` and `site-pages nav`, each with its day. A new version of this package reaches each
 * repository through an update pull request. A new check that fails at once blocks that pull request in each repository
 * that breaks it. Thus a new check warns first, as a new rule of `@mark1russell7/conventions` does.
 *
 * A check with a mode field (`bareErrors`, `textLayout`, `mainText`, `contrast`, `oneBar`, `nullText`)
 * fails only when a site asks for it. A size budget and a budget of a first screen are also a choice of the site. They need no day.
 * Four mode fields have a day of their own, and from that day their default is `fail`. The field `noScript` has
 * `NO_SCRIPT_FAILS_FROM`, `labels` has `LABELS_FAILS_FROM`, `notFound` has `NOT_FOUND_FAILS_FROM`, and `wideFont` has
 * `WIDE_FONT_FAILS_FROM`.
 */

/** The id of a check. A new measure is a new check: it gets its own id. */
export type CheckId =
  | "page-opens"
  | "island"
  | "width"
  | "width-390"
  | "text-shown"
  | "text-layout"
  | "main-text"
  | "no-script"
  | "labels"
  | "contrast"
  | "one-bar"
  | "null-text"
  | "first-screen"
  | "probe"
  | "bare-errors"
  | "wide-font"
  | "offline"
  | "exception"
  | "console-error"
  | "security"
  | "request-failed"
  | "http-status"
  | "nav-reach"
  | "nav-clicks"
  | "nav-status"
  | "nav-home"
  | "nav-bar"
  | "nav-bar-repeat"
  | "nav-new-tab"
  | "nav-click"
  | "nav-depth"
  | "nav-bar-width"
  | "nav-bar-cover";

/** One check. */
export interface CheckKind {
  /** What a problem of the check tells, in one sentence. */
  readonly title: string;
  /**
   * The first day (`YYYY-MM-DD`, UTC) on which a problem of the check fails the command. Before that day, the problem is a
   * warning: the output shows it, and the command passes. Each new check gives this field, a day at least 14 days
   * after its release (`RULE_WARN_DAYS` of `@mark1russell7/conventions`).
   */
  readonly failsFrom?: string;
}

/** The checks by id. */
export type CheckKinds = Readonly<Record<CheckId, CheckKind>>;

/** Each check of the two commands. Each problem of a command names one of these ids. */
export const CHECKS: CheckKinds = {
  "page-opens": { title: "The page does not open, or the browser does not answer." },
  island: { title: "An island of the page does not start." },
  width: { title: "The page is wider than the screen, or a box cuts its content." },
  "width-390": { title: "The page is wider than a common phone, or a box cuts its content there.", failsFrom: "2027-01-25" },
  "text-shown": { title: "The page shows no text." },
  "text-layout": { title: "A text is past the left edge, on a text, or cut." },
  "main-text": { title: "The page shows no main element, or its main element shows no text." },
  "no-script": { title: "The HTML of the page has no h1 or too little text for a reader with no script." },
  labels: { title: "The label of a control leaves out its visible text." },
  contrast: { title: "A text has too little contrast to its background." },
  "one-bar": { title: "The page has no bar at its top, or more than one." },
  "null-text": { title: "The page shows the word null or undefined." },
  "first-screen": { title: "The count of the first screen failed." },
  probe: { title: "A check of the probe of the site failed." },
  "bare-errors": { title: "The page shows an error text outside an error view." },
  "wide-font": { title: "The page fits only by the width of its fonts." },
  offline: { title: "The service worker does not keep the page." },
  exception: { title: "The page has an exception that no code catches." },
  "console-error": { title: "The page writes a console error." },
  security: { title: "The browser refuses a part of the page by a security rule." },
  "request-failed": { title: "A request of the page failed." },
  "http-status": { title: "A request of the page gets an error status." },
  "nav-reach": { title: "No chain of links from home reaches a page of the sitemap." },
  "nav-clicks": { title: "A page is too many clicks from home." },
  "nav-status": { title: "A link goes to a page with an error status." },
  "nav-home": { title: "A page shows no link back to home." },
  "nav-bar": { title: "A page has no site bar." },
  "nav-bar-repeat": { title: "The header of a page repeats a link of the site bar." },
  "nav-new-tab": { title: "A link of the site opens a new tab." },
  "nav-click": { title: "A click on a link does not show its page." },
  "nav-depth": { title: "At one of the two widths, a page is too many clicks from home, or no link that a reader can open reaches it.", failsFrom: "2027-01-18" },
  "nav-bar-width": { title: "The site bar goes past the right edge of the screen.", failsFrom: "2027-01-18" },
  "nav-bar-cover": { title: "The site bar covers a control of the page, or the page covers a link of the bar.", failsFrom: "2027-01-25" },
};

/** One problem with the id of its check. */
export interface Finding {
  readonly id: CheckId;
  readonly text: string;
}

/** The day and the checks that decide if a problem is a warning. */
export interface CheckDays {
  /** The day of the check (`YYYY-MM-DD`, UTC). The default is the day of the clock. */
  readonly today?: string | undefined;
  /** The checks with their days. The default is `CHECKS`. */
  readonly checks?: CheckKinds | undefined;
}

/** This function splits findings into the problems that fail the command and the warnings before the day of their check. It gives each text one time. */
export function splitFindings(findings: readonly Finding[], days: CheckDays = {}): { problems: string[]; warnings: string[] } {
  const today = days.today ?? new Date().toISOString().slice(0, 10);
  const problems = new Set<string>();
  const warnings = new Set<string>();
  for (const { id, text } of findings) {
    const { failsFrom } = (days.checks ?? CHECKS)[id];
    if (failsFrom !== undefined && today < failsFrom) warnings.add(`${text} (a warning: the check ${id} fails from ${failsFrom})`);
    else problems.add(text);
  }
  return { problems: [...problems], warnings: [...warnings] };
}
