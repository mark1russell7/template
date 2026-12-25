import { defineConfig } from "tsdown";

// The build for npm: ES modules in build/. index.js is the library with its types, chrome.js is the
// browser entry with no Node.js import, demo.js has the parts of a live demo for the browser,
// explorer/index.js is the response explorer for the browser, bench-chart/index.js is the chart of a paired bench, config/site-config.js is the site config of a
// repository (for the rules of @mark1russell7/conventions), vite.js is the entry for vite.config.ts, offline/index.js is the offline shell for vite.config.ts,
// react/index.js is the React kit of a docs site (React is an optional peer), probe.js has only the types of the helpers of a probe,
// mdx/index.js has the build tools of MDX pages for vite.config.ts, served-data/index.js reads the data set that a site serves,
// page-probes/index.js has the probes for the tests of the pages of an app, and cli.js
// is the bin with the shebang of the source. The workspace imports the source (main is src/index.ts). A shared
// chunk has no hash in its name, so the API report does not change when only the text of a chunk changes.
export default defineConfig({
  entry: ["src/index.ts", "src/chrome.ts", "src/demo.ts", "src/explorer/index.ts", "src/bench-chart/index.ts", "src/config/site-config.ts", "src/vite.ts", "src/offline/index.ts", "src/react/index.ts", "src/probe.ts", "src/mdx/index.ts", "src/served-data/index.ts", "src/page-probes/index.ts", "src/cli.ts"],
  outDir: "build",
  format: "esm",
  platform: "node",
  fixedExtension: false,
  sourcemap: true,
  dts: true,
  outputOptions: { chunkFileNames: "chunks/[name].js" },
  publint: true,
});
