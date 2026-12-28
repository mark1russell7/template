/// <reference lib="dom" />
/**
 * The small helpers of a page in the browser: the element helpers, the element lookup, the theme
 * button, the copy button and the build stamp. It also has a radio group with one focus stop,
 * and the state of the offline copy of the site.
 * This module imports no Node.js module, so a site can bundle it. Import it from
 * `@mark1russell7/site-pages/chrome`, because the package root also has Node.js code.
 */

/**
 * The states of the offline copy:
 * - `none`: the browser has no service worker, so the site has no offline copy.
 * - `outside`: the page is outside the scope of the worker, for example the address of the home with no slash at its end.
 * - `saving`: the worker keeps the files. The copy is not complete.
 * - `ready`: an active worker kept each file. The site opens with no network.
 * - `failed`: the browser refused the worker, or the worker did not keep each file.
 * - `gone`: the worker removed the offline copy and its registration. The next visit goes to the network only.
 */
export const OFFLINE_STATES: readonly ["none", "outside", "saving", "ready", "failed", "gone"] = ["none", "outside", "saving", "ready", "failed", "gone"];

/** A state of the offline copy. */
export type OfflineState = (typeof OFFLINE_STATES)[number];

/** The event on `window` at each change of the state. Its `detail` is the state. */
export const OFFLINE_EVENT = "site-offline";

/** The attribute of the root element with the current state, so a style can show it. */
export const OFFLINE_ATTRIBUTE = "data-offline";

/**
 * The type of the message that the worker posts to each open page of its scope when it decides about the offline copy. The register
 * script sends the same name as an event on `window`, with the record as its `detail`.
 */
export const OFFLINE_FORGET_EVENT = "site-offline-forget";

/**
 * What the worker did:
 * - `forget`: the home page gave a final status again after the grace time. The worker removed each cache of its base and its registration.
 * - `retire`: the retire worker took the place of the old worker. It removed each cache of its scope and its registration.
 * - `hold`: the home page gave a final status, but the worker kept the copy. The grace time is not over, so a short fault of a deploy does not delete the copy.
 */
export type OfflineForgetAction = "forget" | "retire" | "hold";

/** The record that the worker posts for each `forget`, `retire` and `hold`. */
export interface OfflineForgetRecord {
  readonly type: typeof OFFLINE_FORGET_EVENT;
  readonly action: OfflineForgetAction;
  /** The path of the scope of the worker, for example `/site/`. */
  readonly scope: string;
  /** The status of the home page that caused the action. The `retire` action has none. */
  readonly status?: number | undefined;
  /** The number of caches that the action removed. A `hold` removes none. */
  readonly caches: number;
}

/** A child of `h`: a node or a text. The values `null`, `undefined` and `false` give no child. */
export type Child = Node | string | null | undefined | false;

/** The value of an attribute of `h`. The value `true` gives an empty attribute. */
export type AttributeValue = string | number | boolean | null | undefined;

/**
 * This function makes an element with attributes and children. An attribute with the value
 * `false`, `null` or `undefined` is not set. The attribute `class` sets the class name.
 */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Readonly<Record<string, AttributeValue>> = {},
  ...children: readonly (Child | readonly Child[])[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  return fill(el, attrs, children, (value) => {
    el.className = value;
  });
}

/** The namespace of the SVG elements. */
const SVG_NS = "http://www.w3.org/2000/svg";

/**
 * This function makes an SVG element with attributes and children, with the rules of `h`. The
 * attribute `class` sets the attribute `class`, because the class name of an SVG element is
 * read-only.
 */
export function svg<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Readonly<Record<string, AttributeValue>> = {},
  ...children: readonly (Child | readonly Child[])[]
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  return fill(el, attrs, children, (value) => {
    el.setAttribute("class", value);
  });
}

/** This function sets the attributes and adds the children of an element of `h` or `svg`. */
function fill<E extends Element>(
  el: E,
  attrs: Readonly<Record<string, AttributeValue>>,
  children: readonly (Child | readonly Child[])[],
  setClass: (value: string) => void,
): E {
  for (const [name, value] of Object.entries(attrs)) {
    if (value === false || value === null || value === undefined) continue;
    if (name === "class") setClass(String(value));
    else el.setAttribute(name, value === true ? "" : String(value));
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child);
  }
  return el;
}

