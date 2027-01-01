// The rule network-step-limit: the reader of the commands, the forms of a limit, and the count that only goes down.
import { gitFixtures } from "@mark1russell7/rigor-testkit/git-fixture";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { runChecks, runFix, type FixResult, type RuleResult } from "./index.ts";
import { NETWORK_STEP_COUNTS } from "./network-step-counts.ts";
import { fixableBreaks, NETWORK_LIMIT_DAY, SITE_SECONDS, countBreak, networkBreaks, networkStepLimit, unlimitedCommands, withSiteLimits } from "./rules/network-step-limit.ts";
import { shellScript } from "./shell-commands.ts";

const repos = gitFixtures("conventions-network-");
afterAll(() => repos.remove());

/** This function gives a workflow with one job and the steps. */
const workflow = (...steps: readonly string[]): string => ["on: push", "jobs:", "  a:", "    runs-on: ubuntu-latest", "    steps:", ...steps, ""].join("\n");

describe("unlimitedCommands", () => {
  it("names the install that held a job of systems for 45 minutes", () => {
    expect(unlimitedCommands("sudo apt-get update\nsudo apt-get install -y conntrack")).toEqual(["apt-get update", "apt-get install"]);
  });

  it.each([
    ["curl -fsSL https://a.test -o a", "curl"],
    ["curl --connect-timeout 5 --retry 3 --retry-max-time 60 https://a.test", "curl"],
    ["curl --max-time 0 https://a.test", "curl"],
    ["curl -o m 10 https://a.test", "curl"],
    ["wget -q https://a.test", "wget"],
    ["wget --tries=3 https://a.test", "wget"],
    ["docker pull alpine", "docker pull"],
    ["docker --context c image pull alpine", "docker image pull"],
    ["DEBIAN_FRONTEND=noninteractive sudo -E apt-get -qq -o Acquire::Retries=3 install jq", "apt-get install"],
    ["apt install jq", "apt install"],
    ["timeout 0 docker pull alpine", "docker pull"],
    ["if ! /usr/bin/curl -s https://a.test; then exit 1; fi", "curl"],
    ['body="$(curl -s https://a.test | jq .)"', "curl"],
    ["body=`curl -s https://a.test`", "curl"],
    ["curl -s https://a.test \\\n  -o a", "curl"],
    ["bash -c 'curl -s https://a.test'", "curl"],
    ["retry() { \"$@\" || \"$@\"; }\nretry 3 curl -s https://a.test", "curl"],
    ["cat <<EOF\na text\nEOF\ncurl -s https://a.test", "curl"],
    ["echo 'a # b' ${{ inputs.a }} && curl -s https://a.test", "curl"],
  ])("%j has no limit", (script, name) => {
    expect(unlimitedCommands(script)).toEqual([name]);
  });

  it.each([
    ["curl --max-time 20 https://a.test"],
    ["curl --max-time=20 https://a.test"],
    ["curl -m 20 https://a.test"],
    ["curl -fsSLm20 https://a.test"],
    ["curl -s https://a.test \\\n  --max-time 20"],
    ["wget --timeout=20 https://a.test"],
    ["wget -qT 20 https://a.test"],
    ["timeout 60 docker pull alpine"],
    ['timeout -k 10 "$LIMIT" docker pull alpine'],
    ["sudo timeout --kill-after=10 240 apt-get update"],
    ["timeout 60 bash -c 'curl -s https://a.test'"],
    ['options=(--silent --max-time 20)\ncurl "${options[@]}" https://a.test'],
    ["options='--silent --max-time 20'\ncurl $options https://a.test"],
    ['get() { curl "$@"; }\nget --max-time 5 https://a.test'],
  ])("%j has a limit", (script) => {
    expect(unlimitedCommands(script)).toEqual([]);
  });

  it.each([
    ["# curl https://a.test"],
    ["echo 'curl https://a.test'"],
    ['echo "docker pull alpine"'],
    ["printf '%s\\n' 'one\ncurl https://a.test\n'"],
    ["cat <<'EOF' > a.sh\ncurl https://a.test\nEOF"],
    ["cat <<-EOF\n\tcurl https://a.test\n\tEOF"],
    ["command -v curl"],
    ["curl --version"],
    ["sudo apt-get clean && apt-get check"],
    ["sudo apt-get --yes remove curl wget"],
    ["packages=(curl wget)"],
    ["docker run --rm alpine true"],
    ["ls /etc/apt"],
    [""],
  ])("%j starts no network command", (script) => {
    expect(unlimitedCommands(script)).toEqual([]);
  });

  it("reads an option from a variable of the step", () => {
    expect(unlimitedCommands("curl $OPTIONS https://a.test", { OPTIONS: "-s -m 20" })).toEqual([]);
    expect(unlimitedCommands("curl $OPTIONS https://a.test", { OPTIONS: "-s" })).toEqual(["curl"]);
  });
});

