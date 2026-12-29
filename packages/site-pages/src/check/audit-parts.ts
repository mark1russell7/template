// The parts of the site check that a workflow or its script starts from a checkout with no install. The site audit reads
// the blocks with no scroll cue, and the reports write Markdown tables. So this file imports only types.
import type { Measure } from "./measure.ts";

/** A view narrower than this width in CSS pixels is a phone. */
export const PHONE_WIDTH = 768;

/** A code block or a table that goes out of view on a phone with no scroll cue that shows. */
export interface ScrollGap {
  page: string;
  /** The box that scrolls. */
  box: string;
  /** The code block or the table. */
  element: string;
  /** The smallest width of a view with the gap, in CSS pixels. */
  width: number;
  /** True when the box has the class `scroll-cue`, but the served CSS gives it no animation and no shade. */
  deadCue: boolean;
}

/** The parts of a view that `scrollGaps` reads. */
export interface CutView {
  readonly page: string;
  readonly width: number;
  readonly measure?: Pick<Measure, "cut"> | undefined;
}

/**
 * This function gives each code block and each table of a check that goes out of view on a phone with no cue that shows.
 * It gives each block one time, also when more views (widths and schemes) find it. The site audit fails on a gap.
 */
export function scrollGaps(result: { readonly views: readonly CutView[] }): ScrollGap[] {
  const gaps = new Map<string, ScrollGap>();
  for (const view of result.views) {
    if (view.width >= PHONE_WIDTH) continue;
    for (const cut of view.measure?.cut ?? []) {
      if (cut.kind === "clip") continue;
      const key = JSON.stringify([view.page, cut.box, cut.element]);
      const seen = gaps.get(key);
      if (seen === undefined) gaps.set(key, { page: view.page, box: cut.box, element: cut.element, width: view.width, deadCue: cut.deadCue === true });
      else if (view.width < seen.width) seen.width = view.width;
    }
  }
  return [...gaps.values()];
}

/** This function makes a text safe for a cell of a Markdown table. It escapes `\`, `|`, `<` and `>`. It changes each new line to a space. */
export function cell(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\r?\n/g, " ");
}
