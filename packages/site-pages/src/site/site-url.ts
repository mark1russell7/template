/**
 * The addresses of a published site: the site URL, the URL of each route and file, and the base path of Vite.
 */

/**
 * This function gives the absolute URL of the published site, with a slash at the end. The value comes from the
 * environment variable `SITE_URL`. Without it, the function uses `fallback`. The function removes the query and the
 * fragment.
 *
 * @throws Error when the URL is not absolute, or when its scheme is not `https:` or `http:`.
 */
export function resolveSiteUrl(value: string | undefined, fallback: string): string {
  const text = (value ?? "").trim() || fallback.trim();
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new Error(`SITE_URL must be an absolute URL, for example https://owner.github.io/repository/. The value is "${text}".`);
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error(`SITE_URL must start with https:// or http://. The value is "${text}".`);
  }
  url.search = "";
  url.hash = "";
  if (!url.pathname.endsWith("/")) url.pathname = `${url.pathname}/`;
  return url.href;
}

/** The options of the route addresses. */
export interface RouteUrlOptions {
  /**
   * True to give each route except the home page a slash at the end, for example `<site URL>docs/api/`. GitHub Pages
   * then serves the `index.html` of the folder with no redirect. The default is false.
   */
  readonly trailingSlash?: boolean | undefined;
}

/** This function encodes each segment of a route path, and drops the empty segments. */
function encodedRoute(routePath: string): string {
  return routePath
    .split("/")
    .filter((segment) => segment !== "")
    .map(encodeURIComponent)
    .join("/");
}

/** This function gives the absolute URL of a route. The route `""` gives the site URL. */
export function routeUrl(siteUrl: string, routePath: string, options: RouteUrlOptions = {}): string {
  const relative = encodedRoute(routePath);
  return new URL(relative !== "" && options.trailingSlash === true ? `${relative}/` : relative, siteUrl).href;
}

/** This function gives the absolute URL of a file of the site, for example `sitemap.xml` or `og/index.png`. */
export function fileUrl(siteUrl: string, file: string): string {
  return new URL(file.split("/").map(encodeURIComponent).join("/"), siteUrl).href;
}

/** This function gives the link of a route below the base of Vite, for example `/repository/docs/api`. */
export function routeHref(base: string, routePath: string, options: RouteUrlOptions = {}): string {
  const relative = encodedRoute(routePath);
  return `${base.endsWith("/") ? base : `${base}/`}${relative !== "" && options.trailingSlash === true ? `${relative}/` : relative}`;
}

/**
 * This function normalizes a base value, for example `repository` or `/repository`. The result has a slash at the
 * start and at the end, as Vite needs. An empty value gives `/`. A full URL, for example the address of a CDN, only
 * gets a slash at the end. A relative base of Vite, `.` or `./`, also only gets a slash at the end.
 */
export function normalizeBase(value: string | undefined): string {
  const trimmed = (value ?? "").trim();
  if (trimmed === "" || trimmed === "/") return "/";
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) || trimmed === "." || trimmed.startsWith("./")) {
    return trimmed.endsWith("/") ? trimmed : `${trimmed}/`;
  }
  const leading = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  return leading.endsWith("/") ? leading : `${leading}/`;
}
