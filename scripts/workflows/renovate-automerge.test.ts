// Tests of the shared automerge preset (renovate/automerge.json): Renovate merges a PR only when its branch is up to date.
// The base preset sets rebaseWhen "conflicted". A stale lockfile PR then merges on the CI of an old base: a text merge of
// pnpm-lock.yaml can leave a duplicate key with no conflict, and main fails with ERR_PNPM_BROKEN_LOCKFILE (backup#13, 11-30).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

interface Rule {
  readonly description?: string;
  readonly matchManagers?: readonly string[];
  readonly automerge?: boolean;
  readonly rebaseWhen?: string;
}

const read = (path: string): Record<string, unknown> => JSON.parse(readFileSync(new URL(`../../${path}`, import.meta.url), "utf8")) as Record<string, unknown>;
const automerge = read("renovate/automerge.json");
const rules = (automerge["packageRules"] ?? []) as readonly Rule[];

test("the base preset keeps rebaseWhen conflicted, so the automerge preset must set its own", () => {
  assert.equal(read("renovate/base.json")["rebaseWhen"], "conflicted");
});

test("lock file maintenance merges only from a branch that is up to date", () => {
  const lfm = automerge["lockFileMaintenance"] as Rule;
  assert.equal(lfm.automerge, true);
  assert.equal(lfm.rebaseWhen, "behind-base-branch");
});

test("each rule that turns automerge on brings the branch up to date first", () => {
  const on = rules.filter((rule) => rule.automerge === true);
  assert.ok(on.length > 0);
  for (const rule of on) assert.equal(rule.rebaseWhen, "behind-base-branch", rule.description);
});

test("each npm rule that turns automerge off again sets its own rebaseWhen, as a later rule wins in Renovate", () => {
  const off = rules.filter((rule) => rule.automerge === false && (rule.matchManagers === undefined || rule.matchManagers.includes("npm")));
  for (const rule of off) assert.equal(rule.rebaseWhen, "conflicted", rule.description);
});
