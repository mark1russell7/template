import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { execSync } from "node:child_process";
import * as p from "@clack/prompts";
import { escapeAttribute } from "@mark1russell7/text";
import { cliManifest, presetDir, repoRoot, type Manifest } from "../../paths.ts";

/**
 * This function gives the scope of the new packages from the name of the root package. The scope of
 * `demo-monorepo` is `demo`. The scope of a root package with a scope, for example `@demo/tool`, is also
 * `demo`. Another name is the scope.
 */
export function scopeOf(rootName: string): string {
  const scoped = /^@([a-z0-9][a-z0-9._-]*)\//.exec(rootName);
  if (scoped?.[1] !== undefined) return scoped[1];
  return rootName.endsWith("-monorepo") ? rootName.slice(0, -"-monorepo".length) : rootName;
}

async function getScope(root: string): Promise<string> {
  const raw = await readFile(resolve(root, "package.json"), "utf8");
  const pkg = JSON.parse(raw) as { name?: string };
  return scopeOf(pkg.name ?? "");
}

/** The glob of `pnpm-workspace.yaml` that holds each new package */
const PACKAGES_GLOB = "packages/*";

/**
 * This function gives the text of `pnpm-workspace.yaml` with the glob `packages/*` in its list `packages`, so that
 * the install finds the new package. A repository with one root package and a site has no such glob. It gives
 * `undefined` when the list has the glob.
 */
