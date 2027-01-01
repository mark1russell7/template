/**
 * The change from the HTML of the build to the live app, with no flash. The build saves the HTML of each static page in
 * its root element (`pageHtml`). The app renders into a hidden element next to it, and that element shows when it is
 * ready. Thus the reader sees the full page from the first frame.
 *
 * A component that loads code or data shows a placeholder with the attribute `data-loading`. A page is ready when no
 * element has this attribute. The build waits for the same rule before it saves the page. React writes
 * `data-loading={false}` as the text `false`, and the rule finds that attribute too: give `undefined` to remove it.
 */
import { DEFAULT_LOADING_SELECTOR, PRERENDERED_ATTRIBUTE } from "../site/handoff-names.ts";

/** The element that the app renders into, and the options for `createRoot` or `hydrateRoot`. */
export interface AppMount {
  readonly element: HTMLElement;
  readonly options: {
    /** The prefix of the ids of `useId()`. It is absent when the page has no HTML of the build. */
    readonly identifierPrefix?: string;
  };
}

/** The time limits of the handoff, in milliseconds. */
export interface HandoffTimes {
  /** The time with no change of the DOM before the app shows. The default is 100. */
  readonly quietMs?: number;
  /** The maximum time from the first ready state until the app shows. The default is 1000. */
  readonly settleMs?: number;
  /** The maximum time until the app shows. After it, the app shows also when an element still loads. The default is 10000. */
  readonly timeoutMs?: number;
}

/** The options of `mountApp()`. */
export interface MountAppOptions extends HandoffTimes {
  /**
   * The query of the page, for example `location.search`. The build renders each page with no query. So with a query,
   * the app replaces the HTML of the build at once, and the reader sees no wrong content first.
   */
  readonly query?: string;
  /** The selector of an element that still loads. Give the same value to the build. The default is `[data-loading]`. */
  readonly loadingSelector?: string;
}

/**
 * The state of the handoff in a document:
 * - `none`: the page has no HTML of the build for this route, so the app renders into the visible root.
 * - `pending`: the app renders into the hidden element, and the HTML of the build shows.
 * - `done`: the app shows, and the HTML of the build is gone.
 */
export type HandoffState = "none" | "pending" | "done";

/**
 * The cause of the end of the wait:
 * - `quiet`: the page was ready, and its DOM did not change.
 * - `settled`: the page was ready, but its DOM did not stop its changes before `settleMs`.
 * - `timeout`: an element still loaded after `timeoutMs`.
 */
export type HandoffCause = "quiet" | "settled" | "timeout";

/** The prefix of the ids of `useId()` in the live app. The HTML of the build has ids with no prefix, so no id occurs two times. */
export const HANDOFF_ID_PREFIX = "app-";

/** The name of the performance measure of the handoff. Its `detail` has the route and the cause. */
export const HANDOFF_MEASURE = "site-pages:handoff";

// The width of the root element, no effect on the height of the page, and no access for the reader
const HIDDEN_STYLE = "position:absolute;top:0;left:0;right:0;height:0;overflow:clip;opacity:0;visibility:hidden;pointer-events:none";

/**
 * This function starts `done` one time. It waits until no element in `root` loads and the DOM in `root` does not change
 * for `quietMs`. The two other limits end the wait of a page that does not become quiet.
 */
export function whenReady(root: HTMLElement, done: (cause: HandoffCause) => void, options: HandoffTimes & Pick<MountAppOptions, "loadingSelector"> = {}): void {
  const { quietMs = 100, settleMs = 1000, timeoutMs = 10_000, loadingSelector = DEFAULT_LOADING_SELECTOR } = options;
  let finished = false;
  let quietTimer: number | undefined;
  let settleTimer: number | undefined;

  const finish = (cause: HandoffCause): void => {
    if (finished) return;
    finished = true;
    observer.disconnect();
    window.clearTimeout(quietTimer);
    window.clearTimeout(settleTimer);
    window.clearTimeout(deadline);
    done(cause);
  };
  const check = (): void => {
    window.clearTimeout(quietTimer);
    if (root.firstElementChild === null || root.querySelector(loadingSelector) !== null) {
      window.clearTimeout(settleTimer);
      settleTimer = undefined;
      return;
    }
    quietTimer = window.setTimeout(() => finish("quiet"), quietMs);
    settleTimer ??= window.setTimeout(() => finish("settled"), settleMs);
  };

  const observer = new MutationObserver(check);
  observer.observe(root, { childList: true, subtree: true, attributes: true, characterData: true });
  const deadline = window.setTimeout(() => finish("timeout"), timeoutMs);
  check();
}

/**
 * This function gives the route path of a URL path, as the build writes it in the root element. With the base `/repo/`,
 * the path `/repo/docs/api/` gives `docs/api`, and `/repo/` gives an empty text.
 */
