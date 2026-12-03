// Tests of the window of updates of the shared Renovate presets (renovate/README.md, "The window of updates").
// Renovate rebases and updates an open pull request only in the window of its schedule. Without this setting, Renovate
// pushed to metrograph-labs/capacity#68 14 times in 2 days outside its window, and each push started CI again.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path: string): Record<string, unknown> => JSON.parse(readFileSync(new URL(`../../${path}`, import.meta.url), "utf8")) as Record<string, unknown>;
const base = read("renovate/base.json");

test("the base preset updates an open pull request only in the window of its schedule", () => {
  assert.equal(base["updateNotScheduled"], false);
});

test("a security update keeps a window of any time, so it does not wait for the weekly window", () => {
  const alerts = base["vulnerabilityAlerts"] as Record<string, unknown>;
  assert.deepEqual(alerts["schedule"], ["at any time"]);
});

test("no package rule of a preset sets updateNotScheduled back to true", () => {
  for (const name of ["base", "automerge", "default", "weekly", "expo"]) {
    const preset = read(`renovate/${name}.json`);
    assert.notEqual(preset["updateNotScheduled"], true, name);
    const rules = (preset["packageRules"] ?? []) as readonly Record<string, unknown>[];
    for (const rule of rules) assert.notEqual(rule["updateNotScheduled"], true, `${name}: ${String(rule["description"])}`);
  }
});
