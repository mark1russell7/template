// The rule typed-files with each interface of the compiler: `typescript/unstable/sync` of TypeScript 7.0 and
// `typescript/sync` of TypeScript 7.1. One process reads all the configs, also those with a fault, and the answer is the
// answer of one tsc for each config.
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { gitFixtures } from "@mark1russell7/rigor-testkit/git-fixture";
import { countProcessStarts } from "@mark1russell7/rigor-testkit/process-starts";
import { afterAll, describe, expect, it } from "vitest";
import { listFiles, listPrograms, type Compiler } from "./rules/typed-files.ts";

const counts = countProcessStarts();
const repos = gitFixtures("conventions-compilers-");
afterAll(() => repos.remove());

const load = createRequire(import.meta.url);

/** This function gives the compiler of the package `name`: an alias of `typescript` with its own version. */
function compilerOf(name: string): Compiler {
  const manifest = load.resolve(`${name}/package.json`);
  return { tsc: join(dirname(manifest), "bin", "tsc"), require: createRequire(manifest) };
}

const plain = { noEmit: true, types: [] as string[] };
/** The files of one folder for each kind of config: two with no fault, then one for each kind of fault. */
const CASES: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {
  good: { "src/a.ts": 'export { b } from "../../lib/b.js";\n', "tsconfig.json": { compilerOptions: plain, include: ["src"] } },
  importsNothing: { "a.ts": 'import "./gone.js";\nexport const x: string = 1;\n', "tsconfig.json": { compilerOptions: plain, include: ["*.ts"] } },
  noInput: { "tsconfig.json": { compilerOptions: plain, include: ["none"] } },
  noSuchOption: { "a.ts": "export {};\n", "tsconfig.json": { compilerOptions: { ...plain, nope: true }, include: ["*.ts"] } },
  badValue: { "a.ts": "export {};\n", "tsconfig.json": { compilerOptions: { ...plain, module: "zzz" }, include: ["*.ts"] } },
  noParent: { "a.ts": "export {};\n", "tsconfig.json": { extends: "./gone.json", compilerOptions: plain, include: ["*.ts"] } },
  openArray: { "a.ts": "export {};\n", "tsconfig.json": '{\n  "compilerOptions": { "noEmit": true, "types": [] },\n  "include": ["*.ts"\n' },
  noTypes: { "a.ts": "export {};\n", "tsconfig.json": { compilerOptions: { noEmit: true, types: ["nopkg"] }, include: ["*.ts"] } },
  conflict: { "a.ts": "export {};\n", "tsconfig.json": { compilerOptions: { ...plain, module: "nodenext", moduleResolution: "bundler" }, include: ["*.ts"] } },
  badSource: { "a.ts": "export const = ;\n", "tsconfig.json": { compilerOptions: plain, include: ["*.ts"] } },
  wideText: { "a.ts": "export {};\n", "tsconfig.json": '{\n  "é😀": 1, "compilerOptions": { "é😀x": 1, "nope": true, "types": [] }\n}\n' },
  noFile: { "tsconfig.json": { compilerOptions: plain, files: ["gone.ts"] } },
};

describe.each([
  ["7.0", "typescript-7-0"],
  ["7.1", "typescript"],
])("listPrograms with TypeScript %s", (version, name) => {
  it("reads each config in one process, and gives the files and the faults of tsc", () => {
    const compiler = compilerOf(name);
    expect((compiler.require("./package.json") as { version: string }).version.startsWith(`${version}.`)).toBe(true);
    const root = repos.fixture({
      "lib/b.ts": "export const b = 1;\n",
      ...Object.fromEntries(Object.entries(CASES).flatMap(([folder, files]) => Object.entries(files).map(([file, text]) => [`${folder}/${file}`, text]))),
    });
    const configs = Object.keys(CASES).map((folder) => join(root, folder, "tsconfig.json"));
    const sorted = (listed: ReturnType<typeof listFiles>): unknown => ("files" in listed ? { files: [...listed.files].map((file) => file.replaceAll("\\", "/")).sort() } : listed);
    const badSource = join(root, "badSource", "tsconfig.json");
    // The rule takes a program of TypeScript 7.0 that has only parse errors, and tsc does not
    const expected = configs.map((config) => [config, version === "7.0" && config === badSource ? { files: expect.arrayContaining([expect.stringContaining("badSource/a.ts")]) as string[] } : sorted(listFiles(compiler.tsc, config, root))]);
    counts.clear();
    const listed = [...listPrograms(compiler, root, configs)].map(([config, answer]) => [config, sorted(answer)]);
    expect([...counts.values()].reduce((sum, count) => sum + count, 0), JSON.stringify(Object.fromEntries(counts))).toBe(1);
    expect(listed).toEqual(expected);
    // The other configs have a fault, so they test its text
    expect(expected.filter(([, answer]) => "error" in (answer as object))).toHaveLength(configs.length - (version === "7.0" ? 3 : 2));
  }, 60_000);
});
