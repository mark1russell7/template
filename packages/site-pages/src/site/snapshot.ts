/**
 * The HTML file of a static page with its prerendered body. The theme colors of the body become CSS variables, so
 * the prerendered HTML follows the dark theme too.
 */

import { escapeAttribute } from "@mark1russell7/text";
import { headCloseIndent, headIndent, indentLines, spaceEnd, spaceStart } from "./html-text.ts";
import { routeHtml, type StaticRoute } from "./routes.ts";

/** The attribute of the root element of a prerendered page. Its value is the route path, so the app can find the HTML of another route. */
export const PRERENDERED_ATTRIBUTE = "data-prerendered";

/** The HTML of a page after the browser rendered it. */
export interface PageSnapshot {
  /** The HTML in the root element. */
  readonly body: string;
  /** The style sheet links and the module preload links that the app added to the head. */
  readonly links: readonly string[];
  /** The SVG attributes with a theme color, as pairs of an attribute and a value. */
  readonly colorAttributes: readonly (readonly [string, string])[];
}

/** A color of a theme token and the name of the token, for example `["#2a78d6", "--series-1"]`. */
export type ColorToken = readonly [color: string, token: string];

/** The SVG attributes that can have a theme color. Each is also a CSS property. */
export const COLOR_ATTRIBUTES: readonly string[] = ["fill", "stroke", "stop-color", "flood-color", "lighting-color", "color"];

/** The empty root element of the app in `index.html`. */
const EMPTY_ROOT = `<div id="root"></div>`;

/**
 * This function gives the color tokens of the light theme from the CSS of the tokens, as pairs of a color and a token.
 * It reads the first `:root` rule. A color that two tokens have is not in the list, because the color cannot tell the token.
 */
export function colorTokens(tokensCss: string): ColorToken[] {
  const byColor = new Map<string, string[]>();
  for (const [name, hex] of hexProperties(rootBlock(tokensCss))) {
    const digits = hex.toLowerCase();
    const color = `#${digits.length === 3 ? digits.replace(/./g, "$&$&") : digits}`;
    byColor.set(color, [...(byColor.get(color) ?? []), name]);
  }
  return [...byColor].filter(([, names]) => names.length === 1).map(([color, names]): ColorToken => [color, names[0] ?? ""]);
}

/**
 * This function gives the declarations of the first `:root` rule, the text between its braces. A text with no such
 * rule gives an empty text. The search uses `indexOf`, so its time is linear in the length of the CSS.
 */
function rootBlock(css: string): string {
  for (let at = css.indexOf(":root"); at >= 0; at = css.indexOf(":root", at + 1)) {
    const open = spaceEnd(css, at + ":root".length);
    if (css[open] !== "{") continue;
    const close = css.indexOf("}", open + 1);
    return close < 0 ? "" : css.slice(open + 1, close);
  }
  return "";
}

/** A hex color value with its digits, and nothing else. */
const HEX_VALUE = /^[ \t\n\r\f]*#([0-9a-f]{6}|[0-9a-f]{3})[ \t\n\r\f]*$/i;

/** A character of the name of a custom property. */
const NAME_CHARACTER = /^[\w-]$/;

/**
 * This function gives each custom property of a block of declarations that has a hex color, as pairs of the name and
 * the digits. A declaration counts only with a semicolon after it. The function reads each declaration one time.
 */
function hexProperties(block: string): [name: string, digits: string][] {
  const found: [string, string][] = [];
  for (const declaration of block.split(";").slice(0, -1)) {
    const colon = declaration.lastIndexOf(":");
    if (colon < 0) continue;
    const digits = HEX_VALUE.exec(declaration.slice(colon + 1))?.[1];
    if (digits === undefined) continue;
    const end = spaceStart(declaration, colon);
    let start = end;
    while (start > 0 && NAME_CHARACTER.test(declaration[start - 1] ?? "")) start--;
    const word = declaration.slice(start, end);
    const dashes = word.indexOf("--");
    if (dashes >= 0 && word.length - dashes > 2) found.push([word.slice(dashes), digits]);
  }
  return found;
}

/**
 * The source of `replaceTokenColors`, as JavaScript text. The prerender starts this text in the browser, and Node.js
 * makes the same function from it. A bundler does not change a text, so the two use the same code. The code needs
 * nothing from outside its body.
 */
export const REPLACE_TOKEN_COLORS_SOURCE: string = String.raw`function replaceTokenColors(text, tokens, keepCustomProperties) {
  const names = new Map(tokens);
  const swap = (match, digits, red, green, blue) => {
    let color;
    if (digits === undefined) {
      color = "#" + [red, green, blue].map((value) => Number(value).toString(16).padStart(2, "0")).join("");
    } else {
      color = "#" + (digits.length === 3 ? digits.replace(/./g, "$&$&") : digits).toLowerCase();
    }
    const name = names.get(color);
    return name === undefined ? match : "var(" + name + ")";
  };
  if (!keepCustomProperties) {
    return text.replace(/(?<![\w#(-])#([0-9a-f]{6}|[0-9a-f]{3})(?![\w-])|\brgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})\s*(?:[,/]\s*1(?:\.0*)?\s*)?\)/gi, swap);
  }
  // A custom property keeps its value: it holds a fixed color for one theme, for example a color of the code.
  return text.replace(
    /((?:^|[;{\s])--[\w-]+\s*:[^;{}]*)|(?<![\w#(-])#([0-9a-f]{6}|[0-9a-f]{3})(?![\w-])|\brgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})\s*(?:[,/]\s*1(?:\.0*)?\s*)?\)/gi,
    (match, custom, digits, red, green, blue) => (custom === undefined ? swap(match, digits, red, green, blue) : match),
  );
}`;