/**
 * This function gives the element with the ID. The page has each ID that the code asks for. Thus
 * a missing ID is an error of the page, and the function throws an `Error`.
 */
export function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (el === null) throw new Error(`The page has no element "${id}".`);
  return el as T;
}

/** The themes of the theme button, in the sequence of the clicks. `auto` follows the setting of the system. */
export const THEMES: readonly ["auto", "light", "dark"] = ["auto", "light", "dark"];

/** A theme of the page. */
export type Theme = (typeof THEMES)[number];

/** This function reads a theme from a text, for example a stored value. A value that is not `light` or `dark` gives `auto`. */
export function parseTheme(value: string | null | undefined): Theme {
  return value === "light" || value === "dark" ? value : "auto";
}

/** This function gives the theme after `theme` in the sequence of the clicks: auto, light, dark, then auto. */
export function followingTheme(theme: Theme): Theme {
  return THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length] ?? "auto";
}

/**
 * This function gives the theme of the page from the attribute `data-theme` of the `html` element.
 * Without the attribute, or with another value, the theme is `auto`.
 */
export function currentTheme(): Theme {
  return parseTheme(document.documentElement.dataset["theme"]);
}

/** This function sets the attribute `data-theme` of the `html` element. The theme `auto` removes the attribute. */
export function setThemeAttribute(theme: Theme): void {
  const root = document.documentElement;
  if (theme === "auto") delete root.dataset["theme"];
  else root.dataset["theme"] = theme;
}

/**
 * This function sets the theme of the page, and keeps it in `localStorage` under `storageKey`.
 * The theme `auto` removes the attribute `data-theme` and the stored value.
 */
export function applyTheme(theme: Theme, storageKey: string): void {
  setThemeAttribute(theme);
  try {
    if (theme === "auto") localStorage.removeItem(storageKey);
    else localStorage.setItem(storageKey, theme);
  } catch {
    // A browser with no storage keeps the theme until the page closes.
  }
}

/** This function sets the next theme after the current theme (auto, light, dark, auto), and gives it. */
export function nextTheme(storageKey: string): Theme {
  const next = followingTheme(currentTheme());
  applyTheme(next, storageKey);
  return next;
}

/**
 * This function gives the name of a theme button that shows "Theme: auto", "Theme: light" or "Theme: dark". The name starts
 * with that text, so a person who controls the page by voice can say the text that the button shows.
 */
export function themeButtonName(theme: Theme): string {
  return `Theme: ${theme}. Select to change.`;
}

/**
 * This function makes a theme button. Each click sets the next theme. The text of the button is
 * "Theme: auto", "Theme: light" or "Theme: dark", and its `aria-label` is `themeButtonName` of the same theme.
 *
 * @remarks Before the first paint, a script in the `head` of the page reads `storageKey` from
 * `localStorage` and sets `data-theme`. Thus a dark page does not show white for a moment. The
 * plugin `siteShell` of the entry `./vite` adds that script.
 */
export function setupTheme(button: HTMLButtonElement, storageKey: string): void {
  const show = (theme: Theme): void => {
    button.textContent = `Theme: ${theme}`;
    button.setAttribute("aria-label", themeButtonName(theme));
  };
  show(currentTheme());
  button.addEventListener("click", () => show(nextTheme(storageKey)));
}

/**
 * This function gives a search button a name with its word and its shortcut keys, for example "Search Ctrl K". A button that
 * shows its keys in `kbd` elements, for example the search button of Starlight, has the name "Search" without this function. The
 * name then leaves out a part of the visible text. The function also puts a space before each `kbd`, so the keys are
 * separate words. A button with no text keeps its label. A second call changes nothing.
 *
 * @remarks Use it after the script that shows the keys. The search of Starlight does that in an inline script.
 */
