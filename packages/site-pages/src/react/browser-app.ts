/** The build of a small app for the browser tests of the kit. No file of the package imports this module. */
import { fileURLToPath } from "node:url";
import { build } from "vite";

/** This function gives the import path of a module of this folder, as a text of JavaScript. */
export const moduleText = (file: string): string => JSON.stringify(fileURLToPath(new URL(file, import.meta.url)));

/**
 * This function builds the JavaScript source of an app into one script for a browser. The app imports React from the packages
 * of this repository, so its file has a virtual id in this folder.
 */
export async function browserApp(name: string, source: string): Promise<string> {
  const id = fileURLToPath(new URL(`./${name}.virtual.js`, import.meta.url));
  const result = await build({
    configFile: false,
    logLevel: "silent",
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    // The test program sets NODE_ENV to "test", and the build then writes the JSX calls of the development build of React
    oxc: { jsx: { runtime: "automatic", development: false } },
    plugins: [{ name, enforce: "pre", resolveId: (path) => (path === id ? id : null), load: (path) => (path === id ? source : null) }],
    build: { write: false, minify: false, lib: { entry: id, formats: ["es"], fileName: "app" } },
  });
  const output = (Array.isArray(result) ? result : [result]).flatMap((each) => ("output" in each ? each.output : []));
  return output.map((each) => (each.type === "chunk" ? each.code : "")).join("\n");
}
