import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { CLI_NAME } from "../../paths.ts";
import {
  BROWSER_TELEMETRY,
  checkOwner,
  DEFAULT_OWNER,
  COMMAND_FACE,
  FACE_TESTS,
  LIBRARY_FACE,
  MUTATION_TOOLS,
  PRESETS,
  PROPERTY_LIMIT_SETUP,
  SERVICE_TELEMETRY,
  installSpec,
  scopeOf,
  withAllowBuilds,
  withMutationLane,
  withPackagesGlob,
  writePackage,
  type PresetName,
} from "./add.ts";

const here = dirname(fileURLToPath(import.meta.url));

/** The folder of the CLI package: its `node_modules` has the tools of a new package. */
const CLI_DIR = resolve(here, "../../..");

/** A manifest of the CLI with the ranges that a new package gets when the repository does not have them. */
const cli = {
  name: CLI_NAME,
  devDependencies: {
    "@mark1russell7/cue": "github:mark1russell7/cue",
    "@mark1russell7/service": "^0.5.8",
    ...Object.fromEntries([...SERVICE_TELEMETRY, ...BROWSER_TELEMETRY].map((name) => [name, "^1.0.0"])),
    "@types/node": "^26.0.0",
    typescript: "^7.0.0",
    vitest: "^5.0.0",
    "@vitest/coverage-v8": "^5.0.0",
  },
};

/** A repository with the scope `demo` in a new temporary folder. */
function repo(): string {
  const dir = mkdtempSync(join(tmpdir(), "template-cli-add-"));
  writeFileSync(join(dir, "pnpm-workspace.yaml"), 'packages:\n  - "packages/*"\n');
  writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "demo-monorepo" }));
  return dir;
}

const json = (file: string): Record<string, unknown> => JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;

/** The files of the face of each new package: the first function, its procedure, their tests and the wraps gate. */
const FACE_FILES = [
  "wrap.json",
  ...["index.ts", "manifest.ts", "procedures.ts", "index.test.ts", "telemetry.test.ts", "wraps.test.ts"].map((file) => `src/${file}`),
];

