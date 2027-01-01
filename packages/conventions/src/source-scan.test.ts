import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { random, seedOf } from "@mark1russell7/rigor-generators";
import { gitFixtures } from "@mark1russell7/rigor-testkit/git-fixture";
import { afterAll, describe, expect, it, vi } from "vitest";
import {
  browserReadProblems,
  fixedChannelLines,
  groupWholeReads,
  heldTimerProblems,
  literalsOf,
  PAGE_READS,
  pageReads,
  pollPageReads,
  programStartProblems,
  readSources,
  readSourcesAt,
  refusedArgumentLines,
  SCRIPT_FILE,
  startsHeldTimer,
  useForm,
  valueUses,
  wholeReadFaults,
  wholeReads,
  type RefusedArguments,
  type WholeReadEntry,
} from "./source-scan.ts";

const repos = gitFixtures("conventions-source-scan-");
afterAll(() => repos.remove());

const MODULE = "child_process";
const REMOVE: RefusedArguments = { first: "worktree", second: "remove", through: "safe-tree", why: "Start safe-tree worktree remove <path>." };
const USE = "Start each program through the home.";

describe("literalsOf", () => {
  it("gives the literals of strings, plain templates and the expressions of a template", () => {
    const text = 'const a = "one"; // "no"\nconst b = `two`; const c = `x ${f("three")} y`; const r = /"no"/;';
    expect(literalsOf(text).literals.map((item) => item.value)).toEqual(["one", "two", "three"]);
  });

  it("keeps the source form of an escape, and it ends a broken string at its line", () => {
    expect(literalsOf(`f("a\\"b"); g('c`).literals.map((item) => item.value)).toEqual(['a\\"b']);
    expect(literalsOf(`f("broken\ng("next")`).literals.map((item) => item.value)).toEqual(["next"]);
  });

  it("gives the text of each string and of each part of a template, and no text of a comment", () => {
    const text = 'f("one"); // "no"\ng(`two ${h("three")} four`); k(``); const r = /"no"/; l("cut';
    const { texts } = literalsOf(text);
    expect(texts.map((item) => item.value)).toEqual(["one", "two ", "three", " four", "", "cut"]);
    for (const { value, start } of texts) expect(text.startsWith(value, start)).toBe(true);
  });

  it("gives the text of each part of a generated template at its offset, in the order of the text", () => {
    const draw = random(seedOf("source-scan/texts"));
    for (let run = 0; run < 200; run++) {
      const expected: { value: string; start: number }[] = [];
      let text = "";
      const add = (value: string): void => {
        expected.push({ value, start: text.length });
        text += value;
      };
      const template = (depth: number): void => {
        text += "`";
        add(`a${draw.int(0, 99)} `);
        for (let part = draw.int(0, 3); part > 0; part--) {
          text += "${";
          if (depth > 0 && draw.int(0, 1) === 1) template(depth - 1);
          else {
            text += "f({ x: '";
            add(`s${draw.int(0, 99)}`);
            text += "' })";
          }
          text += "}";
          add(` b${draw.int(0, 99)}`);
        }
        text += "`";
      };
      for (let line = draw.int(1, 4); line > 0; line--) {
        template(2);
        text += "; // `no`\n";
      }
      expect(literalsOf(text).texts, text).toEqual(expected);
    }
  });

  it("gives each literal of a generated text at its offset", () => {
    const draw = random(seedOf("source-scan/literals"));
    for (let run = 0; run < 200; run++) {
      const expected: { value: string; start: number }[] = [];
      let text = "";
      for (let part = draw.int(0, 12); part > 0; part--) {
        const word = `w${draw.int(0, 99)}`;
        const quote = draw.pick(['"', "'", "`"]);
        const kind = draw.pick(["literal", "comment", "block", "regex", "template", "code"]);
        if (kind === "literal") {
          expected.push({ value: word, start: text.length + 4 });
          text += `f = ${quote}${word}${quote};\n`;
        } else if (kind === "template") {
          expected.push({ value: word, start: text.length + 9 });
          text += `f = \`a ${"${"}"${word}"} { b\`;\n`;
        } else text += { comment: `// "${word}"\n`, block: `/* '${word}' */\n`, regex: `f = /["${word}]"/g;\n`, code: `if (x) { ${word}(); }\n` }[kind] ?? "";
      }
      expect(literalsOf(text).literals, text).toEqual(expected);
    }
  });
});

