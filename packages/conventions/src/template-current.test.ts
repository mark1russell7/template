// The rule template-current, its structural compare and its merge. The texts of the template are made up, and one test reads
// the real files of this clone.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { mergeTemplate, repositoryWorkflow, rootScripts, RULES, runChecks, runFix, TEMPLATE_FILES, templateGaps, templateTexts, type CheckOptions, type RuleResult } from "./index.ts";
import { templateCurrentRule } from "./rules/template-current.ts";
import { TEMPLATE_TEXTS, textsOfClone } from "./template-files.ts";

const temp = mkdtempSync(join(tmpdir(), "conventions-template-current-"));
afterAll(() => rmSync(temp, { recursive: true, force: true }));
let fixtures = 0;

const OLD = "a".repeat(40);
const NEW = "b".repeat(40);
const places = (path: string, template: string, own: string, has?: (file: string) => boolean): string[] => templateGaps(path, template, own, has).map((gap) => `${gap.place} ${gap.state}`);

const WORKFLOW = `name: CI
on:
  push:
    branches: [main]
  pull_request:
  schedule:
    - cron: "17 5 * * 1"
jobs:
  # The shared CI
  ci:
    uses: ./.github/workflows/reusable-ci.yml
  only-here:
    if: github.repository == 'made-up/template'
    runs-on: ubuntu-latest
  site:
    uses: ./.github/workflows/reusable-pages-check.yml
  ci-ok:
    name: CI OK
    needs: [ci, only-here, site]
    timeout-minutes: 10
    runs-on: ubuntu-latest
    steps:
      - if: github.repository == 'made-up/template'
        run: echo template
      - name: Each job passed
        env:
          ALLOW_SKIP: "only-here"
        run: exit 0
`;

/** The same workflow in a repository: pins, its own minute, its own job and its own limits. */
const OWN_WORKFLOW = `name: CI
on:
  push:
    branches: [main]
  pull_request:
    types: [opened, synchronize]
  schedule:
    - cron: "42 5 * * 1"
jobs:
  ci:
    uses: mark1russell7/template/.github/workflows/reusable-ci.yml@${OLD} # main
    with:
      node-version: 24
  own:
    runs-on: ubuntu-latest
  site:
    uses: mark1russell7/template/.github/workflows/reusable-pages-check.yml@${OLD} # main
  ci-ok:
    name: CI OK
    needs: [ci, own, site]
    timeout-minutes: 30
    runs-on: ubuntu-latest
    steps:
      - name: Each job passed
        env:
          ALLOW_SKIP: "own"
        run: exit 0
`;

const CI = ".github/workflows/ci.yml";

