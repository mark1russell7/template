// The semver gate: the classes of the changes of a report, the fit of each changed export, the bump rules and the command.
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { random } from "@mark1russell7/rigor-generators";
import { describe, expect, it } from "vitest";
import { findingRole, LIMIT_CODES, NOTE_CODES } from "./findings.ts";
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
  type FitResult,
  type GitRead,
  type TypeDiagnostic,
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

  it("gives a member of a missing namespace at each depth a stub", () => {
    expect(verdictOf([["T", "type T = Missing.Deep.Name<1>[];"]], [["T", "type T = Missing.Deep.Name<1>[] | Missing.Deep[];"]])).toBe("fits");
    expect(verdictOf([["T", "type T = Missing.Deep.Name<1>[];"]], [["T", "type T = Missing.Deep.Name<1>[] | 1;"]])).toBe("breaks");
  });

  it("gives unchecked when the declarations do not compile", () => {
    expect(verdictOf([["T", "type T = string<1>;"]], [["T", "type T = string<1> | 1;"]])).toBe("unchecked");
  });

  it("gives each declaration a file, and puts the check in the file of the old declaration", () => {
    const dep: Decl = ["Dep", "interface Dep {\n    a: 1;\n}"];
    const base = report([dep, ["f", "declare function f(): Dep;"]]);
    const head = report([dep, ["f", "declare function f(): Dep | 1;"]]);
    const program = fitProgram(base, head, classifyReports(base, head));
    expect(program.checks).toHaveLength(1);
    const [{ file, line, changes } = { file: "", line: 0, changes: [] }] = program.checks;
    expect(program.files[file]?.split("\n")[line - 1]).toBe("function __fitV(__n: typeof __New.f): typeof f { return __n; }");
    expect(changes.map((change) => change.name)).toEqual(["f"]);
    // Dep is the same in the two reports, so the two sides import one file
    const same = Object.keys(program.files).filter((name) => name.startsWith("same"));
    expect(same).toHaveLength(1);
    const users = Object.values(program.files).filter((text) => text.includes(`import { Dep as Dep } from "./${same[0] ?? ""}";`));
    expect(users).toHaveLength(2);
  });
});

/** One case of a code that is only a note: the same type with the finding (`noted`) and without it (`plain`), and a break of that type. */
const NOTE_CASES: Readonly<Record<number, { readonly deps: readonly Decl[]; readonly noted: string; readonly plain: string; readonly broken: string }>> = {
  2842: {
    deps: [["Input", "interface Input {\n    a: string;\n    b: number;\n}"]],
    noted: "type Read = ({ a: renamed }: Input) => string;",
    plain: "type Read = ({ a }: Input) => string;",
    broken: "type Read = ({ a: renamed }: Input) => number;",
  },
};

