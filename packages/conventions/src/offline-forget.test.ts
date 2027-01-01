// The rule offline-forget on fixture repositories: a site with the offline worker reads the message of a removal.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { gitFixtures } from "@mark1russell7/rigor-testkit/git-fixture";
import { afterAll, describe, expect, it } from "vitest";
import { runChecks, type RuleResult } from "./index.ts";

const repos = gitFixtures("conventions-offline-forget-");
afterAll(() => repos.remove());

const VITE = 'import { defineConfig } from "vite";\nimport { siteOffline } from "@mark1russell7/site-pages/offline";\n\nexport default defineConfig({ plugins: [siteOffline({ manifest: false })] });\n';
const WATCH = 'import {\n  offlineForgetTelemetry,\n  watchOfflineForget,\n} from "@mark1russell7/site-pages/chrome";\n\nwatchOfflineForget(offlineForgetTelemetry({ logger, meter }));\n';
/** The sites of one workspace, each with the files next to its vite.config.ts. One repository holds each case, so the test starts git few times. */
const SITES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  // A comment, an import with no call and a function of a different module are not a call
  bare: { "src/main.ts": '// watchOfflineForget(tell);\nimport { watchOfflineForget } from "./own.ts";\nwatchOfflineForget();\n', "src/a.ts": WATCH.replace(/\nwatch.*/u, "") },
  tested: { "src/main.test.ts": WATCH },
  waits: {},
  script: { "src/main.ts": WATCH },
  component: { "src/App.tsx": 'import { watchOfflineForget as watch } from "@mark1russell7/site-pages/chrome";\nwatch(tell);\n' },
  late: { "src/late.ts": 'const { watchOfflineForget } = await import("@mark1russell7/site-pages/chrome");\nwatchOfflineForget(tell);\n' },
  page: { "index.html": `<script type="module">${WATCH}</script>\n` },
  user: {},
};

const manifest = (name: string, dependencies: Record<string, string> = {}): string => `${JSON.stringify({ name, dependencies }, null, 2)}\n`;

/** This function starts the rule on the workspace. The option known has the site `waits` and more sites. */
function check(today: string, ...known: readonly string[]): RuleResult {
  const root = repos.shared("workspace", () => {
    const folder = repos.folder();
    repos.write(folder, {
      "package.json": "{}\n",
      "pnpm-workspace.yaml": "packages:\n  - packages/*\n",
      "packages/kit/package.json": manifest("kit"),
      "packages/kit/src/offline.ts": WATCH,
      // This site has the import and no offline worker
      "packages/none/package.json": manifest("none"),
      "packages/none/vite.config.ts": VITE.replace("siteOffline({ manifest: false })", ""),
      ...Object.fromEntries(
        Object.entries(SITES).flatMap(([name, files]) => [
          [`packages/${name}/package.json`, manifest(name, name === "user" ? { kit: "workspace:*" } : {})],
          [`packages/${name}/vite.config.ts`, VITE],
          ...Object.entries(files).map(([file, text]) => [`packages/${name}/${file}`, text]),
        ]),
      ),
    });
    repos.stageAll(folder);
    return folder;
  });
  const rules = { "offline-forget": { known: ["waits ref-1", ...known], reason: "The site waits for its change." } };
  writeFileSync(join(root, "package.json"), `${JSON.stringify({ name: "root", private: true, conventions: { rules } }, null, 2)}\n`);
  const result = runChecks({ root, only: ["offline-forget"], today }).rules[0];
  if (result === undefined) throw new Error("no result");
  return result;
}

const broken = (name: string): object => ({
  file: `packages/${name}/vite.config.ts`,
  line: 4,
  message: `${name} builds with siteOffline, and no file of it calls watchOfflineForget of @mark1russell7/site-pages/chrome. A removal of the offline copy gives no signal.`,
});

describe("the rule offline-forget", () => {
  it("breaks each site with siteOffline and no call, at the line of siteOffline: a comment, an import and a test are not a call", () => {
    const result = check("2027-01-15");
    expect(result.status).toBe("break");
    // The other sites call the function in a script, a component, a late import, a page or a package that they depend on
    expect(result.breaks).toEqual([broken("bare"), broken("tested")]);
  });

  it("warns before its day", () => {
    expect(check("2027-01-14").status).toBe("warn");
  });

  it("is a ratchet with the option known: a listed site with the call fails", () => {
    expect(check("2027-01-15", "bare ref-2", "tested ref-3").status).toBe("pass");
    expect(check("2027-01-15", "bare ref-2", "tested ref-3", "script ref-4").breaks.map((each) => each.message)).toEqual(["script now passes offline-forget. Remove its entry from offline-forget.known, and close ref-4."]);
  });
});