/**
 * This function replaces each color of a token with `var(<token>)`, in a style attribute or in a style sheet. It knows
 * `#rgb`, `#rrggbb` and `rgb(r, g, b)`. With `keepCustomProperties`, the value of a custom property (`--name: value`)
 * does not change, because such a value is a fixed color for one theme.
 */
export const replaceTokenColors = new Function(`return (${REPLACE_TOKEN_COLORS_SOURCE});`)() as (text: string, tokens: readonly ColorToken[], keepCustomProperties?: boolean) => string;

/**
 * This function gives the CSS rules that give the SVG attributes of a snapshot the colors of the current theme. An SVG
 * attribute cannot hold `var()`, so a rule with the specificity zero of `:where()` sets the CSS property. The style
 * element comes before the style sheets of the site, so each other rule wins, as it wins over the attribute.
 */
export function colorRules(attributes: readonly (readonly [string, string])[], tokens: readonly ColorToken[]): string[] {
  const rules = new Set<string>();
  for (const [attribute, value] of attributes) {
    if (!COLOR_ATTRIBUTES.includes(attribute) || /["\\]/.test(value)) continue;
    const replaced = replaceTokenColors(value.trim(), tokens);
    if (replaced === value.trim() || !/^var\(--[\w-]+\)$/.test(replaced)) continue;
    rules.add(`:where([${PRERENDERED_ATTRIBUTE}] [${attribute}="${value}"]){${attribute}:${replaced}}`);
  }
  return [...rules].sort();
}

function hrefOf(tag: string): string | undefined {
  return /\shref="([^"]*)"/.exec(tag)?.[1];
}

/** The parts of the HTML file of a route. */
export interface StaticPageParts {
  readonly route: StaticRoute;
  /** The head tags of the route, one on each line, with no indentation (refer to `headTags`). */
  readonly head: string;
  readonly snapshot?: PageSnapshot | undefined;
  readonly tokens?: readonly ColorToken[] | undefined;
}

/** The options of `pageHtml`. */
export interface PageHtmlOptions {
  /**
   * The selector of the theme button. A prerendered page hides it until the app shows its own HTML. The button in
   * the HTML shows the system theme and not the stored theme. The default is `[data-theme-toggle]`.
   */
  readonly themeToggle?: string | undefined;
}

/**
 * This function gives the HTML file of a route: the template with the title, the description and the head tags of
 * the route. The head tags get the indentation of the title. The root element holds the prerendered HTML. With no
 * snapshot, the root element stays empty.
 *
 * @throws Error when the template has no empty root element `<div id="root"></div>`.
 */
export function pageHtml(template: string, parts: StaticPageParts, options: PageHtmlOptions = {}): string {
  const { route, head, snapshot, tokens = [] } = parts;
  if (!template.includes(EMPTY_ROOT)) throw new Error(`index.html must contain ${EMPTY_ROOT}.`);
  const indent = headIndent(template);
  const close = headCloseIndent(template);
  const headLines = head === "" ? "" : `\n${indentLines(head, indent)}`;
  let html = routeHtml(template, route);
  if (snapshot === undefined) return html.replace("</title>", () => `</title>${headLines}`);

  const toggle = options.themeToggle ?? "[data-theme-toggle]";
  const css = [`:root[data-theme] [${PRERENDERED_ATTRIBUTE}] ${toggle}{visibility:hidden}`, ...colorRules(snapshot.colorAttributes, tokens)].join("\n");
  html = html.replace("</title>", () => `</title>${headLines}\n${indent}<style data-prerender>\n${css}\n${indent}</style>`);
  const links = snapshot.links.filter((link, index, all) => {
    const href = hrefOf(link);
    return href !== undefined && !template.includes(`href="${href}"`) && all.findIndex((other) => hrefOf(other) === href) === index;
  });
  const headEnd = html.indexOf("</head>");
  if (links.length > 0 && headEnd >= 0) {
    html = `${html.slice(0, spaceStart(html, headEnd))}\n${links.map((link) => `${indent}${link}`).join("\n")}\n${close}${html.slice(headEnd)}`;
  }
  // The attribute value is the route, so the app can find the HTML of another route.
  return html.replace(EMPTY_ROOT, () => `<div id="root" ${PRERENDERED_ATTRIBUTE}="${escapeAttribute(route.path)}">${snapshot.body}</div>`);
}