describe("valueUses", () => {
  const forms = (line: string): string[] => valueUses(line, MODULE).map((use) => use.form);

  it.each([
    [`import cp from "node:child_process";`, "import"],
    [`import * as cp from 'child_process';`, "import"],
    [`import "node:child_process";`, "import"],
    [`import {} from "node:child_process";`, "import"],
    [`import { type ChildProcess, spawn } from "node:child_process";`, "import"],
    [`export { spawn } from "node:child_process";`, "export"],
    [`const cp = require("child_process");`, "require"],
    [`const cp = process.getBuiltinModule("node:child_process");`, "require"],
    ["const cp = await import(`node:child_process`);", "dynamic import"],
    [`const name = "node:child_process";`, "name"],
  ])("%s is a value use", (line, form) => expect(forms(line)).toEqual([form]));

  it.each([
    `import type { SpawnOptions } from "node:child_process";`,
    `import type cp from "node:child_process";`,
    `import { type ChildProcess, type SpawnOptions } from "node:child_process";`,
    `export type { ChildProcess } from "node:child_process";`,
    `type Start = typeof import("node:child_process").spawn;`,
    `/* import { spawn } from "node:child_process"; */ const re = /"node:child_process"/;`,
    'const text = `import { spawn } from "node:child_process"`;',
    `const note = "the module node:child_process is not used here";`,
  ])("%s is no value use", (line) => expect(forms(line)).toEqual([]));

  it("reads the form from the code before the name, on more than one line", () => {
    expect(useForm("import {\n  spawn,\n  type SpawnOptions,\n} from ")).toBe("import");
    expect(useForm("import {\n  type ChildProcess,\n  type SpawnOptions,\n} from ")).toBe("type");
    expect(useForm("const x = 1;\nexport * from ")).toBe("export");
    expect(useForm("const s = f(")).toBe("name");
  });
});

describe("programStartProblems", () => {
  it("names the file, the line and the form of a value use, and it passes a type", () => {
    const bad = { path: "scripts/bad.mjs", text: `#!/usr/bin/env node\nimport { spawn } from "node:child_process";\n` };
    const good = { path: "scripts/good.ts", text: `import type { ChildProcess } from "node:child_process";\n` };
    expect(programStartProblems([bad, good, { path: "notes.md", text: bad.text }], { use: USE })).toEqual([`scripts/bad.mjs:2: a value use of node:child_process (import). ${USE}`]);
  });

  it("passes an allowed file, and it refuses an entry with no use", () => {
    const allowed = new Map([["scripts/patch.ts", "a reason"], ["scripts/clean.ts", "an old reason"]]);
    const problems = programStartProblems([{ path: "scripts/patch.ts", text: `import cp from "node:child_process";` }, { path: "scripts/clean.ts", text: "run();" }], { use: USE, allowed });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/^scripts\/clean\.ts: .*the list only shrinks/);
  });

  it("refuses the arguments, also in an allowed file", () => {
    const text = `import { spawn } from "node:child_process";\nspawn("git", ["worktree", "remove", tree]);`;
    expect(programStartProblems([{ path: "a.ts", text }], { use: USE, allowed: new Map([["a.ts", "a reason"]]), refused: [REMOVE] })).toEqual([`a.ts:2: the arguments worktree remove. ${REMOVE.why}`]);
  });
});

describe("refusedArgumentLines", () => {
  it("finds the pair with a comment and a line end between the words", () => {
    expect(refusedArgumentLines(`run("git", ["-C", root, "worktree", "remove", tree]);\nconst args = [\n  'worktree', // the area\n  'remove',\n];`, REMOVE)).toEqual([1, 3]);
  });

  it.each([
    `run("safe-tree", ["worktree", "remove", tree]);`,
    `run("C:/tools/safe-tree.cmd", ["worktree", "remove", tree]);`,
    `const argv = ["safe-tree", "worktree", "remove", tree];`,
    `run("git", ["worktree", "list"]);`,
    `run("git", ["remote", "remove", "worktree"]);`,
    `// run("git", ["worktree", "remove", tree]);`,
    `const note = 'git "worktree", "remove"';`,
    `const words = { worktree: "worktree" }, verb = "remove";`,
  ])("passes %s", (line) => expect(refusedArgumentLines(line, REMOVE)).toEqual([]));

  it("takes a variable with the name of the safe program, and no other program with the name in its path", () => {
    const safe: RefusedArguments = { ...REMOVE, through: "wrapper" };
    expect(refusedArgumentLines(`run(wrapperPath, ["worktree", "remove", tree]);`, safe)).toEqual([]);
    expect(refusedArgumentLines(`run("wrapper/git", ["worktree", "remove", tree]);`, safe)).toEqual([1]);
    expect(refusedArgumentLines(`run(git, ["worktree", "remove", tree]);`, safe)).toEqual([1]);
  });
});