describe("writePackage", () => {
  it("gives each preset the face: a function, its procedure, their tests and the wraps gate of @procedures/compiler", async () => {
    for (const preset of Object.keys(PRESETS) as (keyof typeof PRESETS)[]) {
      const written = await writePackage(repo(), "tool", preset, cli);
      for (const file of FACE_FILES) expect(readFileSync(join(written.dir, file), "utf8"), `${preset} ${file}`).not.toMatch(/\{\{\w+\}\}/);
      const manifest = json(join(written.dir, "package.json"));
      expect(manifest["scripts"], preset).toMatchObject({ wraps: "procedures-wraps generate" });
      // The gate reads the manifest of the package itself, and each procedure path starts with the name of the package
      expect(json(join(written.dir, "wrap.json")), preset).toEqual({ home: "@demo/tool", namespace: ["tool"], manifest: "src/manifest.ts" });
      // The entry has only the first function, and the manifest gives it its procedure. A new package has no list of exceptions.
      expect(readFileSync(join(written.dir, "src", "index.ts"), "utf8").match(/^export .*/gm), preset).toEqual(["export function greet(name: string): string {"]);
      expect(readFileSync(join(written.dir, "src", "manifest.ts"), "utf8"), preset).toContain('"path": [\n        "tool",\n        "greet"\n      ]');
      expect(existsSync(join(written.dir, "wraps.unwrapped.json")), preset).toBe(false);
      // The preset calls the gate of its home: it has no copy of the gate
      expect(readFileSync(join(written.dir, "src", "wraps.test.ts"), "utf8"), preset).toContain('import { checkWrap } from "@procedures/compiler/wraps";');
      // The install gives the gate and the types that it reads
      const [dependencies = "", devDependencies = ""] = written.install;
      expect(dependencies, preset).toContain("@procedures/compiler@latest");
      expect(devDependencies, preset).toContain("typescript-api@npm:typescript@5");
      // A package that the preset has as a dependency keeps its range: no `pnpm add` of the face moves it
      for (const name of Object.keys((manifest["dependencies"] ?? {}) as object)) {
        expect(written.install.join(" ").split(" ").filter((word) => word === name || word.startsWith(`${name}@`)), `${preset} ${name}`).toEqual([]);
      }
    }
  });

  it("installs the major of fast-check that rigor-testkit takes, because a newer major has no default export", () => {
    expect(FACE_TESTS).toContain("fast-check@4");
    expect(FACE_TESTS).not.toContain("fast-check");
  });

  it("writes only the page of the preset site without the face, so the stamp needs no package of the face", async () => {
    const written = await writePackage(repo(), "site", "site", cli, {}, { face: false });
    expect(readdirSync(join(written.dir, "src")).sort()).toEqual(["index.ts", "page.test.ts", "page.ts", "style.css"]);
    expect(readFileSync(join(written.dir, "src", "index.ts"), "utf8")).toBe("export {};\n");
    expect(existsSync(join(written.dir, "wrap.json"))).toBe(false);
    expect(written.install).toEqual(["pnpm add -D --filter=@demo/site vite @mark1russell7/site-pages@latest"]);
    expect(json(join(written.dir, "package.json"))["scripts"]).not.toHaveProperty("wraps");
  });

  it("writes the owner of the options in the files of the preset site, and mark1russell7 when there is none", async () => {
    const named = await writePackage(repo(), "site", "site", cli, { npm: undefined }, { face: false, owner: "Acme-Labs" });
    const page = readFileSync(join(named.dir, "index.html"), "utf8");
    expect(page).toContain("https://github.com/Acme-Labs/demo");
    expect(page).not.toContain(DEFAULT_OWNER);
    expect(readFileSync(join(named.dir, "src", "page.test.ts"), "utf8")).toContain("github.com/Acme-Labs/demo");
    const fallback = await writePackage(repo(), "site", "site", cli, {}, { face: false });
    expect(readFileSync(join(fallback.dir, "index.html"), "utf8")).toContain(`https://github.com/${DEFAULT_OWNER}/demo`);
  });

  it("turns on the shared site bar for the preset site, with a header that shows no link of the bar again", async () => {
    const root = repo();
    mkdirSync(join(root, ".github", "workflows"), { recursive: true });
    writeFileSync(join(root, ".github", "workflows", "ci.yml"), `jobs:\n  ci:\n    uses: mark1russell7/template/.github/workflows/reusable-ci.yml@${"0".repeat(40)} # main\n`);
    const written = await writePackage(root, "site", "site", cli, {}, { face: false });
    expect(written.skipped).toEqual([]);
    expect(json(join(root, ".github", "site.json"))["site-bar"]).toBe(true);
    const page = readFileSync(join(written.dir, "index.html"), "utf8");
    const header = page.slice(page.indexOf("<header"), page.indexOf("</header>"));
    expect(header.match(/<a\b/g) ?? []).toEqual([]);
    // The build moves the button into the bar, and then the header is empty and does not show
    expect(header).toMatch(/^<header class="top"><button id="theme"[^>]* data-site-bar-tool>.*<\/button>$/);
    expect(readFileSync(join(written.dir, "src", "style.css"), "utf8")).toContain(".top:empty {\n  display: none;\n}");
  });

  it("refuses an owner that is not a GitHub owner, and writes no folder", async () => {
    const root = repo();
    await expect(writePackage(root, "site", "site", cli, {}, { owner: "a/b" })).rejects.toThrow(/Invalid owner/);
    expect(existsSync(join(root, "packages", "site"))).toBe(false);
    for (const owner of ["", "-x", "x-", "a--b", "a b", "a".repeat(40)]) expect(() => checkOwner(owner)).toThrow(/Invalid owner/);
    for (const owner of ["a", "mark1russell7", "metrograph-labs", "a".repeat(39)]) expect(checkOwner(owner)).toBe(owner);
  });

  it("writes a library with its command line, its MCP server and its mutation lane for the presets node, node-cjs and ts", async () => {
    for (const preset of ["node", "node-cjs", "ts"] as const) {
      const root = repo();
      const written = await writePackage(root, "text-tools", preset, cli);
      expect(written.install, preset).toEqual([
        `pnpm add --filter=@demo/text-tools ${LIBRARY_FACE.map(installSpec).join(" ")}`,
        `pnpm add -D --filter=@demo/text-tools ${FACE_TESTS.map(installSpec).join(" ")}${preset === "node-cjs" ? "" : " tsdown"}`,
        `pnpm add -D -w ${MUTATION_TOOLS.map(installSpec).join(" ")}`,
      ]);
      const manifest = json(join(written.dir, "package.json"));
      expect(manifest["scripts"], preset).toMatchObject({ wraps: "procedures-wraps generate", cli: "node src/cli.ts", mcp: "node src/mcp.ts" });
      for (const file of [...FACE_FILES, "vitest.mutation.config.ts", "src/cli.ts", "src/mcp.ts"]) expect(readFileSync(join(written.dir, file), "utf8"), `${preset} ${file}`).not.toContain("{{");
      expect(json(join(root, "mutation.json")), preset).toEqual({
        packages: {
          "text-tools": {
            dir: "packages/text-tools",
            mutate: ["src/**/*.ts", "!src/**/*.test.ts", "!src/manifest.ts", "!src/cli.ts", "!src/mcp.ts"],
            vitestConfig: "vitest.mutation.config.ts",
            notRead: { "src/wraps.test.ts": expect.any(String) },
          },
        },
      });
      // The Vitest config of the lane leaves out each test that the lane does not read
      expect(readFileSync(join(written.dir, "vitest.mutation.config.ts"), "utf8"), preset).toContain('["src/wraps.test.ts"]');
    }
  });

  it("gives a library of ES modules a build with one file for each source file, so a bundler drops what nothing imports", async () => {
    for (const preset of ["node", "ts"] as const) {
      const written = await writePackage(repo(), "text-tools", preset, cli);
      expect(json(join(written.dir, "package.json")), preset).toMatchObject({ sideEffects: false, scripts: { build: "tsdown" } });
      writeFileSync(join(written.dir, "src", "index.ts"), 'export { one } from "./one.ts";\nexport { two } from "./two.ts";\n');
      for (const name of ["one", "two"]) writeFileSync(join(written.dir, "src", `${name}.ts`), `export const ${name}: readonly string[] = ["${name}"].map((word) => word.trim());\n`);
      // The packages of the CLI are the packages of the new package: tsdown, TypeScript and the base config
      symlinkSync(join(CLI_DIR, "node_modules"), join(written.dir, "node_modules"), "junction");
      const built = spawnSync(process.execPath, [join(CLI_DIR, "node_modules", "tsdown", "dist", "run.mjs")], { cwd: written.dir, encoding: "utf8" });
      expect(built.status, `${built.stdout}${built.stderr}`).toBe(0);
      const files = readdirSync(join(written.dir, "build")).filter((file) => /(?<!\.d)\.js$/.test(file));
      expect(files.sort(), preset).toEqual(["index.js", "one.js", "two.js"]);
      expect(existsSync(join(written.dir, "build", "index.d.ts")), preset).toBe(true);
    }
  }, 60_000);

  it("writes the mutation workflow on the template commit of the repository, and adds only the mutation tools that the root does not have", async () => {
    const root = repo();
    const pin = "0123456789abcdef0123456789abcdef01234567";
    mkdirSync(join(root, ".github", "workflows"), { recursive: true });
    writeFileSync(join(root, ".github", "workflows", "ci.yml"), `jobs:\n  ci:\n    uses: mark1russell7/template/.github/workflows/reusable-ci.yml@${pin} # main\n`);
    writeFileSync(join(root, "package.json"), JSON.stringify({ name: "demo-monorepo", devDependencies: { "@stryker-mutator/core": "^9.0.0" } }));
    const written = await writePackage(root, "lib", "node", cli);
    expect(written.skipped).toEqual([]);
    expect(written.install.at(-1)).toBe("pnpm add -D -w @mark1russell7/rigor-mutation@latest @stryker-mutator/vitest-runner");
    const workflow = readFileSync(join(root, ".github", "workflows", "mutation.yml"), "utf8");
    expect(workflow).toContain(`uses: mark1russell7/template/.github/workflows/reusable-mutation.yml@${pin} # main`);
    // The workflow keeps the expressions of GitHub, and has no placeholder of the CLI
    expect(workflow).not.toMatch(/{{[a-zA-Z]+}}/);
    expect(workflow).toContain("${{");
    // A second library joins the lane, and the CLI keeps the workflow
    await writePackage(root, "other", "ts", cli);
    expect(Object.keys((json(join(root, "mutation.json"))["packages"] ?? {}) as object)).toEqual(["lib", "other"]);
  });

  it("writes the server entry of the preset service, on the ranges of @mark1russell7/service and of the telemetry of the CLI", async () => {
    const root = repo();
    const written = await writePackage(root, "api", "service", cli);
    expect(written).toMatchObject({ name: "@demo/api" });
    expect(written.install).toEqual([
      "pnpm add --filter=@demo/api @procedures/client@latest @procedures/compiler@latest @procedures/cli-kit@latest @procedures/mcp-server@latest @procedures/peer@latest",
      "pnpm add -D --filter=@demo/api @mark1russell7/rigor-testkit@latest @mark1russell7/rigor-generators@latest fast-check@4 @opentelemetry/api-logs typescript-api@npm:typescript@5",
    ]);
    const manifest = json(join(written.dir, "package.json"));
    expect(manifest["dependencies"]).toEqual({ "@mark1russell7/service": "^0.5.8", ...Object.fromEntries(SERVICE_TELEMETRY.map((name) => [name, "^1.0.0"])) });
    expect(manifest["scripts"]).toMatchObject({ start: "node src/main.ts", test: "vitest run" });
    expect(json(join(written.dir, "tsconfig.json"))["extends"]).toBe("@mark1russell7/cue/ts/config/node.json");
    for (const file of ["service.ts", "procedures.ts", "service.test.ts", "server-span.test.ts", "context-gate.test.ts", "main.ts"]) {
      const text = readFileSync(join(written.dir, "src", file), "utf8");
      expect(text, file).not.toContain("{{");
      // only the entry of the process starts the service
      expect(text.includes(".run("), file).toBe(file === "main.ts" || file.endsWith(".test.ts"));
    }
    // The service registers its procedures on the procedures host of @procedures/peer
    const declaration = readFileSync(join(written.dir, "src", "service.ts"), "utf8");
    expect(declaration).toContain('service("api")');
    expect(declaration).toContain("createProcedureHost({");
    expect(declaration).toContain("registry: options.registry ?? proceduresRegistry(),");
    // The context gate holds the context of each call: the rule context-gated of conventions asks for it
    const gate = readFileSync(join(written.dir, "src", "context-gate.test.ts"), "utf8");
    expect(gate).toContain('from "@mark1russell7/rigor-testkit/propagation"');
    expect(gate).toContain("propagationGate({");
    // The procedures of the host are the procedures of the manifest, so a new export goes to the host
    expect(readFileSync(join(written.dir, "src", "procedures.ts"), "utf8")).toContain("exportsModule(manifest, functions)");
    expect(existsSync(join(written.dir, "vitest.config.ts"))).toBe(true);
  });

  it("stops a property test of each new package after its limit, and names no setup that the package does not install", async () => {
    for (const preset of Object.keys(PRESETS) as PresetName[]) {
      const written = await writePackage(repo(), "api", preset, cli);
      const config = readFileSync(join(written.dir, "vitest.config.ts"), "utf8");
      expect(config, preset).toContain(`setupFiles: ["${PROPERTY_LIMIT_SETUP}"]`);
      // The setup is an entry of a package that the preset installs, in its newest version
      expect(written.install.join("\n"), preset).toContain("@mark1russell7/rigor-testkit@latest");
    }
    const bare = await writePackage(repo(), "site", "site", cli, {}, { face: false });
    expect(readFileSync(join(bare.dir, "vitest.config.ts"), "utf8")).not.toContain("setupFiles");
    expect(bare.install.join("\n")).not.toContain("rigor-testkit");
  });

  it("writes the three processes of the preset electron, and allows no install script", async () => {
    const root = repo();
    const written = await writePackage(root, "desktop", "electron", cli);
    expect(written).toMatchObject({ name: "@demo/desktop", allowed: [] });
    expect(written.install).toEqual([
      `pnpm add --filter=@demo/desktop ${LIBRARY_FACE.map(installSpec).join(" ")} @mark1russell7/text@latest`,
      `pnpm add -D --filter=@demo/desktop ${FACE_TESTS.map(installSpec).join(" ")} electron tsdown`,
    ]);
    const manifest = json(join(written.dir, "package.json"));
    expect(manifest["main"]).toBe("./src/index.ts");
    expect(manifest["scripts"]).toMatchObject({ build: "tsdown", smoke: "tsdown && electron build/main/main.js --smoke" });
    const files = ["src/rules.ts", "src/rules.test.ts", "src/main.ts", "src/preload.ts", "src/page.ts", "page/index.html", "page/page.css", "tsdown.config.ts"];
    for (const file of files) expect(readFileSync(join(written.dir, file), "utf8"), file).not.toContain("{{");
    expect(readFileSync(join(written.dir, "page", "index.html"), "utf8")).toContain("<title>desktop</title>");
    // The page gets no Electron API: only the preload script imports electron, and it gives the page a port
    expect(readFileSync(join(written.dir, "src", "page.ts"), "utf8")).not.toContain("electron");
    expect(readFileSync(join(written.dir, "src", "preload.ts"), "utf8")).not.toContain("contextBridge");
    // Electron 45 and later have no install script: the binary downloads at the first start. So the preset allows no build
    expect(readFileSync(join(root, "pnpm-workspace.yaml"), "utf8")).not.toContain("electron");
  });

  it("writes the telemetry entry of the presets vite and react, on the ranges of the telemetry of the CLI", async () => {
    for (const preset of ["vite", "react", "docs"] as const) {
      const written = await writePackage(repo(), "web", preset, cli);
      const manifest = json(join(written.dir, "package.json"));
      expect(manifest["dependencies"], preset).toEqual(Object.fromEntries(BROWSER_TELEMETRY.map((name) => [name, "^1.0.0"])));
      const start = readFileSync(join(written.dir, "src", "page-telemetry.ts"), "utf8");
      expect(start, preset).toContain('serviceName: "web"');
      expect(start, preset).not.toContain("{{ name }}");
      expect(readFileSync(join(written.dir, "src", "page-telemetry.test.ts"), "utf8"), preset).toContain("reportFailure");
      // A page has no process for a command line
      expect(existsSync(join(written.dir, "src", "cli.ts")), preset).toBe(false);
    }
  });

  it("gives the tag latest to a package of our own scopes with no version, and keeps each other spec", () => {
    expect(installSpec("@mark1russell7/otel-ts")).toBe("@mark1russell7/otel-ts@latest");
    expect(installSpec("@procedures/client")).toBe("@procedures/client@latest");
    expect(installSpec("@procedures/client@^0.71.5")).toBe("@procedures/client@^0.71.5");
    expect(installSpec("@opentelemetry/api")).toBe("@opentelemetry/api");
    expect(installSpec("typescript-api@npm:typescript@5")).toBe("typescript-api@npm:typescript@5");
    expect(installSpec("zod")).toBe("zod");
  });

  it("gives the pnpm add commands of a preset that installs its packages", async () => {
    const written = await writePackage(repo(), "web", "react", cli);
    const face = LIBRARY_FACE.filter((name) => !(COMMAND_FACE as readonly string[]).includes(name) && !(BROWSER_TELEMETRY as readonly string[]).includes(name));
    const tests = FACE_TESTS.filter((name) => !(BROWSER_TELEMETRY as readonly string[]).includes(name));
    expect(written.install).toEqual([
      `pnpm add --filter=@demo/web ${face.map(installSpec).join(" ")} react react-dom`,
      `pnpm add -D --filter=@demo/web ${tests.map(installSpec).join(" ")} vite @vitejs/plugin-react @types/react @types/react-dom`,
    ]);
  });

  it("refuses a package that exists and a name that is not valid", async () => {
    const root = repo();
    await writePackage(root, "lib", "ts", cli);
    await expect(writePackage(root, "lib", "ts", cli)).rejects.toThrow(/already exists/);
    await expect(writePackage(root, "Lib", "ts", cli)).rejects.toThrow(/Invalid package name/);
  });

  it("leaves no folder when a range is not found, so a second attempt operates", async () => {
    const root = repo();
    const { "@mark1russell7/service": _, ...withoutService } = cli.devDependencies;
    await expect(writePackage(root, "api", "service", { ...cli, devDependencies: withoutService })).rejects.toThrow(/@mark1russell7\/service/);
    expect(existsSync(join(root, "packages", "api"))).toBe(false);
    await expect(writePackage(root, "api", "service", cli)).resolves.toMatchObject({ name: "@demo/api" });
  });
});

