import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { missingPackageHint, missingPackages, modulesRoot, packageOfSpecifier } from "./missing-package.ts";

// The texts of Node.js 24 for the three causes
const GONE = `Error [ERR_MODULE_NOT_FOUND]: Cannot find package 'esbuild' imported from D:\\work\\scripts\\page.ts\n    at packageResolve (node:internal/modules/esm/resolve:873:9)`;
const OLD_EXPORT = "SyntaxError: The requested module '@scope/clock/zone' does not provide an export named 'dayText'";
const OLD_SUBPATH = `Error [ERR_PACKAGE_PATH_NOT_EXPORTED]: Package subpath './zone' is not defined by "exports" in D:\\my work\\node_modules\\@scope\\clock\\package.json imported from D:\\my work\\src\\a.ts`;

describe("missingPackages", () => {
  it("names each package that Node.js did not find or found too old, with no repeat", () => {
    expect(missingPackages(GONE)).toEqual(["esbuild"]);
    expect(missingPackages(OLD_EXPORT)).toEqual(["@scope/clock"]);
    expect(missingPackages(OLD_SUBPATH)).toEqual(["@scope/clock"]);
    expect(missingPackages([GONE, OLD_EXPORT, OLD_SUBPATH, GONE].join("\n"))).toEqual(["esbuild", "@scope/clock"]);
  });

  it("names none for a missing file and for another error", () => {
    expect(missingPackages("Error [ERR_MODULE_NOT_FOUND]: Cannot find module '/work/scripts/gone.ts'")).toEqual([]);
    expect(missingPackages("The commit is refused.")).toEqual([]);
  });

  it("reads the error that this Node.js gives", () => {
    const { stderr } = spawnSync(process.execPath, ["--input-type=module", "-e", 'import "no-such-package-of-a-test";'], { encoding: "utf8" });
    expect(missingPackages(stderr)).toEqual(["no-such-package-of-a-test"]);
  });
});

describe("packageOfSpecifier", () => {
  it.each([
    ["esbuild", "esbuild"],
    ["@scope/name/entry", "@scope/name"],
    ["name/entry", "name"],
    ["./a.ts", undefined],
    ["/a.ts", undefined],
    ["D:/a.ts", undefined],
    ["node:fs", undefined],
    ["@scope", undefined],
    ["", undefined],
  ])("reads %j as %j", (specifier, name) => {
    expect(packageOfSpecifier(specifier)).toBe(name);
  });
});

describe("modulesRoot and missingPackageHint", () => {
  it("find the install above a worktree, and not a folder with only a cache", () => {
    const files = new Set([join(resolve("/w"), "node_modules", ".modules.yaml"), join(resolve("/w/trees/x"), "node_modules")]);
    expect(modulesRoot("/w/trees/x", (path) => files.has(path))).toBe(resolve("/w"));
    expect(modulesRoot("/v/a", () => false)).toBeUndefined();
  });

  it("tell the package, the folder of the install and the repair", () => {
    expect(missingPackageHint(GONE, "D:\\work")).toBe(
      "The package esbuild is missing or old in the node_modules of D:/work. Its install is behind its pnpm-lock.yaml. Run pnpm install --frozen-lockfile there, then try again.",
    );
    expect(missingPackageHint(`${GONE}\n${OLD_EXPORT}`)).toMatch(/^The packages esbuild, @scope\/clock are missing or old in the node_modules of the checkout\./);
    expect(missingPackageHint("another error", "/w")).toBeUndefined();
  });
});
