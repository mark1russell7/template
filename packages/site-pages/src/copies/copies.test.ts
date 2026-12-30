import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { copiesTable, sharedRules, siteCopies, styleRules } from "./copies.ts";

const SHARED = sharedRules({
  react: `.sp-cards { display: grid; gap: var(--space-6, 1.5rem); margin: 0; padding: 0; list-style: none; }
.sp-code__copy { color: var(--ink, #1f2328); font: inherit; }`,
  base: `@layer sp-base { .visually-hidden { position: absolute; width: 1px; height: 1px; } }`,
});

let site = "";
beforeEach(() => {
  site = mkdtempSync(join(tmpdir(), "copies-"));
  mkdirSync(join(site, "app"));
});
afterEach(() => {
  rmSync(site, { recursive: true, force: true });
});

describe("styleRules", () => {
  it("gives each rule with its at-rules, its declarations in one form and its size", () => {
    const rule = ".a,\n    .b { color:  var(--ink, rgb(0 0 0)); --x: 1 }";
    const css = `/* a { b: c; } */\n@layer base {\n  @media (min-width: 48rem) {\n    ${rule}\n  }\n}\n@keyframes k { from { color: red; } }`;
    expect(styleRules(css)).toEqual([
      { selector: ".a, .b", context: "@media (min-width: 48rem)", declarations: ["color:var(--ink)", "--x"], bytes: rule.length, lines: [4, 5] },
    ]);
  });
});

describe("siteCopies", () => {
  it("finds a component and its CSS module by the name of the role", () => {
    writeFileSync(join(site, "app", "SiteHeader.tsx"), "export {};\n");
    writeFileSync(join(site, "app", "SiteHeader.module.css"), ".x { top: 0; }\n");
    writeFileSync(join(site, "app", "SiteHeader.test.tsx"), "export {};\n");
    expect(siteCopies(site, SHARED)).toEqual([
      { kind: "rule", by: "name", file: "app/SiteHeader.module.css", name: ".x", part: "head", bytes: 14, lines: [1, 1] },
      { kind: "component", by: "name", file: "app/SiteHeader.tsx", name: "SiteHeader", part: "head", bytes: 11, lines: [1, 1] },
    ]);
  });

  it("finds a copy with a new name by its declarations", () => {
    writeFileSync(join(site, "a.css"), ".tiles { list-style: none; margin: 0; display: grid; gap: var(--space-6); color: red; }");
    expect(siteCopies(site, SHARED)).toMatchObject([{ by: "declarations", name: ".tiles", part: "cards" }]);
  });

  it("does not report a rule with only two equal declarations", () => {
    writeFileSync(join(site, "a.css"), ".note { color: var(--ink); font: inherit; }");
    expect(siteCopies(site, SHARED)).toEqual([]);
  });

  it("does not report a rule with most of its declarations of its own", () => {
    writeFileSync(join(site, "a.css"), ".chart { display: grid; margin: 0; padding: 0; a: 1; b: 2; c: 3; d: 4; }");
    expect(siteCopies(site, SHARED)).toEqual([]);
  });
});

describe("a site after the update", () => {
  it("does not report a component that takes the part from the kit, but reports one that takes another part", () => {
    const uses = (name: string) => `import { ${name}, useSiteLinks } from "@mark1russell7/site-pages/react";\nexport {};\n`;
    writeFileSync(join(site, "app", "SiteHeader.tsx"), uses("SiteHead"));
    writeFileSync(join(site, "app", "SiteHeader.module.css"), ".mark { top: 0; }\n");
    writeFileSync(join(site, "app", "RootLayout.tsx"), uses("SiteLinkProvider"));
    expect(siteCopies(site, SHARED)).toMatchObject([{ kind: "component", name: "RootLayout", part: "skip" }]);
  });

  it("reports a copy of the error boundary, the promise store and the handoff", () => {
    writeFileSync(join(site, "app", "ErrorBoundary.tsx"), "export {};\n");
    writeFileSync(join(site, "app", "memoize-promise.ts"), "export {};\n");
    writeFileSync(join(site, "app", "prerender-handoff.ts"), "export {};\n");
    expect(siteCopies(site, SHARED).map(({ part }) => part)).toEqual(["error-boundary", "promise-store", "handoff"]);
  });

  it("reports a set of tokens, but not the colors that a site sets for itself", () => {
    const names = Array.from({ length: 8 }, (_, index) => `--color-${String(index)}`);
    const shared = sharedRules({ tokens: `:root { ${names.map((name) => `${name}: #000;`).join(" ")} }` });
    const sets = (count: number) => `:root { ${names.slice(0, count).map((name) => `${name}: #7a2e8e;`).join(" ")} }\n`;
    writeFileSync(join(site, "own.css"), sets(3));
    writeFileSync(join(site, "set.css"), sets(6));
    expect(siteCopies(site, shared)).toMatchObject([{ file: "set.css", part: "tokens", by: "declarations" }]);
  });
});

describe("the script", () => {
  const run = (...args: string[]) => spawnSync(process.execPath, [join(import.meta.dirname, "main.ts"), ...args], { encoding: "utf8" });

  it("prints a table for each site, and ends with 1 for a copy only with --check", () => {
    writeFileSync(join(site, "app", "SiteHeader.tsx"), "export {};\n");
    const table = run(`demo=${site}`);
    expect([table.status, table.stdout.split("\n")[0]]).toEqual([0, "### demo: 1 copies, 11 bytes"]);
    expect(run("--check", `demo=${site}`).status).toBe(1);
    rmSync(join(site, "app", "SiteHeader.tsx"));
    expect(run("--check", `demo=${site}`).status).toBe(0);
    expect(run().status).toBe(2);
  });
});

describe("copiesTable", () => {
  it("gives one row for each part and file, with the lines and the sum of the bytes", () => {
    writeFileSync(join(site, "a.css"), ".cards { gap: 0; }\n\n.cardTitle { top: 0; }\n\n.own { a: b; }\n\n.cardText {\n  top: 0;\n}\n");
    const table = copiesTable("demo", siteCopies(site, SHARED));
    expect(table).toContain("### demo: 3 copies, 63 bytes");
    expect(table).toContain("| cards | a.css | rule | name | `.cards`, `.cardTitle`, `.cardText` | 1-3, 7-9 | 63 |");
  });
});
