/**
 * The site keeps no local copy of the helpers of `@mark1russell7/site-pages`. Each helper comes from its home: the base,
 * the build stamp and the theme script from the entry `/vite`, and the element, theme and clipboard helpers from `/chrome`.
 */
import { readFileSync } from "node:fs";
import { buildInfo, siteBase, siteShell } from "@mark1russell7/site-pages/vite";
import { describe, expect, it } from "vitest";

const read = (file: string): string => readFileSync(new URL(file, import.meta.url), "utf8");
const config = read("../vite.config.ts");
const main = read("./main.ts");
const html = read("../index.html");

describe("vite.config.ts", () => {
  it("takes the base, the build stamp and the target from site-pages", () => {
    expect(config).toContain('from "@mark1russell7/site-pages/vite"');
    expect(config).toMatch(/\bbuildInfo\(/);
    expect(config).toMatch(/\bsiteShell\(/);
    expect(config).not.toContain("SITE_BASE");
    expect(config).not.toContain("GITHUB_SHA");
    expect(config).not.toContain("es2022");
  });

  it("gives the base and the stamp that the old local code gave", () => {
    const env = { SITE_BASE: "/template/", GITHUB_SHA: "0123456789abcdef" };
    expect(siteBase(env)).toBe("/template/");
    expect(siteBase({ SITE_BASE: "/template" })).toBe("/template/");
    expect(siteBase({})).toBe("/");
    const build = buildInfo(undefined, env, new Date("2026-12-21T10:00:00Z"));
    expect({ sha: build.sha, date: build.date }).toEqual({ sha: "0123456", date: "2026-12-21" });
    expect(buildInfo(undefined, {}).sha).toBe("local");
  });
});

describe("main.ts", () => {
  it("imports the element, theme and clipboard helpers from site-pages", () => {
    expect(main).toMatch(/import \{[^}]*\bbyId\b[^}]*\} from "@mark1russell7\/site-pages\/chrome"/);
    expect(main).toMatch(/import \{[^}]*\bh\b[^}]*\} from "@mark1russell7\/site-pages\/chrome"/);
    expect(main).toMatch(/import \{[^}]*\bnextTheme\b[^}]*\} from "@mark1russell7\/site-pages\/chrome"/);
    expect(main).toMatch(/import \{[^}]*\bcopyText\b[^}]*\} from "@mark1russell7\/site-pages\/chrome"/);
  });

  it("defines none of these helpers itself", () => {
    expect(main).not.toMatch(/function h\(/);
    expect(main).not.toMatch(/document\.getElementById/);
    expect(main).not.toContain("localStorage");
    expect(main).not.toContain("navigator.clipboard");
  });
});

describe("the theme script", () => {
  it("comes from siteShell, and index.html holds none", () => {
    expect(html).not.toContain("localStorage");
    const [tag] = siteShell({ themeKey: "theme", packageFile: false }).transformIndexHtml(html);
    expect(tag?.tag).toBe("script");
    expect(tag && "children" in tag ? tag.children : "").toContain('localStorage.getItem("theme")');
  });
});
