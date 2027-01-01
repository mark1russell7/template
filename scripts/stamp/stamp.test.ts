import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { RETIRED_FILES } from "../../packages/conventions/src/retired.ts";
import { needsEachCommit, OWN_GROUP } from "../../packages/conventions/src/rules/main-runs-finish.ts";
import { minuteField, scheduleMinute } from "../../packages/conventions/src/rules/runner-budget.ts";
import { parseRoadmap } from "../../packages/site-pages/src/index.ts";
import { workflowShape } from "../../packages/conventions/src/template-current.ts";
import { rootScripts } from "../../packages/conventions/src/template-files.ts";
import { parseWorkflow } from "../../packages/conventions/src/workflow.ts";
import { evaluateExpression, groupParts } from "../../packages/conventions/src/workflow-expression.ts";
import { checkStamp, FIRST_CONVENTIONS, firstRoadmap, KEEP, type RootManifest, stamp, stampReleaseTrain, stampRoot } from "./stamp.ts";

const template = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** This function makes a repository in a new folder, with made-up versions from npm. */
async function stamped(npm?: string, { publicRepo = true, owner }: { readonly publicRepo?: boolean; readonly owner?: string } = {}): Promise<{ out: string; sha: string }> {
  const out = join(mkdtempSync(join(tmpdir(), "stamp-")), "demo-repo");
  const sha = await stamp({ name: "demo-repo", description: "One <line> of text.", npm, template, out, ref: "HEAD", latest: () => "9.8.7", publicRepo, owner });
  return { out, sha };
}

const read = (out: string, path: string): string => readFileSync(join(out, path), "utf8");

/** This function gives each file of a folder, by its path, except the folder `.git`. */
function filesUnder(root: string, folder = ""): string[] {
  return readdirSync(join(root, folder), { withFileTypes: true }).flatMap((entry) => {
    const path = folder ? `${folder}/${entry.name}` : entry.name;
    if (entry.name === ".git") return [];
    return entry.isDirectory() ? filesUnder(root, path) : [path];
  });
}

/** The owner of the template. It is the one owner that a new repository of another owner may still name. */
const TEMPLATE_OWNER = "mark1russell7";

/**
 * This function gives each place where a text names the owner of the template in a form that is not a use of the template: a
 * package scope (`@mark1russell7/`) and a path of the template (`mark1russell7/template`) are fine.
 */
function foreignOwnerMarks(text: string): string[] {
  return [...text.matchAll(new RegExp(`(?<!@)${TEMPLATE_OWNER}(?!/template\\b)`, "g"))].map((match) => text.slice(Math.max(0, match.index - 30), match.index + 40));
}

