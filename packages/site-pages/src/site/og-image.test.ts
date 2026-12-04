import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Plugin } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ATKINSON_PRELOADS, fontPreloadPlugin, preloadFiles } from "./font-preload-plugin.ts";
import { fitTitleFunction, fitTitleScript, fontFaces, ogFontFaces, siteAddress, siteFonts, woff2Source } from "./og-image.ts";
import { prerenderMode, staticSitePlugin } from "./static-site-plugin.ts";

/** This function checks at compile time that a plugin of this package is a Vite plugin. */
const asVite = (plugin: Plugin): Plugin => plugin;

describe("the text of an Open Graph image", () => {
  it("gives the address of the site without the protocol", () => {
    expect(siteAddress("https://owner.github.io/repo/")).toBe("owner.github.io/repo");
    expect(siteAddress("https://example.com/")).toBe("example.com");
  });

  it("gives one font rule for each source, with the weights of a variable font", () => {
    expect(fontFaces("Sans", ["url(a.woff2)", "url(b.woff2)"]).split("\n")).toEqual([
      `@font-face{font-family:"Sans";src:url(a.woff2);font-weight:200 800;font-style:normal;font-display:block}`,
      `@font-face{font-family:"Sans";src:url(b.woff2);font-weight:200 800;font-style:normal;font-display:block}`,
    ]);
    const rules = ogFontFaces({ sans: ["url(sans.woff2)"], mono: [] });
    expect(rules).toContain(`@font-face{font-family:"Atkinson Hyperlegible Next";src:url(sans.woff2)`);
    expect(rules).not.toContain("Mono");
    expect(ogFontFaces({ sans: ["s"], mono: ["m"] }, { sans: "A", mono: "B" })).toBe(`${fontFaces("A", ["s"])}\n${fontFaces("B", ["m"])}`);
  });
});

describe("the fonts of an image page", () => {
  let root = "";

  beforeAll(async () => {
    root = await mkdtemp(path.join(tmpdir(), "site-pages-fonts-"));
    await mkdir(path.join(root, "node_modules/@scope/font/files"), { recursive: true });
    await writeFile(path.join(root, "node_modules/@scope/font/files/a.woff2"), Uint8Array.from([1, 2, 3]));
  });

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("reads each font file of a package as a data URL", async () => {
    expect(woff2Source(Uint8Array.from([1, 2, 3]))).toBe(`url(data:font/woff2;base64,AQID) format("woff2")`);
    expect(await siteFonts(root, { sans: ["@scope/font/files/a.woff2"], mono: [] })).toEqual({ sans: [woff2Source(Uint8Array.from([1, 2, 3]))], mono: [] });
  });

  it("fails for a font file that is not installed", async () => {
    await expect(siteFonts(root, { sans: ["@scope/missing/a.woff2"], mono: [] })).rejects.toThrow();
  });
});

/** This function gives a title element of a fake page. The function `lines` gives the number of lines at each font size. */
function fakeTitle(lines: (size: number) => number): { style: Record<string, string>; scrollWidth: number; clientWidth: number; getBoundingClientRect(): { height: number } } {
  const title = {
    style: {} as Record<string, string>,
    scrollWidth: 100,
    clientWidth: 100,
    getBoundingClientRect: () => {
      const size = Number.parseFloat(title.style["fontSize"] ?? "0");
      return { height: lines(size) * size * 1.1 };
    },
  };
  return title;
}

