/**
 * The other sites of the host of a site. The site of an owner is at the root of its host, for example `owner.github.io`.
 * GitHub Pages serves the sites of the other repositories in the folders of the same host. Thus a path of this host, for
 * example `/packing/`, can be a page of the site or another site.
 *
 * A site names the paths of the other sites in the meta tag `site-check-other-paths` of its home page. The site bar and
 * the navigation crawl read this tag. The rules are functions with no I/O.
 */

/** This function tells if the built site has a folder or a file at a path from the site home, for example `docs/`. */
export type HasPath = (path: string) => boolean;

/** This function gives the path of the other site that serves a path from the site home, or undefined for a page of the site. */
export type OtherSite = (path: string) => string | undefined;

/** The folders of the pages of site-pages. They are always a part of the site. */
const SITE_PAGES: readonly string[] = ["releases/", "status/"];

/**
 * This function gives the pattern of the meta tag `site-check-other-paths` of an HTML page, or undefined for a page with no
 * such tag. It throws an error for a text that is not a regular expression.
 */
export function otherPaths(html: string): RegExp | undefined {
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi)) {
    const value = (name: string): string | undefined => {
      const match = new RegExp(`\\s${name}=(?:"([^"]*)"|'([^']*)')`, "i").exec(tag);
      return match?.[1] ?? match?.[2];
    };
    if (value("name") !== "site-check-other-paths") continue;
    const content = value("content") ?? "";
    if (content === "") return undefined;
    try {
      return new RegExp(content);
    } catch {
      throw new Error(`the meta tag site-check-other-paths has "${content}", which is not a regular expression`);
    }
  }
  return undefined;
}

/**
 * This function gives the rule of the other sites, from the path of the site home (`base`) and the pattern of the site.
 * Each folder of a path counts, so `/packing/docs/` is a page of the site `/packing/`. A path that the built site has is
 * a page of the site, also when the pattern matches. The Releases page and the Status page are pages of the site too.
 */
export function otherSites(base: string, pattern: RegExp | undefined, has: HasPath = () => false): OtherSite {
  if (pattern === undefined) return () => undefined;
  return (path) => {
    const parts = path.split("/").filter(Boolean);
    // The last part of `about.html` is a file, not a folder. The last part of `packing` can be a folder.
    if (!path.endsWith("/") && parts.at(-1)?.includes(".")) parts.pop();
    for (let count = 1; count <= parts.length; count++) {
      const folder = `${parts.slice(0, count).join("/")}/`;
      if (SITE_PAGES.includes(folder) || has(folder)) return undefined;
      if (pattern.test(`${base}${folder}`)) return folder;
    }
    return undefined;
  };
}
