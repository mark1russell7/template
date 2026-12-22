// The semver gate: the classes of the changes of a report, the fit of each changed export, the bump rules and the command.
import { random } from "@mark1russell7/rigor-generators";
import { describe, expect, it } from "vitest";
import {
  apiLevel,
  bumpOf,
  changesetBumps,
  checkBump,
  classifyReports,
  fitChanges,
  fitProgram,
  neededBump,
  parseTscOutput,
  parseVersion,
  runSemverCli,
  tscTypecheck,
  typeParametersOf,
  type ApiChange,
  type Bump,
  type CliIo,
  type GitRead,
} from "./index.ts";

/** A declaration of a report: its name in the root entry, its text, and true for a type-only export. */
type Decl = readonly [name: string, text: string, typeOnly?: boolean];

/** This function gives a report with the declarations `decls` in the root entry, the entries `more` with no names and the commands `bins`. */
function report(decls: readonly Decl[], more: readonly string[] = [], bins: readonly string[] = []): string {
  const lines = ["# The public API of pkg", "", "## . (index.d.ts): names", ""];
  for (const [name, , typeOnly] of decls) lines.push(`${typeOnly === true ? "type " : ""}${name}: index.d.ts#${name}`);
  for (const subpath of more) lines.push("", `## ${subpath}: no declaration file for ./styles/a.css`);
  if (bins.length > 0) lines.push("", `## bin: ${bins.length} commands`, "", ...bins.map((bin) => `${bin}: ./build/${bin}.js`));
  lines.push("", "## Declarations");
  for (const [name, text] of [...decls].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) lines.push("", `### index.d.ts#${name}`, text);
  return `${lines.join("\n")}\n`;
}

const typecheck = tscTypecheck(process.cwd());

/** This function gives the verdict of the fit of the one changed export between two reports. */
function verdictOf(before: readonly Decl[], after: readonly Decl[]): string {
  const fits = fitChanges(report(before), report(after), typecheck);
  expect(fits).toHaveLength(1);
  return fits[0]?.verdict ?? "";
}

describe("classifyReports", () => {
  it("gives each removed, changed and added export in the order of the subpath and the name", () => {
    const base = report([["a", "declare const a: 1;"], ["b", "declare const b: 1;"], ["c", "declare const c: 1;"]], ["./old.css"], ["tool", "gone"]);
    const head = report([["b", "declare const b: 2;"], ["c", "declare const c: 1;"], ["d", "declare const d: 1;"]], ["./new.css"], ["tool"]);
    const shown = classifyReports(base, head).map((change) => `${change.change} ${change.subpath} ${change.name}`);
    expect(shown).toEqual(["removed . a", "changed . b", "added . d", "added ./new.css ", "removed ./old.css ", "removed bin gone"]);
  });

  it("gives the lines of the declaration before and after a change", () => {
    const [change] = classifyReports(report([["b", "declare const b: 1;"]]), report([["b", "declare const b: 2;"]]));
    expect(change?.before?.text).toBe("declare const b: 1;");
    expect(change?.after?.text).toBe("declare const b: 2;");
  });

  it("does not count a new path of a command as a change", () => {
    const base = report([], [], ["tool"]);
    expect(classifyReports(base, base.replace("./build/tool.js", "./dist/tool.js"))).toEqual([]);
  });

  it("gives no change for the same report, and the reverse classes for the reverse order (property, seeded)", () => {
    const rng = random("api-report semver classify");
    const names = ["a", "b", "c", "d", "e", "f"];
    const texts = ["declare const X: 1;", "declare const X: 2;", "interface X {\n    a: string;\n}"];
    const draw = (): Decl[] =>
      names.filter(() => rng.next() < 0.6).map((name): Decl => [name, (texts[rng.int(0, texts.length - 1)] ?? "").replace("X", name), rng.next() < 0.2]);
    for (let run = 0; run < 200; run++) {
      const a = report(draw());
      const b = report(draw());
      expect(classifyReports(a, a), `seed ${rng.seed}, run ${run}`).toEqual([]);
      const flip = { removed: "added", added: "removed", changed: "changed" } as const;
      const forward = classifyReports(a, b).map((change) => `${flip[change.change]} ${change.name}`);
      const back = classifyReports(b, a).map((change) => `${change.change} ${change.name}`);
      expect(back, `seed ${rng.seed}, run ${run}`).toEqual(forward);
    }
  });
});

