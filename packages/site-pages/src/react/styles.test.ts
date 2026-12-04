import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { REACT_TOKENS } from "./tokens.ts";

const ROOT = join(import.meta.dirname, "..", "..");
const CSS = readFileSync(join(ROOT, "styles", "react.css"), "utf8");
/** The stylesheet with no comments. */
const RULES = CSS.replace(/\/\*[\s\S]*?\*\//g, "");

describe("react.css", () => {
  it("has each rule in the cascade layer site-pages", () => {
    expect(RULES.trim().startsWith("@layer site-pages {")).toBe(true);
    expect(RULES.trim().endsWith("}")).toBe(true);
    expect(RULES.match(/@layer/g)).toHaveLength(1);
  });

  it("starts each class with sp-", () => {
    const names = new Set([...RULES.matchAll(/\.([a-zA-Z][\w-]*)/g)].map((match) => match[1]));
    expect(names.size).toBeGreaterThan(20);
    for (const name of names) expect(name, name).toMatch(/^sp-/);
  });

  it("reads each token of REACT_TOKENS, with its value as the fallback, and no other token", () => {
    const reads = [...RULES.matchAll(/var\((--[\w-]+)(?:,\s*([^)]+))?\)/g)].map((match) => ({ name: match[1] ?? "", fallback: match[2]?.trim() }));
    const outside = reads.filter((read) => !read.name.startsWith("--sp-"));
    for (const read of outside) {
      expect(Object.keys(REACT_TOKENS), read.name).toContain(read.name);
      expect(read.fallback, read.name).toBe(REACT_TOKENS[read.name as `--${string}`]);
    }
    expect(new Set(outside.map((read) => read.name))).toEqual(new Set(Object.keys(REACT_TOKENS)));
  });

  it("is in the exports of the package and in its files", () => {
    const manifest = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { exports: Record<string, string>; publishConfig: { exports: Record<string, unknown> } };
    expect(manifest.exports["./react.css"]).toBe("./styles/react.css");
    expect(manifest.publishConfig.exports["./react.css"]).toBe("./styles/react.css");
  });
});

describe("the boundary of React", () => {
  /** This function gives each source file of the folder, with the files of its folders. */
  function sources(folder: string): string[] {
    return readdirSync(folder, { withFileTypes: true }).flatMap((item) => {
      const path = join(folder, item.name);
      if (item.isDirectory()) return sources(path);
      return /\.tsx?$/.test(item.name) && !/\.test\.tsx?$/.test(item.name) ? [path] : [];
    });
  }

  it("keeps each import of React in the folder src/react, so the other entries need no React", () => {
    const src = join(ROOT, "src");
    const outside = sources(src).filter((path) => !path.startsWith(join(src, "react")));
    expect(outside.length).toBeGreaterThan(10);
    for (const path of outside) {
      const text = readFileSync(path, "utf8");
      expect(text, path).not.toMatch(/from\s+["'](?:react|react-dom)(?:\/[^"']*)?["']/);
      expect(text, path).not.toMatch(/from\s+["'][./]+react\//);
    }
  });
});
