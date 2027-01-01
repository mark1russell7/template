import { seedOf } from "@mark1russell7/rigor-generators";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { type ChangedFile, SHARED_JOBS, type WorkspacePackage } from "./select.ts";
import { selectWork, type TestPick, type WorkChoice, type WorkInput } from "./select-work.ts";

/** A small workspace: `app` depends on `core`, and `docs` depends on nothing. */
const PACKAGES: readonly WorkspacePackage[] = [
  { id: ".", name: "root", private: true, deps: [] },
  { id: "packages/app", name: "@s/app", private: false, deps: ["packages/core"] },
  { id: "packages/core", name: "@s/core", private: false, deps: [] },
  { id: "packages/docs", name: "@s/docs", private: true, deps: [] },
];

const TEXTS: Readonly<Record<string, string>> = {
  "package.json": '{"name":"root","private":true}',
  "packages/app/package.json": '{"name":"@s/app","dependencies":{"@s/core":"workspace:*"}}',
  "packages/app/src/app.ts": 'import { add } from "@s/core";\nexport const app = add(1, 2);\n',
  "packages/app/src/app.test.ts": 'import { app } from "./app.ts";\ntest(app);\n',
  "packages/core/package.json": '{"name":"@s/core","main":"src/core.ts"}',
  "packages/core/src/core.ts": "export const add = (a: number, b: number): number => a + b;\n",
  "packages/core/src/core.test.ts": 'import { add } from "./core.ts";\ntest(add);\n',
  "packages/docs/package.json": '{"name":"@s/docs"}',
  "packages/docs/src/docs.test.ts": "// @scans guides/**\ntest();\n",
  "guides/start.md": "# Start\n",
  "site/index.dat": "data",
  "tools/deploy.sh": "echo deploy",
};

const JOBS = [...SHARED_JOBS, { workflow: "ci.yml", job: "deploy-check", packages: "none" as const, paths: ["tools/**"] }];

const SCRIPTS = {
  scripts: [
    { name: "lint:text", paths: ["**/*.md"] },
    { name: "lint:code", paths: ["**/*.ts"] },
    { name: "check:tools", paths: ["tools/**"] },
  ],
  packageScripts: [{ name: "typecheck", paths: ["**/*.ts", "package.json"] }],
};

const RULES = { tests: ["**/*.test.ts"], inert: ["**/*.md"], global: [] };

const changed = (...paths: string[]): ChangedFile[] => paths.map((path) => ({ path, status: "M" }));

/** The input of the fixture. The value `extra` replaces fields. */
const input = (files: readonly ChangedFile[], extra: Partial<WorkInput> = {}): WorkInput => ({
  base: "a",
  head: "b",
  root: "",
  files,
  packages: PACKAGES,
  jobs: JOBS,
  scripts: SCRIPTS,
  tests: { tree: { paths: Object.keys(TEXTS), texts: new Map(Object.entries(TEXTS)), rules: RULES } },
  ...extra,
});

/** The same tests with an import graph of the caller. */
const REACH: NonNullable<WorkInput["tests"]> = {
  reach: {
    tests: [
      { path: "packages/app/src/app.test.ts", loads: new Set(["packages/app/src/app.ts", "packages/core/src/core.ts"]) },
      { path: "packages/core/src/core.test.ts", loads: new Set(["packages/core/src/core.ts"]) },
      { path: "packages/docs/src/docs.test.ts", loads: new Set(), scans: { globs: ["guides/**"], excludes: [] } },
    ],
    known: ["**/*.md"],
  },
};

const jobsOf = (choice: WorkChoice): string[] => choice.jobs.filter((job) => job.run).map((job) => job.job);
const scriptsOf = (choice: WorkChoice): string[] => choice.scripts.filter((script) => script.run).map((script) => (script.package === null ? script.name : `${script.name} ${script.package}`));
const testsOf = (tests: readonly TestPick[]): string[] => tests.map((test) => test.path);

