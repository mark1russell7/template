import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { REACT_TOKENS } from "./tokens.ts";

const ROOT = join(import.meta.dirname, "..", "..");
const CSS = readFileSync(join(ROOT, "styles", "react.css"), "utf8");
/** The stylesheet with no comments. */
const RULES = CSS.replace(/\/\*[\s\S]*?\*\//g, "");

/** The root class of each part. Each selector of the stylesheet starts with one of them. */
const PARTS = ["sp-callout", "sp-tabs", "sp-theme-toggle", "sp-search-button", "sp-sidebar", "sp-toc", "sp-page-footer", "sp-shell", "sp-head", "sp-layout", "sp-cards", "sp-code", "sp-table", "sp-foot"];

/** This function gives each selector of the stylesheet, also the selectors in a media query. */
function selectors(rules: string): string[] {
  return [...rules.matchAll(/([^{}]+)\{/g)]
    .map((match) => (match[1] ?? "").trim())
    .filter((prelude) => !prelude.startsWith("@"))
    .flatMap((prelude) => prelude.split(",").map((selector) => selector.trim()));
}

describe("react.css", () => {
  it("has no cascade layer, because a rule with no layer of a site wins over each rule in a layer", () => {
    expect(RULES).not.toMatch(/@layer/);
  });

  it("starts each selector with the root class of a part, and gives an element in a part also the root class", () => {
    const all = selectors(RULES);
    expect(all.length).toBeGreaterThan(40);
    for (const selector of all) {
      // The first class is a root class, not the class of an element in a part, for example `.sp-sidebar__link`.
      const root = /^\.(sp-[a-z-]+)(?![\w-])/.exec(selector)?.[1];
      expect(PARTS, selector).toContain(root);
      for (const [, name] of selector.matchAll(/\.(sp-[\w-]+)/g)) expect(name, selector).toMatch(new RegExp(`^${root}(?:__[a-z-]+)?$`));
    }
  });

  it("has a root class for each part of the entry", () => {
    const files = readdirSync(join(ROOT, "src", "react")).filter((file) => file.endsWith(".tsx") && !file.endsWith(".test.tsx"));
    const source = files.map((file) => readFileSync(join(ROOT, "src", "react", file), "utf8")).join("\n");
    const roots = new Set([...source.matchAll(/className=\{?(?:classNames\()?"(sp-[a-z-]+)"/g)].map((match) => match[1]));
    expect(roots).toEqual(new Set(PARTS));
  });

  it("starts each class with sp-", () => {
    const names = new Set([...RULES.matchAll(/\.([a-zA-Z][\w-]*)/g)].map((match) => match[1]));
    expect(names.size).toBeGreaterThan(20);
    for (const name of names) expect(name, name).toMatch(/^sp-/);
  });

  it("reads each token of REACT_TOKENS, with its value as the fallback, and no other token", () => {
    const reads = [...RULES.matchAll(/var\((--[\w-]+)(?:,\s*((?:[^()]|\([^()]*\))+))?\)/g)].map((match) => ({ name: match[1] ?? "", fallback: match[2]?.trim() }));
    const outside = reads.filter((read) => !read.name.startsWith("--sp-"));
    for (const read of outside) {
      expect(Object.keys(REACT_TOKENS), read.name).toContain(read.name);
      expect(read.fallback, read.name).toBe(REACT_TOKENS[read.name as `--${string}`]);
    }
    expect(new Set(outside.map((read) => read.name))).toEqual(new Set(Object.keys(REACT_TOKENS)));
  });

  it("is in the exports of the package and in its files", () => {
    const sheets = ["react", "tokens", "base"].map((name) => [`./${name}.css`, `./styles/${name}.css`] as const);
    const manifest = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { exports: Record<string, string>; publishConfig: { exports: Record<string, unknown> } };
    for (const [name, file] of sheets) {
      expect(manifest.exports[name]).toBe(file);
      expect(manifest.publishConfig.exports[name]).toBe(file);
    }
  });
});

describe("the focus ring of react.css", () => {
  it("is on each part that the pointer changes, so a keyboard shows its place too", () => {
    const all = selectors(RULES);
    const hovered = all.filter((selector) => selector.endsWith(":hover")).map((selector) => selector.slice(0, -":hover".length));
    expect(hovered.length).toBeGreaterThan(4);
    for (const selector of hovered) expect(all, selector).toContain(`${selector}:focus-visible`);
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