/** This function gives the codes of the errors of the text `source` in a file with the name `name`, with the check of declaration files on. */
function codesOf(name: string, source: string): number[] {
  const folder = mkdtempSync(join(tmpdir(), "api-report-codes-"));
  try {
    writeFileSync(join(folder, name), source);
    const tsc = join(dirname(createRequire(import.meta.url).resolve("typescript/package.json")), "bin/tsc");
    const run = spawnSync(process.execPath, [tsc, "--noEmit", "--pretty", "false", "--strict", "--target", "esnext", name], { cwd: folder, encoding: "utf8" });
    return parseTscOutput(run.stdout).map((item) => item.code);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/** This function gives the one fit of a pair of reports. */
function fitOf(before: readonly Decl[], after: readonly Decl[]): FitResult {
  const fits = fitChanges(report(before), report(after), typecheck);
  expect(fits).toHaveLength(1);
  return fits[0] as FitResult;
}

describe("a finding in the declarations", () => {
  it("has a case for each code that is only a note", () => {
    expect(Object.keys(NOTE_CASES)).toEqual(Object.keys(NOTE_CODES));
  });

  for (const [code, { deps, noted, plain, broken }] of Object.entries(NOTE_CASES)) {
    const at = (text: string): Decl[] => [...deps, ["Read", text]];
    it(`takes TS${code} as a note: the checker gives it for source and not for a .d.ts file`, () => {
      const source = [...deps.map(([, text]) => text), `export ${noted}`].join("\n");
      expect(codesOf("source.ts", source)).toEqual([Number(code)]);
      expect(codesOf("source.d.ts", source)).toEqual([]);
    });

    it(`compares the types next to TS${code} on the two sides, only at the base and only at the head`, () => {
      for (const [before, after] of [[noted, plain], [plain, noted]] as const) {
        const fit = fitOf(at(before), at(after));
        expect(fit).toMatchObject({ verdict: "fits", reason: "" });
        expect(fit.notes).toHaveLength(1);
        expect(fit.notes?.[0]).toContain(`TS${code}: `);
        expect(fit.notes?.[0]).toContain(NOTE_CODES[Number(code)]);
      }
      expect(fitOf(at(noted), at(broken))).toMatchObject({ verdict: "breaks", notes: expect.arrayContaining([expect.stringMatching(/^new\d+\.ts/), expect.stringMatching(/^old\d+\.ts/)]) });
      expect(fitOf(at(plain), at(broken)).verdict).toBe("breaks");
      expect(fitOf(at(broken), at(plain)).verdict).toBe("breaks");
    });
  }

  // `Broken` gives an argument to a type that has no type parameter, so its type is unknown
  const unknown: Decl[] = [["Plain", "interface Plain {\n    a: string;\n}"], ["Broken", "type Broken = Plain<string>;"]];

  it("keeps an unknown type as an error for each change that uses it, with the line of the report", () => {
    const before: Decl[] = [...unknown, ["Direct", "interface Direct {\n    b: Broken;\n}"], ["Far", "interface Far {\n    c: Direct;\n}"], ["Free", "interface Free {\n    d: 1;\n}"]];
    const after = before.map(([name, text]): Decl => [name, name === "Plain" || name === "Broken" ? text : text.replace("\n}", "\n    more?: 1;\n}")]);
    const [direct, far, free] = fitChanges(report(before), report(after), typecheck);
    expect(free).toMatchObject({ change: { name: "Free" }, verdict: "fits" });
    expect(direct).toMatchObject({ change: { name: "Direct" }, verdict: "unchecked" });
    expect(far).toMatchObject({ change: { name: "Far" }, verdict: "unchecked", reason: direct?.reason });
    const line = report(after).split("\n").indexOf("type Broken = Plain<string>;") + 1;
    expect(direct?.reason).toMatch(/^The declarations do not compile in the check: same\d+\.ts\(2\): TS2315: /);
    expect(direct?.reason).toContain(`The place is line ${line} of the report at the head, in index.d.ts#Broken.`);
  });

  it("finds an unknown type of the head, and gives the line inside a long declaration", () => {
    const before: Decl[] = [["Plain", unknown[0]?.[1] ?? ""], ["Use", "interface Use {\n    a: 1;\n}"]];
    const after: Decl[] = [["Plain", unknown[0]?.[1] ?? ""], ["Use", "interface Use {\n    a: 1;\n    b?: Plain<string>;\n}"]];
    const line = report(after).split("\n").indexOf("    b?: Plain<string>;") + 1;
    expect(fitOf(before, after).reason).toContain(`The place is line ${line} of the report at the head, in index.d.ts#Use.`);
  });

  it("does not hide an unknown type behind a note", () => {
    const text = (last: string): string => `type Read = ({ a: renamed }: Input) => ${last};`;
    const deps = NOTE_CASES[2842]?.deps ?? [];
    expect(fitOf([...deps, ["Read", text("string<1>")]], [...deps, ["Read", text("1")]]).verdict).toBe("unchecked");
    const missing: TypeDiagnostic = { file: "stubs.d.ts", line: 5, code: 2307, text: "Cannot find module 'x' or its corresponding type declarations." };
    const [fit] = fitChanges(report([...deps, ["Read", text("1")]]), report([...deps, ["Read", text("2")]]), () => [missing]);
    expect(fit).toMatchObject({ verdict: "unchecked", reason: expect.stringContaining("stubs.d.ts(5): TS2307: Cannot find module 'x'") });
  });

  it("gives no verdict after a syntax error, a limit of the checker or an error outside each declaration", () => {
    const before: Decl[] = [["A", "type A = 1;"], ["B", "type B = 1;"], ["C", "type C = A;"]];
    const after: Decl[] = [["A", "type A = 1 | 1;"], ["B", "type B = 1 | 1;"], ["C", "type C = A | A;"]];
    /** This function gives the verdict of `B` after an error in the file that starts with `place` and has the text `has`. */
    const verdict = (item: Partial<TypeDiagnostic>, place = "new", has = "type B "): string | undefined =>
      fitChanges(report(before), report(after), (files) => {
        const file = Object.keys(files).find((name) => name.startsWith(place) && files[name]?.includes(has)) ?? "";
        expect(file).not.toBe("");
        return [{ file, line: 1, code: 2315, text: "An error.", ...item }];
      }).find((fit) => fit.change.name === "B")?.verdict;
    expect(verdict({}, "new", "type A "), "an error of a declaration that B does not use").toBe("fits");
    expect(verdict({}, "new", "type C "), "an error of a declaration that B does not use").toBe("fits");
    expect(verdict({})).toBe("unchecked");
    expect(verdict({ line: 2 }), "the export after the declaration").toBe("unchecked");
    expect(verdict({}, "old")).toBe("unchecked");
    expect(verdict({}, "stubs", "")).toBe("unchecked");
    for (const code of [1005, 1128, ...Object.keys(LIMIT_CODES).map(Number)]) {
      expect(findingRole(code)).toBe("whole");
      expect(verdict({ code }, "new", "type A "), `TS${code}`).toBe("unchecked");
    }
  });

  it("gives each verdict of the clean declarations also next to a note and to an unknown type (property, seeded)", () => {
    const rng = random("api-report semver findings");
    const pick = <T>(items: readonly [T, ...T[]]): T => items[rng.int(0, items.length - 1)] ?? items[0];
    const TYPES = ["string", "number", '"a" | "b"', "Dep", "Dep[]"] as const;
    const deps: Decl[] = [...unknown, ["Dep", "interface Dep {\n    a: string;\n    b: number;\n}"]];
    /** One field: its name, its type and its question mark. */
    type Field = readonly [name: string, type: string, optional: boolean];
    const show = (kind: string, name: string, fields: readonly Field[], read: string): string => {
      const lines = [...fields.map(([field, type, optional]) => `${field}${optional ? "?" : ""}: ${type}`), `read: (${read}: Dep) => void`];
      if (kind === "function") return `declare function ${name}(${read}: Dep, input: { ${lines.join("; ")} }): ${fields[0]?.[1] ?? "void"};`;
      const body = `{\n${lines.map((line) => `    ${line};`).join("\n")}\n}`;
      return kind === "type" ? `type ${name} = ${body};` : `${kind === "class" ? "declare class" : kind} ${name} ${body}`;
    };
    const seen: Record<string, number> = {};
    for (let run = 0; run < 3; run++) {
      const sides = { clean: [[...deps], [...deps]], noted: [[...deps], [...deps]], mixed: [[...deps], [...deps]] } as const satisfies Record<string, readonly [Decl[], Decl[]]>;
      const poisoned = new Set<string>();
      for (let index = 0; index < 80; index++) {
        const name = `X${index}`;
        const kind = pick(["interface", "type", "class", "function"]);
        const old = Array.from({ length: rng.int(1, 4) }, (_, at): Field => [`f${at}`, pick(TYPES), rng.next() < 0.3]);
        const at = rng.int(0, old.length - 1);
        const edit = pick(["drop", "optional", "required", "type", "mark"]);
        const next: Field[] =
          edit === "drop" ? old.filter((_, place) => place !== at)
          : edit === "optional" || edit === "required" ? [...old, ["more", pick(TYPES), edit === "optional"]]
          : old.map((field, place): Field => (place !== at ? field : edit === "type" ? [field[0], pick(TYPES), field[2]] : [field[0], field[1], !field[2]]));
        // An unknown type on one side or on the two sides, and a renamed field on one side or on the two sides
        const broken = rng.next() < 0.3 ? rng.int(1, 3) : 0;
        const renamed = rng.int(1, 3);
        if (broken > 0) poisoned.add(name);
        for (const [side, fields] of [old, next].entries()) {
          const has = (mask: number): boolean => (mask & (side + 1)) !== 0;
          const read = has(renamed) ? "{ a: renamed, b }" : "{ a, b }";
          const extra: Field[] = has(broken) ? [["wrong", "Broken", true]] : [];
          sides.clean[side]?.push([name, show(kind, name, fields, "{ a, b }")]);
          sides.noted[side]?.push([name, show(kind, name, fields, read)]);
          sides.mixed[side]?.push([name, show(kind, name, [...fields, ...extra], read)]);
        }
      }
      let findings: TypeDiagnostic[] = [];
      const verdicts = ([before, after]: readonly [Decl[], Decl[]]): Map<string, string> => {
        const fits = fitChanges(report(before), report(after), (files) => {
          findings = [...typecheck(files)];
          return findings;
        });
        return new Map(fits.map((fit) => [fit.change.name, fit.verdict]));
      };
      // `Broken` is in the clean pair too, and no change of that pair uses it. Without it, no declaration has a finding, so the verdicts are the verdicts of the old rule
      const alone = sides.clean.map((side) => side.filter(([name]) => name !== "Broken")) as [Decl[], Decl[]];
      const clean = verdicts(alone);
      expect(findings.filter((item) => !item.file.startsWith("old") || !item.text.includes("not assignable") && ![2739, 2740, 2741].includes(item.code)), `seed ${rng.seed}, run ${run}`).toEqual([]);
      const cleanNow = verdicts(sides.clean);
      const noted = verdicts(sides.noted);
      expect(findings.some((item) => item.code === 2842)).toBe(true);
      const mixed = verdicts(sides.mixed);
      for (const [name, verdict] of clean) {
        const where = `seed ${rng.seed}, run ${run}, ${name}`;
        seen[verdict] = (seen[verdict] ?? 0) + 1;
        expect(cleanNow.get(name), where).toBe(verdict);
        expect(noted.get(name), where).toBe(verdict);
        expect(mixed.get(name), where).toBe(poisoned.has(name) ? "unchecked" : verdict);
      }
    }
    // The pairs have the two verdicts, so the law is not empty
    expect(seen["fits"]).toBeGreaterThan(30);
    expect(seen["breaks"]).toBeGreaterThan(30);
    expect(seen["unchecked"]).toBeUndefined();
  }, 120_000);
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
  async function start(version: string, files: Record<string, string>, extra: readonly string[] = [], current: string = head): Promise<{ code: number; out: string }> {
    const { mkdirSync } = await import("node:fs");
    const root = mkdtempSync(join(tmpdir(), "api-report-semver-cli-"));
    try {
      mkdirSync(join(root, "test/api"), { recursive: true });
      writeFileSync(join(root, "package.json"), JSON.stringify({ name: "pkg", version }));
      writeFileSync(join(root, "test/api/public-api.txt"), current);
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

  it("passes a PATCH bump for a feature next to a renamed field, shows the note one time, and fails the bump for a break", async () => {
    const input: Decl = ["Input", "interface Input {\n    a: string;\n}"];
    const read = (returns: string): Decl[] => ["f", "g"].map((name): Decl => [name, `declare const ${name}: (x: Use) => ${returns};`]);
    const use: Decl = ["Use", "type Use = ({ a: renamed }: Input) => void;"];
    const files = { "test/api/public-api.txt": report([input, use, ...read("string | number")]), "package.json": '{ "version": "0.5.0" }' };
    const fits = await start("0.5.1", files, [], report([input, use, ...read("string")]));
    expect(fits.out).toContain("pkg (.): pass: a new feature of the API: the bump patch from 0.5.0 is sufficient.");
    expect(fits.out.match(/ {2}note: same\d+\.ts\(\d+\): TS2842: /g)).toHaveLength(1);
    expect(fits.code).toBe(0);
    const breaks = await start("0.5.1", files, [], report([input, use, ...read("boolean")]));
    expect(breaks.out).toContain("pkg (.): FAIL: a break of the API needs a MINOR bump from 0.5.0");
    expect(breaks.code).toBe(1);
  });

  it("gives exit code 2 for a wrong option", async () => {
    expect((await start("1.0.0", {}, ["--nope"])).code).toBe(2);
  });
});
