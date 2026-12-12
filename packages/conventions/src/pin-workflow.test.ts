import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { pinWorkflow } from "./index.ts";

const A = "a".repeat(40);
const B = "b".repeat(40);
const C = "0123456789abcdef0123456789abcdef01234567";

/** The workflow texts of the relations: local paths, old pins, comments, other local paths, and the indent forms. */
const TEXTS: readonly string[] = [
  `      - uses: ./.github/actions/setup\n    uses: mark1russell7/template/.github/workflows/reusable-ci.yml@${B} # main\n    # uses: ./.github/actions/not-this\n`,
  "jobs:\n  a:\n    uses: ./.github/workflows/reusable-lockfile.yml\n  b:\n    uses: ./.github/workflows/local.yml\n",
  "steps:\n  - uses: ./.github/actions/pnpm-install # a comment\n  - uses: actions/checkout@v6\n  -   uses:   ./.github/actions/setup-pnpm\n",
  "steps:\n  - run: echo ./.github/actions/setup\n",
];

describe("pinWorkflow", () => {
  it("pins a local path and moves an old pin", () => {
    const text = TEXTS[0] ?? "";
    expect(pinWorkflow(text, A)).toBe(
      `      - uses: mark1russell7/template/.github/actions/setup@${A} # main\n    uses: mark1russell7/template/.github/workflows/reusable-ci.yml@${A} # main\n    # uses: ./.github/actions/not-this\n`,
    );
  });

  it("keeps a local path that is not a shared workflow or action", () => {
    const text = TEXTS[1] ?? "";
    expect(pinWorkflow(text, A)).toBe(`jobs:\n  a:\n    uses: mark1russell7/template/.github/workflows/reusable-lockfile.yml@${A} # main\n  b:\n    uses: ./.github/workflows/local.yml\n`);
  });

  it("gives the same text for a second pin to the same commit, and moves each pin to a new commit", () => {
    for (const text of TEXTS) {
      for (const [first, second] of [
        [A, B],
        [B, C],
        [C, A],
      ] as const) {
        const once = pinWorkflow(text, first);
        expect(pinWorkflow(once, first)).toBe(once);
        expect(pinWorkflow(once, second)).toBe(pinWorkflow(text, second));
        expect(once.split("\n")).toHaveLength(text.split("\n").length);
      }
    }
  });

  it("gives the caller of the shared lockfile workflow from the lockfile.yml of the template", () => {
    const text = readFileSync(new URL("../../../.github/workflows/lockfile.yml", import.meta.url), "utf8");
    const pinned = pinWorkflow(text, C);
    expect(pinned).toContain(`    uses: mark1russell7/template/.github/workflows/reusable-lockfile.yml@${C} # main\n`);
    expect(pinned.split("\n").filter((line) => !line.trimStart().startsWith("#") && line.includes("./.github/"))).toEqual([]);
  });

  it("pins to the template of another account, and moves only the pins of that account", () => {
    const text = `    uses: ./.github/workflows/reusable-lockfile.yml\n    uses: example-owner/template/.github/actions/setup@${B}\n    uses: mark1russell7/template/.github/actions/setup@${B} # main\n`;
    expect(pinWorkflow(text, A, "example-owner")).toBe(
      `    uses: example-owner/template/.github/workflows/reusable-lockfile.yml@${A} # main\n    uses: example-owner/template/.github/actions/setup@${A} # main\n    uses: mark1russell7/template/.github/actions/setup@${B} # main\n`,
    );
    expect(pinWorkflow(text, A)).toBe(pinWorkflow(text, A, "mark1russell7"));
  });

  it("refuses a commit that is not a full commit id", () => {
    for (const sha of ["main", A.slice(0, 7), A.toUpperCase(), `${A}0`, ""]) {
      expect(() => pinWorkflow(TEXTS[1] ?? "", sha)).toThrow(/is not a full commit id/);
    }
  });
});