const IMPORT = `import { chromium } from "playwright";`;
const page = (...lines: string[]): string => [IMPORT, ...lines].join("\n");

describe("pageReads", () => {
  it("finds the two shapes with the line, the read and the expression", () => {
    const text = page(
      `await expect(page.locator("a .b").allTextContents()).resolves.toEqual(["x"]);`,
      `await expect(to.getByRole("button", { name: "Claude )" }).getAttribute("aria-pressed")).resolves.toBe("true");`,
      `expect(await nodes.count()).toBe(3);`,
      `expect(\n  await page.textContent("#a"),\n).toContain("b");`,
    );
    expect(pageReads(text).map((item) => [item.line, item.shape, item.read])).toEqual([[2, "resolves", "allTextContents"], [3, "resolves", "getAttribute"], [4, "await", "count"], [5, "await", "textContent"]]);
    expect(pageReads(text)[1]?.expression).toBe(`to.getByRole("button", { name: "Claude )" }).getAttribute("aria-pressed")`);
    expect(pageReads(text)[3]?.expression).toBe(`page.textContent("#a")`);
  });

  it.each([
    `await expect.poll(() => list.allTextContents(), { timeout: 20_000 }).toEqual(["a"]);`,
    `await expect(page.locator("x").waitFor()).resolves.toBeUndefined();`,
    `expect(await nodes.count() > 1).toBe(true);`,
    `expect(nodes.count()).toBeInstanceOf(Promise);`,
    `// expect(await nodes.count()).toBe(3);`,
    `expect(await nodes.count()`,
  ])("passes %s", (line) => expect(pageReads(line)).toEqual([]));

  it("names each read one time", () => expect(new Set(PAGE_READS).size).toBe(PAGE_READS.length));
});

describe("browserReadProblems", () => {
  const read = `await expect(list.allTextContents()).resolves.toEqual([]);`;

  it("reads the files that import playwright or a helper", () => {
    const sources = [
      { path: "a.test.ts", text: page(read) },
      { path: "b.test.ts", text: read },
      { path: "c.test.ts", text: `import { open } from "./open-page.ts";\n${read}` },
      { path: "d.test.ts", text: `const text = \`${IMPORT}\`;\n${read}` },
      { path: "e.test.ts", text: `import {\n  chromium,\n} from "playwright";\n${read}` },
    ];
    const problems = browserReadProblems(sources, { helpers: ["./open-page.ts"], timeout: "5_000" });
    expect(problems.map((line) => line.split(": ")[0])).toEqual(["a.test.ts:2", "c.test.ts:2", "e.test.ts:4"]);
    expect(problems[0]).toContain("expect.poll(() => ... .allTextContents(), { timeout: 5_000 })");
  });

  it("takes a pattern for a family of helpers, also a pattern with the flag g", () => {
    const sources = ["./home-fixture.ts", "./list-fixture.ts", "./fixture-text.ts"].map((helper, index) => ({ path: `${index}.test.ts`, text: `import { open } from "${helper}";\n${read}` }));
    for (const helper of [/^\.\/[\w-]+-fixture\.ts$/, /^\.\/[\w-]+-fixture\.ts$/g]) {
      expect(browserReadProblems(sources, { helperPatterns: [helper] }).map((line) => line.split(": ")[0])).toEqual(["0.test.ts:2", "1.test.ts:2"]);
    }
  });

  it("refuses a fixed channel only when the option gives the code of the channel", () => {
    const fixed = { path: "a.test.ts", text: page(`chromium.launch({`, `  channel: 'msedge',`, `});`, `// channel: "chrome" is a comment`) };
    expect(fixedChannelLines(fixed.text)).toEqual([3]);
    expect(browserReadProblems([fixed])).toEqual([]);
    expect(browserReadProblems([fixed], { channel: "testChannel()" })).toEqual(["a.test.ts:3: the file starts a fixed browser, so a computer with a different browser cannot start it. Write channel: testChannel()."]);
  });

  it("reads the channel of a tool that imports playwright in a function, and not of a test with a sample", () => {
    const text = `const { chromium } = await load();\nawait chromium.launch({ channel: "chrome" });\nexpect(await a.count()).toBe(1);`;
    expect(browserReadProblems([{ path: "tool.ts", text }, { path: "x.test.ts", text }], { channel: "c()" }).map((line) => line.split(": ")[0])).toEqual(["tool.ts:2"]);
  });
});

