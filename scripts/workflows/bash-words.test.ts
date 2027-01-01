// Tests of the bash parser of the runner-tools check (bash-words.ts): the command words of each form of the grammar, the
// words that are not commands (strings, node -e, here-documents, functions), a table of each tool in each form, bash
// itself as the judge of the table, and a relation on each run block of the actions of the template.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BASH_BUILTINS, bashCommands } from "./bash-words.ts";
import { readRepo } from "./runner-tools.ts";

const ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "..", "..");

/** This function gives the command words of a script that are not builtins. */
function tools(script: string): string[] {
  return bashCommands(script).calls.map((call) => call.word).filter((word) => !BASH_BUILTINS.has(word));
}

describe("the command words of a script", () => {
  it("reads lists, pipelines and the lines of each call", () => {
    const result = bashCommands("mkdir -p a && cd a\ncurl -fsSL x | tar -xz -C a; sha256sum f || exit 1 &\n  wc -l f");
    assert.deepEqual(result.calls, [
      { word: "mkdir", line: 1 },
      { word: "cd", line: 1 },
      { word: "curl", line: 2 },
      { word: "tar", line: 2 },
      { word: "sha256sum", line: 2 },
      { word: "exit", line: 2 },
      { word: "wc", line: 3 },
    ]);
  });

  it("does not take the words of strings, of node -e and of comments", () => {
    assert.deepEqual(tools(`echo "unzip a; curl b"`), []);
    assert.deepEqual(tools(`node -e 'const x = require("y"); unzip(x); curl()' "$A"`), ["node"]);
    assert.deepEqual(tools(`printf '%s\\n' "$(jq -r .a f)" # sed is in a comment`), ["jq"]);
    assert.deepEqual(tools(`echo $'it\\'s' unzip`), []);
  });

  it("does not take the text of a here-document, but takes the substitutions of one with no quotes", () => {
    assert.deepEqual(tools("node <<'EOF'\nunzip a\ncurl b\nEOF\ntar -xf c"), ["node", "tar"]);
    assert.deepEqual(tools('cat <<EOF > f\nthe head is $(git rev-parse HEAD)\nEOF\ngrep x f'), ["cat", "git", "grep"]);
    assert.deepEqual(tools("cat <<-END\n\tunzip\n\tEND\nsed x"), ["cat", "sed"]);
    assert.deepEqual(tools('read -r a <<< "$(date)"'), ["date"]);
  });

  it("does not take a function as a tool, and takes the calls in its body", () => {
    const result = bashCommands("finish() {\n  curl -X POST x\n}\nfunction hints { sed 1q f; }\nfinish\nhints");
    assert.deepEqual(result.calls.map((call) => call.word), ["curl", "sed"]);
    assert.deepEqual([...result.functions].sort(), ["finish", "hints"]);
  });

  it("takes the calls of substitutions, and counts a command word with an expansion", () => {
    const result = bashCommands('"$(cygpath -S -u)/tar.exe" -xf a\n"$cli" version\nx=`basename $y`\ndiff <(sort a) <(sort b)');
    assert.deepEqual(result.calls.map((call) => call.word), ["cygpath", "basename", "diff", "sort", "sort"]);
    assert.equal(result.dynamic, 2);
    assert.deepEqual(result.calls.find((call) => call.word === "basename")?.line, 3);
  });

  it("reads the compound commands", () => {
    assert.deepEqual(tools("if ! git diff --quiet; then git add .; elif test -f a; then sed a; else awk b; fi"), ["git", "git", "sed", "awk"]);
    assert.deepEqual(tools("for f in a b c; do rm \"$f\"; done"), ["rm"]);
    assert.deepEqual(tools("for ((i = 0; i < n; i++)); do jq \".[$i]\" f; done"), ["jq"]);
    assert.deepEqual(tools("while read -r line; do grep x <<< \"$line\"; done < <(find . -name a)"), ["grep", "find"]);
    assert.deepEqual(tools("until curl -f x; do sleep 1; done"), ["curl", "sleep"]);
    assert.deepEqual(tools("{ head -1 a; tail -1 a; } > b\n(cd c && make)"), ["head", "tail", "make"]);
    assert.deepEqual(tools('[[ "$a" =~ ^x(\\ +[a-z]+)*$ && -n "$(uname)" ]] && wc a'), ["uname", "wc"]);
    assert.deepEqual(tools("(( n > 1 )) && cut -c1 a; x=$(( n + 1 ))"), ["cut"]);
  });

  it("does not take the patterns of a case, and takes the commands of each branch", () => {
    const script = 'case "$RUNNER_OS" in\n  Linux) os=linux ;;\n  macOS|Darwin) uname -a ;;\n  (Windows) cygpath -w x ;&\n  *) echo no; exit 1 ;;\nesac\ntr a b';
    assert.deepEqual(tools(script), ["uname", "cygpath", "tr"]);
  });

  it("takes the command of a wrapper, and not the name of command -v", () => {
    assert.deepEqual(tools("command -v unzip > /dev/null || exit 1"), []);
    assert.deepEqual(tools("command unzip a"), ["unzip"]);
    assert.deepEqual(tools('sudo -u root apt-get install -y a\nsudo "$(command -v node)" -e x'), ["sudo", "apt-get", "sudo"]);
    assert.deepEqual(tools("env -u A B=1 C=2 make all"), ["env", "make"]);
    assert.deepEqual(tools("find . -print0 | xargs -0 -I {} rm {}"), ["find", "xargs", "rm"]);
    assert.deepEqual(tools("timeout -s KILL 5 curl x; nohup node a &"), ["timeout", "curl", "nohup", "node"]);
    assert.deepEqual(tools("exec > >(tee log) 2>&1"), ["tee"]);
  });

  it("reads assignments, arrays, redirections and GitHub expressions", () => {
    assert.deepEqual(tools('A=1 B="$(id -u)" npm ci'), ["id", "npm"]);
    assert.deepEqual(tools('retry=(--retry 8 "$(nproc)")\nargs+=(x)'), ["nproc"]);
    assert.deepEqual(tools("pnpm build > out.txt 2>&1 < /dev/null &>> all.log"), ["pnpm"]);
    assert.deepEqual(tools('echo "${{ inputs.version }}" > v\n${{ inputs.command }} --x\nmkdir ${{ runner.temp }}/a'), ["mkdir"]);
    assert.deepEqual(tools("out=${line%%$'\\n'*}; echo ${#args[@]} ${x:-$(date)}"), ["date"]);
  });
});

