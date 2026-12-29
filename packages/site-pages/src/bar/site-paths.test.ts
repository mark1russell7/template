import { readFileSync } from "node:fs";
import { withEndSlash } from "@mark1russell7/files/url-path";
import { describe, expect, it } from "vitest";
import { currentLink, parsePages } from "./bar.ts";
import { pathFromHome, sitePathOf } from "./site-paths.ts";

/** This function gives each text of at most `length` characters from `alphabet`. */
function texts(alphabet: readonly string[], length: number): string[] {
  let last = [""];
  const all = [...last];
  for (let count = 0; count < length; count++) {
    last = last.flatMap((text) => alphabet.map((character) => text + character));
    all.push(...last);
  }
  return all;
}

const PATHS = texts(["/", "a", ".", "-"], 6);
/** The paths with at most one slash at the end. A run of slashes at the end becomes one slash, and that is new. */
const PLAIN = PATHS.filter((path) => !path.endsWith("//"));

/** The code of the commands before they used the package files. Each function is a copy of the line that went away. */
const BEFORE = {
  /** `bar.ts`, `check.ts` and `nav.ts`: the value of `--base`. */
  base: (base: string) => `/${base.replace(/^\/+|\/+$/g, "")}/`.replace(/^\/\/$/, "/"),
  /** `build.ts`: the value of `--base`. */
  buildBase: (value: string) => {
    let base = value;
    if (!base.startsWith("/")) base = `/${base}`;
    if (!base.endsWith("/")) base = `${base}/`;
    return base;
  },
  /** `theme.ts`, `check.ts`, `nav.ts` and `serve.ts`: the address of the site home. */
  home: (base: string) => (base.endsWith("/") ? base : `${base}/`),
  /** `bar.ts`, `check.ts` and `nav.ts`: a page from the site home. */
  page: (path: string) => path.replace(/^\/+/, ""),
  /** `bar.ts`: the page of a link of the bar. */
  current: (entry: string, path: string) => (entry === "" ? path === "" : path === entry || (entry.endsWith("/") && path.startsWith(entry))),
};

/** This function gives the first inputs whose two results are not the same. */
function differences(inputs: readonly string[], before: (text: string) => string, now: (text: string) => string): string[] {
  return inputs.filter((text) => before(text) !== now(text)).map((text) => `${JSON.stringify(text)}: ${before(text)} is now ${now(text)}`).slice(0, 5);
}

describe("the URL paths of the commands", () => {
  it("has the inputs with a slash at each place", () => {
    expect(PATHS).toHaveLength(5461);
    expect(PLAIN).toEqual(expect.arrayContaining(["", "/", "a", "/a", "a/", "/a/", "//a", "a//a/"]));
  });

  it("gives the same base path as before for each base of the bar, the check and the crawl", () => {
    expect(differences(PATHS, BEFORE.base, sitePathOf)).toEqual([]);
  });

  it("gives the same base path as before for each base of the build that starts with at most one slash", () => {
    expect(differences(PLAIN.filter((path) => !path.startsWith("//")), BEFORE.buildBase, sitePathOf)).toEqual([]);
    // The old code kept the two slashes. A link that starts with them goes to a different host.
    expect([BEFORE.buildBase("//a"), sitePathOf("//a")]).toEqual(["//a/", "/a/"]);
  });

  it("gives the same address of the home as before, of a path and of a URL", () => {
    expect(differences(PLAIN, BEFORE.home, withEndSlash)).toEqual([]);
    expect(differences(PLAIN.map((path) => `http://127.0.0.1:80/${path}`).filter((url) => !url.endsWith("//")), BEFORE.home, withEndSlash)).toEqual([]);
  });

  it("gives the same page from the home as before", () => {
    expect(differences(PLAIN, BEFORE.page, pathFromHome)).toEqual([]);
    const pages = PLAIN.filter((path) => BEFORE.page(path) !== "");
    expect(parsePages(pages.map((path) => `A=${path}`).join(","))).toEqual(pages.map((path) => ({ label: "A", path: BEFORE.page(path) })));
  });

  it("marks the same link of the bar as before", () => {
    const short = texts(["/", "a", "b"], 4).filter((path) => !path.startsWith("/") && !path.includes("//"));
    // A page is a folder with an end slash or a file `.html`, so a page is not the name of a folder with no slash.
    const pages = [...short.filter((path) => path === "" || path.endsWith("/")), ...short.map((path) => `${path}.html`)];
    const wrong = short.flatMap((entry) => pages.filter((path) => (currentLink([{ label: "A", path: entry }], path) !== undefined) !== BEFORE.current(entry, path)).map((path) => `${entry} on ${path}`));
    expect(wrong).toEqual([]);
  });

  // The two files that the site audit starts with no install are in notes/site-config-bundle.
  it.each(["bar/bar.ts", "build.ts", "render/theme.ts", "check/nav.ts"])("keeps no slash rule of its own in %s", (file) => {
    const source = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    const own = source.split("\n").filter((line) => /\.replace\(\/(?:\^\\\/|\\\/[+*]?\$)|endsWith\("\/"\) \?|!\w+\.(?:starts|ends)With\("\/"\)\) \w+ =/u.test(line));
    expect(own).toEqual([]);
    expect(source).toMatch(/from "(?:@mark1russell7\/files\/url-path|\.\.?\/(?:bar\/)?site-paths\.ts)"/u);
  });
});
