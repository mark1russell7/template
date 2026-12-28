/**
 * A small docs site with each part of the kit. The tests of the parts use it in a browser. It has long names, a wide table and
 * a long line of code, because these are the cases that break a page on a phone.
 */
import type { ReactElement } from "react";
import {
  Callout,
  Card,
  CardGrid,
  CodeBlock,
  ContentRegistryProvider,
  createContentRegistry,
  createMemoryPreferenceStore,
  DocsPage,
  MarkdownTable,
  PageFooter,
  PreferenceStoreProvider,
  SectionSidebar,
  SiteFooter,
  SiteHead,
  SiteLinkProvider,
  SiteShell,
  Tab,
  TableOfContents,
  Tabs,
  ThemeProvider,
  ThemeToggle,
  type ContentEntry,
  type TocEntry,
} from "../index.ts";

function entry(key: string, title: string, order: number): ContentEntry<null> {
  return { key: `content/${key}`, frontmatter: { title, description: "", order }, load: () => Promise.resolve(null) };
}

const REGISTRY = createContentRegistry(
  [
    entry("docs/index.mdx", "Overview", 1),
    entry("docs/guide/start.mdx", "Start with one page", 2),
    entry("docs/guide/pages.mdx", "Add more pages to the site", 3),
    entry("docs/guide/wide.mdx", "createWideTableOfMeasurements", 4),
    entry("docs/reference/options.mdx", "Options", 5),
    entry("docs/reference/errors.mdx", "Errors and their causes", 6),
  ],
  { sourceRoot: "content" },
);

const TOC: readonly TocEntry[] = [
  { id: "install", depth: 2, text: "Install the package" },
  { id: "with-a-lockfile", depth: 3, text: "With a lockfile" },
  { id: "options", depth: 2, text: "Options" },
  { id: "next", depth: 2, text: "What to read next" },
];

/** A part of a line of code as the highlighter gives it: a light and a dark color. */
function Token({ light, dark, children }: { readonly light: string; readonly dark: string; readonly children: string }): ReactElement {
  return <span style={{ "--shiki-light": light, "--shiki-dark": dark } as Record<string, string>}>{children}</span>;
}

const KEYWORD = { light: "#CF222E", dark: "#FF7B72" };
const STRING = { light: "#0A3069", dark: "#A5D6FF" };
const COMMENT = { light: "#59636E", dark: "#9198A1" };

function Highlighted(): ReactElement {
  return (
    <CodeBlock className="shiki" label="vite.config.ts">
      <code>
        <Token {...COMMENT}>{"// The plugin makes one HTML file for each route\n"}</Token>
        <Token {...KEYWORD}>import</Token>
        {" { sitePages } "}
        <Token {...KEYWORD}>from</Token> <Token {...STRING}>{'"@mark1russell7/site-pages/vite"'}</Token>
        {";\n\n"}
        <Token {...KEYWORD}>export default</Token>
        {" { plugins: [sitePages({ routes: ["}
        <Token {...STRING}>{'"/", "/docs", "/docs/guide/start", "/docs/guide/pages"'}</Token>
        {"] })] };\n"}
      </code>
    </CodeBlock>
  );
}

function Options(): ReactElement {
  return (
    <MarkdownTable>
      <thead>
        <tr>
          <th>Option</th>
          <th>Type</th>
          <th>Default</th>
          <th style={{ textAlign: "right" }}>Limit</th>
          <th>Effect</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>
            <code>maximumNumberOfRenderedPages</code>
          </td>
          <td>
            <code>number | undefined</code>
          </td>
          <td>
            <code>undefined</code>
          </td>
          <td style={{ textAlign: "right" }}>4,096</td>
          <td>The build stops after this number of pages.</td>
        </tr>
        <tr>
          <td>
            <code>base</code>
          </td>
          <td>
            <code>string</code>
          </td>
          <td>
            <code>&quot;/&quot;</code>
          </td>
          <td style={{ textAlign: "right" }}>1</td>
          <td>The path of the site on its host.</td>
        </tr>
      </tbody>
    </MarkdownTable>
  );
}