/** The folder of the CLI, and the files of each package that the workspace installed for it. */
const cliDir = resolve(here, "..", "..", "..");
const installed = (name: string, file = "package.json"): string => readFileSync(join(cliDir, "node_modules", name, file), "utf8");
interface FullManifest {
  readonly dependencies?: Record<string, string>;
  readonly devDependencies?: Record<string, string>;
  readonly peerDependencies?: Record<string, string>;
}
const manifestOf = (text: string): FullManifest => JSON.parse(text) as FullManifest;

/** The packages of one row of the table between the marks `entry-peers` of the README of otel-ts. */
function entryPeers(readme: string, entry: string): string[] {
  const table = readme.split("<!-- entry-peers:start -->")[1]?.split("<!-- entry-peers:end -->")[0] ?? "";
  const row = table.split(/\r?\n/).find((line) => line.startsWith(`| \`${entry}\` |`));
  if (row === undefined) throw new Error(`The README of otel-ts has no row for ${entry}.`);
  return [...(row.split("|")[2] ?? "").matchAll(/`([^`]+)`/g)].map((match) => match[1] ?? "");
}

describe("the description of the preset site", () => {
  it("escapes the characters of HTML in the text and in the attribute", async () => {
    const written = await writePackage(repo(), "site", "site", cli, { description: `"A" & <b> isn't $& {{name}}` });
    const html = readFileSync(join(written.dir, "index.html"), "utf8");
    const escaped = "&quot;A&quot; &amp; &lt;b&gt; isn&#39;t $&amp; {{name}}";
    expect(html).toContain(`<meta name="description" content="${escaped}">`);
    expect(html).toContain(`<p class="lead">${escaped}</p>`);
  });
});

