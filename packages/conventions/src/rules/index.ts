/**
 * The list of the rules, in the order of the output.
 */
import type { Rule } from "../rule.ts";
import { releaseBreakMark } from "./release-break-mark.ts";
import { changelogVersion } from "./changelog-version.ts";
import { cuePreset } from "./cue-preset.ts";
import { gateAfterCancel } from "./gate-after-cancel.ts";
import { gateRecordRule } from "./gate-record.ts";
import { gateTrigger } from "./gate-trigger.ts";
import { generatedFiles } from "./generated-files.ts";
import { securityGate } from "./security-gate.ts";
import { securityOneJob } from "./security-one-job.ts";
import { summaryFailsClosed } from "./summary-fails-closed.ts";
import { summaryJobRule } from "./summary-job.ts";
import { summaryCheckRequiredRule } from "./summary-check-required.ts";
import { releaseModeRule } from "./release-mode.ts";
import { callPermissions } from "./call-permissions.ts";
import { setupCue } from "./setup-cue.ts";
import { setupPnpm } from "./setup-pnpm.ts";
import { draftSkipsCi } from "./draft-skips-ci.ts";
import { filteredInstall } from "./filtered-install.ts";
import { sharedCi } from "./shared-ci.ts";
import { serviceRunMain } from "./service-run-main.ts";
import { contextRange } from "./context-range.ts";
import { oneServer } from "./one-server.ts";
import { otelOneContext, serviceOtel } from "./service-otel.ts";
import { contextGated, telemetryTested } from "./telemetry-tested.ts";
import { propertiesAwaited } from "./properties-awaited.ts";
import { errorKinds } from "./error-kinds.ts";
import { ladderFile } from "./ladder-file.ts";
import { metricPlan } from "./metric-plan.ts";
import { homeModule } from "./home-module.ts";
import { homePackage } from "./home-package.ts";
import { homeShape } from "./home-shape.ts";
import { licenseFile } from "./license-file.ts";
import { coverageProvider } from "./coverage-provider.ts";
import { mainCheck } from "./main-check.ts";
import { appBrowserTest, libraryMutated, packageTested } from "./minimum-checks.ts";
import { mainRunsFinish } from "./main-runs-finish.ts";
import { movedRepoCalls } from "./moved-repo-calls.ts";
import { movedRepoNames } from "./moved-repo-names.ts";
import { mutationPlan } from "./mutation-plan.ts";
import { noBuildOutput } from "./no-build-output.ts";
import { noConsole } from "./no-console.ts";
import { noRawLoop } from "./no-raw-loop.ts";
import { followHashRule } from "./follow-hash.ts";
import { noLocalPaths } from "./no-local-paths.ts";
import { packNoBuildinfo } from "./pack-no-buildinfo.ts";
import { packSourceMaps } from "./pack-source-maps.ts";
import { publishTextSafe } from "./publish-text-safe.ts";
import { exportsRequire } from "./exports-require.ts";
import { apiReportScript } from "./api-report-script.ts";
import { pagesAfterRelease } from "./pages-after-release.ts";
import { offlineForget } from "./offline-forget.ts";
import { pagesSite } from "./pages-site.ts";
import { siteCheckInCi } from "./site-check-in-ci.ts";
import { siteCheckOn } from "./site-check-on.ts";
import { releaseCheckInCi } from "./release-check-in-ci.ts";
import { gitPinOnNpm } from "./git-pin-on-npm.ts";
import { pinnedGitDeps } from "./pinned-git-deps.ts";
import { noStrayLockfiles } from "./no-stray-lockfiles.ts";
import { pnpmYamlParses } from "./pnpm-yaml-parses.ts";
import { pipeFails } from "./pipe-fails.ts";
import { jobFails } from "./job-fails.ts";
import { jobInstall } from "./job-install.ts";
import { jobLimitFloor } from "./job-limit-floor.ts";
import { playwrightInstall } from "./playwright-install.ts";
import { pnpmInstall } from "./pnpm-install.ts";
import { pushMainOnly } from "./push-main-only.ts";
import { publishedMinor } from "./published-minor.ts";
import { releaseFiles } from "./release-files.ts";
import { renovateSchedule } from "./renovate-schedule.ts";
import { replaceFunction } from "./replace-function.ts";
import { requiredScripts } from "./required-scripts.ts";
import { retiredFiles } from "./retired-files.ts";
import { templateCurrent } from "./template-current.ts";
import { roadmapParses } from "./roadmap-parses.ts";
import { runnerBudget } from "./runner-budget.ts";
import { runnerPeak } from "./runner-peak.ts";
import { scheduleDispatch } from "./schedule-dispatch.ts";
import { lockInGatePaths } from "./lock-in-gate-paths.ts";
import { manifestInGatePaths } from "./manifest-in-gate-paths.ts";
import { dispatchCheckName } from "./dispatch-check-name.ts";
import { skipSaysWhy } from "./skip-says-why.ts";
import { windowGate } from "./window-gate.ts";
import { scheduleLiterals } from "./schedule-literals.ts";
import { sharedDocs } from "./shared-docs.ts";
import { sourceMain } from "./source-main.ts";
import { testFilesRun } from "./test-files-run.ts";
import { testPorts } from "./test-ports.ts";
import { testsRequired } from "./tests-required.ts";
import { tsconfigTest } from "./tsconfig-test.ts";
import { typedFiles } from "./typed-files.ts";
import { typedScripts } from "./typed-scripts.ts";
import { trustPolicy } from "./trust-policy.ts";
import { securityBumps } from "./security-bumps.ts";
import { securityOverrides } from "./security-overrides.ts";
import { unreleasedChange } from "./unreleased-change.ts";
import { changesetsConfig } from "./changesets-config.ts";
import { versionTitle } from "./version-title.ts";
import { workflowParses } from "./workflow-parses.ts";
import { networkStepLimit } from "./network-step-limit.ts";
import { workspaceProtocol } from "./workspace-protocol.ts";

