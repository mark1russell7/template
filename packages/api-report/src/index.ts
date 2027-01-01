/**
 * The report of the public API of each package of a workspace, from its built `.d.ts` files. Each
 * package keeps its report in `test/api/public-api.txt`. The command `api-report check` fails when a
 * report differs from the build, and it shows the diff. Thus each change of the API shows in the
 * pull request.
 *
 * ```sh
 * pnpm -r build
 * api-report update
 * api-report check
 * ```
 */
export {
  declarationKinds,
  parseDeclarations,
  statementsOf,
  type DeclarationInfo,
  type DeclarationKind,
  type ImportBinding,
  type LocalExport,
  type Reexport,
} from "./declarations.ts";
export { diffLines, unifiedDiff, type DiffLine, type UnifiedDiffOptions } from "./diff.ts";
export {
  binsOf,
  byCode,
  declarationPathOf,
  entriesOf,
  patternMatch,
  publishedManifest,
  PUBLISH_CONFIG_FIELDS,
  targetOf,
  type Bin,
  type Entry,
  type EntryFile,
  type Manifest,
} from "./entries.ts";
export { fitChanges, fitProgram, fitSelf, type FitCheck, type FitProgram, type FitResult, type FitStubs, type FitVerdict, type Typecheck, type TypeDiagnostic } from "./fit.ts";
export { FAILURE_KINDS, warningText, warnsUntil, type FailureDays, type FailureId, type FailureKind, type FailureKinds } from "./failures.ts";
export { REPORT_FORM, reportForm, reportGraph, type ReportGraph, type ReportNode } from "./links.ts";
export { typeParametersOf } from "./names.ts";
export { apiModel, MODEL_FORMAT, packageModel, undocumentedExports, type ApiDeclaration, type ApiEntry, type ApiModel, type ApiModelFile, type ApiName, type ApiNameKind } from "./model.ts";
export { pageFaults, reportEntries, type ApiPage, type FrontmatterValue } from "./page.ts";
export { referencePage } from "./reference.ts";
export { apiReport, DEFAULT_TOOL, HEADER_LINES, packageReport, type PackageReportOptions, type ReportOptions } from "./report.ts";
export {
  formatResult,
  readConfig,
  REPORT_FILE,
  runCli,
  runReports,
  summaryMarkdown,
  USAGE,
  writeModel,
  type ApiReportConfig,
  type CliIo,
  type Mode,
  type ModelOptions,
  type PackageResult,
  type RunOptions,
  type RunResult,
} from "./run.ts";
export {
  apiLevel,
  bumpOf,
  changesetBumps,
  checkBump,
  classifyReports,
  largerBump,
  neededBump,
  parseVersion,
  type ApiChange,
  type ApiChangeKind,
  type ApiExport,
  type ApiLevel,
  type Bump,
  type BumpCheck,
  type Version,
} from "./semver.ts";
export {
  formatSelf,
  formatSemver,
  gitRead,
  parseTscOutput,
  runSelf,
  runSemver,
  runSemverCli,
  SEMVER_USAGE,
  tscTypecheck,
  type GitRead,
  type SelfOptions,
  type SelfPackage,
  type SemverOptions,
  type SemverPackage,
  type SemverResult,
} from "./semver-run.ts";
export { globFolders, globToRegExp, packageFolders, reportFolders, workspaceGlobs } from "@mark1russell7/conventions/workspace";