describe("pollPageReads", () => {
  it("writes each shape as a poll", () => {
    expect(pollPageReads(`  await expect(a.count()).resolves.toBe(1);\n  expect(await b.textContent("c")).toBe("d");`)).toBe(
      `  await expect.poll(() => a.count(), { timeout: 20_000 }).toBe(1);\n  await expect.poll(() => b.textContent("c"), { timeout: 20_000 }).toBe("d");`,
    );
  });

  it("leaves no problem in a generated text, and a second start changes nothing", () => {
    const draw = random(seedOf("source-scan/poll"));
    for (let run = 0; run < 200; run++) {
      const lines = Array.from({ length: draw.int(1, 6) }, () => {
        const expression = `${draw.pick(["page", `page.locator("a(${draw.int(0, 9)}")`, "nodes.nth(f(1))"])}.${draw.pick(PAGE_READS)}(${draw.pick(["", '"x)"', "id(2)"])})`;
        return draw.pick([`await expect(${expression}).resolves.toBe(1);`, `expect(await ${expression}).toBe(1);`, `const kept = await ${expression};`]);
      });
      const text = page(...lines);
      const fixed = pollPageReads(text);
      expect(browserReadProblems([{ path: "a.test.ts", text: fixed }]), text).toEqual([]);
      expect(pollPageReads(fixed)).toBe(fixed);
      expect(fixed.split("\n").length).toBe(text.split("\n").length);
    }
  });
});

describe("heldTimerProblems", () => {
  it.each(["const stop = realClock.after(5, wake);", "timer = clock.after(ms, () => wake());", "this.timer = this.ticks.after(wait, tick);", "clock.after(5, wake); // .unref()"])("%s holds the process", (text) => expect(startsHeldTimer(text)).toBe(true));

  it.each(["const c = unrefClock(realClock);\nc.after(5, wake);\nclock.after(1, f);", "const ticks = platformClock({ unref: true });\nticks.after(5, wake);", "const stop = clock.after(5, wake);\nstop.unref();", "element.after(box);", "// clock.after(1, f)"])("%s does not", (text) => expect(startsHeldTimer(text)).toBe(false));

  it("gives a file that is not in the list, and an entry with no held timer", () => {
    const sources = [{ path: "b.ts", text: "// clock.after(0, f);\n\nclock.after(1, f);" }, { path: "a.ts", text: "clock.after(1, f);" }, { path: "c.ts", text: "ticks.after(1, f);" }, { path: "d.ts", text: "f();" }];
    const problems = heldTimerProblems(sources, new Map([["c.ts", "its owner cancels it"], ["d.ts", "an old reason"]]));
    expect(problems.map((line) => line.split(": ")[0])).toEqual(["a.ts:1", "b.ts:3", "d.ts"]);
    expect(problems[2]).toContain("Remove its entry");
  });
});

describe("wholeReads", () => {
  it("finds each kind, and it skips a comment, a string and a parameter", () => {
    const text = [
      'const input = readFileSync(0, "utf8");',
      'const other = readFileSync("/dev/stdin", "utf8");',
      'const own = readFileSync(join(dir, "file.json"), "utf8");',
      'const r = run("git", args, { maxBuffer: 64 << 20 });',
      "const s = run(program, args, { maxBuffer, windowsHide: true });",
      "export function f(root: string, maxBuffer: number = LIMIT): void {}",
      "throw new Error(`passes ${maxBuffer} bytes`);",
      "// readFileSync(0) and maxBuffer: 1 are in a comment",
      '/*\n maxBuffer: 2 */ const t = "maxBuffer: 3";',
      'process.stdin.on("data", (c) => chunks.push(c));',
      "const all = Buffer.concat(chunks);",
    ].join("\n");
    expect(wholeReads("x.ts", text).map((item) => [item.line, item.kind])).toEqual([[1, "stdin-whole"], [2, "stdin-whole"], [4, "max-buffer"], [5, "max-buffer"], [12, "stream-join"]]);
  });

  it("counts Buffer.concat only in a file that reads a stream", () => {
    expect(wholeReads("a.ts", "const b = Buffer.concat([head, body]);")).toEqual([]);
    expect(wholeReads("a.ts", 'x.on("end", f);\nconst b = Buffer.concat(parts);')).toEqual([]);
    expect(wholeReads("a.ts", "socket.on('data', f);\nconst b = Buffer.concat(parts);")).toHaveLength(1);
    expect(wholeReads("a.ts", "for await (const c of s) parts.push(c);\nconst b = Buffer.concat(parts);")).toHaveLength(1);
  });
});