describe("the fit of the title", () => {
  type Fit = (title: unknown, description: unknown) => void;
  const fit = new Function(`return (${fitTitleFunction({ size: 64, minimum: 40, lineHeight: 1.1, descriptionLines: 4 })})`)() as Fit;

  it("makes the title smaller until it fits in its lines", () => {
    const title = fakeTitle((size) => (size > 50 ? 4 : 3));
    fit(title, null);
    expect(title.style["fontSize"]).toBe("50px");
  });

  it("stops at the smallest size", () => {
    const title = fakeTitle(() => 5);
    fit(title, null);
    expect(title.style["fontSize"]).toBe("40px");
  });

  it("gives the description more lines when the title has one line", () => {
    const description = { style: {} as Record<string, string> };
    fit(fakeTitle(() => 1), description);
    expect(description.style["webkitLineClamp"]).toBe("4");
    const other = { style: {} as Record<string, string> };
    fit(fakeTitle(() => 2), other);
    expect(other.style["webkitLineClamp"]).toBeUndefined();
  });

  it("gives a script that fits the title after the fonts load and tells the render when it is ready", () => {
    const script = fitTitleScript({ size: 64, minimum: 40, lineHeight: 1.1 });
    expect(script.startsWith("<script>")).toBe(true);
    expect(script).toContain("document.fonts.ready.then");
    expect(script).toContain(`document.body.setAttribute("data-ready", "true")`);
    expect(script).not.toContain("webkitLineClamp");
  });
});

describe("prerender mode", () => {
  it("is off for 0, false, no and off, on for 1, true, yes and on, and else the fallback", () => {
    for (const value of ["0", "false", "NO", " off "]) expect(prerenderMode(value)).toBe("off");
    for (const value of ["1", "TRUE", "yes", "on"]) expect(prerenderMode(value, "auto")).toBe("on");
    expect(prerenderMode(undefined)).toBe("on");
    expect(prerenderMode(undefined, "auto")).toBe("auto");
    expect(prerenderMode("maybe", "auto")).toBe("auto");
  });
});

describe("font preload", () => {
  const bundle = [
    "assets/index-abc.js",
    "assets/atkinson-hyperlegible-mono-latin-wght-normal-Ab12.woff2",
    "assets/atkinson-hyperlegible-next-latin-ext-wght-normal-Cd34.woff2",
    "assets/atkinson-hyperlegible-next-latin-wght-normal-Ef56.woff2",
    "assets/atkinson-hyperlegible-next-latin-wght-italic-Gh78.woff2",
  ];

  it("selects the Latin text font and the Latin code font of the bundle, in the order of the patterns", () => {
    expect(preloadFiles(bundle)).toEqual(["assets/atkinson-hyperlegible-next-latin-wght-normal-Ef56.woff2", "assets/atkinson-hyperlegible-mono-latin-wght-normal-Ab12.woff2"]);
  });

  it("keeps the order of the bundle as an option", () => {
    expect(preloadFiles(bundle, ATKINSON_PRELOADS, "bundle")).toEqual(["assets/atkinson-hyperlegible-mono-latin-wght-normal-Ab12.woff2", "assets/atkinson-hyperlegible-next-latin-wght-normal-Ef56.woff2"]);
  });

  it("adds a preload link below the base for each font, at the start of the head", () => {
    const plugin = fontPreloadPlugin({ fonts: [/mono-latin-wght-normal/] });
    asVite(plugin);
    plugin.configResolved({ base: "/repo/" });
    expect(plugin.name).toBe("site-pages:font-preload");
    expect(plugin.transformIndexHtml.handler("", { bundle: Object.fromEntries(bundle.map((file) => [file, {}])) })).toEqual([
      {
        tag: "link",
        attrs: { rel: "preload", as: "font", type: "font/woff2", crossorigin: "", href: "/repo/assets/atkinson-hyperlegible-mono-latin-wght-normal-Ab12.woff2" },
        injectTo: "head-prepend",
      },
    ]);
    expect(plugin.transformIndexHtml.handler("", {})).toEqual([]);
  });

  it("makes a static site plugin that Vite takes", () => {
    const plugin = staticSitePlugin({
      name: "site:static",
      pages: () => {
        throw new Error("not called");
      },
      launch: () => Promise.reject(new Error("not called")),
    });
    expect(asVite(plugin).name).toBe("site:static");
    expect(plugin.apply).toBe("build");
  });
});