/** Each rule of the check. */
export const RULES: readonly Rule[] = [
  pinnedGitDeps,
  gitPinOnNpm,
  workspaceProtocol,
  trustPolicy,
  securityBumps,
  securityOverrides,
  sourceMain,
  serviceRunMain,
  oneServer,
  serviceOtel,
  otelOneContext,
  telemetryTested,
  contextGated,
  propertiesAwaited,
  metricPlan,
  errorKinds,
  ladderFile,
  contextRange,
  tsconfigTest,
  cuePreset,
  requiredScripts,
  noBuildOutput,
  generatedFiles,
  noLocalPaths,
  noConsole,
  noRawLoop,
  replaceFunction,
  followHashRule,
  apiReportScript,
  releaseFiles,
  unreleasedChange,
  changesetsConfig,
  versionTitle,
  publishedMinor,
  changelogVersion,
  releaseBreakMark,
  typedScripts,
  typedFiles,
  mainCheck,
  testsRequired,
  packageTested,
  libraryMutated,
  appBrowserTest,
  testPorts,
  testFilesRun,
  roadmapParses,
  workflowParses,
  networkStepLimit,
  pnpmYamlParses,
  noStrayLockfiles,
  runnerBudget,
  runnerPeak,
  mainRunsFinish,
  pushMainOnly,
  draftSkipsCi,
  pipeFails,
  jobFails,
  jobInstall,
  jobLimitFloor,
  gateAfterCancel,
  gateRecordRule,
  gateTrigger,
  mutationPlan,
  securityOneJob,
  securityGate,
  summaryJobRule,
  summaryFailsClosed,
  summaryCheckRequiredRule,
  releaseModeRule,
  callPermissions,
  sharedCi,
  setupCue,
  setupPnpm,
  filteredInstall,
  pnpmInstall,
  playwrightInstall,
  movedRepoCalls,
  movedRepoNames,
  scheduleLiterals,
  renovateSchedule,
  scheduleDispatch,
  lockInGatePaths,
  manifestInGatePaths,
  dispatchCheckName,
  skipSaysWhy,
  windowGate,
  homePackage,
  homeShape,
  homeModule,
  licenseFile,
  coverageProvider,
  packNoBuildinfo,
  packSourceMaps,
  publishTextSafe,
  exportsRequire,
  pagesSite,
  offlineForget,
  siteCheckInCi,
  siteCheckOn,
  releaseCheckInCi,
  pagesAfterRelease,
  sharedDocs,
  retiredFiles,
  templateCurrent,
];

export { noStrayLockfiles, publishedMinor };
export { appBrowserTest, libraryMutated, packageTested };
export { contextGated, contextRange, errorKinds, ladderFile, metricPlan, oneServer, otelOneContext, propertiesAwaited, serviceOtel, telemetryTested };
export { apiReportScript, callPermissions, changelogVersion, changesetsConfig, coverageProvider, cuePreset, draftSkipsCi, exportsRequire, filteredInstall, followHashRule, gateAfterCancel, gateRecordRule, gateTrigger, generatedFiles, gitPinOnNpm, securityBumps, securityGate, securityOneJob, securityOverrides, serviceRunMain, setupCue, setupPnpm, sharedCi, summaryFailsClosed, summaryJobRule, releaseModeRule, homeModule, homePackage, homeShape, jobFails, jobInstall, jobLimitFloor, licenseFile, mainCheck, mainRunsFinish, movedRepoCalls, movedRepoNames, mutationPlan, networkStepLimit, noBuildOutput, noConsole, noLocalPaths, noRawLoop, packNoBuildinfo, packSourceMaps, pagesAfterRelease, pagesSite, pinnedGitDeps, pipeFails, playwrightInstall, pnpmInstall, pnpmYamlParses, pushMainOnly, releaseCheckInCi, releaseFiles, renovateSchedule, requiredScripts, retiredFiles, roadmapParses, runnerBudget, runnerPeak, scheduleLiterals, sharedDocs, siteCheckInCi, siteCheckOn, sourceMain, testPorts, testsRequired, trustPolicy, tsconfigTest, typedFiles, typedScripts, unreleasedChange, versionTitle, workflowParses, workspaceProtocol, publishTextSafe, releaseBreakMark, summaryCheckRequiredRule, scheduleDispatch, lockInGatePaths, manifestInGatePaths, dispatchCheckName, skipSaysWhy, windowGate, testFilesRun, replaceFunction, templateCurrent };
