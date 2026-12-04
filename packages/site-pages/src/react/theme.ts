/**
 * The color theme of a React site, with no React. The themes and their sequence come from the
 * entry `./chrome`. Thus a plain page and a React page of one site keep the same attribute
 * `data-theme` and the same stored value.
 */
import type { Theme } from "../chrome.ts";

/** The theme that shows: the chosen theme, or the theme of the system for `auto`. */
export type ResolvedTheme = Exclude<Theme, "auto">;

const LABELS: Readonly<Record<Theme, string>> = { auto: "Auto", light: "Light", dark: "Dark" };

/** This function gives the theme that shows for `theme`, when the system asks for a dark theme or not. */
export function resolveTheme(theme: Theme, systemPrefersDark: boolean): ResolvedTheme {
  if (theme === "auto") return systemPrefersDark ? "dark" : "light";
  return theme;
}

/** This function gives the name of a theme for a button. */
export function themeLabel(theme: Theme): string {
  return LABELS[theme];
}