export function setupSearchButton(button: HTMLElement): void {
  const keys = [...button.querySelectorAll("kbd")];
  for (const key of keys) {
    const before = key.previousSibling;
    if (before !== null && !/\s$/.test(before instanceof Element ? "" : (before.textContent ?? ""))) key.before(" ");
  }
  const words = button.cloneNode(true) as HTMLElement;
  for (const part of words.querySelectorAll("kbd, svg")) part.remove();
  // An outer `kbd` has the keys as its children, so only the inner elements give a key
  const one = (text: string): string => text.replace(/\s+/g, " ").trim();
  const shown = one(keys.filter((key) => key.querySelector("kbd") === null).map((key) => key.textContent).join(" "));
  const label = one(button.getAttribute("aria-label") ?? "");
  // With no visible word, the label gives the word. After an earlier call, the label already has the keys at its end
  const word = one(words.textContent) || (shown !== "" && label.endsWith(shown) ? label.slice(0, -shown.length) : label);
  const name = one(`${word} ${shown}`);
  if (name !== "") button.setAttribute("aria-label", name);
}

/** The data of a build: `siteShell` writes it, and `showBuild` shows it. */
export interface BuildInfo {
  /** The first 7 characters of the commit, or `local` for a build outside CI. */
  readonly sha: string;
  /** The date of the build, as `YYYY-MM-DD`. */
  readonly date: string;
  /** The version of the package. A site without a version does not set it. */
  readonly version?: string | undefined;
}

/**
 * This function shows the version and the build of the site in an element. The text is "Version
 * 1.2.3, build abc1234 of 2026-11-03", and the commit is a link to GitHub. A build with no version
 * starts with "Build", and a local build has no link.
 *
 * @param repository - The repository as "owner/name".
 */
export function showBuild(element: HTMLElement, build: BuildInfo, repository: string): void {
  const commit = build.sha === "local" ? "local" : h("a", { href: `https://github.com/${repository}/commit/${build.sha}` }, build.sha);
  element.append(build.version === undefined ? "Build " : `Version ${build.version}, build `, commit, ` of ${build.date}`);
}

/**
 * This function copies a text to the clipboard, and gives `true` when the copy is done. It uses
 * the Clipboard API. When that API is not available or refuses, it uses `document.execCommand`.
 */
export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // An insecure page has no Clipboard API, and a browser can refuse the copy. The old command is the fallback.
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.append(area);
    area.select();
    try {
      return document.execCommand("copy");
    } finally {
      area.remove();
    }
  } catch {
    return false;
  }
}

/** The options of `copyText`. */
export interface CopyTextOptions {
  /** The text of the button after a copy. The default is "Copied". */
  readonly copied?: string;
  /** The text of the button after a failure. The default is "Copy failed". */
  readonly failed?: string;
  /** The time in milliseconds until the button shows its label again. The default is 1600. */
  readonly ms?: number;
}

/** The label of each button that shows a result of `copyText`, and the timer that shows the label again. */
const copyResults = new WeakMap<HTMLButtonElement, { readonly label: string | null; readonly timer: number }>();

/**
 * This function copies a text to the clipboard with `copyToClipboard`. The button tells the result
 * for a short time, then it shows its label again. The function gives the result of the copy.
 *
 * A press while the button shows a result copies again and starts the time again. The button keeps its first label,
 * so a second press does not make the result text the label.
 */
export async function copyText(button: HTMLButtonElement, text: string, options: CopyTextOptions = {}): Promise<boolean> {
  const before = copyResults.get(button)?.label ?? button.textContent;
  const ok = await copyToClipboard(text);
  const shown = copyResults.get(button);
  const label = shown ? shown.label : before;
  if (shown) window.clearTimeout(shown.timer);
  button.textContent = ok ? (options.copied ?? "Copied") : (options.failed ?? "Copy failed");
  const timer = window.setTimeout(() => {
    copyResults.delete(button);
    button.textContent = label;
  }, options.ms ?? 1600);
  copyResults.set(button, { label, timer });
  return ok;
}

/** The arrow keys of a group: left and right, up and down, or the four arrows. */
export type RovingAxis = "horizontal" | "vertical" | "both";

const ROVING_STEPS: Readonly<Record<RovingAxis, Readonly<Record<string, number>>>> = {
  horizontal: { ArrowRight: 1, ArrowLeft: -1 },
  vertical: { ArrowDown: 1, ArrowUp: -1 },
  both: { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 },
};

/**
 * This function gives the index of the next item after an arrow key, in a group of `count` items. The index
 * wraps at each end. A key that is not an arrow of the axis gives `undefined`, and so does an empty group. An
 * index outside the group goes to the first item on a step forward, and to the last item on a step back.
 */
