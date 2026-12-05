// Tests of the groups of the shared base preset (renovate/base.json). A later package rule wins in Renovate. So a group
// rule for a container image of a workflow must come after the group rules of the manager github-actions, or the image
// goes in the "GitHub Actions" group. The Playwright image and the Playwright package must stay in one group: render#95
// and render#104 (2026-12-05) moved the package with no new image, and the browser tests failed.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

interface Rule {
  readonly extends?: readonly string[];
  readonly matchManagers?: readonly string[];
  readonly matchDatasources?: readonly string[];
  readonly matchPackageNames?: readonly string[];
  readonly matchDepTypes?: readonly string[];
  readonly rangeStrategy?: string;
  readonly groupSlug?: string;
  readonly minimumReleaseAge?: string | null;
}

const base = JSON.parse(readFileSync(new URL("../../renovate/base.json", import.meta.url), "utf8")) as { packageRules: readonly Rule[] };
const rules = base.packageRules;

/** This function gives true when a rule can match a Docker image that the manager github-actions finds. */
const dockerRule = (r: Rule): boolean => (r.matchDatasources ?? []).includes("docker");
const actionsGroup = (r: Rule): boolean => (r.matchManagers ?? []).includes("github-actions") && r.groupSlug !== undefined;

test("each group rule of a Docker image comes after each group rule of the GitHub Actions", () => {
  const lastActions = rules.reduce((at, r, i) => (actionsGroup(r) ? i : at), -1);
  assert.ok(lastActions >= 0, "the preset has group rules of the GitHub Actions");
  rules.forEach((r, i) => {
    if (dockerRule(r) && r.groupSlug !== undefined) assert.ok(i > lastActions, `rule ${String(i)} (${r.groupSlug}) comes before rule ${String(lastActions)}`);
  });
});

test("the Playwright packages and the Playwright image share one group, and the package has an exact pin", () => {
  const npm = rules.find((r) => (r.extends ?? []).includes("monorepo:playwright"));
  const image = rules.find((r) => dockerRule(r) && (r.matchPackageNames ?? []).includes("mcr.microsoft.com/playwright"));
  assert.ok(npm && image, "the preset has a Playwright rule for the packages and for the image");
  assert.equal(npm.groupSlug, "playwright");
  assert.equal(image.groupSlug, npm.groupSlug);
  assert.equal(npm.rangeStrategy, "pin");
  assert.deepEqual(npm.matchDepTypes, ["devDependencies"]);
  assert.equal(image.minimumReleaseAge, null);
});