describe("selectWork", () => {
  it("gives the jobs, the scripts and the test files of a change, each with the change that selects it", () => {
    const choice = selectWork(input(changed("packages/core/src/core.ts")));
    expect(choice.everything).toBe(false);
    expect(jobsOf(choice)).toEqual(["checks", "coverage", "release-check"]);
    expect(choice.jobs[0]?.because).toEqual({ kind: "packages", packages: ["packages/app", "packages/core"] });
    expect(choice.jobs.find((job) => job.job === "deploy-check")).toMatchObject({ run: false, because: { kind: "none" } });
    expect(scriptsOf(choice)).toEqual(["lint:code", "typecheck packages/core"]);
    expect(choice.scripts.find((script) => script.run)?.because).toEqual({ kind: "paths", files: ["packages/core/src/core.ts"] });
    expect(choice.tests).toEqual([
      { path: "packages/app/src/app.test.ts", via: "packages/core/src/core.ts", way: "graph" },
      { path: "packages/core/src/core.test.ts", via: "packages/core/src/core.ts", way: "graph" },
    ]);
    expect(choice.testCount).toBe(3);
    expect(JSON.parse(JSON.stringify(choice))).toEqual(choice);
  });

  it("selects everything for a file that no rule places", () => {
    const choice = selectWork(input(changed("site/index.dat")));
    expect(choice.everything).toBe(true);
    expect(choice.unplaced).toEqual([{ path: "site/index.dat", reason: "no rule of a job, a script or a test names the file" }]);
    expect(choice.jobs.map((job) => [job.run, job.because.kind])).toEqual(JOBS.map(() => [true, "unplaced"]));
    expect(choice.scripts.map((script) => [script.run, script.because])).toEqual(Array.from({ length: 7 }, () => [true, { kind: "unplaced", files: ["site/index.dat"] }]));
    expect(choice.tests).toHaveLength(3);
    for (const test of choice.tests) expect(test).toMatchObject({ via: "site/index.dat", way: "everything" });
  });

  it("selects everything for the same file next to a file with a place, and with an import graph", () => {
    for (const tests of [input([]).tests, REACH]) {
      const choice = selectWork(input(changed("guides/start.md", "site/index.dat"), { ...(tests === undefined ? {} : { tests }) }));
      expect(choice.unplaced.map((file) => file.path)).toEqual(["site/index.dat"]);
      expect(jobsOf(choice)).toHaveLength(JOBS.length);
      expect(choice.scripts.every((script) => script.run)).toBe(true);
      expect(choice.tests).toHaveLength(3);
    }
  });

  it("finds the file with no place also when another file selects each test", () => {
    const reach = "reach" in REACH ? { ...REACH.reach, always: ["runner.config"] } : undefined;
    const choice = selectWork(input(changed("runner.config", "site/index.dat"), { ...(reach === undefined ? {} : { tests: { reach } }) }));
    expect(choice.unplaced.map((file) => file.path)).toEqual(["site/index.dat"]);
    expect(jobsOf(choice)).toContain("deploy-check");
  });

  it("gives a place to a file of a rule of a job, of a script or of the caller", () => {
    expect(selectWork(input(changed("tools/deploy.sh"))).everything).toBe(false);
    expect(jobsOf(selectWork(input(changed("tools/deploy.sh"))))).toContain("deploy-check");
    const quiet = selectWork(input(changed("site/index.dat"), { scripts: { ...SCRIPTS, unread: ["site/**"] } }));
    expect(quiet.everything).toBe(false);
    expect(scriptsOf(quiet)).toEqual([]);
    // The graph of the names cannot see the effect of the data file, so each test runs
    expect(quiet.tests.map((test) => test.way)).toEqual(["everything", "everything", "everything"]);
  });

  it("selects each script for a file of a package that no script names", () => {
    const choice = selectWork(input(changed("packages/docs/image.dat")));
    expect(choice.everything).toBe(false);
    expect(choice.scripts.every((script) => script.run && script.because.kind === "unplaced")).toBe(true);
    expect(jobsOf(choice)).not.toContain("deploy-check");
  });

  it("lifts a global file to the scripts and the tests", () => {
    const choice = selectWork(input(changed("vitest.setup.ts")));
    expect(choice.scripts[0]?.because).toEqual({ kind: "global", files: ["vitest.setup.ts"] });
    expect(choice.tests[0]).toEqual({ path: "packages/app/src/app.test.ts", via: "vitest.setup.ts", way: "everything" });
  });

  it("names a scan gate with its glob", () => {
    const choice = selectWork(input(changed("guides/start.md")));
    expect(choice.tests).toEqual([{ path: "packages/docs/src/docs.test.ts", via: "guides/start.md", way: "scan", match: "guides/**" }]);
    expect(selectWork(input(changed("guides/start.md"), { tests: REACH })).tests).toEqual(choice.tests);
  });

  it("uses the facts of the caller for a config, and selects each test without them", () => {
    const files = changed("packages/core/package.json");
    expect(selectWork(input(files, { tests: REACH })).tests.map((test) => test.way)).toEqual(["everything", "everything", "everything"]);
    if (!("reach" in REACH)) throw new Error("the fixture has no import graph");
    const reach = { ...REACH.reach, facts: [{ path: "packages/core/package.json", users: new Set(["packages/core/src/core.test.ts"]) }] };
    expect(testsOf(selectWork(input(files, { tests: { reach } })).tests)).toEqual(["packages/core/src/core.test.ts"]);
  });

  it("gives the choice of a workspace in a folder of the repository", () => {
    const choice = selectWork(input(changed("web/packages/core/src/core.ts"), { root: "web" }));
    expect(scriptsOf(choice)).toEqual(["lint:code", "typecheck packages/core"]);
    expect(testsOf(choice.tests)).toEqual(["packages/app/src/app.test.ts", "packages/core/src/core.test.ts"]);
    expect(choice.tests.map((test) => test.via)).toEqual(["web/packages/core/src/core.ts", "web/packages/core/src/core.ts"]);
    expect(selectWork(input(changed("other/a.ts"), { root: "web" })).everything).toBe(true);
  });

  it("gives no test and no script when the caller has no rules for them", () => {
    const { scripts: _scripts, tests: _tests, ...jobs } = input(changed("packages/core/src/core.ts"));
    expect(selectWork(jobs)).toMatchObject({ scripts: [], tests: [], testCount: 0 });
  });
});

