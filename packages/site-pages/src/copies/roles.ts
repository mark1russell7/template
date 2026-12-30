/** The names that a role has in the docs sites. */
export interface Role {
  /** The shared part, for example `sidebar` or `base`. */
  readonly part: string;
  /** The component of the kit. A component of a site that imports it is a use of the part, not a copy. */
  readonly shared?: string;
  /** The names of the components, of their CSS modules and of the modules with functions. */
  readonly components?: RegExp;
  /** The classes in a stylesheet. */
  readonly classes?: RegExp;
}

/** The roles of the shared parts. The first role that fits a name wins. */
export const ROLES: readonly Role[] = [
  { part: "head", shared: "SiteHead", components: /^SiteHeader$/, classes: /\.(?:site-header|brand|header-end)\b/ },
  { part: "skip", shared: "SiteShell", components: /^RootLayout$/, classes: /\.skip-?link\b/i },
  { part: "layout", shared: "DocsPage", components: /^ContentPageView$/, classes: /\.docs-(?:layout|main|article)\b/ },
  { part: "sidebar", classes: /\.docs-sidebar\b/ },
  { part: "toc", shared: "TableOfContents", components: /^TableOfContents$/, classes: /\.docs-toc\b/ },
  { part: "cards", shared: "Card", components: /^Cards?$/, classes: /\.(?:docs-)?card(?:s|[A-Z]\w*)?\b/ },
  { part: "code", shared: "CodeBlock", components: /^(?:CodeBlock|HighlightedCode)$/, classes: /\.(?:doc-code|code-block|shiki)\b/ },
  { part: "table", shared: "ScrollTable", components: /^(?:ScrollTable|DataTable|use-scrolls)$/, classes: /\.table-wrap\b/ },
  { part: "callout", shared: "Callout", components: /^Callout$/, classes: /\.callout\b/ },
  { part: "foot", shared: "SiteFooter", components: /^SiteFooter$/, classes: /\.site-footer\b/ },
  { part: "page-footer", classes: /\.docs-pager\b/ },
  { part: "error-boundary", shared: "ErrorBoundary", components: /^ErrorBoundary$/ },
  { part: "promise-store", shared: "memoizePromise", components: /^memoize-promise$/ },
  { part: "handoff", shared: "mountApp", components: /^prerender-handoff$/ },
  { part: "base", classes: /\.(?:visually-hidden|prose|control|button|heading-anchor)\b/ },
];
