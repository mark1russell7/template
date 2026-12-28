import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { build } from "vite";
import { Gallery, GALLERY_PATHS } from "./gallery.tsx";

const STYLES = fileURLToPath(new URL("../../../styles/", import.meta.url));

/** The app takes the HTML of the build, as a site does. A path can have a `/` at its end, because a static host gives it. */
const APP = `
import { createElement } from "react";
import { hydrateRoot } from "react-dom/client";
import { Gallery } from ${JSON.stringify(fileURLToPath(new URL("./gallery.tsx", import.meta.url)))};
const path = document.body.dataset.path;
hydrateRoot(document.getElementById("root"), createElement(Gallery, { path }), { onRecoverableError(error) { console.error(error); } });
`;

/** This function writes the gallery as a built site in the folder `out`: one page for each path, one script and one stylesheet. */
export async function buildGallery(out: string): Promise<void> {
  const id = fileURLToPath(new URL("./gallery-app.virtual.js", import.meta.url));
  const result = await build({
    configFile: false,
    logLevel: "silent",
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    // The test program sets NODE_ENV to "test", and the build then writes the JSX calls of the development build of React
    oxc: { jsx: { runtime: "automatic", development: false } },
    plugins: [{ name: "gallery-app", enforce: "pre", resolveId: (source) => (source === id ? id : null), load: (source) => (source === id ? APP : null) }],
    build: { write: false, lib: { entry: id, formats: ["es"], fileName: "app" } },
  });
  const output = (Array.isArray(result) ? result : [result]).flatMap((each) => ("output" in each ? each.output : []));
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "app.js"), output.map((each) => (each.type === "chunk" ? each.code : "")).join("\n"));
  writeFileSync(join(out, "app.css"), ["tokens", "base", "scroll-cue", "react"].map((name) => readFileSync(join(STYLES, `${name}.css`), "utf8")).join("\n"));
  writeFileSync(join(out, "llms.txt"), "# Gallery\n");
  for (const path of GALLERY_PATHS) {
    const file = join(out, path, "index.html");
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(
      file,
      `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Gallery ${path}</title>
<link rel="icon" href="data:,">
<link rel="stylesheet" href="/app.css">
</head>
<body data-path="${path}"><div id="root">${renderToString(createElement(Gallery, { path }))}</div><script type="module" src="/app.js"></script></body>
</html>
`,
    );
  }
}