function Text(): ReactElement {
  return (
    <>
      <p>
        This page shows each part of the kit. It has a <a href="#options">link in the text</a> and a name in code: <code>createBrowserPreferenceStore</code>.
      </p>
      <h2 id="install">Install the package</h2>
      <Tabs label="Package manager">
        <Tab label="pnpm">
          <CodeBlock>
            <code>pnpm add @mark1russell7/site-pages</code>
          </CodeBlock>
        </Tab>
        <Tab label="npm">
          <CodeBlock>
            <code>npm install @mark1russell7/site-pages</code>
          </CodeBlock>
        </Tab>
      </Tabs>
      <h3 id="with-a-lockfile">With a lockfile</h3>
      <ul>
        <li>The lockfile names each version.</li>
        <li>The build is the same on each computer.</li>
      </ul>
      <Highlighted />
      <Callout title="Hidden pages">
        <p>
          A page with the status <code>hidden</code> is not in the sidebar. Its address works, so <a href="#next">a link to it</a> works too.
        </p>
      </Callout>
      <Callout type="caution">
        <p>A large image makes the first load slow.</p>
      </Callout>
      <Callout type="warning" title="Lost data">
        <p>The command deletes the output folder before the build.</p>
      </Callout>
      <h2 id="options">Options</h2>
      <Options />
      <h2 id="next">What to read next</h2>
      <CardGrid>
        <Card title="Add more pages to the site" href="/docs/guide/pages" text="Make a file in the content folder, and give it a title and an order." />
        <Card title="Options" href="/docs/reference/options" text="Each option, its type and its default." badge="New" />
      </CardGrid>
    </>
  );
}

function Home(): ReactElement {
  return (
    <DocsPage title="A docs site with one set of parts" description="The kit gives the frame, the text styles and the colors. The site gives the words." bodyClassName="home">
      <CardGrid label="Sections">
        <Card level={2} title="Guide" href="/docs/guide/start" text="Make the first page, then add more pages." badge="4 pages" />
        <Card level={2} title="Reference" href="/docs/reference/options" text="Each option and each error, with its cause.">
          <p>
            Status: stable. <a href="/docs/reference/errors">Read the errors</a>
          </p>
        </Card>
        <Card level={2} title="createWideTableOfMeasurements" href="/docs/guide/wide" text="A page with the full width for its table." />
        <Card level={2} title="A card with no link" text="This card only tells a fact." />
      </CardGrid>
    </DocsPage>
  );
}

/** The gallery keeps nothing between two pages. */
const STORE = createMemoryPreferenceStore();

/** The paths of the pages of the gallery. */
export const GALLERY_PATHS = ["/", "/docs/guide/start", "/docs/guide/wide"] as const;

const REPOSITORY = "https://github.com/mark1russell7/template";

/** This component is one page of the gallery. */
export function Gallery({ path }: { readonly path: string }): ReactElement {
  const page = path === "/" ? undefined : REGISTRY.page("docs", path.replace(/^\/docs\/?/, "").replace(/\/$/, ""));
  const wide = path.includes("/wide");
  return (
    <PreferenceStoreProvider store={STORE}>
      <ThemeProvider store={STORE} storageKey="gallery:theme">
        <SiteLinkProvider path={path}>
          <ContentRegistryProvider registry={REGISTRY}>
            <SiteShell
              head={
                <SiteHead
                  name="page-lifecycle-and-context-tracker"
                  mark={
                    <svg viewBox="0 0 20 20" width="22" height="22" aria-hidden="true">
                      <circle cx="10" cy="10" r="7" fill="none" stroke="currentColor" strokeWidth="2" />
                    </svg>
                  }
                  items={[
                    { href: "/docs", label: "Docs" },
                    { href: "/examples", label: "Examples" },
                    { href: "/playground", label: "Playground" },
                  ]}
                  tools={<ThemeToggle />}
                />
              }
              footer={
                <SiteFooter
                  links={[
                    { href: REPOSITORY, label: "GitHub" },
                    { href: "/llms.txt", label: "llms.txt" },
                  ]}
                >
                  <p>The code has the MIT license.</p>
                </SiteFooter>
              }
            >
              {page === undefined ? (
                <Home />
              ) : (
                <DocsPage
                  title={page.meta.title}
                  description="Install the package, write one file and look at the page."
                  group="Guide"
                  wide={wide}
                  sidebar={<SectionSidebar label="Docs" items={REGISTRY.sidebar("docs")} />}
                  toc={<TableOfContents entries={TOC} form={wide ? "box" : "auto"} />}
                  footer={<PageFooter page={page} editUrl={(source) => `${REPOSITORY}/edit/main/${source}`} />}
                >
                  <Text />
                </DocsPage>
              )}
            </SiteShell>
          </ContentRegistryProvider>
        </SiteLinkProvider>
      </ThemeProvider>
    </PreferenceStoreProvider>
  );
}
