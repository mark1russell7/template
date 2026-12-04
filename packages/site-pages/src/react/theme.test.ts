import { describe, expect, it } from "vitest";
import { followingTheme, parseTheme, THEMES } from "../chrome.ts";
import { LIGHT_THEME_COLORS, readThemeColors, seriesColor } from "./colors.ts";
import { createBrowserPreferenceStore, createMemoryPreferenceStore } from "./preferences.ts";
import { resolveTheme, themeLabel } from "./theme.ts";

describe("the theme", () => {
  it("reads only light and dark, and each other value gives auto", () => {
    expect(parseTheme("light")).toBe("light");
    expect(parseTheme("dark")).toBe("dark");
    expect(parseTheme("system")).toBe("auto");
    expect(parseTheme(null)).toBe("auto");
    expect(parseTheme(undefined)).toBe("auto");
  });

  it("goes through auto, light and dark, then auto again", () => {
    expect(THEMES.map(followingTheme)).toEqual(["light", "dark", "auto"]);
  });

  it("resolves the theme auto from the system, and gives a label for each theme", () => {
    expect(resolveTheme("auto", true)).toBe("dark");
    expect(resolveTheme("auto", false)).toBe("light");
    expect(resolveTheme("light", true)).toBe("light");
    expect(THEMES.map(themeLabel)).toEqual(["Auto", "Light", "Dark"]);
  });
});

describe("the preference stores", () => {
  it("keeps values in memory", () => {
    const store = createMemoryPreferenceStore({ a: "1" });
    expect(store.get("a")).toBe("1");
    store.set("a", null);
    expect(store.get("a")).toBeNull();
    store.set("b", "2");
    expect(store.get("b")).toBe("2");
  });

  it("works with a storage that throws, with no storage, and when the storage cannot be read", () => {
    const fail = (): never => {
      throw new Error("SecurityError");
    };
    const throwing = { getItem: fail, setItem: fail, removeItem: fail } as unknown as Storage;
    for (const store of [createBrowserPreferenceStore(() => throwing), createBrowserPreferenceStore(() => undefined), createBrowserPreferenceStore(fail)]) {
      expect(store.get("theme")).toBeNull();
      expect(() => store.set("theme", "dark")).not.toThrow();
      expect(() => store.set("theme", null)).not.toThrow();
    }
  });

  it("writes to and removes from a storage", () => {
    const values = new Map<string, string>();
    const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key) } as unknown as Storage;
    const store = createBrowserPreferenceStore(() => storage);
    store.set("theme", "dark");
    expect(store.get("theme")).toBe("dark");
    store.set("theme", null);
    expect(values.has("theme")).toBe(false);
  });
});

describe("the colors of the theme", () => {
  it("gives the light colors with no document", () => {
    expect(readThemeColors()).toBe(LIGHT_THEME_COLORS);
  });

  it("gives the color of each series, and the last color after the last series", () => {
    expect(seriesColor(LIGHT_THEME_COLORS, 0)).toBe("#2a78d6");
    expect(seriesColor(LIGHT_THEME_COLORS, 7)).toBe("#e34948");
    expect(seriesColor(LIGHT_THEME_COLORS, 30)).toBe("#e34948");
    expect(seriesColor({ ...LIGHT_THEME_COLORS, series: [] }, 0)).toBe(LIGHT_THEME_COLORS.accent);
  });
});
