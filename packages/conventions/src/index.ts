/**
 * One check in CI for the conventions that the docs of a repository tell in prose. Each rule is a
 * small module with an id, a reason, a fix and the rows of the invariants audit that it comes from.
 * The field `conventions` of the root `package.json` turns a rule off or keeps an exception, each
 * with a reason.
 *
 * ```sh
 * conventions check
 * conventions fix
 * conventions --list
 * conventions pre-push origin
 * conventions hook install
 * ```
 */
export { defaultOptions, parseConfig, parseRuleConfig, type ConventionsConfig, type RuleConfig } from "./config.ts";
export {
  cleanPath,
  codePackages,
  DEPENDENCY_FIELDS,
  hasFile,
  inFolder,
  keyLine,
  lineOf,
  matchesAny,
  parseCatFileBatch,
  parseJsonc,
  readJsonc,
  replaceLine,
  repositoryOfRemote,
  RULE_WARN_DAYS,
  runGit,
  runGitShow,
  showFiles,
  specifiersOf,
  type AuditSource,
  type Break,
  type Edit,
  type Manifest,
  type OptionSpec,
  type Options,
  type OptionValue,
  type PackageInfo,
  type Rule,
  type RuleContext,
  type RuleState,
  type RuleOutcome,
} from "./rule.ts";
export {
  apiReportScript,
  coverageProvider,
  cuePreset,
  exportsRequire,
  gateTrigger,
  generatedFiles,
  homeModule,
  homePackage,
  homeShape,
  licenseFile,
  mainCheck,
  noBuildOutput,
  noConsole,
  noLocalPaths,
  noRawLoop,
  packNoBuildinfo,
  packSourceMaps,
  pagesAfterRelease,
  pagesSite,
  gitPinOnNpm,
  pinnedGitDeps,
  pipeFails,
  jobFails,
  jobInstall,
  jobLimitFloor,
  gateAfterCancel,
  playwrightInstall,
  pnpmInstall,
  publishTextSafe,
  pushMainOnly,
  releaseCheckInCi,
  releaseFiles,
  replaceFunction,
  requiredScripts,
  retiredFiles,
  roadmapParses,
  RULES,
  runnerBudget,
  runnerPeak,
  securityGate,
  securityOneJob,
  serviceRunMain,
  oneServer,
  serviceOtel,
  otelOneContext,
  telemetryTested,
  propertiesAwaited,
  appBrowserTest,
  libraryMutated,
  packageTested,
  templateCurrent,
  contextGated,
  errorKinds,
  ladderFile,
  metricPlan,
  contextRange,
  summaryJobRule,
  releaseModeRule,
  callPermissions,
  setupCue,
  setupPnpm,
  filteredInstall,
  sharedCi,
  siteCheckInCi,
  siteCheckOn,
  sourceMain,
  testFilesRun,
  testPorts,
  testsRequired,
  trustPolicy,
  publishedMinor,
  tsconfigTest,
  typedFiles,
  typedScripts,
  unreleasedChange,
  versionTitle,
  workflowParses,
  networkStepLimit,
  noStrayLockfiles,
  pnpmYamlParses,
  workspaceProtocol,
} from "./rules/index.ts";
export {
  DEFAULT_ALLOWED,
  HOME_PATTERNS,
  invalidPatternBreaks,
  PRIVATE_NAMES_FILE_CONFIG,
  PRIVATE_NAMES_FILE_VARIABLE,
  PRIVATE_PATTERNS_VARIABLE,
  privateNamesFile,
  privateNamesFiles,
  privatePatterns,
  privateTextBreaks,
  type PrivatePattern,
  type PrivateSources,
  type TextBreakOptions,
} from "./rules/no-local-paths.ts";
export {
  firstNameMatch,
  isAllowedHit,
  isCommonUse,
  lineNameHit,
  lineNameHits,
  mergePrivateNames,
  nameMatches,
  parsePrivateNames,
  pathNameHit,
  PRIVATE_NAME_LIST,
  PrivateNameListError,
  termHits,
  type AllowedHit,
  type LinePlace,
  type NameHit,
  type NameRule,
  type PrivateNameList,
  type TermHit,
} from "./private-names.ts";
export {
  HOOK_MARKER,
  installHook,
  NO_READ_LINE,
  parsePrePushArgs,
  PRE_PUSH_HOOK,
  prePush,
  runPrePushArgs,
  type HookOptions,
  type PrePushArgs,
  type PathsOfCommit,
  type PrePushOptions,
  type ProseStep,
  type TipsOfPush,
} from "./pre-push.ts";
export { steLint } from "./pre-push-ste.ts";
export { isMarkedGenerated, parseRegistry, registryFaults, type GeneratedFacts, type GeneratedFault, type GeneratedFile, type RecordFile, type ViewFile } from "./generated-files.ts";
export { mergeProblems, mergeViews, type MergeCase, type MergeResult, type Tree, type ViewRenderers } from "./generated-merge.ts";
export { createWriteReader, type SourceWrite } from "./source-writes.ts";
export { hasImportMetaMain, REAL_COMPARE } from "./rules/main-check.ts";
export { followHashRule, hashReadBreaks } from "./rules/follow-hash.ts";
export { applyPageCalls, CONSOLE_LAST_DAY, consoleBreaks, consoleGate, consoleKind, isCliFile, isConsoleSource, NOT_SOURCE, pageCallsOf, type ConsoleGate, type ConsoleKind, type PageCalls } from "./rules/no-console.ts";
export { roadmapOfLine } from "./rules/roadmap-parses.ts";
export { scheduleMinute } from "./rules/runner-budget.ts";
export {
  calledJobs,
  eventClass,
  giveWaySlots,
  matrixPeak,
  repositoryPeak,
  runsAtOnce,
  TEMPLATE_CALLED,
  UNKNOWN_MATRIX_JOBS,
  workflowPeaks,
  type EventClass,
  type JobPeak,
  type PeakOptions,
  type WorkflowPeak,
} from "./rules/runner-peak.ts";
export { evaluateExpression, groupParts, mayRun, type ExpressionValue, type KnownContext, type RunPart } from "./workflow-expression.ts";
export { declaredName, messageOf, repoOf, reposOf, signaturesOf } from "./rules/home-package.ts";
export { moduleMessage, modulesOf, moduleUses, type HomeModule, type ModuleUse } from "./rules/home-module.ts";
export { HOME_EXPORTS } from "./home-exports.ts";
export { containedHome, homeShapesOf, shapeMessage, shapesOfSource, spansOf, type HomeShape } from "./rules/home-shape.ts";
export { HOME_SHAPES } from "./home-shapes.ts";
export { authorOf, LICENSE_TEXTS, licenseFileOf, mitText, repositoryIsPublic } from "./rules/license-file.ts";
export { GITHUB_YAML, yamlFaults, type YamlFault } from "./rules/workflow-parses.ts";
export { PNPM_YAML } from "./rules/pnpm-yaml-parses.ts";
export { PAGES_WORKFLOWS, pagesCalls, type PagesCall } from "./rules/pages-site.ts";
export { ACTIONS_COMMIT, convertGate, prPathFilters, skippableJobs, summaryJob, summaryName, type SummaryJob, type PathFilter } from "./rules/gate-trigger.ts";
export { SUMMARY_GATES, addSummaryJob, hasSummaryJob, startsOnPullRequest } from "./rules/summary-job.ts";
export { PNPM_INSTALL_COMMIT, useInstallAction, type InstallFix } from "./rules/pnpm-install.ts";
export { JOB_LIMIT_FLOOR_MINUTES } from "./rules/job-limit-floor.ts";
export { LOOK_ALIKE_WORDS, looksLikeTest } from "./rules/test-files-run.ts";
export { portPicks, type PortPick } from "./rules/port-picks.ts";
export { PORT_SHAPES, portHits, testPortBreaks, type PortHit } from "./rules/test-ports.ts";
export { addReleaseMode, callsReleaseBuild, hasReleaseMode } from "./rules/release-mode.ts";
export { callPermissionsRule } from "./rules/call-permissions.ts";
export { SECURITY_FILE, isSecurityGate, securityWorkflow } from "./rules/security-gate.ts";
export { SECURITY_SCAN_COMMIT, SECURITY_SCAN_INPUTS, SECURITY_TIMEOUT_MINUTES, securityCallers, withOneJob, type SecurityCaller } from "./rules/security-one-job.ts";
export { SERVICE_PACKAGE, isServerPackage, runCalls } from "./rules/service-run-main.ts";
export { SERVER_FRAMEWORKS, serverParts, type ServerPart } from "./rules/one-server.ts";
export { OTEL_HOME, OTEL_REGISTRARS, otelRegistrations } from "./rules/service-otel.ts";
export { maskText, rawLoopBreaks, rawLoops, type RawLoop, type RawLoopKind } from "./rules/no-raw-loop.ts";
export { replaceCalls, type ReplaceCall } from "./rules/replace-function.ts";
export { COMMON_ERROR_KINDS, ERROR_KIND_ENTRY } from "./rules/error-kinds.ts";
export { LADDER_FILES, LADDER_FORMAT } from "./rules/ladder-file.ts";
export { INSTRUMENT_CALLS } from "./rules/metric-plan.ts";
export { declaresProcedures, importsPropagationEntry, importsTelemetryEntry, PROPAGATION_ENTRY, TELEMETRY_ENTRY } from "./rules/telemetry-tested.ts";
export { applyKnown, KNOWN_OPTION, packageKey, parseKnown, type KnownPackage } from "./rules/known-packages.ts";
export { SHARED_ACTIONS, SHARED_CI, SHARED_WORKFLOWS, callsSharedCi } from "./rules/shared-ci.ts";
export { pinWorkflow } from "./pin-workflow.ts";
export { dependencySpecifiers, isGitSpecifier, isPinned } from "./rules/pinned-git-deps.ts";
export { isSourcePath, pathsOf } from "./rules/source-main.ts";
export { STRICT_OPTIONS } from "./rules/cue-preset.ts";
export { hasTests } from "./rules/tsconfig-test.ts";
export { IGNORE_AFTER, TRAIN_SCOPES } from "./rules/trust-policy.ts";
export { configsOfScript, scriptsOf } from "./rules/typed-files.ts";
export { npmManifests, SHARED_BUMPS, securityBumpsRule, type ManifestAnswer, type ManifestLookup } from "./rules/security-bumps.ts";
export { isBadVersion, parentsToRead, planNpmLock, planPnpmLock, type BumpTarget, type LockPlan, type ManifestOf, type ParentManifest, type SharedBump } from "./lock-bump.ts";
export { FIRST_CONTEXT_MINORS } from "./rules/context-range.ts";
export { lockedVersions, minorOf, publishedMinorRule, reachOf, type Minor } from "./rules/published-minor.ts";
export { NPM_REGISTRY, npmLookup, SHIPPED_FIELDS, UNSHIPPED_FILES, unreleasedChangeRule, type RegistryAnswer, type RegistryLookup } from "./rules/unreleased-change.ts";
export { namedVersions, setVersions } from "./rules/version-title.ts";
export { hiddenFailures, parseAdvisory, startsTests, swallowsTests, type Advisory, type HiddenFailure } from "./rules/job-fails.ts";
export {
  FILTER_KEYS,
  MATRIX_EXPAND_MAX,
  parseAction,
  parseWorkflow,
  type KeyLines,
  type ParsedAction,
  type ParsedInput,
  readAction,
  readWorkflow,
  type ParsedConcurrency,
  type ParsedJob,
  type ParsedRunner,
  type ParsedStep,
  type TriggerFilters,
  type ParsedWorkflow,
  type Workflow,
  type WorkflowInput,
  type WorkflowJob,
  type WorkflowPermissions,
  type WorkflowStep,
} from "./workflow.ts";
export { blockHash, compareLinked, githubFetch, HOME_TIMEOUT_MS, sharedDocsRule, type HomeAnswer, type HomeFetch, type LinkedResult } from "./rules/shared-docs.ts";
export { NO_READ_DAYS } from "./reads-record.ts";
export {
  annotations,
  createContext,
  fixRepository,
  formatResult,
  listRules,
  readConfig,
  runChecks,
  runCli,
  runFix,
  summaryMarkdown,
  USAGE,
  type CheckOptions,
  type CheckResult,
  type CliIo,
  type Finding,
  type FixedRule,
  type FixOptions,
  type FixReport,
  type FixResult,
  type RuleResult,
  type ShownResult,
} from "./run.ts";
export { findHomes, HOMES, MAP_RULE, mapMarkdown, mapText, mergeHomes, npmDrift, npmNames, npmPackagesOf, readOverlay, type Home, type HomeMember, type HomeState, type NpmDrift, type NpmDriftKind, type NpmPresence } from "./map.ts";
export { changelogSection, MAX_NOTES, npmUrl, releaseNotes, tagName } from "./release-text.ts";
export { mergeTemplate, repositoryWorkflow, templateGaps, workflowShape, type HasFile, type TemplateGap, type TemplateMerge } from "./template-current.ts";
export { rootScripts, TEMPLATE_FILES, templateTexts } from "./template-files.ts";
export { RETIRED_FILES, retiredFile, type RetiredFile } from "./retired.ts";
export { OWNERS, ownerOf, ownersOf, repoKeyer, sharedNames, type Owner, type RepoRef } from "./owners.ts";
export { inDependencyOrder, publishedPackages, type PublishedPackage } from "./published-packages.ts";
export { globFolders, globToRegExp, isWorkspaceFolder, packageFolders, parseWorkspaceGlobs, workspaceGlobs } from "./workspace.ts";
