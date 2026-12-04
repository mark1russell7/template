/// <reference lib="dom" />
/**
 * The colors of the theme as values. A chart, a diagram or a canvas needs a color value, not a CSS
 * custom property.
 */

/** The colors of the theme that shows. */
export interface ThemeColors {
  /** The categorical colors of the series, in a fixed order. */
  readonly series: readonly string[];
  readonly page: string;
  readonly surface: string;
  readonly surfaceSunken: string;
  readonly ink: string;
  readonly inkSecondary: string;
  readonly inkMuted: string;
  readonly rule: string;
  readonly ruleStrong: string;
  readonly grid: string;
  readonly accent: string;
  readonly accentWash: string;
  readonly mark: string;
  readonly chartGrid: string;
  readonly chartAxis: string;
  readonly status: {
    readonly good: string;
    readonly goodInk: string;
    readonly warning: string;
    readonly warningInk: string;
    readonly critical: string;
    readonly criticalInk: string;
    readonly neutral: string;
  };
}

/** The colors of the light theme. A token that the document does not set gets its color from this record. */
export const LIGHT_THEME_COLORS: ThemeColors = {
  series: ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4", "#008300", "#4a3aa7", "#e34948"],
  page: "#f5f6f9",
  surface: "#ffffff",
  surfaceSunken: "#eef1f6",
  ink: "#151c2e",
  inkSecondary: "#454f67",
  inkMuted: "#5f6880",
  rule: "#d6dbe5",
  ruleStrong: "#aeb6c7",
  grid: "#e7eaf1",
  accent: "#2346c4",
  accentWash: "#e7ecfd",
  mark: "#c2301f",
  chartGrid: "#e6e9f0",
  chartAxis: "#9aa1b3",
  status: {
    good: "#0ca30c",
    goodInk: "#006300",
    warning: "#fab219",
    warningInk: "#7a5200",
    critical: "#d03b3b",
    criticalInk: "#a3262a",
    neutral: "#8a91a3",
  },
};

/**
 * This function reads the color tokens from the computed style of `root`, the root element of the
 * document when `root` is not given. With no document, it gives the light colors.
 */
export function readThemeColors(root?: Element): ThemeColors {
  const element = root ?? globalThis.document?.documentElement;
  if (!element || typeof getComputedStyle === "undefined") return LIGHT_THEME_COLORS;
  const style = getComputedStyle(element);
  const read = (name: string, fallback: string): string => style.getPropertyValue(name).trim() || fallback;
  const light = LIGHT_THEME_COLORS;
  return {
    series: light.series.map((fallback, index) => read(`--series-${String(index + 1)}`, fallback)),
    page: read("--color-page", light.page),
    surface: read("--color-surface", light.surface),
    surfaceSunken: read("--color-surface-sunken", light.surfaceSunken),
    ink: read("--color-ink", light.ink),
    inkSecondary: read("--color-ink-secondary", light.inkSecondary),
    inkMuted: read("--color-ink-muted", light.inkMuted),
    rule: read("--color-rule", light.rule),
    ruleStrong: read("--color-rule-strong", light.ruleStrong),
    grid: read("--color-grid", light.grid),
    accent: read("--color-accent", light.accent),
    accentWash: read("--color-accent-wash", light.accentWash),
    mark: read("--color-mark", light.mark),
    chartGrid: read("--chart-grid", light.chartGrid),
    chartAxis: read("--chart-axis", light.chartAxis),
    status: {
      good: read("--status-good", light.status.good),
      goodInk: read("--status-good-ink", light.status.goodInk),
      warning: read("--status-warning", light.status.warning),
      warningInk: read("--status-warning-ink", light.status.warningInk),
      critical: read("--status-critical", light.status.critical),
      criticalInk: read("--status-critical-ink", light.status.criticalInk),
      neutral: read("--status-neutral", light.status.neutral),
    },
  };
}

/**
 * This function gives the categorical color of the series at `index` (0 is the first series). The
 * colors do not cycle: each series after the last color gets the last color, so a chart puts
 * extra series into one group "Other".
 */
export function seriesColor(colors: ThemeColors, index: number): string {
  return colors.series[Math.min(Math.max(0, index), colors.series.length - 1)] ?? colors.accent;
}
