/**
 * The contrast probe of the site check. It finds a text that a visitor cannot read well. The limits are those of WCAG 1.4.3. A
 * text needs a contrast of 4.5 to 1 to its background, and a large text needs 3 to 1. The probe reads each scheme, because the
 * colors are different.
 *
 * The probe reads the computed colors, with the opacity of each element around the text. It gives no answer when it cannot know
 * the background. Examples are an image, a gradient, a filter and a blend mode. An element out of the flow with no color of its
 * own is also an example. `skipped` counts these texts. A test compares the probe with the rule `color-contrast` of axe-core on the same page.
 *
 * The mode `report`, the default, gives the problems in `contrast` of the view, and the view does not fail. A site turns the
 * failure on with the field `sitePages.contrast` of its package.json, or with `--contrast fail`. The mode `off` skips the probe.
 */
import { ELEMENT_NAME } from "./measure.ts";
import { readModeField } from "./mode-field.ts";

/** What a fault of the contrast probe does: `fail` fails the view, `report` gives it only, and `off` skips the probe. */
export type ContrastMode = "fail" | "report" | "off";

/** The modes, for the CLI and package.json. */
export const CONTRAST_MODES: readonly ContrastMode[] = ["fail", "report", "off"];

/** A text with a contrast below its limit. Texts with the same element name and the same colors are one entry. */
export interface LowContrast {
  /** The element of the text: its tag, its id and its classes. */
  element: string;
  /** The start of the text. */
  text: string;
  /** The color of the text on its background, for example `#767676`. */
  color: string;
  background: string;
  ratio: number;
  /** The least contrast for a text of this size: 4.5, or 3 for a large text. */
  least: number;
}

/** The answer of the probe. */
export interface ContrastReading {
  low: LowContrast[];
  /** The number of texts with a known background. */
  texts: number;
  /** The number of texts with a background that the probe cannot know. */
  skipped: number;
}

/** The probe gives at most this number of entries for a view. */
export const CONTRAST_LIMIT = 10;

/**
 * This page expression gives the `ContrastReading` of the page. It draws each computed color on a canvas of one pixel, so it
 * reads each color format of CSS. The text of a control that is off has no limit, as in WCAG. A text with `aria-hidden`
 * counts, because a visitor sees it. A text of one letter and a text with no letter and no digit are symbols, so they do not
 * count. The script runs in the page, so it has its own form of the formula in `contrast-ratio.ts`. A test compares the two.
 */
