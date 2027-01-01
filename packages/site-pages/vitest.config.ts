import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const root = fileURLToPath(new URL(".", import.meta.url));

/** The test files that start a browser: each one looks for it with `findBrowser`. */
const browserTests = readdirSync(join(root, "src"), { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile() && /\.(test|spec)\.tsx?$/.test(entry.name))
  .map((entry) => join(entry.parentPath, entry.name))
  .filter((file) => readFileSync(file, "utf8").includes("findBrowser("))
  .map((file) => relative(root, file).replaceAll("\\", "/"));

export default defineConfig({
  test: {
    projects: [
      { extends: true, test: { name: "unit", include: ["src/**/*.{test,spec}.{ts,tsx}"], exclude: browserTests, sequence: { groupOrder: 0 } } },
      // Some browsers that start at the same time on the 2 cores of a runner write no DevTools port in 30 s. Thus these files
      // run one at a time, after the other tests.
      { extends: true, test: { name: "browser", include: browserTests, fileParallelism: false, sequence: { groupOrder: 1 } } },
    ],
  },
});