describe("templateGaps", () => {
  it("counts no part that the repository adds, and no part of the template only", () => {
    expect(places(CI, WORKFLOW, OWN_WORKFLOW)).toEqual([]);
    expect(places(CI, WORKFLOW, OWN_WORKFLOW.replace(/\n/g, "\r\n"))).toEqual([]);
  });

  it("names the missing trigger, job, need and step of a workflow, and a value that differs", () => {
    const own = OWN_WORKFLOW.replace("  pull_request:\n    types: [opened, synchronize]\n", "")
      .replace(/ {2}site:\n {4}uses: .*\n/, "")
      .replace("[ci, own, site]", "[ci, own]")
      .replace("name: Each job passed", "name: Other")
      .replace("name: CI OK", "name: Summary");
    expect(places(CI, WORKFLOW, own)).toEqual([
      "on.pull_request missing",
      "jobs.site missing",
      "jobs.ci-ok.name differs",
      "jobs.ci-ok.needs[site] missing",
      "jobs.ci-ok.steps[Each job passed] missing",
    ]);
  });

  it("asks for the job of the site only in a repository with the site config", () => {
    const own = OWN_WORKFLOW.replace(/ {2}site:\n {4}uses: .*\n/, "").replace("[ci, own, site]", "[ci, own]");
    expect(places(CI, WORKFLOW, own, (file) => file !== ".github/site.json")).toEqual([]);
    expect(places(CI, WORKFLOW, own, () => true)).toEqual(["jobs.site missing", "jobs.ci-ok.needs[site] missing"]);
  });

  it("does not ask a repository for the limits of the packages of the template", () => {
    const template = JSON.stringify({ apiReport: { uniqueNames: true, undocumented: { "packages/of-the-template": 3 } } });
    expect(templateGaps("package.json", template, "{}", () => false).map((gap) => gap.place)).toEqual(["apiReport"]);
    expect(templateGaps("package.json", template, '{"apiReport":{"uniqueNames":true}}', () => false)).toEqual([]);
    expect(mergeTemplate("package.json", template, "{}", () => false).text).not.toContain("undocumented");
  });

  it("compares the shared scripts of package.json by command, and leaves the versions to the update tools", () => {
    const template = JSON.stringify({ name: "t", packageManager: "pnpm@2.0.0", type: "module", scripts: { test: "pnpm -r run test && pnpm run test:own", "test:own": "node scripts/x.ts", typecheck: "tsc" }, devDependencies: { a: "^2.0.0" }, releaseTrain: { keep: {} } });
    const own = { name: "o", packageManager: "pnpm@1.0.0", type: "module", scripts: { test: "pnpm run first && pnpm -r run test", typecheck: "tsc", package: "template package", template: "template repo" } };
    expect(places("package.json", template, JSON.stringify(own))).toEqual([]);
    expect(places("package.json", template, JSON.stringify({ ...own, scripts: { ...own.scripts, test: "vitest" } }))).toEqual(["scripts.test differs"]);
    expect(places("package.json", template, JSON.stringify({ ...own, type: "commonjs" }))).toEqual(["type differs"]);
  });

  it("compares Markdown by section, with no heading in a code fence", () => {
    const template = "# T\n\nIntro.\n\n## One\n\n- a\n- b\n\n## Two\n\n```sh\n## not a heading\n```\n";
    expect(places("CLAUDE.md", template, "# Own\n\n## Two\n\n```sh\n## not a heading\n```\n\n## One\n\n- a\n- own\n- b\n")).toEqual([]);
    expect(places("CLAUDE.md", template, "# Own\n\n## One\n\n- a\n")).toEqual(["## One differs", "## Two missing"]);
  });

  it("closes a code fence only at a mark with no text after it, so a lone mark does not turn each later block over", () => {
    const template = "## One\n\n- a\n\n## Two\n\n- b\n";
    expect(places("CLAUDE.md", template, "```\n\n```sh\n## not a heading\n```\n\n## One\n\n- a\n\n## Two\n\n- b\n")).toEqual([]);
    expect(places("CLAUDE.md", template, "````md\n```\n## not a heading\n```\n````\n\n## One\n\n- a\n\n## Two\n\n- b\n")).toEqual([]);
  });

  it("compares a pattern file by line and each other file by its text", () => {
    expect(places(".gitignore", "# note\ndist/\nbuild/\n", "own/\nbuild/\n")).toEqual(["dist/ missing"]);
    expect(places("LICENSE", "MIT\n", "MIT")).toEqual([]);
    expect(places("LICENSE", "MIT\n", "ISC\n")).toEqual(["the text differs"]);
  });
});

describe("mergeTemplate", () => {
  it("adds the missing job with its comment and the pin of the file, and the entry of needs", () => {
    const own = OWN_WORKFLOW.replace(/ {2}ci:\n {4}uses: .*\n {4}with:\n.*\n/, "").replace("[ci, own, site]", "[own, site]");
    const { text, left } = mergeTemplate(CI, WORKFLOW, own);
    expect(left).toEqual([]);
    expect(text).toContain(`reusable-ci.yml@${OLD} # main`);
    expect(text).toContain("# The shared CI");
    expect(text).toMatch(/needs: \[own, site, ci\]/);
    expect(text).not.toContain("only-here");
  });

  it("changes no workflow with a value that differs, because a new condition can read a job that is not in needs", () => {
    const own = OWN_WORKFLOW.replace("name: CI OK", "name: Summary").replace("  pull_request:\n    types: [opened, synchronize]\n", "");
    const { text, left } = mergeTemplate(CI, WORKFLOW, own);
    expect(text).toBe(own);
    expect(left.map((gap) => gap.place)).toEqual(["on.pull_request", "jobs.ci-ok.name"]);
  });

  it("changes no workflow with no pin of the template", () => {
    const own = "name: CI\non:\n  push:\njobs: {}\n";
    expect(mergeTemplate(CI, WORKFLOW, own).text).toBe(own);
  });

  it("puts a new section after the section that comes before it in the template, and keeps the lines of the repository", () => {
    const { text, left } = mergeTemplate("CLAUDE.md", "# T\n\n## One\n\n- a\n\n## Two\n\n- b\n\n## Three\n\n- c\n", "# Own\n\nOwn text.\n\n## One\n\n- a\n- own\n\n## Three\n\n- c\n");
    expect(text).toBe("# Own\n\nOwn text.\n\n## One\n\n- a\n- own\n\n## Two\n\n- b\n\n## Three\n\n- c\n");
    expect(left).toEqual([]);
  });

  it("closes an open code fence before a new section, so the section is not a part of the code", () => {
    const template = "# T\n\n## One\n\n```sh\na\n```\n\n## Two\n\n- b\n";
    const { text } = mergeTemplate("CLAUDE.md", template, "# Own\n\n## One\n\n```sh\na\n");
    expect(text).toBe("# Own\n\n## One\n\n```sh\na\n```\n\n## Two\n\n- b\n");
    expect(mergeTemplate("CLAUDE.md", template, text).text).toBe(text);
  });

  it("puts a new pattern before a later exception of the repository, so the exception keeps its effect", () => {
    expect(mergeTemplate(".gitignore", "/*.md\n!/CLAUDE.md\n", "!/CLAUDE.md\n!/OWN.md\n").text).toBe("/*.md\n!/CLAUDE.md\n!/OWN.md\n");
  });

  it("keeps the line ends of the repository", () => {
    expect(mergeTemplate(".gitignore", "a/\nb/\n", "a/\r\n").text).toBe("a/\r\nb/\r\n");
  });

  it("leaves a value that differs, and does not write over a choice of the repository", () => {
    const { text, left } = mergeTemplate("renovate.json", '{"extends":["x"],"a":1}', '{"extends":["y"],"a":2}');
    expect(JSON.parse(text)).toEqual({ extends: ["y", "x"], a: 2 });
    expect(left).toEqual([{ place: "a", state: "differs" }]);
  });

  it("gives a text that a second merge does not change, with no missing part, for each file of the template and each cut of it", () => {
    for (const [path, template] of Object.entries(templateTexts())) {
      const lines = template.split("\n");
      for (const [from, to] of [[0, 0], [Math.floor(lines.length / 3), Math.floor(lines.length / 2)], [Math.floor(lines.length / 2), lines.length]] as const) {
        const own = [...lines.slice(0, from), ...lines.slice(to)].join("\n");
        let first;
        try {
          first = mergeTemplate(path, template, own);
        } catch {
          continue; // The cut gives a text that does not parse
        }
        expect(mergeTemplate(path, template, first.text).text, `${path} ${String(from)}-${String(to)}`).toBe(first.text);
        if (path.endsWith(".md")) expect(first.left.filter((gap) => gap.state === "missing"), path).toEqual([]);
      }
    }
  });
});