describe("the laws of selectWork", () => {
  const PATHS = [...Object.keys(TEXTS), "vitest.config.ts", "pnpm-lock.yaml", ".github/workflows/ci.yml", "eslint.config.js", "packages/new/src/a.ts", "packages/app/data.bin", "strange.bin", "a b/c.ts"];
  const file = fc.record({ path: fc.constantFrom(...PATHS), status: fc.constantFrom("A", "M", "D") });
  const files = fc.array(file, { maxLength: 6 });
  const tests = fc.constantFrom(input([]).tests ?? REACH, REACH);
  /** Each job, script and test that runs, as one set of names. */
  const running = (choice: WorkChoice): Set<string> => new Set([...jobsOf(choice).map((job) => `job ${job}`), ...scriptsOf(choice).map((script) => `script ${script}`), ...testsOf(choice.tests).map((path) => `test ${path}`)]);

  it("never selects less for more changed files", () => {
    fc.assert(
      fc.property(files, files, tests, (some, more, graph) => {
        const small = running(selectWork(input(some, { tests: graph })));
        const large = running(selectWork(input([...some, ...more], { tests: graph })));
        for (const name of small) if (!large.has(name)) return false;
        return true;
      }),
      { seed: seedOf("select-work: more files"), numRuns: 300 },
    );
  });

  it("gives the same choice for each order of the files", () => {
    fc.assert(
      fc.property(
        files.chain((list) => fc.tuple(fc.constant(list), fc.shuffledSubarray(list, { minLength: list.length }))),
        tests,
        ([list, other], graph) => {
          expect(selectWork(input(other, { tests: graph }))).toEqual(selectWork(input(list, { tests: graph })));
        },
      ),
      { seed: seedOf("select-work: the order"), numRuns: 300 },
    );
  });

  it("selects everything for each list with a file that no rule places", () => {
    fc.assert(
      fc.property(files, fc.nat(6), tests, (list, at, graph) => {
        const choice = selectWork(input([...list.slice(0, at), { path: "strange.bin", status: "M" }, ...list.slice(at)], { tests: graph }));
        return choice.everything && choice.jobs.every((job) => job.run) && choice.scripts.every((script) => script.run) && choice.tests.length === choice.testCount;
      }),
      { seed: seedOf("select-work: no place"), numRuns: 200 },
    );
  });

  it("gives a reason with a changed file for each thing that runs", () => {
    fc.assert(
      fc.property(files, tests, fc.constantFrom("", "web"), (list, graph, root) => {
        const changes = list.map((item) => ({ ...item, path: root === "" ? item.path : `${root}/${item.path}` }));
        const paths = new Set(changes.map((item) => item.path));
        const choice = selectWork(input(changes, { tests: graph, root }));
        for (const test of choice.tests) expect(paths).toContain(test.via);
        for (const { run, because } of [...choice.jobs, ...choice.scripts]) {
          expect(run).toBe(because.kind !== "none");
          if ("files" in because) for (const path of because.files) expect(paths).toContain(path);
        }
      }),
      { seed: seedOf("select-work: the reasons"), numRuns: 200 },
    );
  });
});
