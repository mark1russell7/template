/**
 * `@mark1russell7/site-pages`: a release timeline page and a live status page for the site of a
 * GitHub repository. The data functions make the JSON, and the render functions make the HTML.
 * The site functions make the static files of a docs site at build time. These files are the page
 * HTML with its head tags, the sitemap and the Open Graph images. The page helpers are for the browser. Only the
 * entry `./chrome` exports them, so the root has no DOM types.
 */

export type * from "./data/types.ts";
export { compareVersions, kindOf, parseVersion, versionOfTag, type ParsedVersion, type TagVersion } from "./data/versions.ts";
export { changelogFaults, changelogGateProblem, changelogReading, changelogVersions, firstSentence, headingAnchor, parseChangelog, releaseBodyEntries, sectionMarksBreak, type ChangelogEntry, type ChangelogFault, type ChangelogFaultKind, type ChangelogFaultOptions, type ChangelogSection } from "./data/changelog.ts";
export {
  checkStateOf,
  githubGreenRun,
  githubRunProgress,
  githubOpenWork,
  githubReleaseLag,
  githubReleases,
  greenRunOf,
  runProgressOf,
  GITHUB_API,
  GITHUB_GRAPHQL,
  releaseLagOf,
  type GitHubGreenRun,
  type GitHubOptions,
  type GitHubReleaseLag,
  type GitHubRunProgress,
  type RunProgress,
  type WorkflowJobEnd,
  type WorkflowRunEnd,
} from "./data/github.ts";
export { npmPublishTimes, NPM_REGISTRY, type NpmOptions } from "./data/npm.ts";
export { gitTagDates, headCommit, headingDate, isShallow, originRepository, versionCommitTime, type TagDate } from "./data/git.ts";
export { globFiles } from "./data/glob.ts";
export {
  DEFAULT_CHANGELOGS,
  mergeReleases,
  readChangelogFrom,
  readChangelogs,
  readReleases,
  ReleaseDataError,
  releaseReading,
  type ChangelogSource,
  type ReadReleasesOptions,
  type ReleaseGap,
  type ReleaseListSources,
  type ReleaseReading,
  type ReleaseSources,
} from "./data/releases.ts";
export {
  buildStatusBoard,
  linksOf,
  markdownTables,
  OPEN_CLASSES,
  parseRoadmap,
  plainText,
  readStatusBoard,
  roadmapItems,
  RoadmapParseError,
  splitRow,
  statusClassOf,
  STATUS_CLASSES,
  type LinkOptions,
  type MarkdownTable,
  type ReadStatusBoardOptions,
  type StatusBoardInput,
} from "./data/status.ts";
export { KPI_FILE, KPI_FORMAT, KpiError, kpiFile, kpiProblems, kpiText, readKpi, writeKpi, type KpiInput, type KpiRules } from "./data/kpi.ts";
export { readReference, REFERENCE_FILE, REFERENCE_FORMAT, ReferenceDataError, referenceProblems } from "./data/reference.ts";
export { escapeHtml, inlineMarkdown, safeUrl } from "./render/html.ts";
export { hasIconLink, iconLink, SITE_ICON_HREF, SITE_ICON_SVG } from "./render/icon.ts";
export { dayRange, longDate, shortDate, utcDay } from "./render/dates.ts";
export { BASE_CSS, pageShell, type PageOptions, type PageParts } from "./render/theme.ts";
export {
  laneCenter,
  oldestFirst,
  releaseSummary,
  timelineLayout,
  type ReleasePoint,
  type ReleaseSummary,
  type TimelineBand,
  type TimelineLayout,
  type TimelineMark,
  type TimelineOptions,
} from "./render/timeline.ts";
export { releasesLead, renderReleasesPage, RELEASES_SCRIPT } from "./render/releases.ts";
export { declarationKind, referenceLead, renderDoc, renderReferencePage, REFERENCE_SCRIPT, type AnchorOf } from "./render/reference.ts";
export { classCounts, openGroups, renderStatusPage, sectionsOf, slugOf, statusLead, STATUS_SCRIPT, type BoardSection, type ItemGroup } from "./render/status.ts";
export { probeScript, TYPESCRIPT_PROBE } from "./check/probe.ts";
export { TEXT_LAYOUT, TEXT_LAYOUT_LIMIT, textLayoutProblems, type TextLayout } from "./check/text-layout.ts";
export { hasNoindex, NOT_FOUND_FAILS_FROM, notFoundProblems, type NotFoundMode, type NotFoundResult } from "./check/not-found.ts";
export { LABELS_FAILS_FROM, type LabelMode } from "./check/labels.ts";
export { WIDE_FONT_FAILS_FROM, type WideFontMode } from "./check/wide-font.ts";
export { cronLines, type CronLine } from "./check/schedule.ts";
export { NO_SCRIPT_FAILS_FROM, NO_SCRIPT_MIN_CHARS, type NoScriptMode } from "./check/noscript-mode.ts";
export { noScriptProblems, noScriptText, type NoScriptText } from "./check/noscript.ts";
export {
  checkAgainstBase,
  checkFreshness,
  DATA_STAMP_SCHEMA,
  failingCases,
  latestAt,
  MAX_DATA_AGE_DAYS,
  LAST_LIMIT_START,
  MAX_HOLD_HOURS,
  MAX_LIMIT_DAYS_WITHOUT_RULING,
  MAX_MINORS_BEHIND,
  MAX_STALL_HOURS,
  MAX_STUDY_LIMIT_DAYS,
  minorsBehind,
  parseDataStamps,
  VERSION_GRACE_DAYS,
  WORKSPACE_RULE_START,
  type BaseCheck,
  type CheckSide,
  type DataLimit,
  type DataRun,
  type DataStamps,
  type DataStampsParse,
  type FailingCase,
  type FlightHold,
  type NoAgeLimit,
  type FreshnessCheck,
  type FreshnessOptions,
  type PageStamp,
} from "./check/freshness.ts";
export { renderDataStamp } from "./render/data-stamp.ts";
export { build, HELP, parseBuildArgs, runCli, UsageError, type BuildOptions, type BuildResult, type CliIo } from "./build.ts";
export { homeRoute, notFoundHtml, routeFiles, routeHtml, routeKind, sectionLabel, type HomeRouteOptions, type RouteKind, type StaticRoute } from "./site/routes.ts";
export { folderRedirects, redirectHtml, type RedirectAddresses, type RouteRedirect } from "./site/redirects.ts";
export { fileUrl, normalizeBase, resolveSiteUrl, routeHref, routeUrl, type RouteUrlOptions } from "./site/site-url.ts";
export { robotsTxt, sitemapXml, type SitemapEntry, type SitemapOptions } from "./site/sitemap.ts";
export {
  breadcrumbs,
  defaultImageAlt,
  headTags,
  jsonForScript,
  OG_IMAGE_HEIGHT,
  OG_IMAGE_WIDTH,
  ogImageFile,
  structuredData,
  type Crumb,
  type CrumbForm,
  type HeadOptions,
  type SiteAuthor,
  type SiteFacts,
} from "./site/head-tags.ts";
export {
  ATKINSON_FAMILIES,
  ATKINSON_FONT_FILES,
  fitTitleFunction,
  fitTitleScript,
  fontFaces,
  ogFontFaces,
  siteAddress,
  siteFonts,
  woff2Source,
  type OgCard,
  type OgFamilies,
  type OgFontFiles,
  type OgFonts,
  type TitleFit,
} from "./site/og-image.ts";
export {
  COLOR_ATTRIBUTES,
  colorRules,
  colorTokens,
  pageHtml,
  PRERENDERED_ATTRIBUTE,
  REPLACE_TOKEN_COLORS_SOURCE,
  replaceTokenColors,
  type ColorToken,
  type PageHtmlOptions,
  type PageSnapshot,
  type StaticPageParts,
} from "./site/snapshot.ts";
export {
  answerRequest,
  captureScript,
  CONTENT_TYPES,
  DEFAULT_LOADING_SELECTOR,
  prerenderRoutes,
  renderImages,
  type CaptureOptions,
  type CardImageJob,
  type HtmlImageJob,
  type ImageRender,
  type PrerenderBrowser,
  type PrerenderConsoleMessage,
  type PrerenderContext,
  type PrerenderContextOptions,
  type PrerenderOptions,
  type PrerenderPage,
  type PrerenderRequest,
  type PrerenderResponse,
  type PrerenderRoute,
} from "./site/prerender.ts";
export { ATKINSON_PRELOADS, fontPreloadPlugin, preloadFiles, type FontPreloadOptions, type FontPreloadPlugin, type FontPreloadTag, type PreloadOrder } from "./site/font-preload-plugin.ts";
export {
  prerenderMode,
  staticSitePlugin,
  type PrerenderMode,
  type StaticPrerenderOptions,
  type StaticSiteBuild,
  type StaticSiteConfig,
  type StaticSiteOptions,
  type StaticSitePages,
  type StaticSitePlugin,
  type StaticSiteResult,
} from "./site/static-site-plugin.ts";