describe("the stamp", () => {
  it("gives the repository its own site, not the site of the template", async () => {
    const { out } = await stamped();
    const home = read(out, "packages/site/index.html");
    assert.match(home, /<title>demo-repo<\/title>/);
    assert.match(home, /One &lt;line&gt; of text\./);
    assert.match(home, /git clone https:\/\/github\.com\/mark1russell7\/demo-repo\.git/);
    assert.equal(existsSync(join(out, "packages/site/src/check-probe.ts")), false);
    assert.deepEqual(readdirSync(join(out, "packages")), ["site"]);
  });

  it("gives the install command when the repository has a package name", async () => {
    const { out } = await stamped("@mark1russell7/demo");
    assert.match(read(out, "packages/site/index.html"), /pnpm add @mark1russell7\/demo/);
    assert.equal((JSON.parse(read(out, ".github/site.json")) as { packages: string }).packages, "@mark1russell7/demo");
  });

  it("names the site in the site config, and pins the shared workflows of the deploy and of the check", async () => {
    const { out, sha } = await stamped();
    const text = read(out, ".github/site.json");
    const site = JSON.parse(text) as Record<string, unknown>;
    assert.equal(site["build"], "pnpm --filter @demo-repo/site run build");
    assert.equal(site["out"], "packages/site/dist");
    assert.equal(site["site-name"], "demo-repo");
    assert.deepEqual(site["env"], { SITE_BASE: "/{repo}" });
    assert.doesNotMatch(text, /@template\/site|"Template"|\{\{\w+\}\}/);
    const pages = read(out, ".github/workflows/pages.yml");
    assert.ok(pages.includes(`reusable-pages.yml@${sha} # main`));
    // The site values have one home: the Pages workflow gives none of them
    assert.doesNotMatch(pages, /\n    with:\n/);
    // The job site of ci.yml checks the site on each pull request, and CI OK needs it
    const ci = read(out, ".github/workflows/ci.yml");
    assert.ok(ci.includes(`uses: mark1russell7/template/.github/workflows/reusable-pages-check.yml@${sha} # main`));
    assert.match(ci, /\n    needs: \[[^\]]*\bsite\b[^\]]*\]\n/);
  });

  it("leaves no range of a package that the repository does not have", async () => {
    const { out } = await stamped();
    for (const path of ["package.json", "packages/site/package.json"]) assert.doesNotMatch(read(out, path), /workspace:/);
    const root = JSON.parse(read(out, "package.json")) as { name: string; devDependencies: Record<string, string>; conventions?: unknown; apiReport?: unknown };
    assert.equal(root.name, "demo-repo-monorepo");
    assert.deepEqual(root.conventions, FIRST_CONVENTIONS, "The repository gets the first conventions, not the exceptions of the template");
    assert.deepEqual(root.apiReport, { uniqueNames: true }, "The limits of undocumented name packages of the template, which the repository does not have");
    assert.equal(root.devDependencies["@mark1russell7/conventions"], "^9.8.7");
    assert.equal(root.devDependencies["@mark1russell7/template-cli"], "^9.8.7");
  });

  it("with link, gives each package of the template from its folder in the clone, and each other package from npm", async () => {
    const out = join(mkdtempSync(join(tmpdir(), "stamp-")), "demo-repo");
    await stamp({ name: "demo-repo", description: "x", template, out, ref: "HEAD", latest: () => "9.8.7", link: true });
    const root = JSON.parse(read(out, "package.json")) as { devDependencies: Record<string, string> };
    const site = JSON.parse(read(out, "packages/site/package.json")) as { devDependencies: Record<string, string> };
    const folder = (path: string): string => `link:${resolve(template, path).replace(/\\/g, "/")}`;
    assert.equal(root.devDependencies["@mark1russell7/conventions"], folder("packages/conventions"));
    assert.equal(root.devDependencies["@mark1russell7/template-cli"], folder("packages/cli"));
    assert.equal(site.devDependencies["@mark1russell7/site-pages"], folder("packages/site-pages"));
    assert.equal(site.devDependencies["vite"], "^9.8.7");
    for (const range of [...Object.values(root.devDependencies), ...Object.values(site.devDependencies)]) {
      if (range.startsWith("link:")) assert.ok(existsSync(join(range.slice("link:".length), "package.json")), range);
    }
  });

  it("gives a roadmap that the Status page reads", async () => {
    const { out } = await stamped();
    assert.equal(parseRoadmap(read(out, "docs/ROADMAP.md")).length, 1);
  });

  it("keeps check:api, because the check passes a repository of private packages", async () => {
    const { out } = await stamped();
    const root = JSON.parse(read(out, "package.json")) as { scripts: Record<string, string> };
    assert.equal(root.scripts["check:api"], "api-report check");
  });

  it("sets each schedule to the minute of the new repository", async () => {
    const { out } = await stamped();
    const pages = read(out, ".github/workflows/pages.yml");
    const minute = scheduleMinute("mark1russell7/demo-repo", ".github/workflows/pages.yml");
    assert.match(pages, new RegExp(`cron: "${minuteField(minute, 1)} `));
  });

  // GitHub keeps one run in progress and the newest run that waits in a group. The runs of push thus share one group for a
  // branch: five merges in a row start the run of the first merge and the run of the last merge.
  it("starts at most two runs on main for a row of merges, and it stops no run in progress (CI.md, \"One run for a row of merges\")", async () => {
    const { out } = await stamped();
    const pushed = readdirSync(join(out, ".github/workflows"))
      .map((file) => ({ file, text: read(out, `.github/workflows/${file}`) }))
      .filter(({ file, text }) => parseWorkflow(file, text).triggers.includes("push") && !needsEachCommit(file, text.split("\n")));
    assert.deepEqual(pushed.map(({ file }) => file).sort(), ["ci.yml", "pages.yml", "queue.yml", "security.yml"]);
    /** This function gives the parts of a group that are not the same for two merges, for example the commit or the ID of the run. */
    const moving = (group: string, name: string): string[] =>
      [...groupParts(group, "push", undefined, (path) => (path === "github.workflow" ? name : undefined))].filter((part) => part !== "ref");
    assert.deepEqual(moving(OWN_GROUP, "CI"), ["commit"]);
    for (const { file, text } of pushed) {
      const { name, concurrency } = parseWorkflow(file, text);
      assert.ok(concurrency, file);
      assert.deepEqual(moving(concurrency.group, name), [], file);
      const cancel = evaluateExpression(String(concurrency.cancelInProgress).replace(/^\$\{\{|\}\}$/g, ""), "push");
      assert.equal(cancel?.truthy, false, file);
    }
  });

  it("copies no folder that only the template needs", async () => {
    const { out } = await stamped();
    for (const path of ["scripts", "renovate", ".github/actions", ".github/workflows/site-audit.yml", ".github/workflows/actions-test.yml", "pnpm-lock.yaml"]) {
      assert.equal(existsSync(join(out, path)), false, path);
    }
    assert.deepEqual(
      readdirSync(join(out, ".github/workflows")).filter((file) => file.startsWith("reusable-")),
      [],
    );
  });

  it("gives a security workflow that also passes in a private repository: the pinned action, and no checkout of the template", async () => {
    const { out, sha } = await stamped();
    const security = read(out, ".github/workflows/security.yml");
    assert.ok(security.includes(`uses: mark1russell7/template/.github/actions/security-scan@${sha} # main`));
    // A sparse checkout before the action leaves a partial clone, and in a private repository the checkout of the base then fails
    assert.doesNotMatch(security, /sparse-checkout|github\.repository ==/);
    // The template itself runs the action of its own commit, so its file keeps the step
    assert.match(read(template, ".github/workflows/security.yml"), /- if: github\.repository == 'mark1russell7\/template'\n[\s\S]*?sparse-checkout: \.github\/actions\n/);
    // The action chooses the scans: "auto" skips the parts that need GitHub Advanced Security in a private repository
    assert.doesNotMatch(security, /\b(dependency-review|codeql|osv-upload): /);
  });

  it("gives the queue, pinned to the shared workflow (CI.md, \"The queue\")", async () => {
    const { out, sha } = await stamped();
    const queue = read(out, ".github/workflows/queue.yml");
    assert.ok(queue.includes(`uses: mark1russell7/template/.github/workflows/reusable-queue.yml@${sha} # main`));
    assert.match(queue, /types: \[auto_merge_enabled\]/);
  });

  it("gives the lockfile workflow, pinned to the shared workflow (CI.md, \"The lockfile of a branch\")", async () => {
    const { out, sha } = await stamped();
    const lockfile = read(out, ".github/workflows/lockfile.yml");
    assert.ok(lockfile.includes(`uses: mark1russell7/template/.github/workflows/reusable-lockfile.yml@${sha} # main`));
    assert.match(lockfile, /\n {2}workflow_dispatch:\n/);
  });

  it("gives the clock-forward run, pinned to the shared workflow, with a daily schedule (CI.md, \"The clock-forward run\")", async () => {
    const { out, sha } = await stamped();
    const clock = read(out, ".github/workflows/clock-forward.yml");
    assert.ok(clock.includes(`uses: mark1russell7/template/.github/workflows/reusable-clock-forward.yml@${sha} # main`));
    assert.match(clock, /- cron: "\d+ \d+ \* \* \*"/);
  });

  it("gives the MIT license only to a public repository", async () => {
    assert.match(read((await stamped()).out, "LICENSE"), /MIT License/);
    const { out } = await stamped(undefined, { publicRepo: false });
    assert.equal(existsSync(join(out, "LICENSE")), false);
    for (const path of KEEP) assert.ok(existsSync(join(out, path)), path);
  });

  it("sets the license field UNLICENSED in each manifest of a private repository, and not in a public one", async () => {
    const licenses = (out: string): unknown[] => ["package.json", "packages/site/package.json"].map((path) => (JSON.parse(read(out, path)) as { license?: unknown }).license);
    assert.deepEqual(licenses((await stamped(undefined, { publicRepo: false })).out), ["UNLICENSED", "UNLICENSED"]);
    assert.deepEqual(licenses((await stamped()).out), [undefined, undefined]);
  });

  it("gives no license when nobody tells that the repository is public", async () => {
    const out = join(mkdtempSync(join(tmpdir(), "stamp-")), "demo-repo");
    await stamp({ name: "demo-repo", description: "x", template, out, ref: "HEAD", latest: () => "9.8.7" });
    assert.equal(existsSync(join(out, "LICENSE")), false);
  });

  it("stops when the folder exists", async () => {
    const { out } = await stamped();
    await assert.rejects(stamp({ name: "demo-repo", description: "x", template, out, ref: "HEAD", latest: () => "1.0.0" }), /The folder exists/);
  });
});

