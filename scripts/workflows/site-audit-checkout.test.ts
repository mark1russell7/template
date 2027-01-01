// Tests that each partial checkout of the site audit holds each file that the site check imports. A file outside the
// list gives ERR_MODULE_NOT_FOUND at the start of the check, and the compare then reads no site.
// Start the tests with "pnpm test:workflows".
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { describe, it } from "node:test";
import { parseWorkflow } from "../../packages/conventions/src/workflow.ts";

const root = join(import.meta.dirname, "..", "..");
const file = ".github/workflows/site-audit.yml";
const CHECK = "packages/site-pages/src/check";

/** This function gives the start file of the check and each file that it loads. A load is a static import, or an import of a URL. */
function loaded(start: string): string[] {
  const text = readFileSync(join(root, start), "utf8");
  const targets = [...text.matchAll(/(?:\sfrom\s+|\bimport\s+|\bimport\(|new URL\()"(\.[^"]+)"/gu)].map(([, target = ""]) => posix.join(posix.dirname(start), target));
  return [start, ...targets];
}

/** This function gives the files that a list of folders does not hold. */
const outside = (files: readonly string[], folders: readonly string[]): string[] => files.filter((path) => !folders.some((folder) => path.startsWith(`${folder}/`)));

const lists = parseWorkflow(file, readFileSync(join(root, file), "utf8")).jobs.flatMap((job) =>
  job.steps.flatMap((step) => {
    const text = step.with["sparse-checkout"];
    const folders = typeof text === "string" ? text.split("\n").map((line) => line.trim()).filter((line) => line !== "") : [];
    return folders.includes(CHECK) ? [{ name: `${job.id}, ${String(step.with["path"] ?? "the workspace")}`, folders }] : [];
  }),
);
const files = loaded(`${CHECK}/main.ts`);

describe("the partial checkouts of the site audit", () => {
  it("finds the checkouts and the imports of the check", () => {
    assert.ok(lists.length >= 4, String(lists.length));
    assert.ok(files.includes(".github/actions/bundles/site-pages.mjs"), files.join(" "));
    for (const path of files) assert.ok(existsSync(join(root, path)), path);
  });
  for (const { name, folders } of lists) {
    it(`holds each file of the check: ${name}`, () => {
      assert.deepEqual(outside(files, folders), []);
    });
  }
  it("finds a list with no folder of the bundles", () => {
    assert.deepEqual(outside(files, [CHECK, "packages/site-pages/src/bar", "packages/site-pages/src/render"]), [".github/actions/bundles/site-pages.mjs"]);
  });
});
