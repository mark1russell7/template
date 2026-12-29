/// <reference lib="dom" />
/**
 * The providers of a React site: the store of the preferences, the color theme, the content
 * registry and the links. A component outside a provider gets a safe default, so a test can
 * render each part alone.
 */
import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useState, useSyncExternalStore, type ComponentType, type ReactElement, type ReactNode } from "react";
import { parseTheme, setThemeAttribute, type Theme } from "../chrome.ts";
import { readThemeColors, type ThemeColors } from "./colors.ts";
import type { ContentRegistry } from "../mdx/content.ts";
import { createMemoryPreferenceStore, type PreferenceStore } from "./preferences.ts";
import { resolveTheme, type ResolvedTheme } from "./theme.ts";

const PreferenceStoreContext = createContext<PreferenceStore | undefined>(undefined);
const fallbackStore = createMemoryPreferenceStore();

/** This component gives `store` to the parts under it. */
export function PreferenceStoreProvider({ store, children }: { readonly store: PreferenceStore; readonly children?: ReactNode }): ReactElement {
  return <PreferenceStoreContext value={store}>{children}</PreferenceStoreContext>;
}

/** This hook gives the store of the preferences. Outside a provider, it gives a store in memory. */
export function usePreferenceStore(): PreferenceStore {
  return useContext(PreferenceStoreContext) ?? fallbackStore;
}

/** This hook gives a yes or no preference that the store keeps, and the function that changes it. */
export function useStoredFlag(key: string, initial: boolean): readonly [boolean, (value: boolean) => void] {
  const store = usePreferenceStore();
  const [value, setValue] = useState(() => {
    const stored = store.get(key);
    return stored === null ? initial : stored === "true";
  });
  const update = useCallback(
    (next: boolean) => {
      setValue(next);
      store.set(key, next === initial ? null : String(next));
    },
    [store, key, initial],
  );
  return [value, update];
}

/** The theme of a React site. */
export interface ThemeValue {
  /** The chosen theme. */
  readonly theme: Theme;
  /** The theme that shows: the chosen theme, or the theme of the system for `auto`. */
  readonly resolved: ResolvedTheme;
  /** This function sets the theme, the attribute `data-theme` and the stored value. */
  readonly setTheme: (theme: Theme) => void;
}

const ThemeContext = createContext<ThemeValue | undefined>(undefined);
const DARK_QUERY = "(prefers-color-scheme: dark)";

function subscribeToSystemTheme(onChange: () => void): () => void {
  const query = globalThis.matchMedia?.(DARK_QUERY);
  if (!query) return () => undefined;
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function systemPrefersDark(): boolean {
  return globalThis.matchMedia?.(DARK_QUERY).matches ?? false;
}

/** The properties of `ThemeProvider`. */
export interface ThemeProviderProps {
  /** The store of the theme. The site gives `createBrowserPreferenceStore()`. */
  readonly store: PreferenceStore;
  /** The key of the theme in the store. The script in the `head` of the page reads the same key before the first paint. */
  readonly storageKey: string;
  readonly children?: ReactNode;
}

/** This component keeps the theme of the site, and keeps the attribute `data-theme` of the root element in step with it. */
export function ThemeProvider({ store, storageKey, children }: ThemeProviderProps): ReactElement {
  const [theme, setThemeState] = useState<Theme>(() => parseTheme(store.get(storageKey)));
  const systemDark = useSyncExternalStore(subscribeToSystemTheme, systemPrefersDark, () => false);
  const resolved = resolveTheme(theme, systemDark);
  // The script in the head sets the attribute before the first paint. This effect keeps it in step with the state.
  useLayoutEffect(() => setThemeAttribute(theme), [theme]);
  const setTheme = useCallback(
    (next: Theme) => {
      // The attribute changes before the render, so a part that reads the color tokens in the render gets the new colors.
      setThemeAttribute(next);
      setThemeState(next);
      store.set(storageKey, next === "auto" ? null : next);
    },
    [store, storageKey],
  );
  const value = useMemo(() => ({ theme, resolved, setTheme }), [theme, resolved, setTheme]);
  return <ThemeContext value={value}>{children}</ThemeContext>;
}

/** The theme outside a provider: it reads the attribute of the document and cannot change. */
const standaloneTheme: ThemeValue = {
  theme: "auto",
  get resolved(): ResolvedTheme {
    const attribute = globalThis.document?.documentElement.dataset["theme"];
    if (attribute === "light" || attribute === "dark") return attribute;
    return systemPrefersDark() ? "dark" : "light";
  },
  setTheme: () => undefined,
};

/** This hook gives the theme. A part outside a `ThemeProvider` gets the theme of the document, and cannot change it. */
export function useTheme(): ThemeValue {
  return useContext(ThemeContext) ?? standaloneTheme;
}

/** This hook gives the colors of the theme that shows. The value changes when the theme changes. */
export function useThemeColors(): ThemeColors {
  const { resolved } = useTheme();
  // The colors come from the document, and they change when the resolved theme changes.
  return useMemo(() => readThemeColors(), [resolved]);
}

const ContentRegistryContext = createContext<ContentRegistry<unknown> | undefined>(undefined);

/** This component gives the content registry to the parts under it. */
export function ContentRegistryProvider<M>({ registry, children }: { readonly registry: ContentRegistry<M>; readonly children?: ReactNode }): ReactElement {
  return <ContentRegistryContext value={registry}>{children}</ContentRegistryContext>;
}

/** This hook gives the content registry. It throws outside a `ContentRegistryProvider`. */
export function useContentRegistry<M = unknown>(): ContentRegistry<M> {
  const registry = useContext(ContentRegistryContext);
  if (!registry) throw new Error("useContentRegistry() needs a ContentRegistryProvider.");
  return registry as ContentRegistry<M>;
}

/** The properties that the parts give to a link. */
export interface SiteLinkProps {
  /** The path on the site, for example `/docs/concepts/marks`. */
  readonly href: string;
  readonly className?: string | undefined;
  readonly rel?: string | undefined;
  readonly "aria-current"?: "page" | undefined;
  readonly "data-direction"?: string | undefined;
  readonly children?: ReactNode;
}

/** The value of the link context: the component of a link, and the path of the page that shows. */
export interface SiteLinks {
  readonly Link: ComponentType<SiteLinkProps>;
  /** The path of the page that shows. The sidebar marks the page with this path, with or without a `/` at the end. */
  readonly path: string | undefined;
}

/** A plain link. The parts use it when the site gives no link component. */
function PlainLink(props: SiteLinkProps): ReactElement {
  return <a {...props} />;
}

const SiteLinkContext = createContext<SiteLinks>({ Link: PlainLink, path: undefined });

/** The properties of `SiteLinkProvider`. */
export interface SiteLinkProviderProps {
  /** The link component of the router of the site. The default is a plain `a` element. */
  readonly link?: ComponentType<SiteLinkProps> | undefined;
  /** The path of the page that shows, from the router of the site. A `/` at the end has no effect. */
  readonly path?: string | undefined;
  readonly children?: ReactNode;
}

/** This component gives the link component and the path of the page to the parts under it. The parts import no router. */
export function SiteLinkProvider({ link = PlainLink, path, children }: SiteLinkProviderProps): ReactElement {
  const value = useMemo(() => ({ Link: link, path }), [link, path]);
  return <SiteLinkContext value={value}>{children}</SiteLinkContext>;
}

/** This hook gives the link component and the path of the page that shows. */
export function useSiteLinks(): SiteLinks {
  return useContext(SiteLinkContext);
}