describe("the telemetry of the preset service", () => {
  const otel = manifestOf(installed("@mark1russell7/otel-ts"));
  const service = manifestOf(installed("@mark1russell7/service"));

  it("names otel-ts, each package of the entries /node/context and /node/export, and the OpenTelemetry peers of service", () => {
    const readme = installed("@mark1russell7/otel-ts", "README.md");
    const servicePeers = Object.keys(service.peerDependencies ?? {}).filter((name) => name.startsWith("@opentelemetry/"));
    const expected = new Set(["@mark1russell7/otel-ts", ...entryPeers(readme, "./node/context"), ...entryPeers(readme, "./node/export"), ...servicePeers]);
    expect([...SERVICE_TELEMETRY].sort()).toEqual([...expected].sort());
    // the run of service finds otel-ts as its peer
    expect(service.peerDependencies?.["@mark1russell7/otel-ts"]).toBeDefined();
  });

  it("gives each package the range of otel-ts or of service, so a new service installs with no peer warning", () => {
    const own = manifestOf(readFileSync(join(cliDir, "package.json"), "utf8")).devDependencies ?? {};
    for (const name of SERVICE_TELEMETRY) {
      if (name === "@mark1russell7/otel-ts") continue;
      const range = otel.peerDependencies?.[name] ?? otel.dependencies?.[name] ?? service.peerDependencies?.[name];
      expect(range, name).toBeDefined();
      expect(own[name], name).toBe(range);
    }
  });
});

