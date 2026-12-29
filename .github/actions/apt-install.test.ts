// Tests the script of the action apt-install with false programs on the PATH. The false apt-get writes each call to a
// file and gives its answers in order. The false sudo and the false sleep need no right and do not wait. The program
// timeout is the real one, so the limit of a command that hangs is real too.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("apt-install/install.ts", import.meta.url));

/** The answer of the false apt-get to one command: it ends with this exit code, or it hangs. */
type Answer = number | "hang";

/** The answers of the false apt-get to each install and to each update, and the inputs of the action. */
interface Given {
  readonly install?: readonly Answer[];
  readonly update?: readonly Answer[];
  readonly inputs?: Readonly<Record<string, string>>;
}

/** This function starts the script, and gives its exit code, the calls of the programs and its output. */
function start({ install = [], update = [], inputs = {} }: Given): { readonly code: number | null; readonly calls: readonly string[]; readonly out: string } {
  const folder = mkdtempSync(join(tmpdir(), "apt-install-"));
  try {
    const program = (name: string, body: string): void => {
      writeFileSync(join(folder, name), `#!/usr/bin/env bash\n${body}\n`);
      chmodSync(join(folder, name), 0o755);
    };
    const calls = join(folder, "calls");
    program("sudo", 'exec "$@"');
    program("sleep", `echo "sleep $*" >> "${calls}"`);
    program("dpkg", `echo "dpkg $*" >> "${calls}"`);
    program(
      "apt-get",
      [
        `echo "apt-get $*" >> "${calls}"`,
        `install=(${install.join(" ")}) update=(${update.join(" ")})`,
        `count=$(grep -c "^apt-get $1" "${calls}")`,
        'declare -n answers="$1"',
        'answer="${answers[$((count - 1))]:-0}"',
        // The read of a pipe with no writer hangs, and it needs no sleep. It ends after 5 s with a different exit code, so
        // the test ends and is red when the script has no limit.
        `if [ "$answer" = hang ]; then mkfifo "${folder}/pipe-$1-$count"; read -t 5 -r _ <> "${folder}/pipe-$1-$count"; exit 3; fi`,
        'exit "$answer"',
      ].join("\n"),
    );
    const { status, stdout } = spawnSync(process.execPath, [SCRIPT], {
      encoding: "utf8",
      timeout: 30_000,
      env: { ...process.env, PATH: `${folder}${delimiter}${process.env["PATH"] ?? ""}`, PACKAGES: "one two", UPDATE: "false", TRIES: "3", WAIT: "30", LIMIT: "1", ...inputs },
    });
    return { code: status, calls: existsSync(calls) ? readFileSync(calls, "utf8").trim().split("\n") : [], out: stdout };
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

const INSTALL = "apt-get install -y -qq one two";

describe("the action apt-install", { skip: process.platform === "linux" ? false : "the action installs Ubuntu packages" }, () => {
  it("installs the packages one time when the first try is good", () => {
    assert.deepEqual(start({ inputs: { UPDATE: "true" } }), { code: 0, calls: ["apt-get update -qq", INSTALL], out: "" });
  });

  it("leaves out the recommended packages only with recommends false", () => {
    assert.deepEqual(start({ inputs: { RECOMMENDS: "false" } }).calls, ["apt-get install -y -qq --no-install-recommends one two"]);
    assert.deepEqual(start({ inputs: { RECOMMENDS: "true" } }).calls, [INSTALL]);
  });

  it("refuses a value of recommends and of update that is not true or false", () => {
    for (const name of ["recommends", "update"]) {
      const { code, calls, out } = start({ inputs: { [name.toUpperCase()]: "no" } });
      assert.deepEqual([code, calls], [1, []]);
      assert.ok(out.includes(`the input "${name}" is "no", and it must be "true" or "false"`));
    }
  });

  it("gets each input of the action in its environment", () => {
    const action = readFileSync(new URL("apt-install/action.yml", import.meta.url), "utf8");
    const names = [...(/^inputs:\n([\s\S]*?)^\S/mu.exec(action)?.[1] ?? "").matchAll(/^ {2}([a-z]+):$/gmu)].map(([, name = ""]) => name);
    assert.ok(names.includes("recommends"));
    for (const name of names) assert.ok(action.includes(`${name.toUpperCase()}: \${{ inputs.${name} }}`), name);
  });

  it("tries again after a failure, and it configures the packages and waits first", () => {
    const { code, calls, out } = start({ install: [100, 0] });
    assert.equal(code, 0);
    assert.deepEqual(calls, [INSTALL, "dpkg --configure -a", "sleep 30", INSTALL]);
    assert.match(out, /::warning title=Apt install::the install of one two failed with exit code 100 \(try 1 of 3\)/u);
  });

  it("stops an install that hangs at its limit, and the next try installs the packages", () => {
    const { code, calls, out } = start({ install: ["hang", 0] });
    assert.match(out, /passed its limit of 1 s \(try 1 of 3\)/u);
    assert.equal(calls.filter((call) => call === INSTALL).length, 2);
    assert.equal(code, 0);
  });

  it("stops an update that hangs at its limit too", () => {
    const { code, calls, out } = start({ update: ["hang", 0], inputs: { UPDATE: "true" } });
    assert.match(out, /passed its limit of 1 s \(try 1 of 3\)/u);
    assert.deepEqual(calls.filter((call) => call.startsWith("apt-get")), ["apt-get update -qq", "apt-get update -qq", INSTALL]);
    assert.equal(code, 0);
  });

  it("fails after the last try", () => {
    const { code, calls, out } = start({ install: [1, "hang"], inputs: { TRIES: "2" } });
    assert.equal(code, 1);
    assert.equal(calls.filter((call) => call === INSTALL).length, 2);
    assert.match(out, /::error title=Apt install::the install of one two passed its limit of 1 s, and this was try 2 of 2/u);
  });

  it("refuses inputs that turn the limit or the tries off, and starts no command", () => {
    for (const [inputs, name] of [[{ LIMIT: "0" }, "limit"], [{ LIMIT: "" }, "limit"], [{ TRIES: "0" }, "tries"], [{ TRIES: "many" }, "tries"], [{ WAIT: "-1" }, "wait"], [{ PACKAGES: " " }, "packages"]] as const) {
      const { code, calls, out } = start({ inputs });
      assert.equal(code, 1, JSON.stringify(inputs));
      assert.deepEqual(calls, []);
      assert.ok(out.includes(`the input "${name}"`), out);
    }
  });
});