export function rovingIndex(key: string, index: number, count: number, axis: RovingAxis = "both"): number | undefined {
  const step = ROVING_STEPS[axis][key];
  if (step === undefined || count <= 0) return undefined;
  if (!Number.isInteger(index) || index < 0 || index >= count) return step > 0 ? 0 : count - 1;
  return (index + step + count) % count;
}

/** A choice of a `Segmented` control. */
export interface Choice<T extends string> {
  /** The value of the choice. */
  readonly value: T;
  /** The text of the button. */
  readonly label: string;
  /** The tooltip and the accessible name of the button. Without it, the button has neither. */
  readonly title?: string;
}

/**
 * A group of radio buttons with one focus stop. The selected button has `tabIndex` 0, and the others have -1.
 * The arrow keys select the next button, with a wrap at each end, and move the focus to it. The container keeps
 * its own role and label, for example `role="radiogroup"` in the HTML.
 */
export class Segmented<T extends string> {
  private readonly buttons: readonly HTMLButtonElement[];
  private readonly choices: readonly Choice<T>[];
  private readonly onChange: (value: T) => void;
  private current: T;

  /**
   * This constructor puts one button for each choice into the container, in place of its children. The listener
   * gets each change by a click or a key, and no event for the choice that is already selected.
   */
  constructor(container: HTMLElement, choices: readonly Choice<T>[], current: T, onChange: (value: T) => void, axis: RovingAxis = "both") {
    this.choices = choices;
    this.current = current;
    this.onChange = onChange;
    this.buttons = choices.map((choice) => {
      const button = h(
        "button",
        { type: "button", role: "radio", "data-value": choice.value, title: choice.title, "aria-label": choice.title },
        choice.label,
      );
      button.addEventListener("click", () => this.choose(choice.value, false));
      return button;
    });
    container.replaceChildren(...this.buttons);
    container.addEventListener("keydown", (event) => {
      const index = this.choices.findIndex((c) => c.value === this.current);
      const next = rovingIndex(event.key, index, this.choices.length, axis);
      if (next === undefined) return;
      event.preventDefault();
      this.choose(this.choices[next]!.value, true);
    });
    this.show();
  }

  /** The value of the control. */
  get value(): T {
    return this.current;
  }

  /** This function sets the value. The listener gets no event. */
  set(value: T): void {
    this.current = value;
    this.show();
  }

  private choose(value: T, focus: boolean): void {
    const changed = value !== this.current;
    this.set(value);
    if (focus) this.buttons[this.choices.findIndex((c) => c.value === value)]?.focus();
    if (changed) this.onChange(value);
  }

  private show(): void {
    this.choices.forEach((choice, i) => {
      const button = this.buttons[i]!;
      const on = choice.value === this.current;
      button.setAttribute("aria-checked", String(on));
      button.tabIndex = on ? 0 : -1;
    });
  }
}

/** This function gives a value as a state of the offline copy, or `undefined` when it is not a state. */
function offlineStateOf(value: unknown): OfflineState | undefined {
  return OFFLINE_STATES.find((state) => state === value);
}

/**
 * This function calls `listener` with the state of the offline copy of the site, and again at each change.
 * The register script of `siteOffline` tells the state. A page with no register script gets no call.
 * It gives the function that stops the calls.
 */
export function watchOffline(listener: (state: OfflineState) => void): () => void {
  const now = offlineStateOf(document.documentElement.getAttribute(OFFLINE_ATTRIBUTE));
  if (now !== undefined) listener(now);
  const changed = (event: Event): void => {
    const state = offlineStateOf((event as CustomEvent<unknown>).detail);
    if (state !== undefined) listener(state);
  };
  addEventListener(OFFLINE_EVENT, changed);
  return () => removeEventListener(OFFLINE_EVENT, changed);
}

/** This function gives a value as a record of the worker, or `undefined` when it is not one. */
export function offlineForgetOf(value: unknown): OfflineForgetRecord | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const { type, action, scope, status, caches } = value as Record<string, unknown>;
  if (type !== OFFLINE_FORGET_EVENT || (action !== "forget" && action !== "retire" && action !== "hold")) return undefined;
  if (typeof scope !== "string" || typeof caches !== "number") return undefined;
  return { type, action, scope, caches, ...(typeof status === "number" ? { status } : {}) };
}

