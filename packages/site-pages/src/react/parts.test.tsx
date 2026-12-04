import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { createContentRegistry, type ContentEntry } from "./content.ts";
import { Callout, PageFooter, SectionSidebar, Tab, TableOfContents, Tabs, ThemeToggle } from "./parts.tsx";
import { createMemoryPreferenceStore } from "./preferences.ts";
import { ContentRegistryProvider, PreferenceStoreProvider, SiteLinkProvider, ThemeProvider, useContentRegistry, useStoredFlag, type SiteLinkProps } from "./providers.tsx";

const html = (element: ReactElement): string => renderToStaticMarkup(element);

function entry(key: string, title: string, order: number, nav?: string): ContentEntry<null> {
  return { key: `content/${key}`, frontmatter: { title, description: "", order, ...(nav ? { nav } : {}) }, load: () => Promise.resolve(null) };
}

const REGISTRY = createContentRegistry([entry("docs/index.mdx", "Overview", 1), entry("docs/guide/start.mdx", "Start here", 2, "Start"), entry("docs/guide/next.mdx", "Next steps", 3)], { sourceRoot: "site/content" });

/** A link of a router in these tests: it marks its links, so a test sees that the parts use it. */
function RouterLink({ href, ...rest }: SiteLinkProps): ReactElement {
  return <a data-router="" href={`#${href}`} {...rest} />;
}

describe("Callout", () => {
  it("shows the label of its kind, its title and its children, with the role note", () => {
    const markup = html(
      <Callout type="warning" title="Lost data">
        <p>Body</p>
      </Callout>,
    );
    expect(markup).toContain('class="sp-callout" data-type="warning" role="note"');
    expect(markup).toContain("<strong>Warning</strong>");
    expect(markup).toContain('<span class="sp-callout__title">Lost data</span>');
    expect(markup).toContain("<p>Body</p>");
    expect(html(<Callout>Text</Callout>)).toContain('data-type="note"');
  });
});

describe("Tabs", () => {
  it("shows one tab for each Tab child, and only the first panel", () => {
    const markup = html(
      <Tabs label="Package manager">
        <Tab label="pnpm">pnpm add</Tab>
        <Tab label="npm">npm install</Tab>
        text that is not a tab
      </Tabs>,
    );
    expect(markup).toContain('role="tablist" aria-label="Package manager"');
    expect(markup.match(/role="tab"/g)).toHaveLength(2);
    expect(markup).toMatch(/aria-selected="true"[^>]*tabindex="0"[^>]*>pnpm</);
    expect(markup).toMatch(/aria-selected="false"[^>]*tabindex="-1"[^>]*>npm</);
    expect(markup.match(/role="tabpanel"/g)).toHaveLength(2);
    expect(markup).toMatch(/hidden=""[^>]*>npm install/);
    expect(markup).not.toContain("text that is not a tab");
  });
});

describe("ThemeToggle", () => {
  it("tells the theme of the store and the next theme", () => {
    const markup = html(
      <ThemeProvider store={createMemoryPreferenceStore({ "site:theme": "light" })} storageKey="site:theme">
        <ThemeToggle />
      </ThemeProvider>,
    );
    expect(markup).toContain('aria-label="Theme: Light. Select to use the dark theme."');
    expect(markup).toContain('<span class="sp-theme-toggle__label">Light</span>');
  });

  it("shows the theme auto outside a provider", () => {
    expect(html(<ThemeToggle />)).toContain("Theme: Auto. Select to use the light theme.");
  });
});

describe("SectionSidebar", () => {
  it("shows each page and each group, and marks the page of the path", () => {
    const markup = html(
      <SiteLinkProvider link={RouterLink} path="/docs/guide/start">
        <SectionSidebar label="Docs" items={REGISTRY.sidebar("docs")} />
      </SiteLinkProvider>,
    );
    expect(markup).toContain('aria-label="Docs pages"');
    expect(markup).toContain(">Show the Docs pages</button>");
    expect(markup).toContain('class="sp-sidebar__group-label"');
    expect(markup).toContain(">Guide</span>");
    expect(markup).toMatch(/<a data-router="" href="#\/docs\/guide\/start" class="sp-sidebar__link" aria-current="page">Start<\/a>/);
    expect(markup).toMatch(/href="#\/docs" class="sp-sidebar__link">Overview<\/a>/);
  });

  it("uses plain links with no provider", () => {
    const markup = html(<SectionSidebar label="Docs" items={REGISTRY.sidebar("docs")} />);
    expect(markup).toContain('<a href="/docs/guide/next" class="sp-sidebar__link">Next steps</a>');
    expect(markup).not.toContain("aria-current");
  });
});

describe("PageFooter", () => {
  const page = REGISTRY.page("docs", "guide/start");
  if (!page) throw new Error("The page guide/start is missing.");

  it("shows the file to edit and the previous and the next pages", () => {
    const markup = html(
      <ContentRegistryProvider registry={REGISTRY}>
        <PageFooter page={page} editUrl={(path) => `https://example.org/edit/${path}`} />
      </ContentRegistryProvider>,
    );
    expect(markup).toContain('<a href="https://example.org/edit/site/content/docs/guide/start.mdx">edit its file</a>: <code>site/content/docs/guide/start.mdx</code>');
    expect(markup).toMatch(/rel="prev"[^>]*data-direction="previous"/);
    expect(markup).toContain(">Overview</span>");
    expect(markup).toContain(">Next steps</span>");
  });

  it("shows only the path with no editUrl", () => {
    const markup = html(
      <ContentRegistryProvider registry={REGISTRY}>
        <PageFooter page={page} />
      </ContentRegistryProvider>,
    );
    expect(markup).toContain("To change this page, edit its file: <code>");
  });

  it("needs a registry", () => {
    function Bare(): ReactElement {
      useContentRegistry();
      return <p />;
    }
    expect(() => html(<Bare />)).toThrow("useContentRegistry() needs a ContentRegistryProvider.");
  });
});

describe("TableOfContents", () => {
  it("links each heading, with its depth", () => {
    const markup = html(
      <TableOfContents
        entries={[
          { id: "a", depth: 2, text: "A" },
          { id: "b", depth: 3, text: "B" },
        ]}
      />,
    );
    expect(markup).toContain('<li data-depth="3"><a href="#b" class="sp-toc__link">B</a></li>');
    expect(markup).toContain(">On this page</p>");
  });
});

describe("useStoredFlag", () => {
  it("reads the stored value, or the initial value", () => {
    function Flag({ name }: { readonly name: string }): ReactElement {
      const [value] = useStoredFlag(name, false);
      return <i>{String(value)}</i>;
    }
    expect(html(<Flag name="missing" />)).toBe("<i>false</i>");
    const store = createMemoryPreferenceStore({ wide: "true" });
    expect(html(<PreferenceStoreProvider store={store}><Flag name="wide" /></PreferenceStoreProvider>)).toBe("<i>true</i>");
  });
});