describe("fitChanges", () => {
  // The case of a pull request that a line diff took for a break: Pick keeps the ? of an optional member.
  const store = "interface HostStateStore {\n    get(host: string): number;\n    validators?: (host: string) => boolean;\n    noteValidators?: (host: string) => void;\n}";
  it("lets a Pick with more optional members fit, though its line changes", () => {
    const before: Decl[] = [["HostStateStore", store], ["Politeness", 'interface Politeness {\n    store: Pick<HostStateStore, "get">;\n}']];
    const after: Decl[] = [["HostStateStore", store], ["Politeness", 'interface Politeness {\n    store: Pick<HostStateStore, "get" | "validators" | "noteValidators">;\n}']];
    expect(verdictOf(before, after)).toBe("fits");
  });

  it("gives a break for a removed member", () => {
    expect(verdictOf([["Options", "interface Options {\n    a: string;\n    b: number;\n}"]], [["Options", "interface Options {\n    a: string;\n}"]])).toBe("breaks");
  });

  it("gives a break for a required member added to an input, and a fit for an optional member", () => {
    const before: Decl[] = [["Input", "interface Input {\n    a: string;\n}"]];
    expect(verdictOf(before, [["Input", "interface Input {\n    a: string;\n    b: number;\n}"]])).toBe("breaks");
    expect(verdictOf(before, [["Input", "interface Input {\n    a: string;\n    b?: number;\n}"]])).toBe("fits");
  });

  it("lets a function with a narrowed return fit, and gives a break for a widened return", () => {
    const before: Decl[] = [["f", "export declare function f(a: string): string | number;"]];
    expect(verdictOf(before, [["f", "export declare function f(a: string): string;"]])).toBe("fits");
    expect(verdictOf(before, [["f", "export declare function f(a: string): string | number | boolean;"]])).toBe("breaks");
  });

  it("lets an optional parameter fit, and gives a break for a required parameter", () => {
    const before: Decl[] = [["f", "declare function f(a: string): void;"]];
    expect(verdictOf(before, [["f", "declare function f(a: string, b?: number): void;"]])).toBe("fits");
    expect(verdictOf(before, [["f", "declare function f(a: string, b: number): void;"]])).toBe("breaks");
  });

  it("gives a break for a narrowed return of a method of an interface: a user can implement it", () => {
    expect(verdictOf([["Source", "interface Source {\n    read(): string | undefined;\n}"]], [["Source", "interface Source {\n    read(): string;\n}"]])).toBe("breaks");
  });

  it("checks a generic type with its constraint", () => {
    const before: Decl[] = [["Box", "interface Box<T extends string = string> {\n    v: T;\n}"]];
    expect(verdictOf(before, [["Box", "interface Box<T extends string = string> {\n    v: T;\n    w?: T;\n}"]])).toBe("fits");
    expect(verdictOf(before, [["Box", 'interface Box<T extends "a" = "a"> {\n    v: T;\n}']])).toBe("breaks");
    expect(verdictOf(before, [["Box", "interface Box<T extends string, U> {\n    v: T;\n    u: U;\n}"]])).toBe("breaks");
  });

  it("lets a class with a new method fit, and gives a break for a removed method", () => {
    const before: Decl[] = [["K", "export declare class K {\n    protected kept: 1;\n    run(): void;\n}"]];
    expect(verdictOf(before, [["K", "export declare class K {\n    protected kept: 1;\n    run(): void;\n    stop(): void;\n}"]])).toBe("fits");
    expect(verdictOf(before, [["K", "export declare class K {\n    protected kept: 1;\n}"]])).toBe("breaks");
  });

  it("gives names of other packages and of Node.js a stub, the same in the two versions", () => {
    const before: Decl[] = [["read", 'declare function read(a: Buffer, env: NodeJS.ProcessEnv): import("other").Thing;']];
    expect(verdictOf(before, [["read", 'declare function read(a: Buffer, env: NodeJS.ProcessEnv, b?: Options<string>): import("other").Thing;']])).toBe("fits");
  });

  it("gives a break with no type check for a value export that becomes a type only", () => {
    const fits = fitChanges(report([["a", "declare const a: 1;"]]), report([["a", "declare const a: 1;", true]]), () => {
      throw new Error("no type check");
    });
    expect(fits.map((fit) => fit.verdict)).toEqual(["breaks"]);
  });

  it("gives unchecked for a changed enum, and the level of unchecked is a break", () => {
    const base = report([["E", "declare enum E {\n    A = 0\n}"]]);
    const head = report([["E", "declare enum E {\n    A = 0,\n    B = 1\n}"]]);
    const fits = fitChanges(base, head, typecheck);
    expect(fits.map((fit) => fit.verdict)).toEqual(["unchecked"]);
    expect(apiLevel(classifyReports(base, head), fits)).toBe("break");
  });

  it("gives unchecked when the declarations do not compile", () => {
    const fits = fitChanges(report([["T", "type T = Missing.Deep.Name;"]]), report([["T", "type T = Missing.Deep.Name | 1;"]]), typecheck);
    expect(fits.map((fit) => fit.verdict)).toEqual(["unchecked"]);
  });

  it("puts each check on its own line of old.ts, after the old declarations", () => {
    const changes = classifyReports(report([["f", "declare function f(): void;"]]), report([["f", "declare function f(): string;"]]));
    const program = fitProgram(report([["f", "declare function f(): void;"]]), report([["f", "declare function f(): string;"]]), changes);
    const lines = (program.files["old.ts"] ?? "").split("\n");
    expect(lines[program.firstCheckLine - 1]).toBe("function __fit0v(__n: typeof __New.f): typeof f { return __n; }");
    expect(program.files["new.ts"]).toContain("export { f };");
  });
});

