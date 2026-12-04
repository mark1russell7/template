import { describe, expect, it } from "vitest";
import { siteBase } from "../vite.ts";
import { homeRoute, notFoundHtml, routeFiles, routeHtml, routeKind, sectionLabel, type StaticRoute } from "./routes.ts";
import { fileUrl, normalizeBase, resolveSiteUrl, routeHref, routeUrl } from "./site-url.ts";
import { robotsTxt, sitemapXml } from "./sitemap.ts";

const FALLBACK = "https://owner.github.io/repo/";

describe("site URL", () => {
  it("uses SITE_URL, with a slash at the end and a host in lower case", () => {
    expect(resolveSiteUrl("https://Owner.github.io/Repo", FALLBACK)).toBe("https://owner.github.io/Repo/");
    expect(resolveSiteUrl(" https://example.com ", FALLBACK)).toBe("https://example.com/");
    expect(resolveSiteUrl("https://example.com/docs/?a=1#top", FALLBACK)).toBe("https://example.com/docs/");
  });

  it("uses the fallback when SITE_URL is not set or empty", () => {
    expect(resolveSiteUrl(undefined, FALLBACK)).toBe(FALLBACK);
    expect(resolveSiteUrl("  ", FALLBACK)).toBe(FALLBACK);
  });

  it("refuses a value that is not an absolute http or https URL", () => {
    expect(() => resolveSiteUrl("repo", FALLBACK)).toThrow(/absolute URL/);
    expect(() => resolveSiteUrl("ftp://example.com/", FALLBACK)).toThrow(/https:\/\//);
  });

  it("gives the absolute URL of a route, as the links of the app give it", () => {
    expect(routeUrl(FALLBACK, "")).toBe(FALLBACK);
    expect(routeUrl(FALLBACK, "docs/concepts/rules")).toBe("https://owner.github.io/repo/docs/concepts/rules");
    expect(routeUrl(FALLBACK, "/docs/")).toBe("https://owner.github.io/repo/docs");
    expect(routeUrl(FALLBACK, "docs/a b")).toBe("https://owner.github.io/repo/docs/a%20b");
  });

  it("gives each route except the home page a slash at the end, as an option", () => {
    expect(routeUrl(FALLBACK, "", { trailingSlash: true })).toBe(FALLBACK);
    expect(routeUrl(FALLBACK, "catalog/git.status", { trailingSlash: true })).toBe("https://owner.github.io/repo/catalog/git.status/");
  });

  it("gives the absolute URL of a file", () => {
    expect(fileUrl(FALLBACK, "sitemap.xml")).toBe("https://owner.github.io/repo/sitemap.xml");
    expect(fileUrl(FALLBACK, "og/docs/a b.png")).toBe("https://owner.github.io/repo/og/docs/a%20b.png");
  });
});

describe("route links and the base", () => {
  it("gives the link of a route below the base of Vite", () => {
    expect(routeHref("/repo/", "docs/concepts/rules")).toBe("/repo/docs/concepts/rules");
    expect(routeHref("/", "docs/a b")).toBe("/docs/a%20b");
    expect(routeHref("/repo", "docs", { trailingSlash: true })).toBe("/repo/docs/");
    expect(routeHref("https://cdn.example.com/x/", "")).toBe("https://cdn.example.com/x/");
  });

  it("gives / for an empty base", () => {
    expect(normalizeBase(undefined)).toBe("/");
    expect(normalizeBase("")).toBe("/");
    expect(normalizeBase(" / ")).toBe("/");
  });

  it("adds the slashes at the start and the end of the base", () => {
    expect(normalizeBase("repo")).toBe("/repo/");
    expect(normalizeBase("/repo")).toBe("/repo/");
    expect(normalizeBase("/repo/")).toBe("/repo/");
    expect(normalizeBase("a/b")).toBe("/a/b/");
  });

  // A base that starts with "//" is a reference to a different host. Thus a run of slashes at an end becomes one slash.
  it("changes a run of slashes at the start or the end of the base to one slash", () => {
    expect(normalizeBase("//repo//")).toBe("/repo/");
    expect(normalizeBase("///")).toBe("/");
    expect(routeHref("/repo//", "docs")).toBe("/repo/docs");
  });

  it("keeps a full URL as the base", () => {
    expect(normalizeBase("https://cdn.example.org/abc")).toBe("https://cdn.example.org/abc/");
  });

  it("keeps a relative base of Vite, as siteBase did before", () => {
    expect(normalizeBase("./")).toBe("./");
    expect(normalizeBase(".")).toBe("./");
    expect(normalizeBase("./docs")).toBe("./docs/");
    expect(siteBase({ SITE_BASE: "./" })).toBe("./");
  });

  it("gives the base of SITE_BASE with the same rules", () => {
    expect(siteBase({ SITE_BASE: "repo" })).toBe("/repo/");
    expect(siteBase({ SITE_BASE: " /repo " })).toBe("/repo/");
  });
});

describe("sitemap and robots.txt", () => {
  it("lists each URL one time, with escapes", () => {
    const xml = sitemapXml(["https://example.com/", { url: "https://example.com/a?b=1&c=2" }, "https://example.com/"]);
    expect(xml).toMatch(/^<\?xml version="1.0" encoding="UTF-8"\?>\n<urlset xmlns="http:\/\/www.sitemaps.org\/schemas\/sitemap\/0.9">/);
    expect(xml.match(/<url>/g)).toHaveLength(2);
    expect(xml).toContain("  <url>\n    <loc>https://example.com/</loc>\n  </url>");
    expect(xml).toContain("<loc>https://example.com/a?b=1&amp;c=2</loc>");
    expect(xml).not.toContain("<lastmod>");
    expect(xml.endsWith("</urlset>\n")).toBe(true);
  });

  it("gives the date of the last change of a page when it is known, with the indentation of the option", () => {
    const xml = sitemapXml([{ url: "https://example.com/a", lastmod: "2026-10-12T17:06:00+02:00" }, { url: "https://example.com/b", lastmod: undefined }], { indent: "    " });
    expect(xml).toContain("    <url>\n        <loc>https://example.com/a</loc>\n        <lastmod>2026-10-12T17:06:00+02:00</lastmod>\n    </url>");
    expect(xml).toContain("    <url>\n        <loc>https://example.com/b</loc>\n    </url>");
  });

  it("gives each entry with no date the day of the build", () => {
    const xml = sitemapXml(["https://example.com/", { url: "https://example.com/a", lastmod: "2026-01-02" }], { lastModified: "2026-11-03T22:15:00Z" });
    expect(xml).toContain("<loc>https://example.com/</loc>\n    <lastmod>2026-11-03</lastmod>");
    expect(xml).toContain("<lastmod>2026-01-02</lastmod>");
  });

  it("lets all crawlers read the site and gives the sitemap", () => {
    expect(robotsTxt("https://example.com/repo/sitemap.xml").split("\n")).toEqual(["User-agent: *", "Allow: /", "", "Sitemap: https://example.com/repo/sitemap.xml", ""]);
  });
});

const TEMPLATE = `<!doctype html>
<html lang="en">
  <head>
    <meta name="description" content="Tools &amp; more." />
    <title>repo: the &quot;fast&quot; library</title>
  </head>
  <body>
    <div id="root"></div>
  </body>
</html>`;

describe("routes", () => {
  const route: StaticRoute = { path: "docs/api", title: "API <one> – repo", heading: "API", description: `The "API" & more.` };

  it("gives each route its title and its description, with escapes", () => {
    const html = routeHtml(TEMPLATE, route);
    expect(html).toContain("<title>API &lt;one&gt; – repo</title>");
    expect(html).toContain(`<meta name="description" content="The &quot;API&quot; &amp; more." />`);
  });

  it("keeps the description of the template for a route with no description", () => {
    expect(routeHtml(TEMPLATE, { title: "A", description: undefined })).toContain(`<meta name="description" content="Tools &amp; more." />`);
  });

  it("gives the page of an unknown path its title and noindex, with no description", () => {
    const html = notFoundHtml(TEMPLATE, "Page not found – repo");
    expect(html).toContain(`    <title>Page not found – repo</title>\n    <meta name="robots" content="noindex" />\n  </head>`);
    expect(html).not.toContain("description");
    expect(notFoundHtml(TEMPLATE.replace(/^ {4}</gm, "        <"), "X")).toContain(`<title>X</title>\n        <meta name="robots" content="noindex" />`);
  });

  it("gives each route its files, and the home page index.html", () => {
    expect(routeFiles({ path: "" })).toEqual(["index.html"]);
    expect(routeFiles({ path: "docs/concepts" })).toEqual(["docs/concepts.html", "docs/concepts/index.html"]);
  });

  it("reads the home route from the template, with the character references decoded", () => {
    expect(homeRoute(TEMPLATE)).toEqual({ path: "", title: `repo: the "fast" library`, heading: `the "fast" library`, description: "Tools & more." });
    expect(homeRoute(TEMPLATE, { heading: "Home" }).heading).toBe("Home");
    expect(homeRoute("<html></html>", { fallbackTitle: "repo" })).toEqual({ path: "", title: "repo", heading: "repo" });
  });

  it("reads a long template with many title tags and no end tag in linear time", () => {
    const template = "<title>".repeat(200_000);
    expect(homeRoute(template, { fallbackTitle: "repo" }).title).toBe("repo");
    expect(routeHtml(template, { title: "A" })).toBe(template);
    expect(notFoundHtml(`${template}<title>x</title>`, "B")).toBe(`<title>B</title>\n<meta name="robots" content="noindex" />`);
  });

  it("gives the kind of a route", () => {
    expect(routeKind({ path: "" })).toBe("home");
    expect(routeKind({ path: "docs" })).toBe("article");
    expect(routeKind({ path: "play", kind: "page" })).toBe("page");
  });

  it("gives the label of a path segment", () => {
    expect(sectionLabel("getting-started")).toBe("Getting started");
    expect(sectionLabel("api")).toBe("Api");
  });
});
