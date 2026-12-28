/**
 * `@mark1russell7/site-pages/react`: the React kit of a docs site. It has the theme, the store of the
 * preferences, the content registry and the links. It also has the parts of a page: a callout, tabs,
 * the theme button, the sidebar, the table of contents and the footer. `mountApp()` changes a
 * prerendered page to the live app with no flash. Import the styles from
 * `@mark1russell7/site-pages/react.css`. React is an optional peer dependency: only this entry imports it.
 */
export { LIGHT_THEME_COLORS, readThemeColors, seriesColor, type ThemeColors } from "./colors.ts";
export {
  createContentRegistry,
  fallbackTitle,
  folderLabel,
  parseContentKey,
  parsePageMeta,
  slugOf,
  type ContentEntry,
  type ContentPage,
  type ContentProblem,
  type ContentRegistry,
  type FrontmatterResult,
  type PageMeta,
  type PageNeighbors,
  type PageStatus,
  type RegistryOptions,
  type SidebarGroupItem,
  type SidebarItem,
  type SidebarPageItem,
  type TocEntry,
} from "./content.ts";
export {
  findCounterpart,
  getHandoffState,
  HANDOFF_ID_PREFIX,
  HANDOFF_MEASURE,
  mountApp,
  routePathOf,
  subscribeHandoff,
  whenReady,
  type AppMount,
  type HandoffCause,
  type HandoffState,
  type HandoffTimes,
  type MountAppOptions,
} from "./mount.ts";
export {
  Callout,
  PageFooter,
  SearchButton,
  SectionSidebar,
  Tab,
  TableOfContents,
  Tabs,
  ThemeToggle,
  type CalloutProps,
  type CalloutType,
  type PageFooterProps,
  type SearchButtonProps,
  type SectionSidebarProps,
  type TableOfContentsForm,
  type TableOfContentsProps,
  type TabProps,
  type TabsProps,
} from "./parts.tsx";
export { createBrowserPreferenceStore, createMemoryPreferenceStore, type PreferenceStore } from "./preferences.ts";
export {
  ContentRegistryProvider,
  PreferenceStoreProvider,
  SiteLinkProvider,
  ThemeProvider,
  useContentRegistry,
  usePreferenceStore,
  useSiteLinks,
  useStoredFlag,
  useTheme,
  useThemeColors,
  type SiteLinkProps,
  type SiteLinkProviderProps,
  type SiteLinks,
  type ThemeProviderProps,
  type ThemeValue,
} from "./providers.tsx";
export { resolveTheme, themeLabel, type ResolvedTheme } from "./theme.ts";
export { REACT_TOKENS } from "./tokens.ts";
