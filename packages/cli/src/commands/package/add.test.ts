import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { CLI_NAME } from "../../paths.ts";
import {
  BROWSER_TELEMETRY,
  LIBRARY_FACE,
  LIBRARY_TESTS,
  MUTATION_TOOLS,
  PRESETS,
  SERVICE_TELEMETRY,
  installSpec,
  scopeOf,
  withAllowBuilds,
  withMutationLane,
  withPackagesGlob,
  writePackage,
} from "./add.ts";

const here = dirname(fileURLToPath(import.meta.url));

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

describe("writePackage", () => {
  it("writes a package with an empty entry for the preset node-cjs", async () => {
    const root = repo();
    const written = await writePackage(root, "lib", "node-cjs", cli);
    expect(written).toMatchObject({ name: "@demo/lib", install: [] });
    expect(readFileSync(join(written.dir, "src", "index.ts"), "utf8")).toBe("export {};\n");
    const manifest = json(join(written.dir, "package.json"));
    expect(manifest["dependencies"]).toBeUndefined();
    // The coverage of the shared CI needs the provider in each package with Vitest.
    expect(manifest["devDependencies"]).toMatchObject({ "@vitest/coverage-v8": "^5.0.0", vitest: "^5.0.0" });
    expect(manifest["main"]).toBe("./src/index.ts");
    expect(json(join(written.dir, "tsconfig.json"))["extends"]).toBe("@mark1russell7/cue/ts/config/node-cjs.json");
  });

  it("writes a library with its procedure face, its wraps gate, its telemetry tests and its mutation lane for the presets node and ts", async () => {
    for (const preset of ["node", "ts"] as const) {
      const root = repo();
      const written = await writePackage(root, "text-tools", preset, cli);
      expect(written.install, preset).toEqual([
        `pnpm add --filter=@demo/text-tools ${LIBRARY_FACE.map(installSpec).join(" ")}`,
        `pnpm add -D --filter=@demo/text-tools ${LIBRARY_TESTS.map(installSpec).join(" ")}`,
        `pnpm add -D -w ${MUTATION_TOOLS.map(installSpec).join(" ")}`,
      ]);
      const manifest = json(join(written.dir, "package.json"));
      expect(manifest["scripts"], preset).toMatchObject({ wraps: "procedures-wraps generate", cli: "node src/cli.ts", mcp: "node src/mcp.ts" });
      const files = [
        "wrap.json",
        "vitest.mutation.config.ts",
        ...["index.ts", "manifest.ts", "procedures.ts", "cli.ts", "mcp.ts", "index.test.ts", "telemetry.test.ts", "wraps.test.ts"].map((file) => `src/${file}`),
      ];
      for (const file of files) expect(readFileSync(join(written.dir, file), "utf8"), `${preset} ${file}`).not.toContain("{{");
      // The wraps gate reads the manifest of the package itself, and each procedure path starts with the name of the package
      expect(json(join(written.dir, "wrap.json")), preset).toEqual({ home: "@demo/text-tools", namespace: ["text-tools"], manifest: "src/manifest.ts" });
      expect(readFileSync(join(written.dir, "src", "manifest.ts"), "utf8"), preset).toContain('"path": [\n        "text-tools",\n        "greet"\n      ]');
      expect(readFileSync(join(written.dir, "src", "wraps.test.ts"), "utf8"), preset).toContain('from "@procedures/compiler/wraps"');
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
      "pnpm add --filter=@demo/api @procedures/client@latest @procedures/peer@latest zod",
      "pnpm add -D --filter=@demo/api @mark1russell7/rigor-testkit@latest @opentelemetry/api-logs",
    ]);
    const manifest = json(join(written.dir, "package.json"));
    expect(manifest["dependencies"]).toEqual({ "@mark1russell7/service": "^0.5.8", ...Object.fromEntries(SERVICE_TELEMETRY.map((name) => [name, "^1.0.0"])) });
    expect(manifest["scripts"]).toMatchObject({ start: "node src/main.ts", test: "vitest run" });
    expect(json(join(written.dir, "tsconfig.json"))["extends"]).toBe("@mark1russell7/cue/ts/config/node.json");
    for (const file of ["index.ts", "procedures.ts", "index.test.ts", "telemetry.test.ts", "main.ts"]) {
      const text = readFileSync(join(written.dir, "src", file), "utf8");
      expect(text, file).not.toContain("{{");
      // only the entry of the process starts the service
      expect(text.includes(".run("), file).toBe(file === "main.ts" || file.endsWith(".test.ts"));
    }
    // The service registers its procedures on the procedures host of @procedures/peer
    const entry = readFileSync(join(written.dir, "src", "index.ts"), "utf8");
    expect(entry).toContain('service("api")');
    expect(entry).toContain("createProcedureHost({");
    expect(readFileSync(join(written.dir, "src", "procedures.ts"), "utf8")).toContain('.path(["api", "hello"])');
    expect(existsSync(join(written.dir, "vitest.config.ts"))).toBe(true);
  });

  it("writes the three processes of the preset electron, and allows no install script", async () => {
    const root = repo();
    const written = await writePackage(root, "desktop", "electron", cli);
    expect(written).toMatchObject({ name: "@demo/desktop", allowed: [] });
    expect(written.install).toEqual(["pnpm add --filter=@demo/desktop @mark1russell7/text@latest", "pnpm add -D --filter=@demo/desktop electron tsdown"]);
    const manifest = json(join(written.dir, "package.json"));
    expect(manifest["main"]).toBe("./src/index.ts");
    expect(manifest["scripts"]).toMatchObject({ build: "tsdown", smoke: "tsdown && electron build/main/main.js --smoke" });
    const files = ["src/index.ts", "src/index.test.ts", "src/main.ts", "src/preload.ts", "src/page.ts", "page/index.html", "page/page.css", "tsdown.config.ts"];
    for (const file of files) expect(readFileSync(join(written.dir, file), "utf8"), file).not.toContain("{{");
    expect(readFileSync(join(written.dir, "page", "index.html"), "utf8")).toContain("<title>desktop</title>");
    // The page gets no Electron API: only the preload script imports electron, and it gives the page a port
    expect(readFileSync(join(written.dir, "src", "page.ts"), "utf8")).not.toContain("electron");
    expect(readFileSync(join(written.dir, "src", "preload.ts"), "utf8")).not.toContain("contextBridge");
    // Electron 45 and later have no install script: the binary downloads at the first start. So the preset allows no build
    expect(readFileSync(join(root, "pnpm-workspace.yaml"), "utf8")).not.toContain("electron");
  });

  it("writes the telemetry entry of the presets vite and react, on the ranges of the telemetry of the CLI", async () => {
    for (const preset of ["vite", "react"] as const) {
      const written = await writePackage(repo(), "web", preset, cli);
      const manifest = json(join(written.dir, "package.json"));
      expect(manifest["dependencies"], preset).toEqual(Object.fromEntries(BROWSER_TELEMETRY.map((name) => [name, "^1.0.0"])));
      const entry = readFileSync(join(written.dir, "src", "index.ts"), "utf8");
      expect(entry, preset).toContain('serviceName: "web"');
      expect(entry, preset).not.toContain("{{");
      expect(readFileSync(join(written.dir, "src", "index.test.ts"), "utf8"), preset).toContain("reportFailure");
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
    expect(written.install).toEqual([
      "pnpm add --filter=@demo/web react react-dom",
      "pnpm add -D --filter=@demo/web vite @vitejs/plugin-react @types/react @types/react-dom",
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

describe("the presets in CI", () => {
  it("each preset is in the matrix of the job presets of ci.yml", () => {
    const workflow = readFileSync(resolve(here, "..", "..", "..", "..", "..", ".github", "workflows", "ci.yml"), "utf8");
    const matrix = /^\s*preset:\s*\[([^\]]*)\]/m.exec(workflow)?.[1];
    expect(matrix?.split(",").map((name) => name.trim())).toEqual(Object.keys(PRESETS));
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
