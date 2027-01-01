// The rule site-check-on on small repositories. The test gives the list of the files to the rule, so no case starts git.
import { gitFixtures } from "@mark1russell7/rigor-testkit/git-fixture";
import { afterAll, describe, expect, it } from "vitest";
import { createContext, defaultOptions, RULES, siteCheckInCi, siteCheckOn, type Rule, type RuleOutcome } from "./index.ts";

const repos = gitFixtures("conventions-site-check-on-");
afterAll(() => repos.remove());

const PIN = "1111111111111111111111111111111111111111";
const CONFIG = ".github/site.json";
const call = (workflow: string): string => `    uses: mark1russell7/template/.github/workflows/${workflow}.yml@${PIN} # main\n`;

/** The files of a repository that deploys a site, and checks it in a job that CI OK needs. */
const DEPLOYS: Readonly<Record<string, string>> = {
  "package.json": '{ "name": "root", "private": true }',
  ".github/workflows/pages.yml": `on:\n  push:\n    branches: [main]\njobs:\n  pages:\n${call("reusable-pages")}`,
  ".github/workflows/ci.yml": `on: pull_request\njobs:\n  site:\n${call("reusable-pages-check")}  ci-ok:\n    name: CI OK\n    needs: [site]\n    runs-on: ubuntu-latest\n`,
};

/** This function gives the outcome of a rule on the files of DEPLOYS and on the text of the site config. */
function outcomeOf(config: string | null, rule: Rule = siteCheckOn, base: Readonly<Record<string, string>> = DEPLOYS): RuleOutcome {
  const root = repos.folder();
  const files = config === null ? base : { ...base, [CONFIG]: config };
  repos.write(root, files);
  return rule.check({ ...createContext(root, { rules: {} }, { env: {} }), gitFiles: () => Object.keys(files) }, defaultOptions(rule));
}

describe("site-check-on", () => {
  it("is a rule of the check, and gives each repository three weeks", () => {
    expect(RULES).toContain(siteCheckOn);
    expect(siteCheckOn.failsFrom).toBe("2027-01-25");
  });

  it("passes a site with its page check on", () => {
    expect(outcomeOf('{ "build": "b", "out": "o", "site-check": true }')).toEqual([]);
  });

  it("finds a site config with no page check, which the rule site-check-in-ci passes", () => {
    const config = '{\n  "build": "b",\n  "out": "o",\n  "site-bar": true\n}\n';
    expect(outcomeOf(config, siteCheckInCi)).toEqual([]);
    expect(outcomeOf(config)).toEqual([{ file: CONFIG, message: `${CONFIG} has no "site-check", so no check of a pull request examines its pages at each width. Set "site-check" to true.` }]);
  });

  it.each(["false", '"true"', "null", "1"])("finds the value %s, with its line", (value) => {
    expect(outcomeOf(`{\n  "build": "b",\n  "site-check": ${value}\n}\n`)).toEqual([
      { file: CONFIG, line: 3, message: `${CONFIG} has "site-check": ${value}, so no check of a pull request examines its pages at each width. Set "site-check" to true.` },
    ]);
  });

  it("examines only a repository that deploys a site and has a site config that it can read", () => {
    const { ".github/workflows/pages.yml": _pages, ...noDeploy } = DEPLOYS;
    expect(outcomeOf("{}", siteCheckOn, noDeploy)).toHaveProperty("skipped", "no workflow deploys a site with the Pages workflow");
    const testSite = { ...DEPLOYS, ".github/workflows/pages.yml": `${DEPLOYS[".github/workflows/pages.yml"]}    with:\n      deploy: false\n` };
    expect(outcomeOf("{}", siteCheckOn, testSite)).toHaveProperty("skipped", "no workflow deploys a site with the Pages workflow");
    expect(outcomeOf(null)).toHaveProperty("skipped", expect.stringContaining("site-check-in-ci"));
    for (const text of ["{", "[]", "null"]) expect(outcomeOf(text)).toHaveProperty("skipped", expect.stringContaining("roadmap-parses"));
    const root = repos.folder();
    repos.write(root, DEPLOYS);
    expect(siteCheckOn.check({ ...createContext(root, { rules: {} }, { env: {} }), gitFiles: () => undefined }, defaultOptions(siteCheckOn))).toHaveProperty("skipped", "the root is not in a git repository");
  });
});
