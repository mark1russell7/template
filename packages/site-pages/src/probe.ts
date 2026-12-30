/**
 * The types of the helpers that the site check gives to a probe (`site-pages check --probe`). The module has types only.
 * A TypeScript probe takes the helpers that it uses with two lines, and the check removes both before it runs the probe:
 *
 * ```ts
 * import type { ProbeHelpers } from "@mark1russell7/site-pages/probe";
 * declare const { check, until, $ }: ProbeHelpers;
 * ```
 *
 * The names stay in the file of the probe, so the other files of the site do not see a global `type` or `check`. The import
 * makes the file a module, so the probe needs no line `export {};`.
 */

/** The target of a trusted input: a selector, an element or a point in CSS pixels. */
export type PointerTarget = string | Element | { readonly x: number; readonly y: number };

/** The helpers of a probe. The function `probeExpression` of the site check defines each of them in the page. */
export interface ProbeHelpers {
  /** This function records a check with a name, and gives its result. A false `ok` fails the check, and `detail` tells the reason. */
  readonly check: (name: string, ok: unknown, detail?: unknown) => boolean;
  /** This function waits for a time in milliseconds. */
  readonly wait: (ms: number) => Promise<void>;
  /**
   * This function waits until `fn` gives a true value, and gives that value. After `ms` milliseconds (the default is 5000) it
   * gives the last value, which is false.
   */
  readonly until: <T>(fn: () => T | Promise<T>, ms?: number) => Promise<T>;
  /** This function gives the first element of a selector, or `null`. Name a type for an element that is not an `HTMLElement`. */
  readonly $: <E extends Element = HTMLElement>(selector: string) => E | null;
  /** This function gives all elements of a selector. */
  readonly $$: <E extends Element = HTMLElement>(selector: string) => E[];
  /** This function writes a text into a field and sends the events `input` and `change`. It throws when the page has no such element. */
  readonly type: (target: string | Element, text: string) => void;
  /** This function clicks an element with an event of the script, which does not move the focus. It throws when the page has no such element. */
  readonly click: (target: string | Element) => void;
  /**
   * This function gives the button with a text in an area, for example `click(button("#presets", "A quote"))`. The area is a
   * selector or an element, and a selector can match more than one area. A run of spaces in a text counts as one space. The
   * function throws when the area has no such button, and the error names the buttons of the area.
   */
  readonly button: (within: string | Element, text: string) => HTMLButtonElement;
  /** The trusted input of a mouse. Each call waits until the browser has handled the input, and it fails when another element covers the target. */
  readonly mouse: {
    readonly move: (target: PointerTarget) => Promise<void>;
    readonly down: (target: PointerTarget) => Promise<void>;
    readonly up: (target: PointerTarget) => Promise<void>;
    readonly click: (target: PointerTarget) => Promise<void>;
  };
  /** The trusted input of one finger. The calls wait and fail as the calls of `mouse`. */
  readonly touchscreen: {
    readonly tap: (target: PointerTarget) => Promise<void>;
  };
}
