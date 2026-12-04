import { describe, expect, it } from "vitest";
import { breadcrumbs, defaultImageAlt, headTags, jsonForScript, ogImageFile, structuredData, type SiteFacts } from "./head-tags.ts";
import type { StaticRoute } from "./routes.ts";

const SITE: SiteFacts = {
  url: "https://owner.github.io/lib/",
  name: "lib",
  softwareDescription: "The library.",
  repository: "https://github.com/owner/lib",
  license: "MIT",
  keywords: ["main thread", "INP"],
  author: { name: "A. Author", url: "https://github.com/owner" },
};

const HOME: StaticRoute = { path: "", title: "lib: browser main-thread lag", heading: "Measure the main thread", description: "The home.", kind: "home", crumb: "lib" };
const DOCS: StaticRoute = { path: "docs", title: "Overview – lib", heading: "Overview", description: "The docs.", kind: "article", section: "Docs", crumb: "Docs" };
const MONITORS: StaticRoute = { path: "docs/monitors", title: "All monitors – lib", heading: "All monitors", kind: "article", section: "Monitors" };
const DRIFT: StaticRoute = { path: "docs/monitors/drift-lag", title: "DriftLag – lib", heading: "DriftLag", description: `The "lag" <here>.`, kind: "article", section: "Monitors" };
const PLAYGROUND: StaticRoute = { path: "playground", title: "Playground – lib", heading: "Playground", description: "Live.", kind: "page", section: "Playground", crumb: "Playground" };
const RUN: StaticRoute = { path: "results/r1/tests", title: "Tests of run r1 – lib", heading: "Tests of run r1", kind: "page", section: "Results", noindex: true };
const ROUTES = [HOME, DOCS, MONITORS, DRIFT, PLAYGROUND, RUN];

/** This function gives the JSON-LD object of the head tags. */
function jsonLd(tags: string): unknown {
  const text = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(tags)?.[1];
  if (text === undefined) throw new Error("No JSON-LD");
  return JSON.parse(text);
}

function graphOf(data: Record<string, unknown>): Record<string, unknown>[] {
  return data["@graph"] as Record<string, unknown>[];
}