describe("the texts of the template", () => {
  const clone = resolve(import.meta.dirname, "..", "..", "..");

  it("come from the clone in the source, and from the file of the build in the npm package", () => {
    expect(Object.keys(templateTexts())).toEqual([...TEMPLATE_FILES]);
    expect(templateTexts()).toEqual(textsOfClone(clone));
    const built = join(temp, "build");
    mkdirSync(built);
    writeFileSync(join(built, TEMPLATE_TEXTS), JSON.stringify({ LICENSE: "made up" }));
    expect(templateTexts(built)).toEqual({ LICENSE: "made up" });
  });

  it("drop a root script that names a path or a package of the template", () => {
    const { scripts } = JSON.parse(readFileSync(join(clone, "package.json"), "utf8")) as { scripts: Record<string, string> };
    expect(Object.keys(rootScripts(scripts))).not.toContain("build:actions");
    expect(Object.values(rootScripts(scripts)).filter((command) => /scripts\/|@mark1russell7\//.test(command))).toEqual([]);
  });
});

describe("the rule template-current", () => {
  const texts = { [CI]: WORKFLOW, "CLAUDE.md": "# T\n\n## One\n\n- a\n", ".gitignore": "dist/\n" };
  const rule = templateCurrentRule(() => texts);

  function repository(files: Record<string, string>, conventions: object = {}, name = "own-monorepo"): CheckOptions {
    const root = join(temp, String(fixtures++));
    const all = { "package.json": JSON.stringify({ name, private: true, conventions: { rules: conventions } }), "pnpm-workspace.yaml": "packages: []\n", ...files };
    for (const [file, text] of Object.entries(all)) {
      mkdirSync(dirname(join(root, file)), { recursive: true });
      writeFileSync(join(root, file), text);
    }
    return { root, rules: [rule], today: "2027-06-01" };
  }
  const result = (options: CheckOptions): RuleResult => {
    const [first] = runChecks(options).rules;
    if (first === undefined) throw new Error("no result");
    return first;
  };

  it("is in the list of the rules, and it skips the template", () => {
    expect(RULES.map((item) => item.id)).toContain("template-current");
    expect(result(repository({}, {}, "template-monorepo")).status).toBe("skipped");
  });

  it("passes a repository with each part", () => {
    expect(result(repository({ [CI]: OWN_WORKFLOW, "CLAUDE.md": "## One\n- a\n- own\n", ".gitignore": "dist/\nown/\n" })).status).toBe("pass");
  });

  it("only warns of a missing file and a missing part, and the fix adds them with the pin of the repository", () => {
    const options = repository({ [CI]: OWN_WORKFLOW.replaceAll(OLD, NEW).replace(/ {2}ci:\n {4}uses: .*\n {4}with:\n.*\n/, "").replace("[ci, own, site]", "[own, site]"), ".gitignore": "own/\n" });
    const before = result(options);
    expect(before.status).toBe("warn");
    expect(before.breaks.map((item) => item.file)).toEqual([CI, "CLAUDE.md", ".gitignore"]);
    expect(before.breaks[0]?.message).toContain("jobs.ci");
    expect(runFix(options).changed).toEqual([CI, "CLAUDE.md", ".gitignore"]);
    expect(result(options).status).toBe("pass");
    expect(readFileSync(join(options.root, CI), "utf8")).toContain(`reusable-ci.yml@${NEW} # main`);
  });

  it("does not count a place that the option own names, with each place under it, and gives no edit for that file", () => {
    const files = { [CI]: OWN_WORKFLOW, "CLAUDE.md": "# Own\n", ".gitignore": "own/\n" };
    const own = (...entries: string[]): RuleResult => result(repository(files, { "template-current": { own: entries, reason: "A made-up choice." } }));
    expect(own().breaks.map((item) => item.file)).toEqual(["CLAUDE.md", ".gitignore"]);
    expect(own("CLAUDE.md", ".gitignore#dist/").breaks).toEqual([]);
    const other = own("CLAUDE.md### Other", ".gitignore");
    expect(other.breaks.map((item) => [item.file, item.edits?.length ?? 0])).toEqual([["CLAUDE.md", 0]]);
  });

  it("gives a break for a file that does not parse", () => {
    const broken = result(repository({ [CI]: "jobs: [\n", "CLAUDE.md": "## One\n- a\n", ".gitignore": "dist/\n" }));
    expect(broken.breaks.map((item) => item.message).join()).toMatch(/does not parse/);
  });
});

describe("repositoryWorkflow", () => {
  const job = (...steps: string[]): string => ["jobs:", "  a:", "    steps:", ...steps, "  b:", "    uses: ./.github/workflows/reusable-ci.yml", ""].join("\n");
  const ONLY = "      - if: github.repository == 'made-up/template'";
  const KEPT = "      - run: echo kept # a comment";
  const pinned = (text: string): string => text.replace("./.github/workflows/reusable-ci.yml", `mark1russell7/template/.github/workflows/reusable-ci.yml@${NEW} # main`);

  it("removes a step of the template with the comments above it, and pins the rest", () => {
    const text = job("      # The first comment", "", "      # A second comment", ONLY, "        run: |", "          echo one", "", "          echo two", "      # The comment of the kept step", KEPT);
    expect(repositoryWorkflow(text, NEW)).toBe(pinned(job("      # The first comment", "", "      # The comment of the kept step", KEPT)));
  });

  it("removes a step at each place: the first, the middle and the last, also two in a row", () => {
    const step = [ONLY, "        uses: actions/checkout@v6 # v6", "        with:", "          path: x # the end"];
    for (const steps of [[...step, KEPT], [KEPT, ...step], [KEPT, ...step, ...step, KEPT], ["      - name: Named", "        if: github.repository == 'made-up/template' && always()", "        run: echo x", KEPT]])
      expect(repositoryWorkflow(job(...steps), NEW)).toBe(pinned(job(...steps.filter((line) => line === KEPT))));
  });

  it("keeps a step with a different condition, a script that has the text, and the line ends", () => {
    const text = job("      - if: github.repository != 'made-up/template'", "        run: |", "          - if: github.repository == 'made-up/template'", KEPT);
    expect(repositoryWorkflow(text, NEW)).toBe(pinned(text));
    const crlf = job(ONLY, "        run: echo x", KEPT).replaceAll("\n", "\r\n");
    expect(repositoryWorkflow(crlf, NEW)).toBe(pinned(job(KEPT)).replaceAll("\n", "\r\n"));
  });

  it("keeps the last line of the script above, also when the line starts with a number sign", () => {
    const script = ["      - run: |", "          echo one", "          # a line of the script"];
    expect(repositoryWorkflow(job(...script, "      # The comment of the step", ONLY, "        run: echo x"), NEW)).toBe(pinned(job(...script)));
  });

  it("keeps the steps of a job that has only steps of the template, because a job with no step does not start", () => {
    const text = job(ONLY, "        run: echo x", ONLY, "        run: echo y");
    expect(repositoryWorkflow(text, NEW)).toBe(pinned(text));
  });

  it("changes no job of a file of the template, and leaves no gap", () => {
    for (const [path, text] of Object.entries(templateTexts()).filter(([file]) => file.startsWith(".github/workflows/"))) {
      const own = repositoryWorkflow(text, NEW);
      expect(templateGaps(path, text, own), path).toEqual([]);
      expect(own, path).not.toMatch(/^ +- if: github\.repository == /mu);
    }
  });
});