describe("the owner of the stamp", () => {
  it("names the owner that the option gives, and no other owner, in each file of the result", async () => {
    const { out } = await stamped(undefined, { owner: "acme-labs" });
    const home = read(out, "packages/site/index.html");
    assert.match(home, /git clone https:\/\/github\.com\/acme-labs\/demo-repo\.git/);
    // The link to the repository is in the shared site bar. The Pages workflow makes the bar from the name of the repository
    assert.equal((JSON.parse(read(out, ".github/site.json")) as Record<string, unknown>)["site-bar"], true);
    assert.match(read(out, "packages/site/src/page.test.ts"), /github\.com\/acme-labs\/demo-repo/);
    assert.match(read(out, ".github/workflows/pages.yml"), /https:\/\/acme-labs\.github\.io\/demo-repo\//);
    // The files that the stamp copies keep their prose about the template, and the jobs of ci.yml for the template do not run here
    const copied = new Set(KEEP.filter((path) => path !== "package.json"));
    for (const path of filesUnder(out).filter((file) => !copied.has(file))) assert.deepEqual(foreignOwnerMarks(read(out, path)), [], path);
  });

  it("uses the owner of the template when the option is absent", async () => {
    const { out } = await stamped();
    assert.match(read(out, "packages/site/index.html"), /github\.com\/mark1russell7\/demo-repo/);
  });

  it("sets each schedule to the minute of the repository of the owner", async () => {
    const { out } = await stamped(undefined, { owner: "acme-labs" });
    const pages = read(out, ".github/workflows/pages.yml");
    assert.match(pages, new RegExp(`cron: "${minuteField(scheduleMinute("acme-labs/demo-repo", ".github/workflows/pages.yml"), 1)} `));
    assert.notEqual(scheduleMinute("acme-labs/demo-repo", ".github/workflows/pages.yml"), scheduleMinute("mark1russell7/demo-repo", ".github/workflows/pages.yml"));
  });

  it("refuses an owner that is not a GitHub owner", async () => {
    for (const owner of ["", "a/b", "-x", "x-", "a--b", "a b", "a".repeat(40)]) {
      const out = join(mkdtempSync(join(tmpdir(), "stamp-")), "demo-repo");
      await assert.rejects(stamp({ name: "demo-repo", description: "x", template, out, ref: "HEAD", latest: () => "1.0.0", owner }), /Invalid owner/, owner);
      assert.equal(existsSync(out), false, owner);
    }
  });
});

describe("the release train of the stamp", () => {
  it("keeps no entry of a package that the new repository does not have", async () => {
    const { out } = await stamped();
    const root = JSON.parse(read(out, "package.json")) as Record<string, unknown>;
    assert.equal("releaseTrain" in root, false);
    assert.doesNotMatch(read(out, "package.json"), /packing/);
  });

  it("keeps an entry only when the folder is in the repository and its package has the dependency", () => {
    const train = { keep: { "packages/site": { "@x/a": "Why a.", "@x/b": "Why b." }, "packages/gone": { "@x/c": "Why c." } }, other: 1 };
    const have = new Map([["packages/site", new Set(["@x/a"])]]);
    assert.deepEqual(stampReleaseTrain(train, have), { other: 1, keep: { "packages/site": { "@x/a": "Why a." } } });
    assert.deepEqual(stampReleaseTrain(train, new Map()), { other: 1 });
    assert.equal(stampReleaseTrain({ keep: train.keep }, new Map()), undefined);
    assert.equal(stampReleaseTrain(undefined, have), undefined);
  });

  it("gives stampRoot no releaseTrain from the template, and does not change the template", () => {
    const keep = { "packages/site": { "@mark1russell7/packing": "Exact 0.6.1." } };
    const source: RootManifest = { name: "template-monorepo", scripts: {}, devDependencies: {}, releaseTrain: { keep } };
    assert.equal("releaseTrain" in stampRoot(source, "demo-repo", new Set<string>(), () => "^1.0.0"), false);
    assert.deepEqual(stampRoot(source, "demo-repo", new Set<string>(), () => "^1.0.0", new Map([["packages/site", new Set(["@mark1russell7/packing"])]]))["releaseTrain"], { keep });
    assert.deepEqual(source["releaseTrain"], { keep });
  });
});

describe("KEEP", () => {
  it("gives no retired file of the template to a new repository", () => {
    for (const file of RETIRED_FILES) {
      assert.equal(KEEP.some((path) => path === file.path || (path.endsWith("/") && file.path.startsWith(path))), false, file.path);
    }
  });
});

describe("rootScripts", () => {
  it("removes a script that names a path of the template, and each call of it", () => {
    const scripts = rootScripts({
      test: "pnpm -r run test && pnpm run test:homes && pnpm run test:actions",
      "test:homes": 'node --test "scripts/homes/*.test.ts"',
      "test:actions": 'node --test ".github/actions/*.test.ts"',
      "homes:exports": "node scripts/homes/exports.ts",
      "check:api": "api-report check",
      typecheck: "pnpm -r run typecheck",
      package: "tsx packages/cli/src/index.ts package",
    });
    assert.deepEqual(scripts, { test: "pnpm -r run test", "check:api": "api-report check", typecheck: "pnpm -r run typecheck", package: "template package", template: "template repo" });
  });
});

describe("stampRoot", () => {
  it("gives a new repository the console rule with fail on, so its first console call fails at once", () => {
    const source: RootManifest = { name: "template-monorepo", scripts: {}, devDependencies: {} };
    const rule = (stampRoot(source, "demo-repo", new Set<string>(), () => "^1.0.0")["conventions"] as typeof FIRST_CONVENTIONS).rules["no-console"];
    assert.equal(rule.fail, true);
    assert.ok(rule.reason.length > 0);
  });

  it("leaves out the update exceptions of the template, because each one names a package of the template", () => {
    const source: RootManifest = { name: "template-monorepo", scripts: {}, devDependencies: {}, releaseTrain: { keep: { "packages/site": { "made-up": "A made-up reason." } } } };
    assert.equal("releaseTrain" in stampRoot(source, "demo-repo", new Set<string>(), () => "^1.0.0"), false);
  });

  it("leaves out the exceptions of the template, because each one names a file that the repository does not get", () => {
    const exceptions = { rules: { "typed-scripts": { generated: ["made-up/bundles/*.mjs"], reason: "A made-up build writes these files." } } };
    const source: RootManifest = { name: "template-monorepo", private: true, scripts: {}, devDependencies: {}, conventions: exceptions };
    const root = stampRoot(source, "demo-repo", new Set<string>(), () => "^1.0.0");
    assert.deepEqual(root["conventions"], FIRST_CONVENTIONS);
    assert.equal(root["private"], true);
    assert.deepEqual(source["conventions"], exceptions);
  });
});

describe("checkStamp", () => {
  const states = (out: string): Record<string, string> =>
    Object.fromEntries(checkStamp({ repo: out, template, ref: "HEAD", publicRepo: true }).files.filter((file) => file.state !== "same").map((file) => [file.path, file.state]));

  it("finds no change in a repository that the stamp made at the same commit", async () => {
    const { out } = await stamped();
    assert.deepEqual(states(out), {});
  });

  it("asks for the license only in a public repository", async () => {
    const { out } = await stamped(undefined, { publicRepo: false });
    assert.deepEqual(states(out), { LICENSE: "missing" });
    assert.deepEqual(checkStamp({ repo: out, template, ref: "HEAD" }).files.filter((file) => file.state !== "same"), []);
  });

  it("does not count the parts that the stamp sets for each repository, or what the repository adds", async () => {
    const { out } = await stamped();
    const ci = join(out, ".github/workflows/ci.yml");
    writeFileSync(ci, read(out, ".github/workflows/ci.yml").replace(/@[0-9a-f]{40} # main/g, `@${"c".repeat(40)} # main`).replace(/\n/g, "\r\n"));
    const root = JSON.parse(read(out, "package.json")) as RootManifest;
    root.name = "other-monorepo";
    root.scripts["own"] = "node own.ts";
    root.devDependencies["playwright"] = "^1.56.1";
    for (const dep of Object.keys(root.devDependencies)) if (root.devDependencies[dep] === "^9.8.7") root.devDependencies[dep] = "^0.1.0";
    // The exceptions of the repository are its own
    const own = { ...root, conventions: { rules: { "typed-scripts": { ignore: ["own.mjs"], reason: "A made-up tool reads this file." } } } };
    writeFileSync(join(out, "package.json"), `${JSON.stringify(own, null, 2)}\n`);
    assert.deepEqual(states(out), {});
  });

  it("finds a changed text, a missing file and a package.json field that the stamp would change", async () => {
    const { out } = await stamped();
    // A line that the repository adds does not count. A line of the template that it does not have counts.
    writeFileSync(join(out, "RELEASING.md"), `${read(out, "RELEASING.md")}\nOne more line.\n`);
    writeFileSync(join(out, "CLAUDE.md"), read(out, "CLAUDE.md").replace(/^- Use the active voice\..*$/m, ""));
    rmSync(join(out, "LICENSE"));
    const root = JSON.parse(read(out, "package.json")) as RootManifest;
    delete root.scripts["typecheck"];
    writeFileSync(join(out, "package.json"), `${JSON.stringify(root, null, 2)}\n`);
    assert.deepEqual(states(out), { "CLAUDE.md": "differs", LICENSE: "missing", "package.json": "differs" });
    const fields = Object.fromEntries(checkStamp({ repo: out, template, ref: "HEAD", publicRepo: true }).files.map((file) => [file.path, file.fields]));
    assert.deepEqual(fields["package.json"], ["scripts.typecheck"]);
    assert.deepEqual(fields["CLAUDE.md"], ["## Writing style"]);
  });
});

describe("workflowShape", () => {
  it("removes the commit of each pin and the minute of each schedule", () => {
    const a = `on:\n  schedule:\n    - cron: "17 6 * * 1"\njobs:\n  ci:\n    uses: ./.github/workflows/reusable-ci.yml\n`;
    const b = `on:\n  schedule:\n    - cron: "42 6 * * 1"\njobs:\n  ci:\n    uses: mark1russell7/template/.github/workflows/reusable-ci.yml@${"d".repeat(40)} # main\n`;
    assert.equal(workflowShape(a), workflowShape(b));
    assert.notEqual(workflowShape(a), workflowShape(b.replace("6 * * 1", "7 * * 1")));
  });
});

describe("firstRoadmap", () => {
  it("has one row", () => {
    assert.equal(parseRoadmap(firstRoadmap("demo")).length, 1);
  });
});