/** The tools of the table: names with a dash, a dot and a digit. */
const TOOLS = ["unzip", "curl", "sha256sum", "dpkg-query", "xvfb-run", "python3", "7z", "node.exe"];

/** The forms that start the tool T. */
const CALLS: readonly string[] = [
  "T --version",
  "a=1 T",
  "true | T -x",
  "true && T",
  "false || T",
  "! T",
  "if T; then :; fi",
  "if :; then :; else T; fi",
  "while T; do break; done",
  "for x in 1; do T; done",
  "{ T; }",
  "( T )",
  "x=$(T)",
  'echo "$(T)"',
  "echo `T`",
  "cat <(T)",
  "command T",
  "sudo T",
  "env A=1 T",
  "timeout 5 T",
  "xargs -n 1 T < /dev/null",
  "case a in a) T ;; esac",
  "f() { T; }",
  "cat <<E\n$(T)\nE",
  "T > /dev/null 2>&1",
];

/** The forms that name the tool T and do not start it. */
const WORDS: readonly string[] = [
  "echo T",
  'echo "T"',
  "echo 'T a; T b'",
  'node -e "T()"',
  "cat <<'E'\nT\nE",
  "# T",
  "x=T",
  "case T in T) : ;; esac",
  "command -v T",
  "[[ T == T ]]",
  "T() { :; }",
  "echo x > T",
  "echo ${T:-T}",
];

describe("each tool in each form", () => {
  it("gives the tool for each form that starts it", () => {
    for (const tool of TOOLS) {
      for (const form of CALLS) {
        const got = tools(form.replaceAll("T", tool));
        assert.equal(got.filter((word) => word === tool).length, 1, `${form} with ${tool}`);
        // The other words do not change with the name of the tool
        assert.deepEqual(got, tools(form.replaceAll("T", "marker")).map((word) => (word === "marker" ? tool : word)), `${form} with ${tool}`);
      }
    }
  });

  it("does not give the tool for a form that only names it", () => {
    for (const tool of TOOLS) for (const form of WORDS) assert.ok(!tools(form.replaceAll("T", tool)).includes(tool), `${form} with ${tool}`);
  });

  it("has only forms that bash reads with no syntax error", () => {
    // One start of bash reads each form in the body of a function, and starts none
    const forms = [...CALLS, ...WORDS].flatMap((form, index) => TOOLS.map((tool, at) => `f_${index}_${at}() {\n:\n${form.replaceAll("T", tool.replace(/[.-]/g, "_"))}\n}`));
    const result = spawnSync("bash", ["-n"], { input: forms.join("\n"), encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
  });
});

describe("the run blocks of the template", () => {
  it("give the same tools in the branch of an if", () => {
    // A relation: a script in a compound command starts the same tools
    const repo = readRepo(ROOT);
    let count = 0;
    for (const [, action] of repo.actions) {
      for (const step of action.steps) {
        if (step.run === undefined) continue;
        count += 1;
        const plain = bashCommands(step.run).calls.map((call) => call.word);
        const wrapped = bashCommands(`if :; then\n${step.run}\nfi`).calls.map((call) => call.word).slice(1);
        assert.deepEqual(wrapped, plain, `${action.file} step ${step.label}`);
        // The lines of the calls move by one
        assert.deepEqual(bashCommands(`:\n${step.run}`).calls.slice(1).map((call) => call.line - 1), bashCommands(step.run).calls.map((call) => call.line));
      }
    }
    assert.ok(count > 50, `${count} run blocks`);
  });
});
