/**
 * The rule `follow-hash`: a source that reads `location.hash` also follows each change of the hash. On 2026-12-03, a docs
 * site had a link to a record and then a link to a second record in the same tab. The page kept the first record.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { followHashRule, hashReadBreaks, runChecks, type RuleResult } from "./index.ts";
import { RULE_WARN_DAYS } from "./rule.ts";

const temp = mkdtempSync(join(tmpdir(), "conventions-follow-hash-"));
afterAll(() => rmSync(temp, { recursive: true, force: true }));
let count = 0;

/** This function writes the files of a repository, adds them to a new git index, and gives its root. */
function repo(files: Record<string, string>): string {
  const root = join(temp, String(count++));
  for (const [file, text] of Object.entries({ "package.json": '{ "name": "one" }\n', ...files })) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  }
  for (const args of [["init", "-q"], ["add", "-A"]]) {
    const run = spawnSync("git", args, { cwd: root, encoding: "utf8" });
    if (run.status !== 0) throw new Error(`git ${args.join(" ")}: ${run.stderr}`);
  }
  return root;
}

function check(root: string, today: string): RuleResult {
  const result = runChecks({ root, only: ["follow-hash"], today }).rules[0];
  if (result === undefined) throw new Error("no result");
  return result;
}

describe("hashReadBreaks", () => {
  it("finds a read at the load with no follow, as the docs site of 2026-12-03", () => {
    const text = 'render();\nconst linked = decodeURIComponent(location.hash.slice(1));\nif (linked) select(linked);\n';
    expect(hashReadBreaks("src/index.ts", text)).toEqual([expect.objectContaining({ file: "src/index.ts", line: 2 })]);
  });

  it("passes a file that follows the hash: followHash, hashchange or popstate", () => {
    expect(hashReadBreaks("a.ts", 'followHash((text) => select(text));\n')).toEqual([]);
    expect(hashReadBreaks("b.ts", 'const go = () => select(location.hash);\ngo();\naddEventListener("hashchange", go);\n')).toEqual([]);
    expect(hashReadBreaks("c.ts", 'window.onpopstate = () => show(location.hash);\nshow(location.hash);\n')).toEqual([]);
  });

  it("passes a write of the hash, a comment and a carry into replaceState, and finds a comparison", () => {
    expect(hashReadBreaks("a.ts", 'location.hash = "#top";\n// location.hash is read once\n')).toEqual([]);
    expect(hashReadBreaks("c.ts", 'history.replaceState(null, "", location.pathname + "?" + search + location.hash);\n')).toEqual([]);
    expect(hashReadBreaks("b.ts", 'if (location.hash == "#top") top();\n')).toHaveLength(1);
  });
});

describe("follow-hash", () => {
  it("warns before 2026-12-21, and fails from that day", () => {
    const root = repo({
      "src/index.ts": 'const id = location.hash.slice(1);\n',
      "src/index.test.ts": 'location.hash.slice(1);\n',
      "site/page.html": '<script type="module">\nshow(location.hash);\n</script>\n',
      "src/follow.ts": 'followHash(show);\n',
    });
    const before = check(root, "2026-12-20");
    expect(before.breaks.map((item) => `${item.file}:${String(item.line)}`)).toEqual(["site/page.html:2", "src/index.ts:1"]);
    expect(before.status).toBe("warn");
    expect(check(root, "2026-12-21").status).toBe("break");
  });

  it("warns for at least RULE_WARN_DAYS days after the day of the rule", () => {
    const days = (Date.parse(followHashRule.failsFrom ?? "") - Date.parse("2026-12-04")) / 86_400_000;
    expect(days).toBeGreaterThanOrEqual(RULE_WARN_DAYS);
  });
});
