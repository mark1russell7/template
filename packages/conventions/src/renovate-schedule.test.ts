// The rule renovate-schedule on configs and on fixture repositories: no schedule, one day, other schedules, the preset
// weekly, the places of the config, and the config of the template itself.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gitFixtures } from "@mark1russell7/rigor-testkit/git-fixture";
import { afterAll, describe, expect, it } from "vitest";
import { runChecks, type RuleResult } from "./index.ts";
import { renovateScheduleFault, type RenovateKeys } from "./rules/renovate-schedule.ts";

const repos = gitFixtures("conventions-renovate-schedule-");
afterAll(() => repos.remove());

const ID = "renovate-schedule";
const preset = (name: string): string => `github>owner/template//renovate/${name}`;

/** This function makes a git repository with the files, and gives its root. */
function repository(files: Record<string, string>): string {
  const root = repos.fixture({ "package.json": '{ "name": "one" }\n', ...files });
  repos.stageAll(root);
  return root;
}

function check(root: string, today = "2027-01-11"): RuleResult {
  const result = runChecks({ root, only: [ID], today }).rules[0];
  if (result === undefined) throw new Error("no result");
  return result;
}

const config = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

describe("renovateScheduleFault", () => {
  it.each(["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"])("one morning of the week is correct: %s", (day) => {
    expect(renovateScheduleFault({ extends: [preset("default")], schedule: [`before 6am on ${day}`] })).toBeUndefined();
    expect(renovateScheduleFault({ extends: [preset("base")], schedule: `before 6am on ${day}` })).toBeUndefined();
  });

  it("the shared preset with no schedule is a fault, also with a pin and with one more preset", () => {
    expect(renovateScheduleFault({ extends: [preset("default")] })).toBe("none");
    expect(renovateScheduleFault({ extends: [`${preset("base")}#v1`] })).toBe("none");
    expect(renovateScheduleFault({ extends: [preset("default"), preset("expo")] })).toBe("none");
  });

  it("the preset weekly gives the day", () => {
    expect(renovateScheduleFault({ extends: [preset("default"), preset("weekly")] })).toBeUndefined();
  });

  it.each([[["before 6am"]], [[]], [["before 6am on monday", "before 6am on friday"]], [["at any time"]], [["before 6am on someday"]], [5]])(
    "a schedule of another form is a fault: %j",
    (schedule) => {
      expect(renovateScheduleFault({ extends: [preset("default")], schedule })).toBe("other");
    },
  );

  it("a config with no shared preset is correct", () => {
    for (const value of [{ extends: ["config:recommended"] }, {}, { extends: "x" }, { extends: [preset("automerge")] }]) {
      expect(renovateScheduleFault(value)).toBeUndefined();
    }
  });
});

describe(ID, () => {
  it("reports the line of extends, with a warning before the day and a failure from the day", () => {
    const root = repository({ "renovate.json": config({ $schema: "x", extends: [preset("default")] }) });
    expect(check(root).breaks).toMatchObject([{ file: "renovate.json", line: 3 }]);
    expect(check(root).status).toBe("break");
    expect(check(root, "2027-01-10").status).toBe("warn");
  });

  it("reports the line of a schedule of another form", () => {
    const root = repository({ "renovate.json": config({ extends: ["config:recommended", preset("default")], schedule: ["before 6am"] }) });
    expect(check(root).breaks).toMatchObject([{ file: "renovate.json", line: 6 }]);
  });

  it("reads a config in .github, and only the first config that Renovate finds", () => {
    const bad = config({ extends: [preset("default")] });
    const good = config({ extends: [preset("default")], schedule: ["before 6am on friday"] });
    expect(check(repository({ ".github/renovate.json": bad })).breaks).toMatchObject([{ file: ".github/renovate.json" }]);
    expect(check(repository({ "renovate.json": good, ".github/renovate.json": bad })).status).toBe("pass");
  });

  it("skips a repository with no config, and a config that is not plain JSON", () => {
    expect(check(repository({})).status).toBe("skipped");
    expect(check(repository({ "renovate.json5": "{ extends: [] }" })).status).toBe("skipped");
  });

  it("the config of the template has a day, so a new repository from the stamp starts with one", () => {
    const own = JSON.parse(readFileSync(join(import.meta.dirname, "..", "..", "..", "renovate.json"), "utf8")) as RenovateKeys;
    expect(renovateScheduleFault(own)).toBeUndefined();
  });
});