describe("wholeReadFaults", () => {
  const reads = wholeReads("a.ts", "run(a, { maxBuffer: 1 });\nrun(b, { maxBuffer: 1 });");
  const entry: WholeReadEntry = { file: "a.ts", kind: "max-buffer", count: 2, class: "bounded", why: "One reply." };

  it("passes a ledger with each read", () => {
    expect(groupWholeReads(reads)).toEqual([{ file: "a.ts", kind: "max-buffer", count: 2 }]);
    expect(wholeReadFaults(reads, [entry])).toEqual([]);
    expect(wholeReadFaults(reads, [{ ...entry, class: "limit-param", rung: "64 MiB", test: "a.test.ts" }])).toEqual([]);
  });

  it.each<[string, readonly WholeReadEntry[], string]>([
    ["no entry", [], "2 whole reads with no entry in the ledger, at the lines 1, 2. Read the output in chunks, or add an entry"],
    ["a different count", [{ ...entry, count: 1 }], "the file has 2 reads, at the lines 1, 2, and the ledger has 1. Correct the entry"],
    ["an old entry", [entry, { ...entry, file: "gone.ts" }], "gone.ts max-buffer: the ledger has an entry"],
    ["two entries", [entry, entry], "two entries"],
    ["no reason", [{ ...entry, why: " " }], "no reason"],
    ["no size", [{ ...entry, class: "open" }], "the size where it fails"],
    ["no test", [{ ...entry, class: "loud-limit", rung: "1 GiB" }], "names its test"],
  ])("gives one fault for %s", (_name, ledger, fault) => {
    const faults = wholeReadFaults(reads, ledger);
    expect(faults).toHaveLength(1);
    expect(faults[0]).toContain(fault);
  });
});

describe("readSources", () => {
  it("gives the files of this repository that the pick takes", () => {
    const root = join(import.meta.dirname, "..", "..", "..");
    const sources = readSources(root, (path) => path === "packages/conventions/src/rule.ts");
    expect(sources.map((source) => source.path)).toEqual(["packages/conventions/src/rule.ts"]);
    expect(sources[0]?.text).toContain("export function runGit");
  });

  it("throws in a folder with no repository, because no list is no pass", () => {
    const root = mkdtempSync(join(tmpdir(), "source-scan-"));
    try {
      mkdirSync(join(root, "src"));
      writeFileSync(join(root, "src", "a.ts"), "");
      expect(() => readSources(root, () => true)).toThrow(/gave no list/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("readSourcesAt", () => {
  /** A repository with one commit, and a change of the work tree after it. */
  const repository = (): string =>
    repos.shared("sources", () => {
      const root = repos.fixture({ "a.ts": "const a = 1;\n", "sub/b é.ts": "const b = 2;\n", "sub/c.md": "c\n", "sub/empty.ts": "" });
      repos.commitAll(root);
      writeFileSync(join(root, "a.ts"), "changed\n");
      writeFileSync(join(root, "new.ts"), "new\n");
      return root;
    });
  const texts = [{ path: "a.ts", text: "const a = 1;\n" }, { path: "sub/b é.ts", text: "const b = 2;\n" }, { path: "sub/empty.ts", text: "" }];

  it("gives the files of the commit, and the work tree has no effect", () => {
    expect(readSourcesAt(repository(), "HEAD", (path) => SCRIPT_FILE.test(path))).toEqual(texts);
  });

  it("reads the files in groups, and the groups have no effect on the result", () => {
    const root = repository();
    const trace = join(root, "trace.txt");
    /** The number of the starts of `git cat-file` in one read, from the trace of git. */
    const starts = (groupBytes: number): number => {
      rmSync(trace, { force: true });
      vi.stubEnv("GIT_TRACE", trace);
      try {
        expect(readSourcesAt(root, "HEAD", (path) => SCRIPT_FILE.test(path), groupBytes)).toEqual(texts);
      } finally {
        vi.unstubAllEnvs();
      }
      return readFileSync(trace, "utf8").split("\n").filter((line) => line.includes("cat-file --batch")).length;
    };
    const sizes = texts.map(({ text }) => Buffer.byteLength(text));
    expect(starts(1)).toBe(texts.length);
    expect(starts(sizes.reduce((sum, size) => sum + size, 0))).toBe(1);
    expect(starts(sizes.reduce((sum, size) => sum + size, 0) - 1)).toBe(2);
  });

  it("throws for a commit that git does not have, and for a name that starts with a hyphen", () => {
    expect(() => readSourcesAt(repository(), "no-such-branch", () => true)).toThrow(/has no commit no-such-branch/);
    expect(() => readSourcesAt(repository(), "--all", () => true)).toThrow(/has no commit --all/);
  });
});
