/**
 * The budget of git starts of each test file. The setup counts the git starts of the file and compares the count with
 * `git-starts.json`. A file above its budget fails. A file budget that is more than the next multiple of 10 above the count
 * also fails, so each gain stays held.
 */
import { readFileSync } from "node:fs";
import { afterAll, beforeAll } from "vitest";
import { countProcessStarts, parseStartBudgets, ranInFull, startBudgetBreak } from "@mark1russell7/rigor-testkit/process-starts";

const counts = countProcessStarts();
const source = "test/git-starts.json";
const budgets = parseStartBudgets(readFileSync(new URL("git-starts.json", import.meta.url), "utf8"), source);
const advice = "Make the repositories with gitFixtures of @mark1russell7/rigor-testkit/git-fixture: stageAll for a check that reads only the index, and shared for the cases with the same files.";

beforeAll(() => counts.clear());
afterAll(({}, suite) => {
  const message = startBudgetBreak(suite.file.name, counts, budgets, { source, advice, inFull: ranInFull(suite.tasks) });
  if (message !== undefined) throw new Error(message);
});
