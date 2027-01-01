import { join } from "node:path";
import { random, seedOf } from "@mark1russell7/rigor-generators";
import { gitFixtures } from "@mark1russell7/rigor-testkit/git-fixture";
import { afterAll, describe, expect, it } from "vitest";
import { inDependencyOrder, publishedPackages, type PublishedPackage } from "./published-packages.ts";

const trees = gitFixtures("conventions-published-packages-");
afterAll(() => trees.remove());

const json = (value: unknown): string => JSON.stringify(value);
const names = (packages: readonly PublishedPackage[]): string[] => packages.map(({ manifest }) => manifest.name);
const entry = (name: string, dependencies: readonly string[] = [], field = "dependencies"): PublishedPackage => ({
  dir: `/repo/${name}`,
  manifest: { name, [field]: Object.fromEntries(dependencies.map((dependency) => [dependency, "workspace:*"])) },
});

describe("publishedPackages", () => {
  it("gives the packages that are not private, after their dependencies, with the folder of each one", () => {
    const root = trees.fixture({
      "pnpm-workspace.yaml": "packages:\n  - packages/*\n",
      "package.json": json({ name: "root", private: true }),
      "packages/a/package.json": json({ name: "a", dependencies: { c: "workspace:*", zod: "^4.0.0" } }),
      "packages/b/package.json": json({ name: "b", private: true, dependencies: { a: "workspace:*" } }),
      "packages/c/package.json": json({ name: "c" }),
      "packages/d/package.json": json({ version: "1.0.0" }),
    });
    const packages = publishedPackages(root);
    expect(names(packages)).toEqual(["c", "a"]);
    expect(packages.map(({ dir }) => dir)).toEqual([join(root, "packages/c"), join(root, "packages/a")]);
  });

  it("gives a public root that the globs of the workspace leave out", () => {
    const root = trees.fixture({
      "pnpm-workspace.yaml": "packages:\n  - site\n",
      "package.json": json({ name: "root" }),
      "site/package.json": json({ name: "site", private: true }),
    });
    expect(names(publishedPackages(root))).toEqual(["root"]);
  });

  it("names the file of a package.json that is not JSON", () => {
    expect(() => publishedPackages(trees.fixture({ "pnpm-workspace.yaml": "packages:\n  - app\n", "app/package.json": "{" }))).toThrow(/app.package\.json is not JSON/);
  });
});

describe("inDependencyOrder", () => {
  it.each(["dependencies", "peerDependencies", "optionalDependencies"])("reads the field %s", (field) => {
    expect(names(inDependencyOrder([entry("a", ["b"], field), entry("b")]))).toEqual(["b", "a"]);
  });

  it("does not read a development dependency, because an install from npm does not have it", () => {
    expect(names(inDependencyOrder([entry("a", ["b"], "devDependencies"), entry("b", ["a"])]))).toEqual(["a", "b"]);
  });

  it("throws for a circle and for two packages with one name", () => {
    expect(() => inDependencyOrder([entry("a", ["b"]), entry("b", ["a"]), entry("c")])).toThrow(/a, b/);
    expect(() => inDependencyOrder([entry("a"), entry("a")])).toThrow(/two packages have the name a/);
  });

  it("gives each package of a generated graph one time, after each of its dependencies", () => {
    const draw = random(seedOf("published-packages/order"));
    for (let run = 0; run < 200; run++) {
      const count = draw.int(0, 12);
      // A package depends only on packages with a lower number, so the graph has no circle. The list is then in a drawn order.
      const packages = Array.from({ length: count }, (_, index) => ({
        key: draw.int(0, 1_000_000),
        item: entry(`p${index}`, Array.from({ length: index }, (_, lower) => `p${lower}`).filter(() => draw.int(0, 3) === 0)),
      })).sort((a, b) => a.key - b.key).map(({ item }) => item);
      const order = names(inDependencyOrder(packages));
      expect([...order].sort()).toEqual(names(packages).sort());
      for (const { manifest } of packages) {
        for (const dependency of Object.keys(manifest["dependencies"] as object)) expect(order.indexOf(dependency)).toBeLessThan(order.indexOf(manifest.name));
      }
    }
  });
});
