import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { contrastRatio } from "../check/contrast-ratio.ts";
import { styleRules } from "../copies/copies.ts";
import { REACT_TOKENS } from "./tokens.ts";

const STYLES = join(import.meta.dirname, "..", "..", "styles");
const TOKENS_CSS = readFileSync(join(STYLES, "tokens.css"), "utf8");
const BASE_CSS = readFileSync(join(STYLES, "base.css"), "utf8");

type Tokens = Readonly<Record<string, string>>;

/** This function gives the tokens in each block of the file, in the order of the file. */
function blocks(css: string): Tokens[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  return [...text.matchAll(/:root[^{]*\{([^}]*)\}/g)].map((block) =>
    Object.fromEntries([...(block[1] ?? "").matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((match) => [match[1] ?? "", match[2] ?? ""])),
  );
}

const [LIGHT, DARK, SYSTEM_DARK, ...REST] = blocks(TOKENS_CSS) as [Tokens, Tokens, Tokens, ...Tokens[]];

function rgb(value: string | undefined): [number, number, number] {
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/.exec(value ?? "");
  if (hex === null) throw new Error(`The value ${String(value)} is not a color with six digits.`);
  return [Number.parseInt(hex[1] ?? "", 16), Number.parseInt(hex[2] ?? "", 16), Number.parseInt(hex[3] ?? "", 16)];
}

describe("tokens.css", () => {
  it("has one light block and two equal dark blocks", () => {
    expect(REST).toEqual([]);
    expect(Object.keys(LIGHT).length).toBeGreaterThan(40);
    expect(SYSTEM_DARK).toEqual(DARK);
    expect(styleRules(TOKENS_CSS).map((rule) => `${rule.context} ${rule.selector}`.trim())).toEqual([
      ":root",
      ':root[data-theme="dark"]',
      '@media (prefers-color-scheme: dark) :root:not([data-theme="light"])',
    ]);
  });

  it("gives each surface and text color a dark value", () => {
    const colors = Object.keys(LIGHT).filter((name) => name.startsWith("--color-") || name.endsWith("-ink"));
    expect(colors.filter((name) => DARK[name] === undefined)).toEqual([]);
    expect(Object.keys(DARK).filter((name) => LIGHT[name] === undefined)).toEqual([]);
  });

  it("has the values that react.css uses as its fallbacks", () => {
    for (const [name, value] of Object.entries(REACT_TOKENS)) expect(LIGHT[name], name).toBe(value);
  });

  it.each([
    ["light", LIGHT],
    ["dark", { ...LIGHT, ...DARK }],
  ] as const)("gives each text color a contrast of 4.5 to 1 on each background in the %s theme", (_theme, tokens) => {
    const texts = ["--color-ink", "--color-ink-secondary", "--color-ink-muted", "--color-accent", "--color-accent-strong", "--status-good-ink", "--status-warning-ink", "--status-critical-ink"];
    const backgrounds = ["--color-page", "--color-surface", "--color-surface-sunken"];
    const low = texts.flatMap((text) => backgrounds.map((back) => [text, back, contrastRatio(rgb(tokens[text]), rgb(tokens[back]))] as const)).filter(([, , ratio]) => ratio < 4.5);
    expect(low).toEqual([]);
    // The link of the page that shows has the ink on the wash, and a button of the kind primary has the surface on the accent
    expect(contrastRatio(rgb(tokens["--color-ink"]), rgb(tokens["--color-accent-wash"]))).toBeGreaterThan(4.5);
    expect(contrastRatio(rgb(tokens["--color-surface"]), rgb(tokens["--color-accent"]))).toBeGreaterThan(4.5);
    // The focus ring and the border of a control are not text, so their limit is 3 to 1
    for (const back of backgrounds) {
      expect(contrastRatio(rgb(tokens["--color-accent"]), rgb(tokens[back]))).toBeGreaterThan(3);
      expect(contrastRatio(rgb(tokens["--color-control-border"]), rgb(tokens[back]))).toBeGreaterThan(3);
    }
  });
});

describe("base.css", () => {
  it("has each rule in its layer, so each rule of a site wins", () => {
    const text = BASE_CSS.replace(/\/\*[\s\S]*?\*\//g, "").trim();
    expect(text).toMatch(/^@layer sp-base \{/);
    expect(text.match(/@layer/g)).toHaveLength(1);
    let depth = 0;
    const ends = [...text].flatMap((char, index) => {
      if (char === "{") depth++;
      if (char === "}" && --depth === 0) return [index];
      return [];
    });
    expect(ends).toEqual([text.length - 1]);
  });

  it("reads only tokens of tokens.css and the colors of the highlighter", () => {
    const reads = new Set([...BASE_CSS.matchAll(/var\((--[\w-]+)/g)].map((match) => match[1] ?? ""));
    expect([...reads].filter((name) => LIGHT[name] === undefined && !name.startsWith("--shiki-"))).toEqual([]);
  });
});
