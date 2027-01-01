import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { defineConfig } from "tsdown";
import { TEMPLATE_TEXTS, textsOfClone } from "./src/template-files.ts";

// The build for npm: ES modules in build/. index.js is the library with its types, workspace.js is the
// subpath ./workspace, owners.js is the subpath ./owners, permissions.js is the subpath ./permissions, select.js is the
// subpath ./select. The files import-closure.js, hot-spots.js, commit-gate.js, missing-package.js,
// source-scan.js, workflow-value.js, home-shape-measure.js and procedures.js are the subpaths of the same names. The file cli.js is the bin with the shebang of the source. The workspace runs the source (main is src/index.ts).
// The file fetch-thread.js is the thread of the downloads. It is not a subpath: the library starts it by its URL.
// The rule template-current reads the files of the template at the commit of this build, so the build writes their texts next
// to the code.
export default defineConfig({
  entry: { index: "src/index.ts", workspace: "src/workspace-entry.ts", owners: "src/owners.ts", permissions: "src/permissions.ts", select: "src/select-entry.ts", "import-closure": "src/import-closure.ts", "hot-spots": "src/hot-spots.ts", "commit-gate": "src/commit-gate.ts", "missing-package": "src/missing-package.ts", "source-scan": "src/source-scan.ts", "workflow-value": "src/workflow-value.ts", "home-shape-measure": "src/home-shape-measure.ts", procedures: "src/procedures.ts", "fetch-thread": "src/fetch-thread.ts", cli: "src/cli.ts" },
  outDir: "build",
  format: "esm",
  platform: "node",
  fixedExtension: false,
  sourcemap: true,
  dts: true,
  publint: true,
  hooks: {
    "build:done": () => writeFileSync(join(import.meta.dirname, "build", TEMPLATE_TEXTS), JSON.stringify(textsOfClone(join(import.meta.dirname, "..", "..")))),
  },
});