describe("typeParametersOf", () => {
  it("gives the list and the names, with constraints, defaults and arrows", () => {
    expect(typeParametersOf("interface A<T extends (x: string) => void, const U = Map<string, number>> {\n}", "A")).toEqual({
      list: "T extends (x: string) => void, const U = Map<string, number>",
      names: ["T", "U"],
    });
    expect(typeParametersOf("type B = 1;", "B")).toEqual({ list: "", names: [] });
  });
});

describe("the level and the bump", () => {
  const change = (kind: ApiChange["change"]): ApiChange => ({ change: kind, subpath: ".", name: "x" });

  it("gives a break for a removed export, a feature for an added export and none for no change", () => {
    expect(apiLevel([change("removed"), change("added")], [])).toBe("break");
    expect(apiLevel([change("added")], [])).toBe("feature");
    expect(apiLevel([], [])).toBe("none");
    const changed = change("changed");
    expect(apiLevel([changed], [{ change: changed, verdict: "fits", reason: "" }])).toBe("feature");
    expect(apiLevel([changed], [])).toBe("break");
  });

  it("needs MAJOR for a break and MINOR for a feature from 1.0.0, and MINOR and PATCH before 1.0.0", () => {
    expect(neededBump("break", "1.4.2")).toBe("major");
    expect(neededBump("feature", "1.4.2")).toBe("minor");
    expect(neededBump("break", "0.5.38")).toBe("minor");
    expect(neededBump("feature", "0.5.38")).toBe("patch");
    expect(neededBump("none", "0.0.1")).toBe("none");
  });

  it("gives the bump of a version pair, and refuses a lower or wrong version", () => {
    expect(bumpOf("1.2.3", "2.0.0")).toBe("major");
    expect(bumpOf("1.2.3", "1.3.0-rc.1")).toBe("minor");
    expect(bumpOf("1.2.3", "1.2.4")).toBe("patch");
    expect(bumpOf("1.2.3", "1.2.3")).toBe("none");
    expect(() => bumpOf("1.2.3", "1.2.2")).toThrow(/below/);
    expect(() => bumpOf("1.2", "1.2.2")).toThrow(/Semantic Versioning/);
    expect(parseVersion("1.2.0-beta.0+build.5")).toEqual({ major: 1, minor: 2, patch: 0, prerelease: "beta.0" });
  });

  it("fails a PATCH bump for a break, and passes a larger bump (property, seeded)", () => {
    expect(checkBump("break", "1.0.0", "patch").ok).toBe(false);
    expect(checkBump("break", "1.0.0", "patch").message).toBe("a break of the API needs a MAJOR bump from 1.0.0, and the change gives a PATCH bump.");
    const rng = random("api-report semver bump");
    const bumps: Bump[] = ["none", "patch", "minor", "major"];
    for (let run = 0; run < 200; run++) {
      const version = `${rng.int(0, 3)}.${rng.int(0, 9)}.${rng.int(0, 9)}`;
      const level = (["break", "feature", "none"] as const)[rng.int(0, 2)] ?? "none";
      const actual = bumps[rng.int(0, 3)] ?? "none";
      const check = checkBump(level, version, actual);
      // A larger bump than a passing bump also passes
      const larger = bumps.slice(bumps.indexOf(actual));
      if (check.ok) for (const bump of larger) expect(checkBump(level, version, bump).ok, `seed ${rng.seed}, run ${run}`).toBe(true);
      expect(checkBump(level, version, "major").ok, `seed ${rng.seed}, run ${run}`).toBe(true);
    }
  });

  it("reads the largest bump of each package from the changesets", () => {
    const bumps = changesetBumps(['---\n"@a/one": patch\n"@a/two": minor\n---\n\nText.\n', "---\n'@a/one': minor\n---\n", "no frontmatter"]);
    expect(Object.fromEntries(bumps)).toEqual({ "@a/one": "minor", "@a/two": "minor" });
  });
});