describe("the telemetry of the presets vite and react", () => {
  const otel = manifestOf(installed("@mark1russell7/otel-ts"));

  it("names otel-ts, its OpenTelemetry API, and each package of its root entry", () => {
    const readme = installed("@mark1russell7/otel-ts", "README.md");
    const api = Object.keys(otel.dependencies ?? {}).filter((name) => name.startsWith("@opentelemetry/"));
    const expected = new Set(["@mark1russell7/otel-ts", ...api, ...entryPeers(readme, "."), ...entryPeers(readme, "./error"), ...entryPeers(readme, "./error-view")]);
    expect([...BROWSER_TELEMETRY].sort()).toEqual([...expected].sort());
  });

  it("gives each package the range of otel-ts, so a new page installs with no peer warning", () => {
    const own = manifestOf(readFileSync(join(cliDir, "package.json"), "utf8")).devDependencies ?? {};
    for (const name of BROWSER_TELEMETRY) {
      if (name === "@mark1russell7/otel-ts") continue;
      expect(own[name], name).toBe(otel.peerDependencies?.[name] ?? otel.dependencies?.[name]);
    }
  });
});

describe("the files of the presets", () => {
  it("call no console, because a new repository fails the rule no-console at its first call", () => {
    const presets = resolve(here, "..", "..", "presets");
    const files = readdirSync(presets, { recursive: true, encoding: "utf8" }).filter((file) => /\.(ts|tsx|tmpl|html)$/.test(file));
    expect(files.length).toBeGreaterThan(0);
    const calls = files.filter((file) => /\bconsole\s*\.\s*\w+\s*\(/.test(readFileSync(join(presets, file), "utf8")));
    expect(calls).toEqual([]);
  });

  it("take the drain rules from the entry rules of service, and define no rule", async () => {
    const test = readFileSync(resolve(here, "..", "..", "presets", "service", "src", "service.test.ts.tmpl"), "utf8");
    const names = /import \{([^}]+)\} from "@mark1russell7\/service\/rules"/.exec(test)?.[1]?.split(",").map((name) => name.trim());
    expect(names).toEqual(["O10", "O16"]);
    // A rule of the ordering law has an expression. The test of a new service has none of its own
    expect(test).not.toMatch(/\bexpr(_more)?\s*:/);
    expect(test).not.toMatch(/:\s*Rule\b/);
    // The range of the CLI gives a version of service that has the entry with both rules
    const rules = (await import("@mark1russell7/service/rules")) as Record<string, { readonly id?: string } | undefined>;
    expect(names?.map((name) => rules[name]?.id)).toEqual(names);
  });
});

