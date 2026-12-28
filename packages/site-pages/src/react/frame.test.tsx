// The HTML that a build writes for the frame and the content parts of the kit: the head, the layout, the cards, the code, the
// table and the footer. The gallery test looks at the same parts in a browser.
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Card, CardGrid } from "./cards.tsx";
import { CodeBlock } from "./code-block.tsx";
import { DocsPage } from "./docs-page.tsx";
import { SiteLinkProvider } from "./providers.tsx";
import { MarkdownTable, ScrollTable } from "./scroll-table.tsx";
import { SiteFooter } from "./site-footer.tsx";
import { MAIN_ID, SiteHead, SiteShell } from "./site-shell.tsx";

const at = (path: string, element: ReactElement): string => renderToStaticMarkup(<SiteLinkProvider path={path}>{element}</SiteLinkProvider>);
const ITEMS = [
  { href: "/", label: "Home" },
  { href: "/docs", label: "Docs" },
  { href: "/docs-old", label: "Old" },
];
/** The labels of the links that have the mark of the page that shows. */
const current = (html: string): string[] => [...html.matchAll(/<a [^>]*aria-current="page"[^>]*>([^<]*)</g)].map((found) => found[1] ?? "");

describe("the head and the frame", () => {
  it("marks the section of the page, and not a section with the same start", () => {
    const head = <SiteHead name="Kit" items={ITEMS} />;
    expect(current(at("/docs/guide/start/", head))).toEqual(["Docs"]);
    expect(current(at("/docs/", head))).toEqual(["Docs"]);
    expect(current(at("/docs-old", head))).toEqual(["Old"]);
    expect(current(at("/", head))).toEqual(["Home"]);
  });

  it("has a closed menu in the HTML of the build, and a button that names it", () => {
    const html = at("/", <SiteHead name="Kit" items={ITEMS} tools={<button type="button">Search</button>} />);
    const id = /aria-expanded="false" aria-controls="([^"]+)"/.exec(html)?.[1];
    expect(id).toBeDefined();
    expect(html).toContain(`<div id="${id ?? ""}" class="sp-head__panel"><nav`);
    expect(html).toContain('<div class="sp-head__tools"><button type="button">Search</button></div>');
  });

  it("starts with the link to the main part, and has one header, one main and one footer in this order", () => {
    const html = at("/", <SiteShell head={<SiteHead name="Kit" items={ITEMS} />} footer={<SiteFooter>MIT</SiteFooter>}>Page</SiteShell>);
    expect(html).toMatch(new RegExp(`^<div class="sp-shell"><a href="#${MAIN_ID}"`));
    expect([...html.matchAll(/<(header|main|footer)[ >]/g)].map((found) => found[1])).toEqual(["header", "main", "footer"]);
    expect(html).toContain(`<main id="${MAIN_ID}" tabindex="-1"`);
  });

  it("gives the footer no list when it has no links", () => {
    expect(at("/", <SiteFooter>MIT</SiteFooter>)).not.toContain("<nav");
    expect(at("/", <SiteFooter links={[{ href: "/llms.txt", label: "llms.txt" }]}>MIT</SiteFooter>)).toContain('<a href="/llms.txt" class="sp-foot__link">llms.txt</a>');
  });
});

describe("the layout of a page", () => {
  it("puts the title before the table of contents, and the text after it", () => {
    const html = at("/docs/a", <DocsPage title="Start" description="First." group="Guide" sidebar="SIDE" toc="TOC" footer="END">TEXT</DocsPage>);
    const order = ["SIDE", "Guide", "<h1", "First.", "TOC", "TEXT", "END"].map((part) => html.indexOf(part));
    expect(order).not.toContain(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(html).toContain('<div class="prose">');
  });

  it("marks the columns that it has, so an empty column takes no place", () => {
    expect(at("/", <DocsPage title="A" />)).toMatch(/^<div class="sp-layout"><article/);
    expect(at("/", <DocsPage title="A" sidebar="S" wide busy />)).toMatch(/^<div class="sp-layout" data-layout="wide" data-sidebar=""><div.*aria-busy="true"/);
  });
});

describe("the content parts", () => {
  it("gives a card with a page one link, in a heading of its level", () => {
    const html = at("/", <CardGrid label="Guides"><Card title="Start" href="/docs/a" level={2} text="A text." badge="New" /><Card title="Plain">More</Card></CardGrid>);
    expect(html).toContain('<h2 class="sp-cards__title"><a href="/docs/a" class="sp-cards__link">Start</a></h2>');
    expect(html).toContain('<h3 class="sp-cards__title">Plain</h3>');
    expect(html.match(/<a /g)).toHaveLength(1);
    expect(html).toContain('<ul class="sp-cards" role="list" aria-label="Guides">');
  });

  it("keeps the code of a block with its label, and a button that copies it", () => {
    const html = at("/", <CodeBlock label="a.ts"><code>const a = 1;</code></CodeBlock>);
    expect(html).toContain("<code>const a = 1;</code>");
    expect(html).toContain("a.ts");
    expect(html).toMatch(/<button[^>]*type="button"[^>]*>/);
  });

  it("puts a table of Markdown in a box, with no tab stop before the browser measures it", () => {
    const html = at("/", <MarkdownTable><tbody><tr><td>1</td></tr></tbody></MarkdownTable>);
    expect(html).toContain("<table><tbody><tr><td>1</td></tr></tbody></table>");
    expect(html).toContain("sp-table");
    expect(html).not.toContain("tabindex");
    expect(at("/", <ScrollTable label="Options" className="own"><table /></ScrollTable>)).toContain("own");
  });
});