export function routePathOf(pathname: string, baseUrl: string): string {
  const base = trimSlashes(/^[a-z][a-z0-9+.-]*:\/\//i.test(baseUrl) ? new URL(baseUrl).pathname : baseUrl);
  let path = trimSlashes(pathname);
  if (base !== "" && (path === base || path.startsWith(`${base}/`))) path = trimSlashes(path.slice(base.length));
  try {
    return decodeURIComponent(path);
  } catch {
    // The path has an incorrect escape, so it stays as it is
    return path;
  }
}

/** This function removes each `/` at the two ends of a path. A loop does it, because `/\/+$/` backtracks on a long run of `/`. */
function trimSlashes(path: string): string {
  let start = 0;
  let end = path.length;
  while (start < end && path[start] === "/") start += 1;
  while (end > start && path[end - 1] === "/") end -= 1;
  return path.slice(start, end);
}

let handoffState: HandoffState = "none";
const handoffListeners = new Set<() => void>();

function setHandoffState(next: HandoffState): void {
  handoffState = next;
  for (const listener of [...handoffListeners]) listener();
}

/** This function gives the state of the handoff. Use it with `useSyncExternalStore` and `subscribeHandoff`. */
export function getHandoffState(): HandoffState {
  return handoffState;
}

/** This function starts `listener` after each change of the handoff state. It gives a function that stops this. */
export function subscribeHandoff(listener: () => void): () => void {
  handoffListeners.add(listener);
  return () => void handoffListeners.delete(listener);
}

/** This function gives a short text that identifies an element, for the comparison of the two trees. */
function signatureOf(element: Element): string {
  const attributes = ["href", "name", "aria-label"].map((name) => element.getAttribute(name) ?? "");
  return [element.tagName, ...attributes, (element.textContent ?? "").trim().slice(0, 200)].join("\u0000");
}

/**
 * This function finds the element of `to` that has the place of `element` in `from`. It follows the same child positions
 * first. When that element is different, it takes the element with the same signature, at the same position in the list
 * of those elements.
 */
export function findCounterpart(from: Element, to: Element, element: Element): HTMLElement | undefined {
  const signature = signatureOf(element);
  let candidate: Element | undefined = to;
  const positions: number[] = [];
  for (let node: Element = element; node !== from; ) {
    const parent: Element | null = node.parentElement;
    if (parent === null) return undefined;
    positions.unshift([...parent.children].indexOf(node));
    node = parent;
  }
  for (const position of positions) candidate = candidate?.children[position];
  if (candidate instanceof HTMLElement && signatureOf(candidate) === signature) return candidate;
  const same = (root: Element): Element[] => [...root.querySelectorAll(element.tagName)].filter((item) => signatureOf(item) === signature);
  const match = same(to)[same(from).indexOf(element)];
  return match instanceof HTMLElement ? match : undefined;
}

/** This function writes the performance measure of the handoff, so a page monitor can read its time and its cause. */
function measureHandoff(start: number, route: string, cause: HandoffCause): void {
  try {
    performance.measure(HANDOFF_MEASURE, { start, detail: { route, cause } });
  } catch {
    // A browser with no options of `measure` shows the app too
  }
}

/**
 * This function gives the element that the app renders into.
 *
 * With no HTML of the build, it gives `container`. With the HTML of the build for the same route, it adds a hidden
 * element after `container`, and the app renders into it. When the page is ready, the function removes `container` and
 * shows the new element. The page keeps its scroll position and its focus, and the new element gets the id of the root.
 *
 * A server can give the HTML of a different route, for example one file for each path. The function removes that HTML
 * at once and gives `container`. It does the same when the page has a query.
 *
 * @example
 * const { element, options } = mountApp(root, routePathOf(location.pathname, import.meta.env.BASE_URL), { query: location.search });
 * createRoot(element, options).render(<App />);
 */
export function mountApp(container: HTMLElement, routePath: string, options: MountAppOptions = {}): AppMount {
  const prerendered = container.getAttribute(PRERENDERED_ATTRIBUTE);
  if (prerendered === null) return { element: container, options: {} };
  if (prerendered !== routePath || (options.query ?? "") !== "") {
    container.replaceChildren();
    container.removeAttribute(PRERENDERED_ATTRIBUTE);
    return { element: container, options: {} };
  }

  const start = performance.now();
  const live = document.createElement("div");
  live.setAttribute("style", HIDDEN_STYLE);
  live.inert = true;
  container.after(live);
  setHandoffState("pending");
  const show = (cause: HandoffCause): void => {
    const focused = document.activeElement;
    const target = focused !== null && focused !== container && container.contains(focused) ? findCounterpart(container, live, focused) : undefined;
    const { id } = container;
    // The reader can have scrolled the static page: the live page keeps the position
    const { scrollX, scrollY } = window;
    container.remove();
    live.removeAttribute("style");
    live.inert = false;
    live.id = id;
    window.scrollTo({ left: scrollX, top: scrollY, behavior: "instant" });
    target?.focus({ preventScroll: true });
    measureHandoff(start, routePath, cause);
    setHandoffState("done");
  };
  whenReady(live, show, options);
  return { element: live, options: { identifierPrefix: HANDOFF_ID_PREFIX } };
}
