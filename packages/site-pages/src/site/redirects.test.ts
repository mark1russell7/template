import { describe, expect, it } from "vitest";
import { hasNoindex } from "../check/not-found.ts";
import { folderRedirects, redirectHtml } from "./redirects.ts";
import type { StaticRoute } from "./routes.ts";

const route = (path: string, more: Partial<StaticRoute> = {}): StaticRoute => ({ path, title: `${path} – lib`, heading: path, ...more });
const pairs = (routes: readonly StaticRoute[]): string[] => folderRedirects(routes).map(({ path, target }) => `${path} > ${target.path}`);

describe("the redirects of the folders", () => {
  it("sends each folder with no page to the first route below it, in the order of the routes", () => {
    expect(pairs([route(""), route("docs"), route("docs/start/setup"), route("docs/concepts/marks"), route("docs/concepts/areas"), route("api/a/b/c")])).toEqual([
      "api > api/a/b/c",
      "api/a > api/a/b/c",
      "api/a/b > api/a/b/c",
      "docs/concepts > docs/concepts/marks",
      "docs/start > docs/start/setup",
    ]);
  });

  it("gives no redirect for a folder with a page of its own, also when the page comes later", () => {
    expect(pairs([route("docs/api"), route("docs")])).toEqual([]);
    expect(pairs([route("")])).toEqual([]);
    expect(pairs([])).toEqual([]);
  });

  it("goes to a draft only when the folder has no other route", () => {
    expect(pairs([route("a/draft", { noindex: true }), route("a/final"), route("b/draft", { noindex: true }), route("b/draft-2", { noindex: true })])).toEqual(["a > a/final", "b > b/draft"]);
  });
});

describe("the HTML of a redirect", () => {
  it("goes to the target with no script, and search engines get only the target", () => {
    const html = redirectHtml(route("docs/a&b", { title: "A & <B>", heading: "A & <B>" }), { href: '/repo/docs/a%26b"', canonical: "https://owner.github.io/repo/docs/a%26b" });
    expect(html).toContain("<title>A &amp; &lt;B&gt;</title>");
    expect(html).toContain('<meta http-equiv="refresh" content="0; url=/repo/docs/a%26b&quot;" />');
    expect(html).toContain('<link rel="canonical" href="https://owner.github.io/repo/docs/a%26b" />');
    expect(html).toContain('<a href="/repo/docs/a%26b&quot;">A &amp; &lt;B&gt;</a>');
    expect(hasNoindex(html)).toBe(true);
    expect(html).not.toContain("<script");
  });
});