export const CONTRAST: string = `(() => {
  const name = ${ELEMENT_NAME};
  const root = document.documentElement;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  const colors = new Map();
  const rgba = (value) => {
    let found = colors.get(value);
    if (found === undefined) {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = "#000";
      context.fillStyle = value;
      context.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
      found = [r, g, b, a / 255];
      colors.set(value, found);
    }
    return found;
  };
  // The color of a layer with the color of the layer below it
  const over = (top, below) => {
    const alpha = top[3] + below[3] * (1 - top[3]);
    if (alpha === 0) return [0, 0, 0, 0];
    const mix = (i) => (top[i] * top[3] + below[i] * below[3] * (1 - top[3])) / alpha;
    return [mix(0), mix(1), mix(2), alpha];
  };
  const fade = (color, opacity) => [color[0], color[1], color[2], color[3] * opacity];
  // What an element adds behind its content. The probe reads each element one time.
  const layers = new Map();
  const layerOf = (e) => {
    let found = layers.get(e);
    if (found === undefined) {
      const s = getComputedStyle(e);
      const painted = ["::before", "::after"].some((which) => {
        const p = getComputedStyle(e, which);
        return p.content !== "none" && p.position !== "static" && (p.backgroundImage !== "none" || rgba(p.backgroundColor)[3] > 0);
      });
      found = {
        color: rgba(s.backgroundColor),
        opacity: Number(s.opacity),
        unknown: s.backgroundImage !== "none" || painted,
        effect: s.filter !== "none" || s.mixBlendMode !== "normal" || (s.backdropFilter ?? "none") !== "none",
        out: s.position === "absolute" || s.position === "fixed" || s.float !== "none",
        hidden: (s.overflow !== "visible" && s.display !== "inline" && (e.clientWidth <= 1 || e.clientHeight <= 1)) || s.clipPath.startsWith("inset(50%"),
      };
      layers.set(e, found);
    }
    return found;
  };
  const isOff = (e) => e.closest(":disabled, [aria-disabled=true], [inert]") !== null || (e.closest("label")?.control?.disabled ?? false);
  // The color of the window behind the page. The system color Canvas follows the color scheme of the root.
  const probe = document.createElement("div");
  probe.style.cssText = "display:none;background-color:Canvas";
  root.append(probe);
  const base = [...rgba(getComputedStyle(probe).backgroundColor).slice(0, 3), 1];
  probe.remove();
  const linear = (channel) => {
    const share = channel / 255;
    return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
  };
  const luminance = (color) => 0.2126 * linear(color[0]) + 0.7152 * linear(color[1]) + 0.0722 * linear(color[2]);
  const hex = (color) => "#" + [0, 1, 2].map((i) => Math.round(color[i]).toString(16).padStart(2, "0")).join("");
  const low = new Map();
  let texts = 0;
  let skipped = 0;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const text = node.nodeValue.replace(/\\s+/g, " ").trim();
    const e = node.parentElement;
    if (text.length < 2 || !/[\\p{L}\\p{N}]/u.test(text) || e === null || e.closest("svg, script, style, noscript, template, option") !== null) continue;
    if (!e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || isOff(e)) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const box = range.getBoundingClientRect();
    if (box.width <= 1 || box.height <= 1) continue;
    const s = getComputedStyle(e);
    let front = rgba(s.webkitTextFillColor ?? s.color);
    let back = [0, 0, 0, 0];
    let known = s.webkitBackgroundClip !== "text" && s.backgroundClip !== "text";
    let shown = true;
    for (let at = e; at !== null; at = at.parentElement) {
      const layer = layerOf(at);
      if (layer.hidden) shown = false;
      if (layer.effect) known = false;
      if (back[3] < 1) {
        if (layer.unknown) known = false;
        front = over(front, layer.color);
        back = over(back, layer.color);
        // The element behind an element that is out of the flow is not always its parent
        if (layer.out && back[3] < 1) known = false;
      }
      if (layer.opacity < 1) {
        front = fade(front, layer.opacity);
        back = fade(back, layer.opacity);
      }
    }
    if (!shown) continue;
    if (!known) {
      skipped += 1;
      continue;
    }
    texts += 1;
    front = over(front, base);
    back = over(back, base);
    const [dark, light] = [luminance(front), luminance(back)].sort((a, b) => a - b);
    const ratio = (light + 0.05) / (dark + 0.05);
    const size = Number.parseFloat(s.fontSize);
    const least = size >= 24 || (size >= 18.66 && Number(s.fontWeight) >= 700) ? 3 : 4.5;
    if (ratio >= least) continue;
    const entry = { element: name(e), text: text.slice(0, 60), color: hex(front), background: hex(back), ratio: Math.floor(ratio * 100) / 100, least };
    const key = [entry.element, entry.color, entry.background, least].join(" ");
    if (!low.has(key)) low.set(key, entry);
  }
  return { low: [...low.values()].sort((a, b) => a.ratio - b.ratio).slice(0, ${String(CONTRAST_LIMIT)}), texts, skipped };
})()`;

/** This function gives the problems of a reading, each with the way to correct it. */
export function contrastProblems(reading: ContrastReading): string[] {
  return reading.low.map(
    (low) =>
      `a text has a contrast of ${low.ratio.toFixed(2)} to 1, and the least is ${String(low.least)} to 1: ${low.element} shows "${low.text}" in ${low.color} on ${low.background}. Use a color that is farther from the background.`,
  );
}

/**
 * This function reads the mode from the field `sitePages.contrast` of the package.json in `cwd`. No file or no field gives
 * `report`. A field with another value gives an Error.
 */
export function readContrastMode(cwd: string): ContrastMode | Error {
  return readModeField(cwd, "contrast", CONTRAST_MODES, "report");
}