describe("head tags", () => {
  it("gives an article its canonical URL, Open Graph, the Twitter card and the sitemap", () => {
    const tags = headTags(DRIFT, ROUTES, SITE, { fallbackDescription: "Fallback." });
    const url = "https://owner.github.io/lib/docs/monitors/drift-lag";
    const image = "https://owner.github.io/lib/og/docs/monitors/drift-lag.png";
    expect(tags).toContain(`<link rel="canonical" href="${url}" />`);
    expect(tags).toContain(`<meta property="og:url" content="${url}" />`);
    expect(tags).toContain(`<meta property="og:type" content="article" />`);
    expect(tags).toContain(`<meta property="og:site_name" content="lib" />`);
    expect(tags).toContain(`<meta property="og:locale" content="en_US" />`);
    expect(tags).toContain(`<meta property="og:title" content="DriftLag" />`);
    expect(tags).toContain(`<meta property="og:description" content="The &quot;lag&quot; &lt;here&gt;." />`);
    expect(tags).toContain(`<meta property="og:image" content="${image}" />`);
    expect(tags).toContain(`<meta property="og:image:width" content="1200" />`);
    expect(tags).toContain(`<meta property="og:image:height" content="630" />`);
    expect(tags).toContain(`<meta property="og:image:alt" content="DriftLag, a page of the lib site." />`);
    expect(tags).toContain(`<meta property="article:section" content="Monitors" />`);
    expect(tags).toContain(`<meta name="twitter:card" content="summary_large_image" />`);
    expect(tags).toContain(`<meta name="twitter:image" content="${image}" />`);
    expect(tags).toContain(`<link rel="sitemap" type="application/xml" href="https://owner.github.io/lib/sitemap.xml" />`);
    expect(tags).not.toContain("noindex");
    expect(tags.split("\n").every((line) => line.startsWith("<"))).toBe(true);
  });

  it("gives the home page the full title, the type website and the site URL", () => {
    const tags = headTags(HOME, ROUTES, SITE);
    expect(tags).toContain(`<link rel="canonical" href="https://owner.github.io/lib/" />`);
    expect(tags).toContain(`<meta property="og:type" content="website" />`);
    expect(tags).toContain(`<meta property="og:title" content="lib: browser main-thread lag" />`);
    expect(tags).toContain(`<meta property="og:image" content="https://owner.github.io/lib/og/index.png" />`);
    expect(tags).not.toContain("article:section");
  });

  it("uses the fallback description, else the description of the software", () => {
    expect(headTags(MONITORS, ROUTES, SITE, { fallbackDescription: "Fallback." })).toContain(`<meta name="twitter:description" content="Fallback." />`);
    expect(headTags(MONITORS, ROUTES, SITE)).toContain(`<meta property="og:description" content="The library." />`);
  });

  it("tells search engines not to keep a noindex page", () => {
    const tags = headTags(RUN, ROUTES, SITE);
    expect(tags.split("\n")[0]).toBe(`<meta name="robots" content="noindex" />`);
    expect(tags).toContain(`<meta property="og:type" content="website" />`);
  });

  it("names no image with no images, and the Twitter card is then a summary", () => {
    const tags = headTags(DRIFT, ROUTES, SITE, { images: false });
    expect(tags).not.toContain("og:image");
    expect(tags).not.toContain("twitter:image");
    expect(tags).toContain(`<meta name="twitter:card" content="summary" />`);
    expect(graphOf(structuredData(DRIFT, ROUTES, SITE, { images: false }))[0]).not.toHaveProperty("image");
  });

  it("follows the options of locale, the text alternative and the slash at the end", () => {
    const tags = headTags(DRIFT, ROUTES, SITE, { locale: false, imageAlt: (route) => `Card of ${route.heading}.`, trailingSlash: true });
    expect(tags).not.toContain("og:locale");
    expect(tags).toContain(`<meta property="og:image:alt" content="Card of DriftLag." />`);
    expect(tags).toContain(`<link rel="canonical" href="https://owner.github.io/lib/docs/monitors/drift-lag/" />`);
    expect(tags).toContain(`<meta property="og:image" content="https://owner.github.io/lib/og/docs/monitors/drift-lag.png" />`);
  });

  it("gives the home page a WebSite and a SoftwareSourceCode in TypeScript under the MIT license", () => {
    expect(jsonLd(headTags(HOME, ROUTES, SITE))).toEqual(structuredData(HOME, ROUTES, SITE));
    expect(structuredData(HOME, ROUTES, SITE)).toEqual({
      "@context": "https://schema.org",
      "@graph": [
        { "@type": "WebSite", "@id": "https://owner.github.io/lib/#website", url: "https://owner.github.io/lib/", name: "lib", description: "The home.", inLanguage: "en" },
        {
          "@type": "SoftwareSourceCode",
          "@id": "https://owner.github.io/lib/#software",
          name: "lib",
          description: "The library.",
          url: "https://owner.github.io/lib/",
          codeRepository: "https://github.com/owner/lib",
          programmingLanguage: "TypeScript",
          runtimePlatform: ["Web browsers"],
          license: "https://opensource.org/licenses/MIT",
          keywords: "main thread, INP",
          author: { "@type": "Person", name: "A. Author", url: "https://github.com/owner" },
        },
      ],
    });
  });

  it("gives the npm name of the library and the site name as its other name", () => {
    const software = graphOf(structuredData(HOME, ROUTES, { ...SITE, libraryName: "@owner/lib", author: "A. Author", version: "1.2.3" }, { runtimePlatforms: ["Node.js"] }))[1];
    expect(software).toMatchObject({ name: "@owner/lib", alternateName: "lib", version: "1.2.3", runtimePlatform: ["Node.js"], author: { "@type": "Person", name: "A. Author" } });
  });

  it("gives an article a TechArticle and a BreadcrumbList", () => {
    const graph = graphOf(structuredData(DRIFT, ROUTES, SITE, { articleSection: true, articleAuthor: true }));
    expect(graph[0]).toMatchObject({
      "@type": "TechArticle",
      headline: "DriftLag",
      url: "https://owner.github.io/lib/docs/monitors/drift-lag",
      image: "https://owner.github.io/lib/og/docs/monitors/drift-lag.png",
      articleSection: "Monitors",
      about: { "@type": "SoftwareSourceCode", codeRepository: "https://github.com/owner/lib" },
      author: { "@type": "Person", name: "A. Author" },
    });
    expect(graph[1]).toEqual({
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "lib", item: "https://owner.github.io/lib/" },
        { "@type": "ListItem", position: 2, name: "Docs", item: "https://owner.github.io/lib/docs" },
        { "@type": "ListItem", position: 3, name: "All monitors", item: "https://owner.github.io/lib/docs/monitors" },
        { "@type": "ListItem", position: 4, name: "DriftLag", item: "https://owner.github.io/lib/docs/monitors/drift-lag" },
      ],
    });
    expect(graphOf(structuredData(DRIFT, ROUTES, SITE))[0]).not.toHaveProperty("articleSection");
    expect(graphOf(structuredData(DRIFT, ROUTES, SITE))[0]).not.toHaveProperty("author");
  });

  it("gives a page of the app a WebPage", () => {
    const graph = graphOf(structuredData(PLAYGROUND, ROUTES, SITE));
    expect(graph[0]).toMatchObject({ "@type": "WebPage", name: "Playground", url: "https://owner.github.io/lib/playground" });
    expect(graph[1]).toMatchObject({ "@type": "BreadcrumbList", itemListElement: [{ name: "lib" }, { name: "Playground" }] });
  });

  it("puts only the parent routes that exist into the breadcrumbs", () => {
    expect(breadcrumbs(DRIFT, [HOME, DRIFT], SITE).map((crumb) => crumb.path)).toEqual(["", "docs/monitors/drift-lag"]);
    expect(breadcrumbs(RUN, ROUTES, SITE).map((crumb) => crumb.name)).toEqual(["lib", "Tests of run r1"]);
    expect(breadcrumbs(HOME, ROUTES, SITE)).toEqual([{ name: "lib", path: "" }]);
  });

  it("gives the section form of the breadcrumbs: the home page, the section and the page", () => {
    const route: StaticRoute = { path: "catalog/git.status", title: "git.status", heading: "git.status", section: "Procedures" };
    expect(breadcrumbs(route, [], SITE, "section")).toEqual([
      { name: "lib", path: "" },
      { name: "Procedures", path: "catalog" },
      { name: "git.status", path: "catalog/git.status" },
    ]);
    expect(breadcrumbs({ path: "catalog", title: "Catalog", heading: "Catalog", section: "Procedures" }, [], SITE, "section")).toEqual([
      { name: "lib", path: "" },
      { name: "Procedures", path: "catalog" },
    ]);
  });

  it("escapes the JSON so that a text cannot close the script element", () => {
    const value = "</script><script>alert(1)</script> & \u2028\u2029";
    const text = jsonForScript({ value });
    expect(text).not.toMatch(/[<>&\u2028\u2029]/);
    expect(JSON.parse(text)).toEqual({ value });
  });

  it("names the image files and the text alternatives", () => {
    expect(ogImageFile(HOME)).toBe("og/index.png");
    expect(ogImageFile(DRIFT)).toBe("og/docs/monitors/drift-lag.png");
    expect(defaultImageAlt(HOME, SITE)).toBe("lib: Measure the main thread.");
  });
});
