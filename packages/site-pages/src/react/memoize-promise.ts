/**
 * A store of promises for the data and the code that a page loads. `use()` of React needs the same promise at each render:
 * a new promise at each render loads with no end.
 */

/**
 * The time in milliseconds that a rejection stays. React renders again after a rejection, and it then reads the same promise
 * to get the error. A new promise at that render starts the load again with no end, and the error does not show.
 */
const REJECTION_MS = 1000;

/** The function that drops the rejected promise of each error. */
const drops = new WeakMap<object, () => void>();

/** This function drops the rejected promise that gave `error`, so the next call of its function starts the load again. */
export function dropRejection(error: unknown): void {
  if (typeof error === "object" && error !== null) drops.get(error)?.();
}

/**
 * This function gives a function that starts `load` one time, and then gives the same promise. A rejection stays for one
 * second, so `use()` of React can read the error. After that second, the next call starts `load` again. The function `reset`
 * of `ErrorBoundary` ends that second at once. Thus the button "Try again" of an error page always loads the file again.
 *
 * @example
 * const loadIndex = memoizePromise(() => import("virtual:search-index"));
 */
export function memoizePromise<Value>(load: () => Promise<Value>): () => Promise<Value> {
  let pending: Promise<Value> | undefined;
  return () => {
    if (pending === undefined) {
      const attempt = load();
      pending = attempt;
      attempt.catch((error: unknown) => {
        const drop = (): void => {
          if (pending === attempt) pending = undefined;
        };
        if (typeof error === "object" && error !== null) drops.set(error, drop);
        setTimeout(drop, REJECTION_MS);
      });
    }
    return pending;
  };
}

/**
 * This function does the same as `memoizePromise`, with one promise for each key. The rejection of one key does not change
 * the other keys. The store has no limit, so use it for keys that a site knows, for example the names of its data files.
 */
export function memoizePromiseByKey<Value, Key = string>(load: (key: Key) => Promise<Value>): (key: Key) => Promise<Value> {
  const loaders = new Map<Key, () => Promise<Value>>();
  return (key) => {
    let loader = loaders.get(key);
    if (loader === undefined) {
      loader = memoizePromise(() => load(key));
      loaders.set(key, loader);
    }
    return loader();
  };
}