/**
 * This function calls `listener` with the record of each decision of the worker about the offline copy: a `forget`, a `retire` and a
 * `hold`. The register script of `siteOffline` tells them. It gives the function that stops the calls. A page with no register script gets no call.
 * Give `offlineForgetTelemetry` as the listener to log and count each record.
 */
export function watchOfflineForget(listener: (record: OfflineForgetRecord) => void): () => void {
  const changed = (event: Event): void => {
    const record = offlineForgetOf((event as CustomEvent<unknown>).detail);
    if (record !== undefined) listener(record);
  };
  addEventListener(OFFLINE_FORGET_EVENT, changed);
  return () => removeEventListener(OFFLINE_FORGET_EVENT, changed);
}

/** The attributes of a log record or a metric point. */
type SignalAttributes = Record<string, string | number | boolean>;

/** The part of an OpenTelemetry `Logger` that `offlineForgetTelemetry` uses. */
export interface OfflineLogger {
  emit(record: { severityNumber?: number; severityText?: string; body?: string; attributes?: SignalAttributes }): void;
}

/** The part of an OpenTelemetry `Meter` that `offlineForgetTelemetry` uses. */
export interface OfflineMeter {
  createCounter(name: string, options?: { description?: string; unit?: string }): { add(value: number, attributes?: SignalAttributes): void };
}

/** The name of the counter of `offlineForgetTelemetry`. */
export const OFFLINE_FORGET_METRIC = "site.offline.removals";

/** The OpenTelemetry severity numbers that the log record uses. */
const SEVERITY_INFO = 9;
const SEVERITY_WARN = 13;

/**
 * This function gives a listener for `watchOfflineForget`. For each record it writes one log record, and it adds 1 to the counter
 * `site.offline.removals`. Give it the logger and the meter of `@mark1russell7/otel-ts`.
 * Then the log record has the trace context of the page. This module imports no OpenTelemetry package, so a site that has no telemetry bundles no more code.
 *
 * A `forget` and a `retire` are warnings, because a visitor loses the offline copy. A `hold` is an info record. The metric attributes are
 * `site.offline.action` and, when the record has it, `http.response.status_code`. The scope goes to the log record only.
 */
export function offlineForgetTelemetry(telemetry: { readonly logger: OfflineLogger; readonly meter: OfflineMeter }): (record: OfflineForgetRecord) => void {
  const counter = telemetry.meter.createCounter(OFFLINE_FORGET_METRIC, { description: "The decisions of the offline worker to remove or keep the offline copy of the site.", unit: "{decision}" });
  return (record) => {
    const metric: SignalAttributes = { "site.offline.action": record.action, ...(record.status === undefined ? {} : { "http.response.status_code": record.status }) };
    const text =
      record.action === "hold"
        ? `The home page of ${record.scope} gave the status ${record.status}. The offline worker keeps the offline copy for now.`
        : record.action === "retire"
          ? `The offline worker of ${record.scope} removed ${record.caches} caches and its registration, because the site retired it.`
          : `The offline worker of ${record.scope} removed ${record.caches} caches and its registration, because the home page gave the status ${record.status}.`;
    telemetry.logger.emit({
      severityNumber: record.action === "hold" ? SEVERITY_INFO : SEVERITY_WARN,
      severityText: record.action === "hold" ? "INFO" : "WARN",
      body: text,
      attributes: { ...metric, "site.offline.scope": record.scope, "site.offline.caches": record.caches },
    });
    counter.add(1, metric);
  };
}

/**
 * This function gives the text of the hash of an address, with no `#`, decoded. A malformed hash, for example `#100%`,
 * gives its raw text. The function does not throw.
 */
export function hashText(hash: string): string {
  const raw = hash.startsWith("#") ? hash.slice(1) : hash;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/**
 * This function gives the text of the hash of the address to `listener` at its start and at each change of the hash.
 * A second link to the same page in the same tab changes only the hash and does not load the page again. A page that reads
 * the hash only at its load thus keeps the old view. A change by `history.replaceState` sends no event, so a page can
 * write its own hash with no second call. It gives the function that stops the calls.
 */
export function followHash(listener: (text: string) => void): () => void {
  const changed = (): void => listener(hashText(location.hash));
  changed();
  addEventListener("hashchange", changed);
  return () => removeEventListener("hashchange", changed);
}
