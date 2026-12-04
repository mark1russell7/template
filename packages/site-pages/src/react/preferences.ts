/// <reference lib="dom" />
/**
 * A small store of the preferences of a reader, for example the color theme. A site gives the
 * store to the providers of this entry. A test gives a store in memory.
 */

/** A store of text values by key. */
export interface PreferenceStore {
  /** This function gives the value of `key`, or `null` when the store has no value. */
  get(key: string): string | null;
  /** This function keeps `value` under `key`. The value `null` removes the key. */
  set(key: string, value: string | null): void;
}

/**
 * This function makes a store on `localStorage`. Each access is in try/catch, because the browser
 * can block the storage or the storage can be full. Then the store forgets values, and the site
 * still works.
 */
export function createBrowserPreferenceStore(getStorage: () => Storage | undefined = () => globalThis.localStorage): PreferenceStore {
  return {
    get(key) {
      try {
        return getStorage()?.getItem(key) ?? null;
      } catch {
        return null;
      }
    },
    set(key, value) {
      try {
        const storage = getStorage();
        if (!storage) return;
        if (value === null) storage.removeItem(key);
        else storage.setItem(key, value);
      } catch {
        // The storage is not available. The preference stays until the page closes.
      }
    },
  };
}

/** This function makes a store in memory, for tests and for a page with no storage. */
export function createMemoryPreferenceStore(initial: Readonly<Record<string, string>> = {}): PreferenceStore {
  const values = new Map(Object.entries(initial));
  return {
    get: (key) => values.get(key) ?? null,
    set(key, value) {
      if (value === null) values.delete(key);
      else values.set(key, value);
    },
  };
}
