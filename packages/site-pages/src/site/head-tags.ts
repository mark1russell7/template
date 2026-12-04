/**
 * The head tags of each static page: the canonical URL, Open Graph, the Twitter card, the sitemap link and the
 * structured data (schema.org, JSON-LD).
 */

import { escapeAttribute } from "@mark1russell7/text";
import { routeKind, type StaticRoute } from "./routes.ts";
import { fileUrl, routeUrl } from "./site-url.ts";

/** The author of a library, as a name or as a name and a URL. */
export type SiteAuthor = string | { readonly name: string; readonly url?: string | undefined };

/** The facts about the site and the library, for the head tags of each page. */
export interface SiteFacts {
  /** The absolute URL of the site, with a slash at the end. */
  readonly url: string;
  /** The name of the site. */
  readonly name: string;
  /** The npm name of the library, when it is not the site name. The structured data then gives the site name as `alternateName`. */
  readonly libraryName?: string | undefined;
  /** What the library does. */
  readonly softwareDescription: string;
  /** The URL of the source repository. */
  readonly repository: string;
  /** The SPDX ID of the license, for example `MIT`. */
  readonly license: string;
  readonly keywords?: readonly string[] | undefined;
  readonly version?: string | undefined;
  readonly author?: SiteAuthor | undefined;
}

/** The width of an Open Graph image, in pixels. */
export const OG_IMAGE_WIDTH = 1200;
/** The height of an Open Graph image, in pixels. */
export const OG_IMAGE_HEIGHT = 630;

/** This function gives the file of the Open Graph image of a route in the build output: `og/index.png` for the home page. */
export function ogImageFile(route: Pick<StaticRoute, "path">): string {
  return `og/${route.path === "" ? "index" : route.path}.png`;
}

/** One step of a breadcrumb trail. */
export interface Crumb {
  readonly name: string;
  readonly path: string;
}

/**
 * The form of a breadcrumb trail.
 *
 * - `parents`: the home page, each parent route that exists, and the route. A parent with no page is not in the trail.
 * - `section`: the home page, the first segment of the path as the section, and the route when it is not the section.
 */
export type CrumbForm = "parents" | "section";

/** The options of the head tags. Each option has a default. */
export interface HeadOptions {
  /** The description of a route with no description. The default is the software description of the site. */
  readonly fallbackDescription?: string | undefined;
  /** False when the build makes no Open Graph images. Then no tag refers to an image, and the Twitter card is a summary. The default is true. */
  readonly images?: boolean | undefined;
  /** The value of `og:locale`, or false for no tag. The default is `en_US`. */
  readonly locale?: string | false | undefined;
  /** The language of the library. The default is `TypeScript`. */
  readonly programmingLanguage?: string | undefined;
  /** The platforms of the library. The default is `["Web browsers"]`. */
  readonly runtimePlatforms?: readonly string[] | undefined;
  /** True to give each route except the home page a slash at the end of its URL. The default is false. */
  readonly trailingSlash?: boolean | undefined;
  /** The form of the breadcrumb trail. The default is `parents`. */
  readonly breadcrumbs?: CrumbForm | undefined;
  /** True to give each article the `articleSection` of its route in the structured data. The default is false. */
  readonly articleSection?: boolean | undefined;
  /** True to give each article the author of the site in the structured data. The default is false. */
  readonly articleAuthor?: boolean | undefined;
  /** This function gives the text alternative of the Open Graph image of a route. */
  readonly imageAlt?: ((route: StaticRoute, site: SiteFacts) => string) | undefined;
}

/** This function gives the default text alternative of the Open Graph image of a route. */
export function defaultImageAlt(route: StaticRoute, site: SiteFacts): string {
  return routeKind(route) === "home" ? `${site.name}: ${route.heading}.` : `${route.heading}, a page of the ${site.name} site.`;
}

/** This function gives the breadcrumb trail of a route. The home page has a trail of one step. */
export function breadcrumbs(route: StaticRoute, routes: readonly StaticRoute[], site: Pick<SiteFacts, "name">, form: CrumbForm = "parents"): Crumb[] {
  const crumbs: Crumb[] = [{ name: site.name, path: "" }];
  if (route.path === "") return crumbs;
  const segments = route.path.split("/");
  if (form === "section") {
    const section = segments[0] ?? "";
    crumbs.push({ name: route.section || section, path: section });
    if (route.path !== section) crumbs.push({ name: route.heading, path: route.path });
    return crumbs;
  }
  const byPath = new Map(routes.map((candidate) => [candidate.path, candidate]));
  for (let count = 1; count <= segments.length; count += 1) {
    const prefix = segments.slice(0, count).join("/");
    const found = prefix === route.path ? route : byPath.get(prefix);
    if (found === undefined) continue;
    crumbs.push({ name: found.crumb ?? found.heading, path: prefix });
  }
  return crumbs;
}

function licenseUrl(spdx: string): string {
  return `https://opensource.org/licenses/${encodeURIComponent(spdx)}`;
}

function person(author: SiteAuthor | undefined): Record<string, unknown> {
  if (author === undefined) return {};
  const { name, url } = typeof author === "string" ? { name: author, url: undefined } : author;
  return { author: { "@type": "Person", name, ...(url === undefined ? {} : { url }) } };
}

function described(description: string | undefined): Record<string, unknown> {
  return description === undefined ? {} : { description };
}

/**
 * This function gives the schema.org data of a route, as JSON-LD. The home page gets the site and the library. An
 * article gets a `TechArticle`, and another page gets a `WebPage`. Each page except the home page also gets its
 * breadcrumbs.
 */