export function withPackagesGlob(workspace: string): string | undefined {
  const lines = workspace.split("\n");
  const key = lines.findIndex((line) => /^packages:\s*$/.test(line));
  const entry = `  - "${PACKAGES_GLOB}"`;
  if (key < 0) return `packages:\n${entry}\n${workspace.length > 0 && !workspace.startsWith("\n") ? "\n" : ""}${workspace}`;
  let end = key + 1;
  while (end < lines.length && /^\s+-\s/.test(lines[end] ?? "")) {
    if (/^\s+-\s+["']?packages\/\*["']?\s*$/.test(lines[end] ?? "")) return undefined;
    end++;
  }
  return [...lines.slice(0, end), entry, ...lines.slice(end)].join("\n");
}

const NAME_RE = /^[a-z0-9][a-z0-9-]*$/;

// @vitest/coverage-v8: the coverage of the shared CI (action coverage) needs it in each package with Vitest.
const DEV_DEPENDENCIES = ["@mark1russell7/cue", "@types/node", "@vitest/coverage-v8", "typescript", "vitest"] as const;

/**
 * The packages of the telemetry of a service: otel-ts, each package of the entries `/node/context` and
 * `/node/export` of otel-ts, and each OpenTelemetry peer of `@mark1russell7/service`. The run of service starts
 * the context of otel-ts when it finds otel-ts, and it exports the spans when `OTEL_EXPORTER_OTLP_ENDPOINT` has a
 * value. Its optional peer `@opentelemetry/instrumentation-runtime-node` gives the runtime metrics of Node. A test
 * holds this list against the table of the peers of each entry in the README of otel-ts and the peers of service.
 */
export const SERVICE_TELEMETRY = [
  "@mark1russell7/otel-ts",
  "@opentelemetry/api",
  "@opentelemetry/context-async-hooks",
  "@opentelemetry/core",
  "@opentelemetry/exporter-logs-otlp-http",
  "@opentelemetry/exporter-logs-otlp-proto",
  "@opentelemetry/exporter-metrics-otlp-http",
  "@opentelemetry/exporter-metrics-otlp-proto",
  "@opentelemetry/exporter-trace-otlp-http",
  "@opentelemetry/exporter-trace-otlp-proto",
  "@opentelemetry/instrumentation-runtime-node",
  "@opentelemetry/resources",
  "@opentelemetry/sdk-logs",
  "@opentelemetry/sdk-metrics",
  "@opentelemetry/sdk-trace",
  "@opentelemetry/semantic-conventions",
] as const;

/**
 * The packages of the telemetry of a page: otel-ts, its own OpenTelemetry API, and each package that the root entry
 * of otel-ts loads. The entries `/error` and `/error-view` load no other package. One copy of the API serves otel-ts
 * and the SDK. A test holds this list against the table of the peers of each entry in the README of otel-ts.
 */
export const BROWSER_TELEMETRY = [
  "@mark1russell7/otel-ts",
  "@grafana/faro-web-sdk",
  "@opentelemetry/api",
  "@opentelemetry/auto-instrumentations-web",
  "@opentelemetry/core",
  "@opentelemetry/exporter-logs-otlp-http",
  "@opentelemetry/exporter-metrics-otlp-http",
  "@opentelemetry/exporter-trace-otlp-http",
  "@opentelemetry/instrumentation",
  "@opentelemetry/instrumentation-long-task",
  "@opentelemetry/resources",
  "@opentelemetry/sdk-logs",
  "@opentelemetry/sdk-metrics",
  "@opentelemetry/sdk-trace",
  "@opentelemetry/semantic-conventions",
  "async-browser-context",
  "page-lifecycle-tracker",
] as const;

/** The packages of the command line and the MCP server of a package of Node. */
export const COMMAND_FACE = ["@procedures/cli-kit", "@procedures/mcp-server"] as const;

/**
 * The packages of the procedure face of a library. `@procedures/client` gives the procedures. `@procedures/compiler`
 * gives the manifest and the wraps gate. `@procedures/cli-kit` gives the command line, and `@procedures/mcp-server`
 * the MCP server. otel-ts gives the logs, and the OpenTelemetry API gives the metrics.
 */
export const LIBRARY_FACE = [
  "@procedures/client",
  "@procedures/compiler",
  "@procedures/cli-kit",
  "@procedures/mcp-server",
  "@mark1russell7/otel-ts",
  "@opentelemetry/api",
] as const;

/**
 * The packages of the tests of the face. rigor-testkit gives the property tests and the capture of the telemetry. The
 * SDK packages serve the capture. rigor-generators gives the seeds, and `typescript-api` serves the wraps gate.
 */
export const FACE_TESTS = [
  "@mark1russell7/rigor-testkit",
  "@mark1russell7/rigor-generators",
  // rigor-testkit has the peer fast-check 4. fast-check 5 has no default export.
  "fast-check@4",
  "@opentelemetry/api-logs",
  "@opentelemetry/context-async-hooks",
  "@opentelemetry/sdk-logs",
  "@opentelemetry/sdk-metrics",
  "@opentelemetry/sdk-trace",
  // The wraps gate reads the types with the API of TypeScript 5. The name is the optional peer of @procedures/compiler.
  "typescript-api@npm:typescript@5",
] as const;

/**
 * The setup file that gives each property test of fast-check a limit of 10 seconds. A property that fails can shrink for
 * minutes. With the limit, the test is red and names its counterexample, and the CI job does not time out.
 */
export const PROPERTY_LIMIT_SETUP = "@mark1russell7/rigor-testkit/property-limit/setup";

/**
 * This function gives the text of the `vitest.config.ts` of a new package. A package with the property tests of
 * `FACE_TESTS` starts `PROPERTY_LIMIT_SETUP` before each test file. A package without them does not have rigor-testkit,
 * so its config names no setup.
 */
export function vitestConfig(preset: Preset): string {
  const tested = preset.install?.devDependencies.includes("@mark1russell7/rigor-testkit") === true;
  const setup = tested ? `    // A property that fails stops after 10 seconds, with its counterexample.\n    setupFiles: ["${PROPERTY_LIMIT_SETUP}"],\n` : "";
  return `import { defineConfig } from "vitest/config";\n\nexport default defineConfig({\n  test: {\n    include: ["src/**/*.{test,spec}.{ts,tsx}"],\n${setup}  },\n});\n`;
}

/** The packages of the mutation lane at the root of the repository: rigor-mutation, and Stryker with its Vitest runner. */
export const MUTATION_TOOLS = ["@mark1russell7/rigor-mutation", "@stryker-mutator/core", "@stryker-mutator/vitest-runner"] as const;

/** The entry of a package in the lane file `mutation.json` of rigor-mutation, without its folder. */
export interface MutationLane {
  /** The globs of the files to mutate, from the folder of the package. */
  readonly mutate: readonly string[];
  /** The Vitest config of the lane, from the folder of the package. */
  readonly vitestConfig: string;
  /** The test files that the lane does not start, each with its reason. */
  readonly notRead: Readonly<Record<string, string>>;
}

/** The lane of a library. The manifest, the command line and the MCP server have no logic of their own to mutate. */
const LIBRARY_LANE: MutationLane = {
  mutate: ["src/**/*.ts", "!src/**/*.test.ts", "!src/manifest.ts", "!src/cli.ts", "!src/mcp.ts"],
  vitestConfig: "vitest.mutation.config.ts",
  notRead: { "src/wraps.test.ts": "it reads the source files as text, and each mutant changes that text" },
};

/**
 * This function gives the text of the lane file `mutation.json` with the package `name` in its list `packages`. The
 * key is the folder name of the package, because it is also the name of the selection of the package. It gives
 * `undefined` when the lane has the package: the lane keeps an entry that exists.
 */
export function withMutationLane(text: string | undefined, name: string, lane: MutationLane): string | undefined {
  const file = (text === undefined ? {} : JSON.parse(text)) as { packages?: Record<string, unknown> };
  if (file.packages?.[name] !== undefined) return undefined;
  const packages = { ...file.packages, [name]: { dir: `packages/${name}`, ...lane } };
  return `${JSON.stringify({ ...file, packages }, null, 2)}\n`;
}

/** The scopes of the packages of this project. The release train updates them, and a preset uses their newest features. */
const OWN_SCOPES = ["@mark1russell7/", "@procedures/"] as const;

/**
 * This function gives the `pnpm add` spec of a package of an install list. A package of `OWN_SCOPES` with no version
 * gets the tag `latest`. Without the tag, pnpm takes a version that the workspace already has. That version can lack a
 * feature that the code of the preset uses. For example, `@mark1russell7/otel-ts` 0.11.2 has no entry `/log`. Another
 * package keeps its spec, so pnpm keeps the version of the workspace and its peers.
 */
export function installSpec(spec: string): string {
  const own = OWN_SCOPES.some((scope) => spec.startsWith(scope));
  return own && spec.lastIndexOf("@") === 0 ? `${spec}@latest` : spec;
}

/** Each dependency that releases with the same versions as its partner. */
const LOCKSTEP: Readonly<Record<string, string>> = { "@vitest/coverage-v8": "vitest" };

/**
 * This function gives the version range of each named dependency of a new package. The range comes
 * from the repository: the root `package.json`, then the packages in name order. Thus
 * `pnpm up -r --latest` in the repository also updates the ranges of its new packages. A dependency
 * that the repository does not have gets the range of this CLI. A dependency of `LOCKSTEP` gets the
 * range of its partner instead, because the two release together. Thus a repository on Vitest 4 gets
 * @vitest/coverage-v8 of Vitest 4, not the range of the CLI.
 *
 * @throws Error when neither the repository nor the CLI has a dependency
 */
export async function dependencyVersions(
  names: readonly string[],
  root: string = repoRoot(),
  cli: Manifest = cliManifest(),
): Promise<Record<string, string>> {
  const manifests: Manifest[] = [];
  const read = async (file: string): Promise<void> => {
    if (existsSync(file)) manifests.push(JSON.parse(await readFile(file, "utf8")) as Manifest);
  };
  await read(resolve(root, "package.json"));
  const dir = resolve(root, "packages");
  if (existsSync(dir)) {
    const folders = (await readdir(dir, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name).sort();
    for (const folder of folders) await read(resolve(dir, folder, "package.json"));
  }
  const rangeIn = (list: readonly Manifest[], dep: string): string | undefined =>
    list.map((m) => m.devDependencies?.[dep] ?? m.dependencies?.[dep]).find((v) => v !== undefined);
  const repository = [...manifests];
  manifests.push(cli);
  const versions: Record<string, string> = {};
  for (const dep of names) {
    const partner = LOCKSTEP[dep];
    const partnerRange = partner !== undefined ? rangeIn(repository, partner) : undefined;
    const version = rangeIn(repository, dep) ?? partnerRange ?? rangeIn(manifests, dep);
    if (!version) throw new Error(`Neither the repository nor ${cli.name ?? "the CLI"} has the dependency "${dep}".`);
    versions[dep] = version;
  }
  return versions;
}

/** This function gives the version range of each development dependency of a new package (`dependencyVersions`). */
export async function devDependencyVersions(root: string = repoRoot(), cli: Manifest = cliManifest()): Promise<Record<string, string>> {
  return dependencyVersions(DEV_DEPENDENCIES, root, cli);
}

/** A base config of `@mark1russell7/cue`: the `tsconfig.json` of a package extends `@mark1russell7/cue/ts/config/<name>.json`. */
type CueConfig = "node" | "node-cjs" | "ts" | "vite" | "react";

/** The name of a preset: the value of `--preset`. */
export type PresetName = "node" | "node-cjs" | "ts" | "vite" | "react" | "service" | "site" | "docs" | "electron";

/** A preset of a new package, as data. */
export interface Preset {
  /** This text tells what the preset is for, in the prompt. */
  readonly label: string;
  /** The `tsconfig.json` of the package extends this base config of `@mark1russell7/cue`. */
  readonly tsconfig: CueConfig;
  /** These dependencies get the range of the repository, or else the range of this CLI (`dependencyVersions`). */
  readonly dependencies?: readonly string[];
  /**
   * `pnpm add` gives these packages their newest version, and it installs the workspace. The packages of
   * `rootDevDependencies` go to the root of the repository, when the root does not have them.
   */
  readonly install?: {
    readonly dependencies: readonly string[];
    readonly devDependencies: readonly string[];
    readonly rootDevDependencies?: readonly string[];
  };
  /** A package of Node also starts with a command line and an MCP server of its procedures (`pnpm cli`, `pnpm mcp`). */
  readonly commands?: boolean;
  /** The entry of the package in the lane file `mutation.json` at the root. The CLI keeps an entry that exists. */
  readonly mutation?: MutationLane;
  /** The field `sideEffects` of the `package.json`. With `false`, a bundler can drop each file that nothing imports. */
  readonly sideEffects?: false;
  /** These scripts go in the `package.json` of the package, after the scripts of each package. */
  readonly scripts?: Readonly<Record<string, string>>;
  /**
   * These folders of `src/presets` have the files of the package, at their paths in the package. They come after the
   * folders of the face (`withFace`), and a later folder replaces a file of an earlier one. The CLI replaces
   * `{{name}}`, `{{scope}}`, `{{owner}}` and `{{package}}` in each file, and removes the end `.tmpl` of a file name. Thus the
   * checks of the CLI do not examine that file.
   */
  readonly files?: readonly string[];
  /**
   * These files of `src/presets` go to the repository, by their path in the repository. The CLI
   * replaces the same words, and `{{pin}}` with the template commit of the workflows of the
   * repository. The CLI keeps a file that exists.
   */
  readonly repoFiles?: Readonly<Record<string, string>>;
  /**
   * These packages can start their install scripts. The CLI adds each one to `allowBuilds` of
   * `pnpm-workspace.yaml` before the install, with the reason. It keeps an entry that exists, also
   * an entry with `false`.
   */
  readonly allowBuilds?: Readonly<Record<string, string>>;
}

/** A line of `pnpm-workspace.yaml` that starts a key at the top level. */
const TOP_KEY = /^[^\s#][^:]*:/;

/** This function gives the key of a line in a block of YAML, without quotes, or `undefined` for no key. */
const keyOf = (line: string): string | undefined => /^\s+(?:"([^"]+)"|'([^']+)'|([^\s:#][^:]*?))\s*:/.exec(line)?.slice(1).find((key) => key !== undefined);

/** The result of `withAllowBuilds`: the new text of `pnpm-workspace.yaml`, and the packages that it adds. */
export interface AllowedBuilds {
  readonly text: string;
  readonly added: readonly string[];
}

/**
 * This function gives the text of `pnpm-workspace.yaml` with each package of `allow` in its block
 * `allowBuilds`, with its reason as a comment. It makes the block when it is not there. A package
 * that is in the block keeps its entry. With nothing to add, the text does not change.
 */
export function withAllowBuilds(text: string, allow: Readonly<Record<string, string>>): AllowedBuilds {
  const lines = text.split("\n");
  const start = lines.findIndex((line) => /^allowBuilds:\s*(#.*)?$/.test(line));
  let end = start + 1;
  while (start >= 0 && end < lines.length && !TOP_KEY.test(lines[end] ?? "")) end++;
  const present = new Set(start < 0 ? [] : lines.slice(start + 1, end).map(keyOf).filter((key) => key !== undefined));
  const added = Object.keys(allow).filter((name) => !present.has(name));
  if (added.length === 0) return { text, added };
  const entries = added.flatMap((name) => [`  # ${allow[name] ?? ""}`, `  ${/^[\w-]+$/.test(name) ? name : JSON.stringify(name)}: true`]);
  if (start >= 0) {
    lines.splice(start + 1, 0, ...entries);
    return { text: lines.join("\n"), added };
  }
  const body = text.endsWith("\n") || text === "" ? text : `${text}\n`;
  return { text: `${body}\n# Packages allowed to run install scripts.\nallowBuilds:\n${entries.join("\n")}\n`, added };
}

/** The GitHub owner of a new repository when no option names one. */
export const DEFAULT_OWNER = "mark1russell7";

/** The form of a GitHub owner: letters, digits and single hyphens inside, at most 39 characters. */
const OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;

/**
 * This function checks the name of a GitHub owner and gives it back.
 *
 * @throws Error when the name is not a valid owner
 */
export function checkOwner(owner: string): string {
  if (!OWNER.test(owner)) throw new Error(`Invalid owner "${owner}". An owner has letters, digits and single hyphens, at most 39 characters.`);
  return owner;
}

/** The text of a new site (the presets `site` and `docs`). */
export interface SiteText {
  /** This one line tells what the project does. */
  readonly description?: string | undefined;
  /** The npm name of the first package of the repository. It need not have a release yet. */
  readonly npm?: string | undefined;
}

/** This function gives the words of the files of the presets `site` and `docs`. A command must work today, so a repository with no package name gets `git clone`. */
function siteWords(scope: string, { description, npm }: SiteText, owner: string): Record<string, string> {
  return {
    owner,
    ownerHost: owner.toLowerCase(),
    description: escapeAttribute(description ?? `The project ${scope}.`),
    // The same text as a string of TypeScript
    descriptionText: JSON.stringify(description ?? `The project ${scope}.`),
    installTitle: npm ? "Install" : "Get the code",
    install: npm ? `pnpm add ${npm}` : `git clone https://github.com/${owner}/${scope}.git`,
    note: npm ? "This package has no release on npm yet. " : "",
    npm: npm ?? "",
  };
}

/** The workflows of a repository pin the shared workflows of the template by this form. */
const TEMPLATE_PIN = /mark1russell7\/template\/\.github\/[\w./-]+@([0-9a-f]{40})/;

/** This function gives the template commit that the workflows of a repository pin, or undefined when they pin no commit. */
async function templatePin(root: string): Promise<string | undefined> {
  const dir = resolve(root, ".github", "workflows");
  if (!existsSync(dir)) return undefined;
  for (const file of (await readdir(dir)).sort()) {
    const pin = TEMPLATE_PIN.exec(await readFile(resolve(dir, file), "utf8"))?.[1];
    if (pin) return pin;
  }
  return undefined;
}

/**
 * This function gives a preset with the face of each new package. The face is the first function of `src/index.ts`,
 * with its manifest, procedures and tests. It also has the wraps gate (`src/wraps.test.ts`).
 * After a change of the exports, `pnpm wraps` writes the manifest again.
 * With `commands`, the package also has a command line and an MCP server.
 * A package that the preset already has in `dependencies` keeps that range, so no `pnpm add` of the face names it.
 */
export function withFace(preset: Preset): Preset {
  const present = new Set(preset.dependencies);
  const fresh = (names: readonly string[]): string[] => names.filter((name) => !present.has(name));
  const face: readonly string[] = preset.commands ? LIBRARY_FACE : LIBRARY_FACE.filter((name) => !(COMMAND_FACE as readonly string[]).includes(name));
  return {
    ...preset,
    files: ["face", ...(preset.commands ? ["commands"] : []), ...(preset.files ?? [])],
    scripts: { wraps: "procedures-wraps generate", ...(preset.commands ? { cli: "node src/cli.ts", mcp: "node src/mcp.ts" } : {}), ...preset.scripts },
    install: {
      ...preset.install,
      dependencies: [...fresh(face), ...(preset.install?.dependencies ?? [])],
      devDependencies: [...fresh(FACE_TESTS), ...(preset.install?.devDependencies ?? [])],
    },
  };
}

/**
 * The parts of a library preset. They are the command line, the MCP server and the mutation tools at the root.
 * They also include the workflow of the mutation lane and its entry.
 */
const LIBRARY = {
  commands: true,
  install: { dependencies: [], devDependencies: [], rootDevDependencies: MUTATION_TOOLS },
  files: ["library"],
  repoFiles: { ".github/workflows/mutation.yml": "library-repo/mutation.yml" },
  mutation: LIBRARY_LANE,
} satisfies Partial<Preset>;

/**
 * The build tools of a docs site: Vite, the MDX compiler with its plugins, and the browser that renders each page.
 * The entry `/mdx` of site-pages imports none of them, so the site owns their versions.
 */
const DOCS_TOOLS: readonly string[] = [
  "vite",
  "@vitejs/plugin-react",
  "@types/react",
  "@types/react-dom",
  "@mdx-js/rollup",
  "@shikijs/rehype",
  "shiki",
  "rehype-autolink-headings",
  "rehype-slug",
  "remark-frontmatter",
  "remark-gfm",
  "playwright-core",
];

/**
 * The parts of a library of ES modules: the parts of `LIBRARY` and the build for npm. The build has one file for each
 * source file, and the package has no side effects. Thus a bundler drops each file that a user does not import.
 */
const BUILT_LIBRARY = {
  ...LIBRARY,
  install: { ...LIBRARY.install, devDependencies: ["tsdown"] },
  scripts: { build: "tsdown" },
  files: [...LIBRARY.files, "library-build"],
  sideEffects: false,
} satisfies Partial<Preset>;

/** These are the presets of `pnpm package add`, by name. */
export const PRESETS: Readonly<Record<PresetName, Preset>> = {
  // Each preset starts with the face of `withFace`: a first function, its procedure, their tests and the wraps gate.
  // A library also has a command line, an MCP server and a mutation lane. A library of ES modules has a build for npm.
  node: { label: "node — Node.js library/CLI (ESM, NodeNext)", tsconfig: "node", ...BUILT_LIBRARY },
  "node-cjs": { label: "node-cjs — Node.js library (CJS)", tsconfig: "node-cjs", ...LIBRARY },
  ts: { label: "ts — generic TS library (ESM)", tsconfig: "ts", ...BUILT_LIBRARY },
  // The vite and react presets reference types (vite/client, react-jsx) that only these packages provide. A page starts
  // with the telemetry of otel-ts: the context of each call, a logger and the record of each error.
  vite: {
    label: "vite — browser/bundler (Vite)",
    tsconfig: "vite",
    dependencies: BROWSER_TELEMETRY,
    install: { dependencies: [], devDependencies: ["vite"] },
    files: ["browser"],
  },
  react: {
    label: "react — React + Vite",
    tsconfig: "react",
    dependencies: BROWSER_TELEMETRY,
    files: ["browser"],
    install: { dependencies: ["react", "react-dom"], devDependencies: ["vite", "@vitejs/plugin-react", "@types/react", "@types/react-dom"] },
  },
  // A server on the one service runner: a component, a declaration, and an entry that alone uses run(). The run starts
  // the context of otel-ts, so each log and span of the service has the context of its request.
  // The procedures host of @procedures/peer gives its parts to the service: each procedure is a call over HTTP and WebSocket.
  // Thus a new export of `src/index.ts` is on the host after `pnpm wraps`.
  service: {
    label: "service — procedures over HTTP and WebSocket on @mark1russell7/service",
    tsconfig: "node",
    dependencies: ["@mark1russell7/service", ...SERVICE_TELEMETRY],
    commands: true,
    install: { dependencies: ["@procedures/peer"], devDependencies: [] },
    scripts: { start: "node src/main.ts" },
    files: ["service"],
  },
  // A first site: the name, one line, a command, and the links to the pages of site-pages. It passes the site check.
  site: {
    label: "site — a first site for GitHub Pages (Vite)",
    tsconfig: "vite",
    install: { dependencies: [], devDependencies: ["vite", "@mark1russell7/site-pages"] },
    scripts: { dev: "vite", build: "vite build" },
    files: ["site"],
    repoFiles: { ".github/workflows/pages.yml": "site-repo/pages.yml", ".github/site.json": "site-repo/site.json" },
  },
  // A docs site: MDX pages, a sidebar and a table of contents. The parts, the build tools and the styles come from the
  // React kit of site-pages, so the package has only its pages, its layout and its colors.
  docs: {
    label: "docs — a React docs site with MDX pages (Vite)",
    tsconfig: "react",
    dependencies: BROWSER_TELEMETRY,
    install: { dependencies: ["react", "react-dom", "@mark1russell7/site-pages"], devDependencies: DOCS_TOOLS },
    scripts: { dev: "vite", build: "vite build" },
    files: ["browser", "docs"],
    repoFiles: { ".github/workflows/pages.yml": "site-repo/pages.yml", ".github/site.json": "docs-repo/site.json" },
  },
  // A desktop app: a main process with safe defaults, a preload script that gives the page only a message port, and a page.
  electron: {
    label: "electron — desktop app (Electron)",
    tsconfig: "node",
    commands: true,
    install: { dependencies: ["@mark1russell7/text"], devDependencies: ["electron", "tsdown"] },
    scripts: { build: "tsdown", start: "tsdown && electron build/main/main.js", smoke: "tsdown && electron build/main/main.js --smoke" },
    files: ["electron"],
  },
};

const PRESET_NAMES = Object.keys(PRESETS) as PresetName[];

const isPresetName = (value: string): value is PresetName => (PRESET_NAMES as string[]).includes(value);

// The library presets emit declarations; the vite and react presets bundle and emit nothing.
const LIBRARY_CONFIGS: readonly CueConfig[] = ["node", "node-cjs", "ts"];

// A workspace package is a source package: "main" points at src/index.ts, so other packages import its source.
// Such a package cannot be a composite project (TS6059, TS6307), so composite and incremental are off.
// The library presets emit only declarations, because isolatedDeclarations is checked only when tsc emits them.
function tsconfigOptions(config: CueConfig): Record<string, unknown> {
  const shared = { allowImportingTsExtensions: true, composite: false, incremental: false };
  if (LIBRARY_CONFIGS.includes(config)) return { noEmit: false, emitDeclarationOnly: true, ...shared };
  return { noEmit: true, ...shared, isolatedDeclarations: false, declaration: false, declarationMap: false, types: ["vite/client"] };
}

// The base presets exclude *.test.ts, so tests get their own config, and "typecheck" checks both.
// The config files of the package (vitest.config.ts) are in it too, so each TypeScript file has a type check (rule typed-files).
function testTsconfig(config: CueConfig): Record<string, unknown> {
  return {
    $schema: "https://json.schemastore.org/tsconfig",
    extends: "./tsconfig.json",
    compilerOptions: {
      noEmit: true,
      emitDeclarationOnly: false,
      declaration: false,
      declarationMap: false,
      isolatedDeclarations: false,
      types: LIBRARY_CONFIGS.includes(config) ? ["node"] : ["vite/client", "node"],
      rootDir: ".",
    },
    include: ["src/**/*", "*.config.ts"],
    exclude: [],
  };
}

/** This function gives the path of each file in a folder and its subfolders, relative to the folder. */
async function filesOf(dir: string, prefix = ""): Promise<string[]> {
  const files: string[] = [];
  for (const entry of (await readdir(resolve(dir, prefix), { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) files.push(...(await filesOf(dir, path)));
    else if (entry.isFile()) files.push(path);
  }
  return files;
}

function parseArgs(args: string[]): { name: string | undefined; preset: PresetName | undefined; site: SiteText; owner: string | undefined } {
  let name: string | undefined;
  let owner: string | undefined;
  let preset: PresetName | undefined;
  let description: string | undefined;
  let npm: string | undefined;
  for (const a of args) {
    if (a.startsWith("--description=")) description = a.slice("--description=".length);
    else if (a.startsWith("--npm=")) npm = a.slice("--npm=".length);
    else if (a.startsWith("--owner=")) owner = checkOwner(a.slice("--owner=".length));
    else if (a.startsWith("--preset=")) {
      const v = a.slice("--preset=".length);
      if (!isPresetName(v)) {
        throw new Error(`Unknown --preset "${v}". Allowed: ${PRESET_NAMES.join(", ")}`);
      }
      preset = v;
    } else if (!name) {
      name = a;
    }
  }
  return { name, preset, site: { description, npm }, owner };
}

/** The result of `writePackage`: the folder of the new package and the `pnpm add` commands that its preset needs. */
export interface WrittenPackage {
  readonly dir: string;
  readonly name: string;
  readonly install: readonly string[];
  /** These files of the preset are not in the repository: the file exists, or the workflows pin no template commit. */
  readonly skipped: readonly string[];
  /** These packages are new in `allowBuilds` of `pnpm-workspace.yaml`. */
  readonly allowed: readonly string[];
}

/** The options of `writePackage`. */
export interface WriteOptions {
  /**
   * `false` writes only the files of the preset: no first function, no procedure and no wraps gate. The stamp of a
   * new repository uses it, because the stamp starts no `pnpm add` for the packages of the face.
   */
  readonly face?: boolean;
  /** The GitHub owner of the repository. The files of the preset name it. The default is `DEFAULT_OWNER`. */
  readonly owner?: string;
}

/**
 * This function writes the folder `packages/<name>` of a new package of a preset in a repository.
 * It writes `package.json`, `tsconfig.json`, `tsconfig.test.json`, `vitest.config.ts` and the files
 * of the face and of the preset. A preset with a mutation lane also gets its entry in `mutation.json`
 * at the root. It installs nothing: it gives the `pnpm add` commands of the preset.
 *
 * @throws Error when the name is not valid, the scope is not found, or the package exists
 */
export async function writePackage(
  root: string,
  name: string,
  presetName: PresetName,
  cli: Manifest = cliManifest(),
  site: SiteText = {},
  options: WriteOptions = {},
): Promise<WrittenPackage> {
  const scope = await getScope(root);
  if (!scope) {
    throw new Error("Could not derive package scope from root package.json (expected a name <scope>-monorepo or @<scope>/<name>).");
  }
  if (!NAME_RE.test(name)) {
    throw new Error(`Invalid package name "${name}". Allowed: ^[a-z0-9][a-z0-9-]*$`);
  }
  const owner = checkOwner(options.owner ?? DEFAULT_OWNER);
  const preset = options.face === false ? PRESETS[presetName] : withFace(PRESETS[presetName]);
  const dir = resolve(root, "packages", name);
  if (existsSync(dir)) {
    throw new Error(`Package already exists: packages/${name}`);
  }
  const packageName = `@${scope}/${name}`;
  // Resolve the ranges before the folder exists: a range that is not found must not leave a folder that blocks a retry
  const dependencies = preset.dependencies && preset.dependencies.length > 0 ? await dependencyVersions(preset.dependencies, root, cli) : undefined;
  const devDependencies = await devDependencyVersions(root, cli);
  await mkdir(resolve(dir, "src"), { recursive: true });
  try {
    return await writeFiles({ root, dir, name, scope, packageName, preset, dependencies, devDependencies, site, owner });
  } catch (error) {
    // The folder is new (the check above), so a failed write removes it
    await rm(dir, { recursive: true, force: true });
    throw error;
  }
}

/** The data of a new package that `writeFiles` writes, after `writePackage` resolved it. */
interface NewPackage {
  readonly root: string;
  readonly dir: string;
  readonly name: string;
  readonly scope: string;
  readonly packageName: string;
  readonly preset: Preset;
  readonly dependencies: Record<string, string> | undefined;
  readonly devDependencies: Record<string, string>;
  readonly site: SiteText;
  readonly owner: string;
}

/** This function gives a text with each word of `words` in place of its `{{word}}`. */
const fill = (text: string, words: Readonly<Record<string, string>>): string => text.replace(/\{\{(\w+)\}\}/g, (mark: string, word: string) => words[word] ?? mark);

/** This function writes the files of a new package in its new folder (`writePackage`). */
async function writeFiles({ root, dir, name, scope, packageName, preset, dependencies, devDependencies, site, owner }: NewPackage): Promise<WrittenPackage> {
  const pkgJson = {
    $schema: "https://json.schemastore.org/package",
    name: packageName,
    version: "0.1.0",
    private: true,
    type: "module",
    main: "./src/index.ts",
    ...(preset.sideEffects === undefined ? {} : { sideEffects: preset.sideEffects }),
    scripts: {
      test: "vitest run",
      "test:watch": "vitest",
      typecheck: "tsc -p tsconfig.json && tsc -p tsconfig.test.json",
      ...preset.scripts,
    },
    ...(dependencies ? { dependencies } : {}),
    devDependencies,
  };
  await writeFile(resolve(dir, "package.json"), JSON.stringify(pkgJson, null, 2) + "\n");

  const tsconfig = {
    $schema: "https://json.schemastore.org/tsconfig",
    extends: `@mark1russell7/cue/ts/config/${preset.tsconfig}.json`,
    compilerOptions: tsconfigOptions(preset.tsconfig),
  };
  await writeFile(resolve(dir, "tsconfig.json"), JSON.stringify(tsconfig, null, 2) + "\n");
  await writeFile(resolve(dir, "tsconfig.test.json"), JSON.stringify(testTsconfig(preset.tsconfig), null, 2) + "\n");

  const words: Readonly<Record<string, string>> = { ...siteWords(scope, site, owner), name, scope, package: packageName };
  for (const folder of preset.files ?? []) {
    const source = presetDir(folder);
    for (const file of await filesOf(source)) {
      const text = await readFile(resolve(source, file), "utf8");
      const target = resolve(dir, file.replace(/\.tmpl$/, ""));
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, fill(text, words));
    }
  }
  // The face gives the entry of the package. Without the face, the entry is empty.
  const entry = resolve(dir, "src", "index.ts");
  if (!existsSync(entry)) await writeFile(entry, "export {};\n");

  await writeFile(resolve(dir, "vitest.config.ts"), vitestConfig(preset));

  // `pnpm add` installs the workspace. It takes the newest versions of our own packages (`installSpec`).
  const install: string[] = [];
  const filter = `--filter=${packageName}`;
  const specs = (names: readonly string[]): string => names.map(installSpec).join(" ");
  if (preset.install && preset.install.dependencies.length > 0) install.push(`pnpm add ${filter} ${specs(preset.install.dependencies)}`);
  if (preset.install && preset.install.devDependencies.length > 0) install.push(`pnpm add -D ${filter} ${specs(preset.install.devDependencies)}`);
  const rootManifest = JSON.parse(await readFile(resolve(root, "package.json"), "utf8")) as Manifest;
  const rootTools = (preset.install?.rootDevDependencies ?? []).filter((dep) => rootManifest.devDependencies?.[dep] === undefined && rootManifest.dependencies?.[dep] === undefined);
  if (rootTools.length > 0) install.push(`pnpm add -D -w ${specs(rootTools)}`);

  // The lane file of the mutation tests names the package, with its folder, its source files and its test config
  if (preset.mutation) {
    const laneFile = resolve(root, "mutation.json");
    const lane = withMutationLane(existsSync(laneFile) ? await readFile(laneFile, "utf8") : undefined, name, preset.mutation);
    if (lane !== undefined) await writeFile(laneFile, lane);
  }

  const skipped: string[] = [];
  const pin = await templatePin(root);
  for (const [path, source] of Object.entries(preset.repoFiles ?? {})) {
    const target = resolve(root, path);
    if (pin === undefined || existsSync(target)) {
      skipped.push(path);
      continue;
    }
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, fill(await readFile(presetDir(source), "utf8"), { ...words, pin }));
  }
  // pnpm refuses the install script of a package that allowBuilds does not name, so the CLI names it before the install
  let allowed: readonly string[] = [];
  const workspace = resolve(root, "pnpm-workspace.yaml");
  if (existsSync(workspace)) {
    const withGlob = withPackagesGlob(await readFile(workspace, "utf8"));
    if (withGlob !== undefined) await writeFile(workspace, withGlob);
  }
  if (preset.allowBuilds && existsSync(workspace)) {
    const result = withAllowBuilds(await readFile(workspace, "utf8"), preset.allowBuilds);
    if (result.added.length > 0) await writeFile(workspace, result.text);
    allowed = result.added;
  }
  return { dir, name: packageName, install, skipped, allowed };
}

export async function addPackage(args: string[]): Promise<void> {
  const root = repoRoot();
  const scope = await getScope(root);
  if (!scope) {
    throw new Error("Could not derive package scope from root package.json (expected a name <scope>-monorepo or @<scope>/<name>).");
  }
  const parsed = parseArgs(args);
  let name = parsed.name;
  if (!name) {
    const answer = await p.text({
      message: `Package name (will be @${scope}/<name>)?`,
      validate: (v) => (NAME_RE.test(v ?? "") ? undefined : "lowercase letters, digits, hyphens; must start with letter/digit"),
    });
    if (p.isCancel(answer)) {
      p.cancel("Cancelled.");
      process.exit(0);
    }
    name = answer;
  }

  let preset: PresetName;
  if (parsed.preset) {
    preset = parsed.preset;
  } else {
    const presetAnswer = await p.select({
      message: "Pick a preset:",
      options: PRESET_NAMES.map((value) => ({ value, label: PRESETS[value].label })),
      initialValue: "node" as PresetName,
    });
    if (p.isCancel(presetAnswer)) {
      p.cancel("Cancelled.");
      process.exit(0);
    }
    preset = presetAnswer;
  }

  const written = await writePackage(root, name, preset, cliManifest(), parsed.site, parsed.owner === undefined ? {} : { owner: parsed.owner });
  p.log.success(`Created packages/${name}/ with the preset ${preset} (cue ${PRESETS[preset].tsconfig}.json)`);
  for (const name of written.allowed) p.log.info(`pnpm-workspace.yaml: allowBuilds now names ${name}.`);
  for (const path of written.skipped) p.log.warn(`The CLI did not write ${path}. Do it by hand: the file exists, or the workflows pin no template commit.`);

  if (written.install.length === 0) {
    p.log.info(`Run 'pnpm install' to wire up the new workspace package.`);
    return;
  }
  for (const command of written.install) execSync(command, { cwd: root, stdio: "inherit" });
}