describe("parseTscOutput", () => {
  it("reads the file name, the line, the code and the text of each error", () => {
    expect(parseTscOutput("/tmp/x/old.ts(4,64): error TS2741: Property 'e' is missing.\nother line\n")).toEqual([{ file: "old.ts", line: 4, code: 2741, text: "Property 'e' is missing." }]);
  });

  it("reads a folder with parentheses, and skips a line with no place or no code", () => {
    expect(parseTscOutput("C:\\a (1,2)\\new.ts(7,1): error TS2322: Not (this).")).toEqual([{ file: "new.ts", line: 7, code: 2322, text: "Not (this)." }]);
    expect(parseTscOutput(["(1,2): error TS1: no file", "a.ts(x,2): error TS1: no line", "a.ts(1,2): error TSx: no code", "a.ts(1,2): warning"].join("\n"))).toEqual([]);
  });
});

describe("api-report semver", () => {
  const base = report([["Options", "interface Options {\n    a: string;\n    b: number;\n}"]]);
  const head = report([["Options", "interface Options {\n    a: string;\n}"]]);
  /** A git with the merge base `m` and the files of the base. */
  const git =
    (files: Record<string, string>): GitRead =>
    (args) => {
      if (args[0] === "merge-base") return "m\n";
      if (args[0] === "show") return files[(args[1] ?? "").replace(/^m:/, "")];
      return undefined;
    };

  /** This function starts the command in a fixture folder and gives its exit code and output. */
  async function start(version: string, files: Record<string, string>, extra: readonly string[] = []): Promise<{ code: number; out: string }> {
    const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import("node:fs");
    const { join } = await import("node:path");
    const { tmpdir } = await import("node:os");
    const root = mkdtempSync(join(tmpdir(), "api-report-semver-cli-"));
    try {
      mkdirSync(join(root, "test/api"), { recursive: true });
      writeFileSync(join(root, "package.json"), JSON.stringify({ name: "pkg", version }));
      writeFileSync(join(root, "test/api/public-api.txt"), head);
      let out = "";
      const io: CliIo = { cwd: root, env: {}, stdout: (text) => (out += text), stderr: (text) => (out += text) };
      const code = runSemverCli(["--base", "origin/main", ...extra], io, () => ({}), { git: git(files), typecheck });
      return { code, out };
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }

  it("fails a PATCH bump for a removed member, with exit code 1", async () => {
    const { code, out } = await start("1.0.1", { "test/api/public-api.txt": base, "package.json": '{ "version": "1.0.0" }' });
    expect(code).toBe(1);
    expect(out).toContain("pkg (.): FAIL: a break of the API needs a MAJOR bump from 1.0.0, and the change gives a PATCH bump.");
    expect(out).toContain("changed: Options (breaks: TS");
  });

  it("passes a MAJOR bump, and a MINOR bump before 1.0.0", async () => {
    expect((await start("2.0.0", { "test/api/public-api.txt": base, "package.json": '{ "version": "1.0.0" }' })).code).toBe(0);
    expect((await start("0.6.0", { "test/api/public-api.txt": base, "package.json": '{ "version": "0.5.38" }' })).code).toBe(0);
  });

  it("passes a package with no report at the base", async () => {
    const { code, out } = await start("1.0.0", {});
    expect(code).toBe(0);
    expect(out).toContain("no report at the base");
  });

  it("gives exit code 2 for a wrong option", async () => {
    expect((await start("1.0.0", {}, ["--nope"])).code).toBe(2);
  });
});
