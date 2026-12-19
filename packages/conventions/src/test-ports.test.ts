// The rule test-ports on fixture repositories: each line shape of a port that a test makes itself, the lines with a
// port from the system, the marker with its reason, the field ignore, and the old line of a daemon test of 2026-12-12.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { RULES, runChecks, type RuleResult } from "./index.ts";
import { isTestFile, portHits, testPortBreaks } from "./rules/test-ports.ts";

const temp = mkdtempSync(join(tmpdir(), "conventions-test-ports-"));
afterAll(() => rmSync(temp, { recursive: true, force: true }));
let fixtures = 0;

const ID = "test-ports";

/** This function makes a git repository with the files, and gives its root. */
function repository(files: Record<string, string>, conventions?: unknown): string {
  const root = join(temp, String(fixtures++));
  const manifest = { name: "one", ...(conventions === undefined ? {} : { conventions }) };
  for (const [file, text] of Object.entries({ "package.json": `${JSON.stringify(manifest)}\n`, ...files })) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  }
  for (const args of [["init", "-q", "-b", "main"], ["add", "-A"], ["commit", "-q", "-m", "first"]]) {
    const result = spawnSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: root, encoding: "utf8" });
    if (result.status !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
  }
  return root;
}

function check(root: string, today = "2027-01-02"): RuleResult {
  const result = runChecks({ root, only: [ID], today }).rules[0];
  if (result === undefined) throw new Error("no result");
  return result;
}

/** The two old lines of the daemon test of 2026-12-12: the port from the process ID, then the bind of that port. */
const OLD_DEFERRED = [
  "    const port = String(47_000 + (process.pid % 1000));",
  '    const daemon = spawn(process.execPath, [cli, "serve", "--port", port, "--reserve", "1"], { env, stdio: ["ignore", output, output], cwd: home });',
].join("\n");

/** The same test after the fix: the daemon binds port 0, and the test reads the port from the output. */
const NEW_DEFERRED = [
  '    const daemon = spawn(process.execPath, [cli, "serve", "--port", "0", "--reserve", "1"], { env, stdio: ["ignore", output, output], cwd: home });',
  "    const port = await portFrom(output);",
].join("\n");

const shapes = (line: string): string[] => portHits(line).map((hit) => hit.shape);