describe("shellScript", () => {
  it("ends at the end of a text with a quote, a substitution or a here-document that does not close", () => {
    for (const text of ['echo "a $(b', "echo 'a", "a `b", "cat <<EOF\na", "a ${b", "a ${{ b", "a; a=(b", "a \\", "a <<"]) expect(shellScript(text).commands.length).toBeGreaterThan(0);
  });
});

describe("networkBreaks", () => {
  it("names the file, the line, the step and the command", () => {
    const text = workflow("      - name: Get it", "        run: curl -s https://a.test", "      - run: |", "          docker pull alpine", "          echo done");
    expect(networkBreaks(".github/workflows/ci.yml", text)).toEqual([
      { file: ".github/workflows/ci.yml", line: 6, message: '.github/workflows/ci.yml:6: the step "Get it" starts `curl` with no time limit.' },
      { file: ".github/workflows/ci.yml", line: 8, message: '.github/workflows/ci.yml:8: the step "docker pull alpine" starts `docker pull` with no time limit.' },
    ]);
  });

  it("takes the limit of the step, and not the limit of the job", () => {
    const step = "      - run: docker pull alpine";
    expect(networkBreaks(".github/workflows/ci.yml", workflow(step, "        timeout-minutes: 5"))).toEqual([]);
    expect(networkBreaks(".github/workflows/ci.yml", workflow(step).replace("    steps:", "    timeout-minutes: 5\n    steps:"))).toHaveLength(1);
  });

  it("reads the steps of a composite action", () => {
    const text = ["name: a", "description: a", "runs:", "  using: composite", "  steps:", "    - shell: bash", "      run: sudo apt-get update", ""].join("\n");
    expect(networkBreaks("tools/get/action.yml", text).map((item) => item.line)).toEqual([6]);
  });
});

describe("the count only goes down", () => {
  it("fails for more and for fewer commands than the count of the package", () => {
    expect(countBreak(3, -1, 3)).toBeUndefined();
    expect(countBreak(4, -1, 3)?.message).toContain("more than the baseline 3");
    expect(countBreak(2, -1, 3)?.message).toContain("Set the option baseline to 2");
  });

  it("takes a lower baseline, and refuses a baseline above the count of the package", () => {
    expect(countBreak(2, 2, 3)).toBeUndefined();
    expect(countBreak(3, 2, 3)?.message).toContain("more than the baseline 2");
    expect(countBreak(4, 4, 3)?.message).toContain("The count only goes down");
  });

  it("gives no lower baseline while a file does not parse", () => {
    expect(countBreak(0, -1, 3, false)).toBeUndefined();
    expect(countBreak(4, -1, 3, false)?.message).toContain("more than the baseline 3");
  });

  it("gives another repository the count 0 or its option", () => {
    expect(countBreak(0, -1, undefined)).toBeUndefined();
    expect(countBreak(1, -1, undefined)?.message).toContain("more than the baseline 0");
    expect(countBreak(5, 5, undefined)).toBeUndefined();
  });

  it("has a whole number for each public repository", () => {
    const entries = Object.entries(NETWORK_STEP_COUNTS);
    expect(entries.length).toBeGreaterThan(0);
    expect(entries.filter(([name, count]) => !/^[\w.-]+\/[\w.-]+$/.test(name) || !Number.isInteger(count) || count < 0)).toEqual([]);
  });
});

describe("the rule network-step-limit", () => {
  const config = (baseline: number): string => `${JSON.stringify({ name: "one", conventions: { rules: { [networkStepLimit.id]: { baseline, reason: "A test." } } } })}\n`;
  const root = repos.folder();
  repos.write(root, { "package.json": '{ "name": "one" }\n', ".github/workflows/ci.yml": workflow("      - run: curl -s https://a.test") });
  repos.stageAll(root);
  const result = (today: string): RuleResult | undefined => runChecks({ root, only: [networkStepLimit.id], today, env: { GITHUB_REPOSITORY: "o/new" } }).rules[0];

  it("warns before its day, and fails on a new command from its day", () => {
    expect(result("2027-01-17")?.status).toBe("warn");
    const failed = result(NETWORK_LIMIT_DAY);
    expect(failed?.status).toBe("break");
    expect(failed?.breaks.map((item) => item.file)).toEqual([".github/workflows/ci.yml", "package.json"]);
  });

  it("names each command of today as a warning when the count is the baseline", () => {
    repos.write(root, { "package.json": config(1) });
    const same = result(NETWORK_LIMIT_DAY);
    expect(same?.status).toBe("warn");
    expect(same?.breaks).toHaveLength(1);
    expect(same?.note).toContain("The count 1 is the baseline.");
  });

  it("asks for the lower baseline after a fix, but not when a file does not parse", () => {
    repos.write(root, { "package.json": config(1), ".github/workflows/ci.yml": workflow("      - run: curl -m 20 https://a.test") });
    expect(result(NETWORK_LIMIT_DAY)?.breaks.map((item) => item.message)).toEqual([expect.stringContaining("Set the option baseline to 0")]);
    repos.write(root, { ".github/workflows/ci.yml": "on: push\njobs: [\n" });
    expect(result(NETWORK_LIMIT_DAY)?.status).toBe("pass");
  });
});

