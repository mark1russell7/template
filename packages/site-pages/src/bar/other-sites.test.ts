import { describe, expect, it } from "vitest";
import { otherPaths, otherSites } from "./other-sites.ts";

const meta = (content: string): string => `<html><head><meta charset="utf-8"><meta name="site-check-other-paths" content="${content}" /></head><body></body></html>`;

describe("otherPaths", () => {
  it("gives the pattern of the meta tag, with the attributes in each order", () => {
    expect(otherPaths(meta("^/[^/]+/$"))?.source).toBe("^\\/[^/]+\\/$");
    expect(otherPaths("<meta content='^/a/$' name='site-check-other-paths'>")?.test("/a/")).toBe(true);
  });

  it("gives undefined for a page with no such tag, and an error for a text that is not a pattern", () => {
    for (const html of ["", "<meta charset=utf-8>", '<meta name="description" content="^/a/$">', meta("")]) expect(otherPaths(html), html).toBeUndefined();
    expect(() => otherPaths(meta("("))).toThrow('the meta tag site-check-other-paths has "(", which is not a regular expression');
  });
});

describe("otherSites", () => {
  const root = otherSites("/", /^\/[^/]+\/$/, (path) => path === "about/");

  it("gives the folder of the other site for its home and for each of its pages", () => {
    expect(["packing/", "packing", "packing/index.html", "packing/docs/guide/", "packing/status/"].map(root)).toEqual(Array(5).fill("packing/"));
  });

  it("gives undefined for the home, a file, the pages of site-pages, and a folder that the site has", () => {
    expect(["", "about.html", "releases/", "status/", "releases/1/", "about/", "about/team/"].map(root)).toEqual(Array(7).fill(undefined));
  });

  it("examines the full path, from the root of the host", () => {
    const other = otherSites("/site/", /^\/site\/other-[a-z]+\/$/);
    expect(["other-a/", "other-a/x/", "docs/other-a/", "docs/"].map(other)).toEqual(["other-a/", "other-a/", undefined, undefined]);
    expect(otherSites("/", undefined)("packing/")).toBeUndefined();
  });
});