describe("the rule test-ports", () => {
  it("finds each line shape of a port that a test makes itself", () => {
    const lines: [string, string][] = [
      ["    const port = String(47_000 + (process.pid % 1000));", "a port from the process ID"],
      ["    const port = 40_000 + process.pid;", "a port from the process ID"],
      ["    const PORT = process.pid % 10_000 + 20_000;", "a port from the process ID"],
      ['    const daemon = spawn(process.execPath, [cli, "serve", "--port", "4730", "--reserve", "1"]);', "a fixed port to --port"],
      ['    start([cli, "serve", "--port", String(4730)]);', "a fixed port to --port"],
      ["    start(['serve', '--port', 4730]);", "a fixed port to --port"],
      ['    start(["serve", "--port=4730"]);', "a fixed port to --port"],
      ['    execSync("node cli.js serve --port 4730");', "a fixed port to --port"],
      ['    server.listen(4731, "127.0.0.1", resolve);', "a fixed port to listen"],
      ["    server.listen({ port: 4732 });", "a fixed port to listen"],
      ['    app.listen({ host: "127.0.0.1", port: 8080 });', "a fixed port to listen"],
      ["    server.listen(3_000);", "a fixed port to listen"],
    ];
    for (const [line, shape] of lines) expect(shapes(line), line).toEqual([shape]);
  });

  it("finds no break in a port from the system, in a port as a value, or in a comment", () => {
    const lines = [
      '    const child = spawn(process.execPath, [options.cli, "serve", "--port", "0", ...options.args]);',
      '    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));',
      "    server.listen({ port: 0 });",
      '    daemon = spawn(process.execPath, [cli, "serve", "--port", String(port)]);',
      "    server.listen(port);",
      "    expect(engine.ports()).toMatchObject({ listening: [{ port: 5173, pid: 4242 }] });",
      "    engine.request({ holder, job, amounts: { docker: 1 }, pid: process.pid });",
      '    const text = `connect(${portOf(server)}, () => process.stdout.write(process.pid + " " + socket.localPort))`;',
      "    // The old test gave --port 4730 and used String(47_000 + (process.pid % 1000)).",
      "     * server.listen(4731) gave EADDRINUSE.",
    ];
    for (const line of lines) expect(shapes(line), line).toEqual([]);
  });

  it("reads only the scripts of the test files", () => {
    for (const path of ["src/a.test.ts", "src/a.spec.mjs", "test/daemon.ts", "packages/x/src/__tests__/a.tsx", "e2e/site.e2e.ts", "src/fixtures/server.js"]) {
      expect(isTestFile(path), path).toBe(true);
    }
    for (const path of ["src/server.ts", "src/a.test.d.ts", "test/fixture.json", "docs/test/README.md"]) expect(isTestFile(path), path).toBe(false);
  });

  it("is red on the old line of the daemon test, and green on its fix", () => {
    const old = check(repository({ "packages/daemon/src/deferred.test.ts": `${OLD_DEFERRED}\n` }));
    expect(old.status).toBe("break");
    expect(old.breaks).toEqual([expect.objectContaining({ file: "packages/daemon/src/deferred.test.ts", line: 1, message: expect.stringContaining("a port from the process ID") })]);
    const fixed = check(repository({ "packages/daemon/src/deferred.test.ts": `${NEW_DEFERRED}\n` }));
    expect(fixed.status).toBe("pass");
  });

  it("does not read a file that is not a test", () => {
    const result = check(repository({ "src/server.ts": "server.listen(4731);\n", "src/a.test.ts": "server.listen(0);\n" }));
    expect(result.status).toBe("pass");
  });

  it("takes a marker with a reason on the line or on the line before it", () => {
    const text = [
      'const definition = ["serve", "--port", "7071"]; // test-ports: the arguments of a service definition as data, with no bind',
      "// test-ports: a parse of a Windows command line, and no process binds the port",
      'expect(parse("serve --port 7777")).toEqual({ port: 7777 });',
    ].join("\n");
    expect(testPortBreaks("a.test.ts", text)).toEqual([]);
    expect(check(repository({ "src/a.test.ts": `${text}\n` })).status).toBe("pass");
  });

  it("gives a break for a marker with no reason, and for a marker with no port line", () => {
    const text = ["// test-ports:", "server.listen(4731);", "", "// test-ports: this marker has no port line after it", "const a = 1;"].join("\n");
    expect(testPortBreaks("a.test.ts", text).map((each) => [each.line, each.message])).toEqual([
      [1, expect.stringContaining("with no reason")],
      [4, expect.stringContaining("with no port shape")],
    ]);
  });

  it("skips the files of the field ignore, and the field needs a reason", () => {
    const files = { "src/server.test.ts": "server.listen(4731);\n" };
    expect(check(repository(files, { rules: { [ID]: { ignore: ["src/server.test.ts"], reason: "The test runs in a container of its own." } } })).status).toBe("pass");
    expect(() => check(repository(files, { rules: { [ID]: { ignore: ["src/server.test.ts"] } } }))).toThrow(/needs a reason/u);
  });

  it("warns for 14 days from its release, and the audit runs it in that time", () => {
    const rule = RULES.find((each) => each.id === ID);
    expect(rule?.failsFrom).toBe("2027-01-02");
    const root = repository({ "src/a.test.ts": `${OLD_DEFERRED}\n` });
    const before = check(root, "2026-12-19");
    expect(before.status).toBe("warn");
    expect(before.breaks).toHaveLength(1);
    // The audit runs each rule whose day failsFrom is 1 to 14 days away (scripts/conventions-audit/upcoming.ts).
    expect((Date.parse(rule?.failsFrom ?? "") - Date.parse("2026-12-19")) / 86_400_000).toBe(14);
  });
});
