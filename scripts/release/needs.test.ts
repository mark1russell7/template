// The tests of needsLines (workspace.ts): the lines of needs.txt that pack.ts writes for the publish step.
import assert from "node:assert/strict";
import { test } from "node:test";
import { needsLines, type PublishedPackage } from "./workspace.ts";

const pkg = (name: string, manifest: Record<string, unknown> = {}): PublishedPackage =>
  ({ dir: `/r/${name}`, manifest: { name, version: "0.1.0", ...manifest } }) as PublishedPackage;

test("needs.txt names the dependencies of each package that are packages of the list, as client run 46369929508 (geo pins client)", () => {
  const packages = [
    pkg("@procedures/client"),
    pkg("@procedures/compiler", { dependencies: { "@procedures/client": "0.68.19", zod: "^4.0.0" } }),
    pkg("@procedures/geo", {
      dependencies: { "@procedures/client": "0.68.19", "@procedures/compiler": "0.68.19", "@mark1russell7/geo": "^0.5.5" },
      peerDependencies: { "@procedures/client": "0.68.19" },
    }),
  ];
  assert.deepEqual(needsLines(packages), ["@procedures/compiler @procedures/client", "@procedures/geo @procedures/client @procedures/compiler"]);
});

test("needs.txt has no line for a package with no dependency in the list, and counts peer and optional dependencies", () => {
  assert.deepEqual(needsLines([pkg("a"), pkg("b", { dependencies: { left: "^1.0.0" } })]), []);
  assert.deepEqual(needsLines([pkg("a"), pkg("c"), pkg("b", { peerDependencies: { a: "^0.1.0" }, optionalDependencies: { c: "^0.1.0" } })]), ["b a c"]);
});
