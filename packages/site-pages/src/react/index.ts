/**
 * `@mark1russell7/site-pages/react`: the React kit of a docs site. It has the theme, the store of the
 * preferences, the content registry and the links. It also has the frame of a site: the head, the footer, the sidebar and the
 * table of contents. The parts of a page are cards, code blocks, tables, callouts, tabs and the theme button. `mountApp()`
 * changes a prerendered page to the live app with no flash. `ErrorBoundary` holds the errors of one part of a page, and
 * `memoizePromise()` keeps the promise of a file or of a module. Import the styles `tokens.css`, `base.css`,
 * `scroll-cue.css` and `react.css` of the package, in this order. React is an optional peer dependency: only this entry imports it.
 */
export { LIGHT_THEME_COLORS, readThemeColors, seriesColor, type ThemeColors } from "./colors.ts";
export { Card, CardGrid, type CardGridProps, type CardProps } from "./cards.tsx";
export { CodeBlock, type CodeBlockProps } from "./code-block.tsx";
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
} from "../mdx/content.ts";
export { DocsPage, type DocsPageProps } from "./docs-page.tsx";
export { ErrorBoundary, type ErrorBoundaryProps, type ErrorBoundaryState } from "./error-boundary.tsx";
export { memoizePromise, memoizePromiseByKey } from "./memoize-promise.ts";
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
export { MarkdownTable, ScrollTable, type ScrollTableProps } from "./scroll-table.tsx";
export { SiteFooter, type SiteFooterLink, type SiteFooterProps } from "./site-footer.tsx";
export { MAIN_ID, SiteHead, SiteShell, type SiteHeadItem, type SiteHeadProps, type SiteShellProps } from "./site-shell.tsx";
export { REACT_TOKENS } from "./tokens.ts";
