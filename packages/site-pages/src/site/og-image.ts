/**
 * The shared parts of an Open Graph image page. These parts are the text of the card, the web fonts as data URLs
 * and the script that fits the title. Each site keeps its own design of the image.
 */

import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";

/** The text of the Open Graph image of a page. A site can add its own fields. */
export interface OgCard {
  /** The line above the title, for example `Docs / Concepts`. */
  readonly eyebrow: string;
  readonly title: string;
  readonly description: string;
  readonly siteName: string;
  /** The site address with no scheme, for example `owner.github.io/repository` (refer to `siteAddress`). */
  readonly address: string;
}

/** The web fonts of an image page, as `src` values of `@font-face`: one list for the text font and one for the code font. */
export interface OgFonts {
  readonly sans: readonly string[];
  readonly mono: readonly string[];
}

/** This function gives the address of a site with no scheme and no slash at the end, for example `owner.github.io/repository`. */
export function siteAddress(siteUrl: string): string {
  const url = new URL(siteUrl);
  return `${url.host}${url.pathname}`.replace(/\/$/, "");
}

/** This function gives one `@font-face` rule for each source of a variable font family, with the weights 200 to 800. */
export function fontFaces(family: string, sources: readonly string[]): string {
  return sources.map((source) => `@font-face{font-family:"${family}";src:${source};font-weight:200 800;font-style:normal;font-display:block}`).join("\n");
}

/** The font families of an image page: the text font and the code font. */
export interface OgFamilies {
  readonly sans: string;
  readonly mono: string;
}

/** The two font families of the docs sites: Atkinson Hyperlegible Next for the text and Atkinson Hyperlegible Mono for the code. */
export const ATKINSON_FAMILIES: OgFamilies = { sans: "Atkinson Hyperlegible Next", mono: "Atkinson Hyperlegible Mono" };

/** This function gives the `@font-face` rules of the two fonts of an image page. */
export function ogFontFaces(fonts: OgFonts, families: OgFamilies = ATKINSON_FAMILIES): string {
  return [fontFaces(families.sans, fonts.sans), fontFaces(families.mono, fonts.mono)].filter((rules) => rules !== "").join("\n");
}

/** The font files of an image page, as package paths. Each path names a `woff2` file of an installed package. */
export interface OgFontFiles {
  readonly sans: readonly string[];
  readonly mono: readonly string[];
}

/** The Latin files of the two Atkinson Hyperlegible fonts of the packages of `@fontsource-variable`. */
export const ATKINSON_FONT_FILES: OgFontFiles = {
  sans: ["@fontsource-variable/atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-wght-normal.woff2"],
  mono: ["@fontsource-variable/atkinson-hyperlegible-mono/files/atkinson-hyperlegible-mono-latin-wght-normal.woff2"],
};

/** This function gives the `src` value of `@font-face` for the bytes of a `woff2` file: a data URL in base64. */
export function woff2Source(bytes: Uint8Array): string {
  return `url(data:font/woff2;base64,${Buffer.from(bytes).toString("base64")}) format("woff2")`;
}

/**
 * This function reads the font files of an image page as data URLs. It finds each file from the folder `root`, as
 * Node.js finds a package. Thus the image page needs no request for its fonts.
 */
export async function siteFonts(root: string, files: OgFontFiles = ATKINSON_FONT_FILES): Promise<OgFonts> {
  const require = createRequire(join(root, "package.json"));
  const read = async (specifiers: readonly string[]): Promise<string[]> => Promise.all(specifiers.map(async (specifier) => woff2Source(await readFile(require.resolve(specifier)))));
  return { sans: await read(files.sans), mono: await read(files.mono) };
}

/** The rule that fits the title of an image into its lines. */
export interface TitleFit {
  /** The first font size of the title, in pixels. Give the size of the CSS rule of the title. */
  readonly size: number;
  /** The smallest font size, in pixels. */
  readonly minimum: number;
  /** The most lines of the title. The default is 3. */
  readonly lines?: number | undefined;
  /** The line height of the title, as a factor of the font size. */
  readonly lineHeight: number;
  /** The lines of the description when the title has one line. Without it, the description keeps its CSS clamp. */
  readonly descriptionLines?: number | undefined;
}

/**
 * This function gives the source of a JavaScript function that fits a title. The function takes the title element and
 * the description element or null. It sets the font size of the title to `size`, then makes it 2 pixels smaller
 * until the title fits in its lines. The source uses nothing from outside its body.
 */
export function fitTitleFunction(fit: TitleFit): string {
  const lines = fit.lines ?? 3;
  const clamp = fit.descriptionLines === undefined ? "" : `
  if (description && title.getBoundingClientRect().height < size * ${fit.lineHeight} * 1.5) description.style.webkitLineClamp = ${JSON.stringify(String(fit.descriptionLines))};`;
  return `function (title, description) {
  var size = ${fit.size};
  title.style.fontSize = size + "px";
  while (size > ${fit.minimum} && (title.getBoundingClientRect().height > size * ${fit.lineHeight} * ${lines} + 2 || title.scrollWidth > title.clientWidth)) {
    size -= 2;
    title.style.fontSize = size + "px";
  }${clamp}
}`;
}

/**
 * This function gives the script element of an image page that has one card. After the fonts load, the script fits
 * the element `.title` and sets `data-ready` on the body. The image render waits for `data-ready` before its screenshot.
 */
export function fitTitleScript(fit: TitleFit): string {
  return `<script>
    document.fonts.ready.then(function () {
      (${fitTitleFunction(fit)})(document.querySelector(".title"), document.querySelector(".description"));
      document.body.setAttribute("data-ready", "true");
    });
  </script>`;
}
