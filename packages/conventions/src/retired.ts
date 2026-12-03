/**
 * The files that the template gave to each repository and gives no more. The rule `retired-files` breaks on each one
 * that a repository keeps, and the template sync of the release train deletes them.
 */

/** A file that the template gave to each repository, and gives no more. */
export interface RetiredFile {
  /** The path of the file from the root of a repository. */
  readonly path: string;
  /** The day on which the template stopped giving the file (`YYYY-MM-DD`). */
  readonly since: string;
  /** Why the template stopped giving the file. */
  readonly reason: string;
}

/** The reason of the AI review files. */
const AI_REVIEW =
  "A pull request from a fork gets no API key, so the AI review does not review an outside pull request. Each review that runs uses an API key that costs money. The owner stopped the AI review on 2026-12-03.";

/** Each retired file, by path. */
export const RETIRED_FILES: readonly RetiredFile[] = [
  { path: ".github/workflows/ai-review.yml", since: "2026-12-03", reason: AI_REVIEW },
  { path: ".github/workflows/codex-review.yml", since: "2026-12-03", reason: AI_REVIEW },
  { path: "AI-REVIEW.md", since: "2026-12-03", reason: AI_REVIEW },
  { path: "CODEX-REVIEW.md", since: "2026-12-03", reason: AI_REVIEW },
];

/** This function gives the retired file of a path, or undefined. */
export function retiredFile(path: string): RetiredFile | undefined {
  return RETIRED_FILES.find((file) => file.path === path);
}