describe("withMutationLane", () => {
  const lane = { mutate: ["src/**/*.ts"], vitestConfig: "vitest.mutation.config.ts", notRead: {} };

  it("makes the lane file with the package, by its folder name", () => {
    expect(JSON.parse(withMutationLane(undefined, "lib", lane) ?? "")).toEqual({ packages: { lib: { dir: "packages/lib", ...lane } } });
  });

  it("keeps the other fields and packages of the lane, and gives undefined when the lane has the package", () => {
    const text = JSON.stringify({ targetMinutes: 60, packages: { core: { dir: "packages/core", mutate: ["src/a.ts"], gate: 80 } } });
    const next = JSON.parse(withMutationLane(text, "lib", lane) ?? "") as Record<string, unknown>;
    expect(next).toEqual({ targetMinutes: 60, packages: { core: { dir: "packages/core", mutate: ["src/a.ts"], gate: 80 }, lib: { dir: "packages/lib", ...lane } } });
    expect(withMutationLane(text, "core", lane)).toBeUndefined();
  });
});

describe("withAllowBuilds", () => {
  const workspace = [
    'packages:\n  - "packages/*"',
    "",
    "allowBuilds:",
    '  "@mark1russell7/cue@git+https://github.com/mark1russell7/cue.git": true',
    "  esbuild: true",
    "  # A comment: the key in it is not an entry",
    '  "@swc/core": false',
    "",
    "trustPolicy: no-downgrade",
    "",
  ].join("\n");

  it("adds a package to the block, with its reason, and keeps the rest of the file", () => {
    const { text, added } = withAllowBuilds(workspace, { electron: "electron: a reason." });
    expect(added).toEqual(["electron"]);
    expect(text).toBe(workspace.replace("allowBuilds:\n", "allowBuilds:\n  # electron: a reason.\n  electron: true\n"));
  });

  it("keeps an entry that exists, also an entry with false, and quotes a name with a scope", () => {
    expect(withAllowBuilds(workspace, { esbuild: "x", "@swc/core": "y" })).toEqual({ text: workspace, added: [] });
    const { text } = withAllowBuilds(workspace, { "@scope/tool": "z" });
    expect(text).toContain('  "@scope/tool": true\n');
  });

  it("makes the block when the file has none, and reads a block at the end of the file", () => {
    const { text } = withAllowBuilds('packages:\n  - "packages/*"', { electron: "r" });
    expect(text).toBe('packages:\n  - "packages/*"\n\n# Packages allowed to run install scripts.\nallowBuilds:\n  # r\n  electron: true\n');
    expect(withAllowBuilds(text, { electron: "r" }).added).toEqual([]);
    expect(withAllowBuilds("allowBuilds:\r\n  electron: true\r\n", { electron: "r" }).added).toEqual([]);
  });
});

