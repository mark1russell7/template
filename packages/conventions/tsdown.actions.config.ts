import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "tsdown";

// The bundles of the shared actions in .github/actions/bundles: one file for each entry, with each dependency in it, so that
// an action runs with no install. The script check:actions of the root builds them again and fails when a committed
// bundle is not current. Each entry is a build of its own, so no two bundles share a chunk. onlyBundle stops a build that
// takes in a package that is not on its list. The test .github/actions/bundles.test.ts examines that each import of a bundle
// is a module of Node.js. The package site-pages is private to this build: conventions does not import it.
const bundle = (name: string, entry: string, packages: string[], from = "conventions", define: Record<string, string> = {}) =>
  defineConfig({
    entry: { [name]: entry },
    outDir: "../../.github/actions/bundles",
    format: "esm",
    platform: "node",
    target: "node22",
    fixedExtension: true,
    hash: false,
    clean: false,
    dts: false,
    sourcemap: false,
    minify: false,
    publint: false,
    report: false,
    define,
    // The pattern also has each entry of a package, for example @mark1russell7/text/english
    deps: { alwaysBundle: packages.map((name) => new RegExp(`^${name}(?:/|$)`)), onlyBundle: packages },
    // No comment with the path of each module: the path names the store folder of pnpm, which a bump of a peer changes
    inputOptions: { experimental: { attachDebugInfo: "none" } },
    // The ES modules of yaml, which its exports give to a browser only. The CommonJS build for Node.js brings a require function.
    alias: { yaml: fileURLToPath(new URL("node_modules/yaml/browser/index.js", import.meta.url)) },
    banner: { js: `// The bundle of ${entry} of @mark1russell7/${from}. Do not edit: pnpm build:actions writes it.` },
  });

export default [
  // A warning of the library yaml goes to the warnings of Node.js, not to the console
  bundle("select", "src/select-main.ts", ["@mark1russell7/collections", "@mark1russell7/files", "yaml"], "conventions", { "console.warn": "process.emitWarning" }),
  bundle("private-names", "src/private-names-main.ts", []),
  // The bin site-pages. The bundle has the text of scroll-cue.css, because its folder has no styles.
  bundle("site-pages", "../site-pages/src/cli.ts", ["@mark1russell7/text"], "site-pages", {
    __SCROLL_CUE_CSS__: JSON.stringify(readFileSync(new URL("../site-pages/styles/scroll-cue.css", import.meta.url), "utf8")),
  }),
];
