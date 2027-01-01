// The script selection: the globs of a script, the exceptions, a script of each package, and the reads outside a package.
import { describe, expect, it } from "vitest";
import { selectScripts, type PackageScriptRule, type ScriptRule } from "./select-entry.ts";

const SCRIPTS: readonly ScriptRule[] = [
  { name: "lint:ste", paths: ["**/*.md", "**/*.{ts,tsx,mts}", "ste.config.json"] },
  { name: "check:pages", paths: ["pages/*/**/*.{html,ts}", "scripts/check-pages.ts"], not: ["pages/.*/**", "pages/**/{db,tools}/**"] },
];
const TYPECHECK: PackageScriptRule = { name: "typecheck", paths: ["**/*.{ts,tsx,mts}", "**/tsconfig*.json"], reads: { "packages/site": ["pages/kit/**/*.ts"] } };
const PACKAGES = [".", "packages/core", "packages/site", "packages/site/plugin"];

/** The names of the scripts that start, with the package of a package script. */
const started = (...files: string[]): string[] =>
  selectScripts({ files, scripts: SCRIPTS, packageScripts: [TYPECHECK], packages: PACKAGES })
    .filter((choice) => choice.run)
    .map((choice) => (choice.package === null ? choice.name : `${choice.name} ${choice.package}`));

describe("selectScripts", () => {
  it("starts a script for a file of its globs, and not for a file of its exceptions", () => {
    expect(started("docs/a.md")).toEqual(["lint:ste"]);
    expect(started("ste.config.json")).toEqual(["lint:ste"]);
    expect(started("pages/inbox/index.html")).toEqual(["check:pages"]);
    expect(started("pages/inbox/db/items/index.html", "pages/.hidden/index.html", "pages/index.html")).toEqual([]);
    expect(started("image.png")).toEqual([]);
  });

  it("starts a package script for the deepest package of a file", () => {
    expect(started("packages/core/src/a.ts")).toEqual(["lint:ste", "typecheck packages/core"]);
    expect(started("packages/site/plugin/a.ts")).toEqual(["lint:ste", "typecheck packages/site/plugin"]);
    expect(started("packages/site/tsconfig.test.json")).toEqual(["typecheck packages/site"]);
    expect(started("packages/core/data.json")).toEqual([]);
    expect(started("scripts/a.ts")).toEqual(["lint:ste", "typecheck ."]);
  });

  it("starts a package script for a file that the package reads outside its folder", () => {
    expect(started("pages/kit/chart.ts")).toEqual(["lint:ste", "check:pages", "typecheck .", "typecheck packages/site"]);
    expect(started("pages/kit/chart.html")).toEqual(["check:pages"]);
  });

  it("gives each script with its cause, in the order of the rules and of the packages", () => {
    expect(selectScripts({ files: ["docs/a.md", "packages/core/b.ts"], scripts: SCRIPTS, packageScripts: [{ name: "typecheck", paths: ["**/*.ts"] }], packages: ["packages/core", "packages/site"] })).toEqual([
      { name: "lint:ste", package: null, run: true, because: { kind: "paths", files: ["docs/a.md", "packages/core/b.ts"] } },
      { name: "check:pages", package: null, run: false, because: { kind: "none" } },
      { name: "typecheck", package: "packages/core", run: true, because: { kind: "paths", files: ["packages/core/b.ts"] } },
      { name: "typecheck", package: "packages/site", run: false, because: { kind: "none" } },
    ]);
    expect(selectScripts({ files: ["a.md"] })).toEqual([]);
  });

  it("gives a set of files the scripts of each of its files, for each set of the files", () => {
    const files = ["docs/a.md", "pages/kit/chart.ts", "pages/inbox/db/x.html", "packages/core/src/a.ts", "packages/site/plugin/a.ts", "image.png"];
    const alone = files.map((file) => new Set(started(file)));
    for (let set = 0; set < 2 ** files.length; set += 1) {
      const inSet = files.filter((_, index) => (set >> index) % 2 === 1);
      const union = new Set(inSet.flatMap((file) => [...(alone[files.indexOf(file)] ?? [])]));
      expect(new Set(started(...inSet)), inSet.join(" ")).toEqual(union);
    }
  });

  it("refuses reads of a package that is not in the workspace", () => {
    expect(() => selectScripts({ files: [], packageScripts: [TYPECHECK], packages: ["packages/core"] })).toThrow("The script typecheck names a package that is not in the workspace: packages/site");
  });
});
