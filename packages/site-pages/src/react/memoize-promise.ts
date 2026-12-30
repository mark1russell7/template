/**
 * A store of promises for the data and the code that a page loads. `use()` of React needs the same promise at each render:
 * a new promise at each render loads with no end.
 */

/**
 * This function gives a function that starts `load` one time, and then gives the same promise. After a rejection, the next
 * call starts `load` again. Thus the button "Try again" of an error page loads the file again.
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
      attempt.catch(() => {
        pending = undefined;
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
