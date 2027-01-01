import { buildInfo, siteShell, siteStamps } from "@mark1russell7/site-pages/vite";
import { defineConfig, type Plugin } from "vite";
import { STAMPS } from "./src/data-stamps.ts";
import { siteData } from "./src/node/data.ts";

// The commit and the date of the build. The plugin siteShell sets the base (the Pages workflow gives
// "/template", a local build uses the root), the build target and the theme script.
const build = buildInfo();

/**
 * This plugin gives the module `virtual:site-data`: the files that the CLI writes for each preset, and the shared
 * workflows. The plugin starts the CLI at build time, so the page shows what the CLI of this commit writes.
 */
function data(): Plugin {
  const id = "virtual:site-data";
  const resolved = `\0${id}`;
  return {
    name: "template-site-data",
    resolveId: (source) => (source === id ? resolved : null),
    load: (name) => (name === resolved ? `export default ${JSON.stringify(siteData({ sha: build.sha, date: build.date }))};` : null),
  };
}

export default defineConfig({
  plugins: [data(), siteShell({ themeKey: "theme", packageFile: false }), siteStamps(STAMPS)],
});
