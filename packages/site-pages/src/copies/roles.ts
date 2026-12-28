/** The names that a role has in the docs sites. */
export interface Role {
  /** The shared part, for example `sidebar` or `base`. */
  readonly part: string;
  /** The names of the components and of their CSS modules. */
  readonly components?: RegExp;
  /** The classes in a stylesheet. */
  readonly classes?: RegExp;
}

/** The roles of the shared parts. The first role that fits a name wins. */
export const ROLES: readonly Role[] = [
  { part: "head", components: /^SiteHeader$/, classes: /\.(?:site-header|brand|header-end)\b/ },
  { part: "skip", components: /^RootLayout$/, classes: /\.skip-?link\b/i },
  { part: "layout", components: /^ContentPageView$/, classes: /\.docs-(?:layout|main|article)\b/ },
  { part: "sidebar", classes: /\.docs-sidebar\b/ },
  { part: "toc", components: /^TableOfContents$/, classes: /\.docs-toc\b/ },
  { part: "cards", components: /^Cards?$/, classes: /\.(?:docs-)?card(?:s|[A-Z]\w*)?\b/ },
  { part: "code", components: /^(?:CodeBlock|HighlightedCode)$/, classes: /\.(?:doc-code|code-block|shiki)\b/ },
  { part: "table", components: /^(?:ScrollTable|DataTable|use-scrolls)$/, classes: /\.table-wrap\b/ },
  { part: "callout", components: /^Callout$/, classes: /\.callout\b/ },
  { part: "foot", components: /^SiteFooter$/, classes: /\.site-footer\b/ },
  { part: "page-footer", classes: /\.docs-pager\b/ },
  { part: "base", classes: /\.(?:visually-hidden|prose|control|button|heading-anchor)\b/ },
];