describe("the preset docs", () => {
  const write = async (): Promise<string> => {
    const { dir } = await writePackage(repo(), "docs", "docs", cli, { description: 'A "small" <tool>.' });
    return dir;
  };

  it("fills each word, and gives the description to the page as HTML and to the app as a string", async () => {
    const dir = await write();
    for (const file of readdirSync(dir, { recursive: true, encoding: "utf8" })) {
      if (statSync(join(dir, file)).isFile()) expect(readFileSync(join(dir, file), "utf8"), file).not.toMatch(/\{\{\w+\}\}/);
    }
    expect(readFileSync(join(dir, "index.html"), "utf8")).toContain('content="A &quot;small&quot; &lt;tool&gt;."');
    expect(readFileSync(join(dir, "src", "site.ts"), "utf8")).toContain('SITE_DESCRIPTION = "A \\"small\\" <tool>.";');
  });

  it("imports the parts of the kit and has no copy of a part", async () => {
    const dir = await write();
    // Each file of the preset, with no file of the face and of the telemetry. A copy of a kit part needs a new file here.
    const files = readdirSync(dir, { recursive: true, encoding: "utf8" }).map((file) => file.replaceAll("\\", "/"));
    expect(files.filter((file) => /\.(tsx|css|mdx)$/.test(file)).sort()).toEqual(["content/docs/guide/start.mdx", "content/docs/index.mdx", "src/App.tsx", "src/main.tsx", "src/style.css"]);
    const app = readFileSync(join(dir, "src", "App.tsx"), "utf8");
    const kit = /import \{([^}]*)\} from "@mark1russell7\/site-pages\/react";/.exec(app)?.[1] ?? "";
    for (const part of ["Callout", "PageFooter", "SectionSidebar", "TableOfContents", "Tabs", "ThemeToggle", "ThemeProvider"]) {
      expect(kit, part).toMatch(new RegExp(`\\b${part},`));
      expect(app, part).not.toMatch(new RegExp(`(?:function|const) ${part}\\b`));
    }
    expect(readFileSync(join(dir, "src", "style.css"), "utf8")).not.toContain(".sp-");
    const config = readFileSync(join(dir, "vite.config.ts"), "utf8");
    expect(config).toContain('from "@mark1russell7/site-pages/mdx";');
    expect(config).toContain("staticSitePlugin({");
  });

  it("installs each package that its files import", async () => {
    const root = repo();
    const { dir, install } = await writePackage(root, "docs", "docs", cli);
    const manifest = json(join(dir, "package.json"));
    const names = new Set([
      ...Object.keys((manifest["dependencies"] ?? {}) as object),
      ...Object.keys((manifest["devDependencies"] ?? {}) as object),
      ...install.join(" ").split(" ").map((spec) => spec.replace(/(?<=.)@.*$/, "")),
    ]);
    for (const file of ["vite.config.ts", "content.config.ts", "src/main.tsx", "src/App.tsx", "src/registry.ts"]) {
      const imports = [...readFileSync(join(dir, file), "utf8").matchAll(/(?:from |import |import\()"([^".][^"]*)"/g)].map((match) => match[1] ?? "");
      expect(imports.length, file).toBeGreaterThan(0);
      for (const name of imports) {
        if (name.startsWith("node:")) continue;
        expect(names, `${file} ${name}`).toContain(name.split("/").slice(0, name.startsWith("@") ? 2 : 1).join("/"));
      }
    }
  });

  it("writes a site config that fails a build with no browser, and that checks the pages of the preset", async () => {
    const root = repo();
    mkdirSync(join(root, ".github", "workflows"), { recursive: true });
    writeFileSync(join(root, ".github", "workflows", "ci.yml"), `jobs:\n  ci:\n    uses: mark1russell7/template/.github/workflows/reusable-ci.yml@${"0".repeat(40)} # main\n`);
    const { skipped } = await writePackage(root, "docs", "docs", cli);
    expect(skipped).toEqual([]);
    const site = json(join(root, ".github", "site.json"));
    expect(site).toMatchObject({ build: "pnpm --filter @demo/docs run build", out: "packages/docs/dist", env: { SITE_BASE: "/{repo}", SITE_PRERENDER: "1" } });
    expect(site["site-check-pages"]).toBe("/,/docs/,/docs/guide/start/,/releases/,/status/");
  });
});