export function structuredData(route: StaticRoute, routes: readonly StaticRoute[], site: SiteFacts, options: HeadOptions = {}): Record<string, unknown> {
  const websiteId = `${site.url}#website`;
  const softwareId = `${site.url}#software`;
  const libraryName = site.libraryName ?? site.name;
  const urlOptions = { trailingSlash: options.trailingSlash };
  const kind = routeKind(route);
  if (kind === "home") {
    const keywords = site.keywords ?? [];
    return {
      "@context": "https://schema.org",
      "@graph": [
        { "@type": "WebSite", "@id": websiteId, url: site.url, name: site.name, ...described(route.description), inLanguage: "en" },
        {
          "@type": "SoftwareSourceCode",
          "@id": softwareId,
          name: libraryName,
          ...(site.libraryName === undefined ? {} : { alternateName: site.name }),
          description: site.softwareDescription,
          url: site.url,
          codeRepository: site.repository,
          programmingLanguage: options.programmingLanguage ?? "TypeScript",
          runtimePlatform: options.runtimePlatforms ?? ["Web browsers"],
          license: licenseUrl(site.license),
          ...(keywords.length === 0 ? {} : { keywords: keywords.join(", ") }),
          ...(site.version === undefined ? {} : { version: site.version }),
          ...person(site.author),
        },
      ],
    };
  }
  const url = routeUrl(site.url, route.path, urlOptions);
  const image = options.images === false ? {} : { image: fileUrl(site.url, ogImageFile(route)) };
  const isPartOf = { "@type": "WebSite", "@id": websiteId, name: site.name, url: site.url };
  const about = { "@type": "SoftwareSourceCode", "@id": softwareId, name: libraryName, codeRepository: site.repository };
  const page =
    kind === "article"
      ? {
          "@type": "TechArticle",
          "@id": `${url}#article`,
          headline: route.heading,
          ...described(route.description),
          url,
          mainEntityOfPage: url,
          ...image,
          ...(options.articleSection === true && route.section ? { articleSection: route.section } : {}),
          inLanguage: "en",
          isPartOf,
          about,
          ...(options.articleAuthor === true ? person(site.author) : {}),
        }
      : { "@type": "WebPage", "@id": `${url}#page`, name: route.heading, ...described(route.description), url, ...image, inLanguage: "en", isPartOf, about };
  return {
    "@context": "https://schema.org",
    "@graph": [
      page,
      {
        "@type": "BreadcrumbList",
        itemListElement: breadcrumbs(route, routes, site, options.breadcrumbs).map((crumb, index) => ({
          "@type": "ListItem",
          position: index + 1,
          name: crumb.name,
          item: routeUrl(site.url, crumb.path, urlOptions),
        })),
      },
    ],
  };
}

/**
 * This function gives the JSON of a value for a script element. Each `<`, `>` and `&`, and each line separator
 * U+2028 and U+2029, becomes an escape. Thus the text cannot close the element.
 */
export function jsonForScript(value: unknown): string {
  const escape = (character: string): string => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`;
  return JSON.stringify(value)
    .replace(/[<>&]/g, escape)
    .replace(new RegExp(`[${String.fromCharCode(0x2028, 0x2029)}]`, "g"), escape);
}

/**
 * This function gives the head tags of a route, one tag on each line, with no indentation. The tags are the canonical
 * URL, Open Graph, the Twitter card, the sitemap link and the JSON-LD data. A route with `noindex` also gets a
 * `robots` tag. The template already holds the title and the description (refer to `routeHtml`).
 */
export function headTags(route: StaticRoute, routes: readonly StaticRoute[], site: SiteFacts, options: HeadOptions = {}): string {
  const kind = routeKind(route);
  const url = routeUrl(site.url, route.path, { trailingSlash: options.trailingSlash });
  const image = fileUrl(site.url, ogImageFile(route));
  const description = route.description ?? options.fallbackDescription ?? site.softwareDescription;
  const title = kind === "home" ? route.title : route.heading;
  const alt = (options.imageAlt ?? defaultImageAlt)(route, site);
  const images = options.images !== false;
  const locale = options.locale ?? "en_US";
  const meta = (attribute: "name" | "property", key: string, value: string): string => `<meta ${attribute}="${key}" content="${escapeAttribute(value)}" />`;
  const tags = [
    ...(route.noindex === true ? [meta("name", "robots", "noindex")] : []),
    `<link rel="canonical" href="${escapeAttribute(url)}" />`,
    meta("property", "og:type", kind === "article" ? "article" : "website"),
    meta("property", "og:site_name", site.name),
    ...(locale === false ? [] : [meta("property", "og:locale", locale)]),
    meta("property", "og:title", title),
    meta("property", "og:description", description),
    meta("property", "og:url", url),
    ...(images
      ? [
          meta("property", "og:image", image),
          meta("property", "og:image:type", "image/png"),
          meta("property", "og:image:width", String(OG_IMAGE_WIDTH)),
          meta("property", "og:image:height", String(OG_IMAGE_HEIGHT)),
          meta("property", "og:image:alt", alt),
        ]
      : []),
    ...(kind === "article" && route.section ? [meta("property", "article:section", route.section)] : []),
    // A large image card needs an image. With no image, the card is a summary.
    meta("name", "twitter:card", images ? "summary_large_image" : "summary"),
    meta("name", "twitter:title", title),
    meta("name", "twitter:description", description),
    ...(images ? [meta("name", "twitter:image", image), meta("name", "twitter:image:alt", alt)] : []),
    `<link rel="sitemap" type="application/xml" href="${escapeAttribute(fileUrl(site.url, "sitemap.xml"))}" />`,
    `<script type="application/ld+json">${jsonForScript(structuredData(route, routes, site, options))}</script>`,
  ];
  return tags.join("\n");
}
