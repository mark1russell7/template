// The rule no-raw-loop on texts and on fixture repositories: each shape of a raw loop, the shapes that are not loops,
// the marker of an exception with its reason and its end, the option packages, and the ratchet (the option known).
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { gitFixtures } from "@mark1russell7/rigor-testkit/git-fixture";
import { seedOf } from "@mark1russell7/rigor-generators";
import fc from "fast-check";
import { afterAll, describe, expect, it } from "vitest";
import { maskText, rawLoopBreaks, rawLoops, runChecks, type RuleResult } from "./index.ts";
import { nodesOf, programOf } from "./syntax-tree.ts";

const repos = gitFixtures("conventions-raw-loop-");
afterAll(() => repos.remove());

/** The day of each check: after the day failsFrom of the rule, so a break fails. */
const TODAY = "2027-02-01";

const SERVER = { name: "api", dependencies: { "@mark1russell7/service": "^0.13.0" } };
const MAIN = 'import { run } from "@mark1russell7/service";\nrun(service);\n';

/** This function makes a git repository of one package with the manifest and the files, and gives its root. */
function repository(manifest: Record<string, unknown>, files: Readonly<Record<string, string>>): string {
  const root = repos.folder();
  writeFileSync(join(root, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  repos.write(root, files);
  repos.stageAll(root);
  return root;
}

function check(root: string, today = TODAY): RuleResult {
  const result = runChecks({ root, only: ["no-raw-loop"], today }).rules[0];
  if (result === undefined) throw new Error("no result");
  return result;
}

/** This function gives the line and the kind of each raw loop of the lines. */
const loopsOf = (...lines: string[]): [number, string][] => rawLoops(lines.join("\n")).map((each) => [each.line, each.kind]);

describe("maskText", () => {
  it("keeps the length and the lines, and removes comments, strings, templates and regular expressions", () => {
    const text = ['const a = "setInterval(x)"; // setInterval(y)', "/* setInterval(z)", "*/ const b = `setInterval(${c})`;", "const r = /setInterval\\(/;", "setInterval(f, 1);"].join("\n");
    const masked = maskText(text);
    expect(masked).toHaveLength(text.length);
    expect(masked.split("\n")).toHaveLength(5);
    expect(masked.match(/setInterval/g)).toEqual(["setInterval"]);
    expect(masked.split("\n")[4]).toBe("setInterval(f, 1);");
  });

  it("reads a division as code and not as a regular expression", () => {
    expect(maskText("const x = a / b; setInterval(f, c / 2);")).toBe("const x = a / b; setInterval(f, c / 2);");
  });

  it("reads a slash after a non-null assertion, an increment or a decrement as a division", () => {
    for (const code of ["a! / b / c;", "list[0]! / size[1]!;", "f(x)! / n;", "sum! /= n;", "i++ / n / m;", "i-- / n / m;", "(a! as number) / b;", "gif(x)! / n;", "o.if(x)! / n;", "if (a) f(x)! / n;"]) expect(maskText(code)).toBe(code);
  });

  it("reads a slash after a negation, a spread or a keyword as the start of a regular expression", () => {
    const starts = ["!", "a && !", "if (a) !", "if (a)!", "while (f(a))!", "if (a) ", "return !", "return!", "return ", "throw ", "await ", "yield ", "void ", "delete ", "else ", "do ", "x instanceof ", "[...", "f(...", "a + ", "a - ", "case "];
    for (const start of starts) expect(maskText(`${start}/"x"/.test(b)`), start).toBe(`${start}/   /.test(b)`);
  });

  it("reads the code before a slash past a long comment, a line break and an indent", () => {
    const gap = `\n${" ".repeat(40)}`;
    expect(maskText(`size[i]!${gap}/ 2; f(/x/);`)).toBe(`size[i]!${gap}/ 2; f(/ /);`);
    expect(maskText(`return /* ${"a".repeat(40)} */ /"/.test(b)`)).toBe(`return ${" ".repeat(46)} / /.test(b)`);
    expect(maskText(`if${gap}(a) /"/.test(b)`)).toBe(`if${gap}(a) / /.test(b)`);
  });

  it("keeps the code after a template with a division of a non-null value", () => {
    const text = ["log(`${(load[shard]! / 60000).toFixed(1)} minutes`);", "setInterval(f, 1);", "const name = `x`;"].join("\n");
    expect(maskText(text, { expressions: true })).toBe(["log(`${(load[shard]! / 60000).toFixed(1)}        `);", "setInterval(f, 1);", "const name = ` `;"].join("\n"));
    expect(rawLoops(text)).toEqual([{ line: 2, kind: "interval" }]);
  });

  it("agrees with a parser on each name, string and regular expression of a generated text", () => {
    const operand = fc.constantFrom("a", "b[0]", "f(c)", "(d + 1)", '"s"', "`t${e / 2}u`", "/r`[/]/", "/q\"/g", "g++", "!/w'/", "[.../z/, h]");
    const operator = fc.constantFrom(" / ", "/ ", " + ", " * ", " && ", ", ");
    const statement = fc.tuple(operand, fc.array(fc.tuple(operator, operand), { maxLength: 4 })).map(([first, rest]) => `(${first}${rest.map((part) => part.join("")).join("")});`);
    fc.assert(
      fc.property(fc.array(statement, { minLength: 1, maxLength: 5 }), (statements) => {
        const text = statements.join("\n");
        const program = programOf(text, "x.js");
        const masked = maskText(text, { expressions: true });
        expect(masked).toHaveLength(text.length);
        for (const node of nodesOf(program)) {
          if (node.type === "Identifier") expect(masked.slice(node.start, node.end), text).toBe(node.name);
          if (node.type !== "Literal" || !("raw" in node) || typeof node.value === "number") continue;
          const flags = "regex" in node && node.regex ? node.regex.flags.length : 0;
          expect(masked.slice(node.start + 1, node.end - 1 - flags).trim(), text).toBe("");
        }
      }),
      { seed: seedOf("no-raw-loop: the mask and the parser"), numRuns: 1000 },
    );
  });
});

describe("rawLoops", () => {
  it("finds each call of setInterval, also on a value", () => {
    expect(loopsOf("const timer = setInterval(() => sweep(), 1000);", "this.timer = globalThis.setInterval(tick, 5);")).toEqual([
      [1, "interval"],
      [2, "interval"],
    ]);
  });

  it("does not find clearInterval, a comment, a string or a name that contains the word", () => {
    expect(loopsOf("clearInterval(timer);", "// setInterval(tick, 5);", 'log("setInterval(tick)");', "mySetInterval(tick, 5);")).toEqual([]);
  });

  it("finds a setTimeout that starts its own function again, in each form of the function", () => {
    expect(loopsOf("function tick() {", "  work();", "  setTimeout(tick, 1000);", "}")).toEqual([[3, "timeout-again"]]);
    expect(loopsOf("const poll = async (): Promise<void> => {", "  await fetchAll();", "  timer = setTimeout(() => void poll(), 30_000);", "};")).toEqual([[3, "timeout-again"]]);
    expect(loopsOf("class Sweeper {", "  private schedule(): void {", "    this.timer = setTimeout(() => {", "      this.sweep();", "      this.schedule();", "    }, this.ms);", "  }", "}")).toEqual([[3, "timeout-again"]]);
    expect(loopsOf("const loop = (ms) => setTimeout(() => loop(ms), ms);")).toEqual([[1, "timeout-again"]]);
    expect(loopsOf("const next = ms => { setTimeout(next.bind(null, ms), ms); };")).toEqual([[1, "timeout-again"]]);
  });

  it("does not find a setTimeout that runs one time, a sleep helper, or a call of the function outside its body", () => {
    expect(loopsOf("const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));")).toEqual([]);
    expect(loopsOf("function stop() {", "  setTimeout(() => process.exit(0), 100);", "}")).toEqual([]);
    expect(loopsOf("function tick() {", "  work();", "}", "setTimeout(tick, 1000);")).toEqual([]);
    expect(loopsOf("const timer = setTimeout(() => controller.abort(), ms);")).toEqual([]);
  });

  it("finds a loop that awaits a timer, one time for the inner loop", () => {
    expect(loopsOf("while (!stopped) {", "  await sweep();", "  await sleep(1000);", "}")).toEqual([[1, "await-timer"]]);
    expect(loopsOf("for (;;) {", "  await this.clock.delay(ms);", "}")).toEqual([[1, "await-timer"]]);
    expect(loopsOf("do {", "  await work();", "  await new Promise((resolve) => setTimeout(resolve, 50));", "} while (running);")).toEqual([[1, "await-timer"]]);
    expect(loopsOf('import { setTimeout as wait } from "node:timers/promises";', "while (true) {", "  for (const item of items) {", "    await wait(10);", "  }", "}")).toEqual([[3, "await-timer"]]);
    expect(loopsOf("while (open) await scheduler.wait(100);")).toEqual([[1, "await-timer"]]);
  });

  it("does not find a loop with no timer, or a timer outside each loop", () => {
    expect(loopsOf("for (const item of items) {", "  await save(item);", "}", "await sleep(10);")).toEqual([]);
    expect(loopsOf("while (queue.length > 0) await handle(queue.shift());")).toEqual([]);
  });
});

describe("rawLoopBreaks", () => {
  it("gives a break for each raw loop with no marker, with the fix in the message", () => {
    const breaks = rawLoopBreaks("src/sweep.ts", "setInterval(sweep, 60_000);\n", TODAY);
    expect(breaks.map((each) => [each.line, each.message])).toEqual([
      [1, 'src/sweep.ts calls setInterval. Make the loop a schedule of the loop core: loop() of @mark1russell7/service/loop, from "start" for a fixed period, from "end" for a wait after each round.'],
    ]);
  });

  it("keeps a raw loop with a marker on its line or on the line before it", () => {
    const same = "const hold = setInterval(() => {}, 1 << 30); // no-raw-loop: it holds the process and does no work (ends at the stop)\n";
    const before = "// no-raw-loop: it holds the process and does no work (ends 2027-06-30)\nconst hold = setInterval(() => {}, 1 << 30);\n";
    expect(rawLoopBreaks("src/process.ts", same, TODAY)).toEqual([]);
    expect(rawLoopBreaks("src/process.ts", before, TODAY)).toEqual([]);
  });

  it("gives a break for a marker with no reason, no end, an end that is past, or no loop", () => {
    const loop = "setInterval(f, 5);";
    const messages = (marker: string): string[] => rawLoopBreaks("src/a.ts", `// no-raw-loop: ${marker}\n${loop}\n`, TODAY).map((each) => each.message);
    expect(messages("a hold timer")).toEqual(["src/a.ts has a marker no-raw-loop with no reason or no end. Write it as no-raw-loop: <reason> (ends <day or condition>)."]);
    expect(messages("(ends 2027-06-30)")).toEqual(["src/a.ts has a marker no-raw-loop with no reason or no end. Write it as no-raw-loop: <reason> (ends <day or condition>)."]);
    expect(messages("it holds the process (ends 2027-01-31)")).toEqual(["src/a.ts has a marker no-raw-loop that ended on 2027-01-31. Move the loop to the loop core, or give a new end with its reason."]);
    expect(messages("it holds the process (ends 2027-02-01)")).toEqual([]);
    const lone = rawLoopBreaks("src/a.ts", "// no-raw-loop: it holds the process (ends at the stop)\nconst a = 1;\n", TODAY);
    expect(lone.map((each) => each.message)).toEqual(["src/a.ts has a marker no-raw-loop with no raw loop on its line or on the next line. Remove the marker."]);
  });

  it("reads a marker with a long run of spaces in a short time", () => {
    const run = " ".repeat(2_000);
    const text = `// no-raw-loop: !(ends${run}!)${run}!\nsetInterval(f, 5);\n`;
    const start = performance.now();
    expect(rawLoopBreaks("src/a.ts", text, TODAY)).toHaveLength(1);
    expect(performance.now() - start).toBeLessThan(1000);
  });

  it("reads the reason and the end of a marker with brackets and a final period", () => {
    const messages = (marker: string): string[] => rawLoopBreaks("src/a.ts", `// no-raw-loop: ${marker}\nsetInterval(f, 5);\n`, TODAY).map((each) => each.message);
    expect(messages("it holds the process (see the doc) (ends at the stop).")).toEqual([]);
    expect(messages("it holds the process (ends 2027-01-31) .")).toEqual(["src/a.ts has a marker no-raw-loop that ended on 2027-01-31. Move the loop to the loop core, or give a new end with its reason."]);
    expect(messages("it holds the process (ends at the call of stop())")).toEqual([]);
    expect(messages("it holds the process (ends at the stop) and more")).toHaveLength(1);
    expect(messages("it holds the process (ends )")).toHaveLength(1);
  });
});

describe("the rule no-raw-loop", () => {
  it("breaks a server package with a raw loop in a source file", () => {
    const result = check(repository(SERVER, { "src/main.ts": MAIN, "src/sweep.ts": "export const start = (): void => {\n  setInterval(sweep, 60_000);\n};\n" }));
    expect(result.status).toBe("break");
    expect(result.breaks.map((each) => [each.file, each.line])).toEqual([["src/sweep.ts", 2]]);
  });

  it("is a warning before its day failsFrom", () => {
    const result = check(repository(SERVER, { "src/main.ts": MAIN, "src/sweep.ts": "setInterval(sweep, 60_000);\n" }), "2026-12-21");
    expect(result.status).toBe("warn");
  });

  it("passes a server package on the loop core, and does not read tests, fixtures and scripts", () => {
    const core = 'import { loop } from "@mark1russell7/service/loop";\nexport const sweeper = loop(schedule, sweep, { name: "sweep" });\n';
    const files = { "src/main.ts": MAIN, "src/sweep.ts": core, "src/sweep.test.ts": "setInterval(f, 1);\n", "test/fixtures/a.ts": "setInterval(f, 1);\n", "scripts/load.ts": "setInterval(f, 1);\n" };
    expect(check(repository(SERVER, files)).status).toBe("pass");
  });

  it("does not examine a package that is not a server package, except a package of the option packages", () => {
    const library = { name: "@scope/loops" };
    const files = { "src/index.ts": "setInterval(f, 1);\n" };
    expect(check(repository(library, files)).status).toBe("pass");
    const opted = { ...library, conventions: { rules: { "no-raw-loop": { packages: ["@scope/loops"], reason: "The home of the loop core examines itself." } } } };
    expect(check(repository(opted, files)).status).toBe("break");
  });

  it("drops the breaks of a known package, and breaks a known package that passes", () => {
    const known = (files: Readonly<Record<string, string>>): RuleResult =>
      check(repository({ ...SERVER, conventions: { rules: { "no-raw-loop": { known: ["api ITEM-1"], reason: "The loops of api move in ITEM-1." } } } }, files));
    expect(known({ "src/main.ts": MAIN, "src/sweep.ts": "setInterval(sweep, 60_000);\n" }).status).toBe("pass");
    const stale = known({ "src/main.ts": MAIN });
    expect(stale.status).toBe("break");
    expect(stale.breaks.map((each) => each.message)).toEqual(["api now passes no-raw-loop. Remove its entry from no-raw-loop.known, and close ITEM-1."]);
  });
});