/** The job presets does not test these presets yet, each with its reason. Remove an entry when the list PRESETS gets the preset. */
const NO_JOB_YET: Readonly<Record<string, string>> = {
  docs: "The preset installs the entry /mdx of @mark1russell7/site-pages from npm. The release of that entry comes first.",
};

describe("the presets in CI", () => {
  it("each preset is in the list of the job presets of ci.yml, or has a reason, and the preset with an app to start is the last", () => {
    const workflow = readFileSync(resolve(here, "..", "..", "..", "..", "..", ".github", "workflows", "ci.yml"), "utf8");
    const list = /^\s*PRESETS:\s*(.+)$/m.exec(workflow)?.[1]?.split(" ");
    expect(list).toEqual(Object.keys(PRESETS).filter((name) => !(name in NO_JOB_YET)));
    // The steps after the loop start the smoke of the last package only
    const smoke = Object.entries(PRESETS).filter(([, preset]) => preset.scripts?.["smoke"] !== undefined).map(([name]) => name);
    expect(smoke).toEqual([list?.at(-1)]);
    expect(workflow).toContain(`--filter @template/demo-${smoke[0] ?? ""} smoke`);
  });
});

describe("the scope and the workspace of a repository that is not a template monorepo", () => {
  it("takes the scope of a root package with a scope, and of a root named <scope>-monorepo", () => {
    expect(scopeOf("demo-monorepo")).toBe("demo");
    expect(scopeOf("@demo/tool")).toBe("demo");
    expect(scopeOf("@mark1russell7/otel-ts")).toBe("mark1russell7");
    expect(scopeOf("demo")).toBe("demo");
    expect(scopeOf("")).toBe("");
  });

  it("names a package of a root with a scope @<scope>/<name>, not @@<scope>/<root>/<name>", async () => {
    const root = repo();
    writeFileSync(join(root, "package.json"), JSON.stringify({ name: "@demo/tool" }));
    const written = await writePackage(root, "sink", "node", cli);
    expect(written.name).toBe("@demo/sink");
    expect(json(join(written.dir, "package.json"))["name"]).toBe("@demo/sink");
  });

  it("adds packages/* to the list packages of the workspace when the list does not have it", async () => {
    expect(withPackagesGlob('packages:\n  - "packages/*"\n')).toBeUndefined();
    expect(withPackagesGlob("packages:\n  - packages/*\n  - site\n")).toBeUndefined();
    expect(withPackagesGlob('# a comment\npackages:\n  - "site"\n\nminimumReleaseAgeExclude:\n  - "@demo/*"\n')).toBe(
      '# a comment\npackages:\n  - "site"\n  - "packages/*"\n\nminimumReleaseAgeExclude:\n  - "@demo/*"\n',
    );
    expect(withPackagesGlob("allowBuilds:\n  esbuild: true\n")).toBe('packages:\n  - "packages/*"\n\nallowBuilds:\n  esbuild: true\n');
    const root = repo();
    writeFileSync(join(root, "pnpm-workspace.yaml"), 'packages:\n  - "site"\n');
    await writePackage(root, "sink", "node", cli);
    expect(readFileSync(join(root, "pnpm-workspace.yaml"), "utf8")).toBe('packages:\n  - "site"\n  - "packages/*"\n');
  });
});
