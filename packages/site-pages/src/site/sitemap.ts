/**
 * The files of a site for the crawlers: `sitemap.xml` and `robots.txt`.
 */

import { escapeAttribute } from "@mark1russell7/text";

/** One page of the sitemap: its absolute URL and, when it is known, the date of its last change in ISO 8601 form. */
export interface SitemapEntry {
  readonly url: string;
  readonly lastmod?: string | undefined;
}

/** The options of `sitemapXml`. */
export interface SitemapOptions {
  /** The date of the last change of each entry with no `lastmod`, in ISO 8601 form. The sitemap keeps its first 10 characters, the day. */
  readonly lastModified?: string | undefined;
  /** The indentation of one level of the XML. The default is two spaces. */
  readonly indent?: string | undefined;
}

/**
 * This function gives the sitemap of a site (https://www.sitemaps.org/protocol.html): one entry for each absolute URL.
 * The URLs must be below the folder of the sitemap, so the build writes the file at the root of the site. The
 * function keeps the first entry of each URL.
 */
export function sitemapXml(pages: readonly (string | SitemapEntry)[], options: SitemapOptions = {}): string {
  const indent = options.indent ?? "  ";
  const fallback = options.lastModified ? options.lastModified.slice(0, 10) : undefined;
  const seen = new Set<string>();
  const entries: string[] = [];
  for (const page of pages) {
    const { url, lastmod = fallback } = typeof page === "string" ? { url: page } : page;
    if (seen.has(url)) continue;
    seen.add(url);
    const lines = [`${indent}${indent}<loc>${escapeAttribute(url)}</loc>`, ...(lastmod ? [`${indent}${indent}<lastmod>${escapeAttribute(lastmod)}</lastmod>`] : [])];
    entries.push(`${indent}<url>\n${lines.join("\n")}\n${indent}</url>`);
  }
  return ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">', ...entries, "</urlset>", ""].join("\n");
}

/**
 * This function gives the `robots.txt` file of a site. It lets all crawlers read all pages, and it gives the absolute
 * URL of the sitemap. A crawler reads this file only at the root of a host. Thus the file applies when the site has
 * its own domain. Below a path, the crawlers find the sitemap through the `<link rel="sitemap">` of each page.
 */
export function robotsTxt(sitemapUrl: string): string {
  return ["User-agent: *", "Allow: /", "", `Sitemap: ${sitemapUrl}`, ""].join("\n");
}