/** The step that 18 public repositories have in their pages.yml, with two of its requests. */
const siteStep = [
  "      - name: The site has its pages",
  "        env:",
  "          SITE: ${{ needs.pages.outputs.page-url || 'https://a.test/' }}",
  "        run: |",
  '          for f in "" status/; do',
  '            if curl -fsS -o /dev/null "${SITE%/}/$f"; then echo "The site has /$f."; fi',
  "          done",
  '          curl -fsS "$SITE/data/status.json" | jq .',
];

describe("conventions fix of network-step-limit", () => {
  const FILE = ".github/workflows/pages.yml";

  it("gives a limit to each request of a deployed site, and changes no other text", () => {
    const text = workflow(...siteStep);
    const after = withSiteLimits(FILE, text);
    expect(networkBreaks(FILE, text)).toHaveLength(2);
    expect(networkBreaks(FILE, after)).toEqual([]);
    expect(after.replaceAll(`curl --max-time ${String(SITE_SECONDS)}`, "curl")).toBe(text);
  });

  it.each([
    ["a comment", '          # curl "$SITE" gives the page'],
    ["a text", "          echo 'curl \"$SITE\"'"],
    ["a request with a limit", '          curl -m 5 "$SITE"'],
    ["another server", '          curl -s https://b.test; echo "$SITE"'],
    ["another variable", '          curl -s "$SITES"'],
  ])("does not change %s", (_name, line) => {
    const text = workflow(...siteStep.slice(0, 4), line);
    expect(withSiteLimits(FILE, text)).toBe(text);
  });

  it("does not change the same variable in a step where it is not the address of the site", () => {
    const text = workflow("      - env:", "          SITE: https://b.test", '        run: curl -s "$SITE"', ...siteStep.slice(0, 4), "          true");
    expect(withSiteLimits(FILE, text)).toBe(text);
  });

  const root = repos.folder();
  repos.write(root, { "package.json": "{}", [FILE]: "" });
  repos.stageAll(root);

  /** This function starts the fix in a repository with the workflow and the package.json. `repository` gives the count of the package. */
  const fix = (repository: string, manifest: string, text: string): { readonly fixed: FixResult; readonly read: (file: string) => string } => {
    repos.write(root, { "package.json": manifest, [FILE]: text });
    const fixed = runFix({ root, only: [networkStepLimit.id], today: NETWORK_LIMIT_DAY, env: { GITHUB_REPOSITORY: repository } });
    return { fixed, read: (file) => readFileSync(join(root, file), "utf8") };
  };

  it("lowers the baseline to the new count, so the check passes after the fix", () => {
    const [repository] = Object.entries(NETWORK_STEP_COUNTS).find(([, count]) => count === 3) ?? [""];
    const { fixed, read } = fix(repository, '{\n  "name": "one",\n  "files": ["a", "b"]\n}\n', workflow(...siteStep, "      - run: docker pull alpine"));
    expect(fixed.result.failed).toBe(false);
    expect(fixed.changed).toEqual([FILE, "package.json"]);
    expect(read("package.json")).toBe(`{
  "name": "one",
  "files": ["a", "b"],
  "conventions": {
    "rules": {
      "network-step-limit": {
        "baseline": 1,
        "reason": "The count of the network commands that still have no time limit. It only goes down."
      }
    }
  }
}
`);
  });

  it("changes only the baseline of an entry, and the reason that an earlier fix wrote", () => {
    const manifest = (baseline: number, reason: string): string => JSON.stringify({ conventions: { rules: { [networkStepLimit.id]: { baseline, reason } } } }, null, 2);
    const own = fix("o/new", manifest(2, "Two old steps."), workflow(...siteStep));
    expect(own.read("package.json")).toBe(manifest(0, "Two old steps."));
    const earlier = fix("o/new", manifest(2, "The count of the network commands that still have no time limit. It only goes down."), workflow(...siteStep));
    expect(earlier.read("package.json")).toBe(manifest(0, "Each network command of a step has a time limit."));
  });

  it("offers no fix for a command that the fix does not change", () => {
    const steps = fixableBreaks(FILE, workflow(...siteStep, "      - run: docker pull alpine"));
    expect(steps.map((item) => [/starts `([^`]+)`/.exec(item.message)?.[1], item.edits !== undefined])).toEqual([["curl", true], ["curl", true], ["docker pull", false]]);
  });

  it("raises no baseline for a new command", () => {
    const { fixed } = fix("o/new", '{ "name": "one" }\n', workflow("      - run: docker pull alpine"));
    expect(fixed.changed).toEqual([]);
    expect(fixed.result.failed).toBe(true);
  });
});
