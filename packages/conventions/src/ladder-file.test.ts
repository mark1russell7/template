// The rule ladder-file on fixture repositories: the ladder file of a product, its format and its test.
import { gitFixtures } from "@mark1russell7/rigor-testkit/git-fixture";
import { afterAll, describe, expect, it } from "vitest";
import { breaksOnFiles, type Files } from "../test/rule-on-files.ts";
import { ladderFile, type Options } from "./index.ts";

const repos = gitFixtures("conventions-ladder-file-");
afterAll(() => repos.remove());

const FILE = "ladders/packing.json";
const LADDER = JSON.stringify({
  format: "rigor-ladder/1",
  subject: "packing",
  dimensions: [{ name: "nodes", describe: "One rectangle to place" }],
  rungs: [{ name: "1", at: { nodes: 1 }, budgets: [{ kind: "rate", measure: "failed placements", limit: 0.01 }], test: "ladder.test.ts" }],
});
const TEST = `import { checkLadder } from "@mark1russell7/rigor-bench";\nimport ladder from "../${FILE}";\nexpect(checkLadder(ladder)).toEqual([]);\n`;

/** This function gives the messages of the breaks of a repository. */
const messages = (files: Files, options: Options = {}, repository = "metrograph-labs/packing"): string[] =>
  breaksOnFiles(repos, ladderFile, { name: "packing" }, files, options, repository).map((each) => each.message);

describe("the rule ladder-file", () => {
  it("passes a product with a ladder and its test", () => {
    expect(messages({ [FILE]: LADDER, "src/ladder.test.ts": TEST })).toEqual([]);
  });

  it("breaks a product with no ladder", () => {
    expect(messages({ "src/ladder.test.ts": TEST })).toEqual(["The ladder file ladders/packing.json does not exist."]);
  });

  it.each([
    ["{", "is not JSON"],
    ["[]", 'does not have the format "rigor-ladder/1"'],
    [LADDER.replace("rigor-ladder/1", "rigor-ladder/2"), 'does not have the format "rigor-ladder/1"'],
    ['{"format":"rigor-ladder/1","dimensions":[],"rungs":[1]}', "has no dimensions"],
    ['{"format":"rigor-ladder/1","dimensions":[1]}', "has no rungs"],
  ])("breaks the ladder %j", (text, problem) => {
    expect(messages({ [FILE]: text, "src/ladder.test.ts": TEST })).toEqual([`The ladder file ladders/packing.json ${problem}.`]);
  });

  it.each([
    ["no test", {}],
    ["a test that does not name the file", { "src/ladder.test.ts": TEST.replaceAll(FILE, "ladders/other.json") }],
    ["a test with no call of checkLadder", { "src/ladder.test.ts": TEST.replaceAll("checkLadder", "readLadder") }],
    ["a test with a local checkLadder", { "src/ladder.test.ts": TEST.replace("@mark1russell7/rigor-bench", "./check.ts") }],
    ["the check in a source file", { "src/ladder.ts": TEST }],
  ])("breaks a ladder with %s", (_name, files) => {
    expect(messages({ [FILE]: LADDER, ...files })).toEqual(["No test names ladders/packing.json and calls checkLadder of @mark1russell7/rigor-bench, so nothing holds the form of the ladder."]);
  });

  it("asks for each file of a repository with two products, and for the files of the option", () => {
    expect(messages({}, { files: ["ladders/more.json"] }, "Metrograph-Labs/Systems")).toEqual([
      "The ladder file ladders/tenants.json does not exist.",
      "The ladder file ladders/service.json does not exist.",
      "The ladder file ladders/more.json does not exist.",
    ]);
  });

  it("drops a known file, and breaks a known file that passes", () => {
    expect(messages({}, { known: [`${FILE} ITEM-1`] })).toEqual([]);
    expect(messages({ [FILE]: LADDER, "src/ladder.test.ts": TEST }, { known: [`${FILE} ITEM-1`] })).toEqual(["ladders/packing.json now passes ladder-file. Remove its entry from ladder-file.known, and close ITEM-1."]);
  });

  it("does not examine another repository", () => {
    expect(() => messages({}, {}, "someone/else")).toThrow("the list of ladders does not name this repository");
  });
});
