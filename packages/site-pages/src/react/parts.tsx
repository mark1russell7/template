/// <reference lib="dom" />
/**
 * The parts of a docs page: a callout, tabs, the theme button, the sidebar, the table of contents
 * and the footer. Their classes start with `sp-`, and the stylesheet `react.css` gives their styles.
 * Each optional property also takes `undefined`, for a site with `exactOptionalPropertyTypes`.
 */
import { Children, isValidElement, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactElement, type ReactNode } from "react";
import { withoutEndSlash } from "@mark1russell7/files/url-path";
import { classNames } from "@mark1russell7/text/class-names";
import { followingTheme, type Theme } from "../chrome.ts";
import type { ContentPage, SidebarItem, TocEntry } from "../mdx/content.ts";
import { useContentRegistry, useSiteLinks, useTheme } from "./providers.tsx";
import { themeLabel } from "./theme.ts";

/**
 * The kinds of a callout. They are the labels of ASD-STE100:
 * - `warning`: a risk of wrong measurements or lost data.
 * - `caution`: a risk of damage to performance or to other parts of the system.
 * - `note`: information that helps the reader.
 */
export type CalloutType = "note" | "warning" | "caution";

const CALLOUT_LABELS: Readonly<Record<CalloutType, string>> = { note: "Note", warning: "Warning", caution: "Caution" };

/** This component draws the icon of a callout. Each kind has its own shape, so the kind is clear with no color. */
function CalloutIcon({ type }: { readonly type: CalloutType }): ReactElement {
  const common = { className: "sp-callout__icon", viewBox: "0 0 20 20", "aria-hidden": true, focusable: false } as const;
  const stroke = { fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinejoin: "round" } as const;
  const dot = { stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" } as const;
  if (type === "warning") {
    return (
      <svg {...common}>
        <path d="M10 2.5 18.5 17h-17Z" {...stroke} />
        <path d="M10 7.5v4.5M10 14.2v.3" {...dot} />
      </svg>
    );
  }
  if (type === "caution") {
    return (
      <svg {...common}>
        <path d="M10 1.8 18.2 10 10 18.2 1.8 10Z" {...stroke} />
        <path d="M10 6.5v4.5M10 13.2v.3" {...dot} />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <circle cx="10" cy="10" r="8" {...stroke} />
      <path d="M10 9v5M10 6v.3" {...dot} />
    </svg>
  );
}

/** The properties of `Callout`. */
export interface CalloutProps {
  readonly type?: CalloutType | undefined;
  /** A short title after the label, for example "Hidden pages". */
  readonly title?: string | undefined;
  readonly children?: ReactNode;
}

/** This component shows a note, a caution or a warning in a page. */
export function Callout({ type = "note", title, children }: CalloutProps): ReactElement {
  return (
    <div className="sp-callout" data-type={type} role="note">
      <CalloutIcon type={type} />
      <div className="sp-callout__body">
        <p className="sp-callout__label">
          <strong>{CALLOUT_LABELS[type]}</strong>
          {title ? <span className="sp-callout__title">{title}</span> : null}
        </p>
        <div className="sp-callout__content">{children}</div>
      </div>
    </div>
  );
}

/** The properties of `Tab`. */
export interface TabProps {
  readonly label: string;
  readonly children?: ReactNode;
}

/** This component is one panel of a `Tabs` set. `Tabs` shows it. Alone, it shows only its children. */
export function Tab({ children }: TabProps): ReactElement {
  return <>{children}</>;
}

function isTab(node: ReactNode): node is ReactElement<TabProps> {
  return isValidElement<TabProps>(node) && typeof node.props.label === "string";
}

/** The properties of `Tabs`. */
export interface TabsProps {
  /** The accessible name of the list of tabs, for example "Package manager". */
  readonly label?: string | undefined;
  readonly children?: ReactNode;
}

/** This component shows tabs that obey the WAI-ARIA pattern of tabs. The arrow keys, Home and End move between the tabs. */
export function Tabs({ label, children }: TabsProps): ReactElement {
  const tabs = Children.toArray(children).filter(isTab);
  const [selected, setSelected] = useState(0);
  const baseId = useId();
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const active = Math.min(selected, Math.max(0, tabs.length - 1));

  const select = (index: number, focus: boolean): void => {
    setSelected(index);
    if (focus) buttons.current[index]?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const last = tabs.length - 1;
    let next: number | undefined;
    if (event.key === "ArrowRight") next = active === last ? 0 : active + 1;
    else if (event.key === "ArrowLeft") next = active === 0 ? last : active - 1;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = last;
    if (next === undefined) return;
    event.preventDefault();
    select(next, true);
  };

  return (
    <div className="sp-tabs">
      <div role="tablist" aria-label={label} className="sp-tabs__list" onKeyDown={onKeyDown}>
        {tabs.map((tab, index) => (
          <button
            key={tab.props.label}
            ref={(element) => {
              buttons.current[index] = element;
            }}
            type="button"
            role="tab"
            id={`${baseId}-tab-${String(index)}`}
            aria-selected={index === active}
            aria-controls={`${baseId}-panel-${String(index)}`}
            tabIndex={index === active ? 0 : -1}
            className="sp-tabs__tab"
            onClick={() => select(index, false)}
          >
            {tab.props.label}
          </button>
        ))}
      </div>
      {tabs.map((tab, index) => (
        <div
          key={tab.props.label}
          role="tabpanel"
          id={`${baseId}-panel-${String(index)}`}
          aria-labelledby={`${baseId}-tab-${String(index)}`}
          hidden={index !== active}
          tabIndex={0}
          className="sp-tabs__panel"
        >
          {tab.props.children}
        </div>
      ))}
    </div>
  );
}

/** This component draws the icon of a theme. */
function ThemeIcon({ theme }: { readonly theme: Theme }): ReactElement {
  const common = { viewBox: "0 0 20 20", width: 18, height: 18, "aria-hidden": true, focusable: false } as const;
  if (theme === "light") {
    return (
      <svg {...common}>
        <circle cx="10" cy="10" r="4" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <path d="M10 1.5v2.5M10 16v2.5M1.5 10H4M16 10h2.5M4 4l1.8 1.8M14.2 14.2 16 16M4 16l1.8-1.8M14.2 5.8 16 4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  }
  if (theme === "dark") {
    return (
      <svg {...common}>
        <path d="M15.5 12.8A6.5 6.5 0 0 1 7.2 4.5a6.5 6.5 0 1 0 8.3 8.3Z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <circle cx="10" cy="10" r="7" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M10 3a7 7 0 0 1 0 14Z" fill="currentColor" />
    </svg>
  );
}

/** This component is a button that changes the theme: auto, light, then dark. */
export function ThemeToggle(): ReactElement {
  const { theme, setTheme } = useTheme();
  const next = followingTheme(theme);
  return (
    <button
      type="button"
      className="sp-theme-toggle"
      // The HTML of the build shows the theme auto. A page with a stored theme hides the button until the app starts.
      data-theme-toggle=""
      onClick={() => setTheme(next)}
      aria-label={`Theme: ${themeLabel(theme)}. Select to use the ${themeLabel(next).toLowerCase()} theme.`}
    >
      <ThemeIcon theme={theme} />
      <span className="sp-theme-toggle__label">{themeLabel(theme)}</span>
    </button>
  );
}

/** The properties of `SearchButton`. */
export interface SearchButtonProps {
  /** The visible word of the button. The default is "Search". */
  readonly label?: string;
  /** The visible shortcut keys. The default is "Ctrl K". A site can give "⌘ K" on a Mac. */
  readonly keys?: string;
  /** The value of `aria-keyshortcuts`. The site listens to these keys. */
  readonly shortcuts?: string;
  /** This function opens the search of the site. */
  readonly onOpen: () => void;
  /** This function starts when a pointer or the focus comes to the button. The site can load its search index then. */
  readonly onPrepare?: () => void;
}

/**
 * This component is the search button of a header. Its name is its word and its keys, so the name has all the text that the
 * button shows. On a narrow screen the button shows only its icon, and it keeps the name.
 */
export function SearchButton({ label = "Search", keys = "Ctrl K", shortcuts = "Control+K Meta+K", onOpen, onPrepare }: SearchButtonProps): ReactElement {
  return (
    <button type="button" className="sp-search-button" aria-haspopup="dialog" aria-keyshortcuts={shortcuts} aria-label={`${label} ${keys}`} onClick={onOpen} onPointerEnter={onPrepare} onFocus={onPrepare}>
      <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
        <circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" strokeWidth="2" />
        <path d="M12.6 12.6 17 17" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
      <span className="sp-search-button__label">{label}</span> <kbd className="sp-search-button__keys">{keys}</kbd>
    </button>
  );
}

/** This function tells if two paths of the site go to the same page. A `/` at the end of a path has no effect. */
function samePagePath(path: string | undefined, pagePath: string): boolean {
  return path !== undefined && withoutEndSlash(path) === withoutEndSlash(pagePath);
}

/**
 * This component is the link to one page in the sidebar. The link of the page that shows has `aria-current`.
 * The path `/docs/start/` also marks the page `/docs/start`, because a static host can give the two paths.
 */
function PageLink<M>({ page }: { readonly page: ContentPage<M> }): ReactElement {
  const { Link, path } = useSiteLinks();
  return (
    <li>
      <Link href={page.path} className="sp-sidebar__link" aria-current={samePagePath(path, page.path) ? "page" : undefined}>
        {page.meta.nav ?? page.meta.title}
      </Link>
    </li>
  );
}

/** The properties of `SectionSidebar`. */
export interface SectionSidebarProps<M> {
  /** The name of the section, for example "Docs". */
  readonly label: string;
  readonly items: readonly SidebarItem<M>[];
  /** A class of the site for the `nav` element, for example a class of a CSS module. */
  readonly className?: string | undefined;
}

/** This component shows the pages of a section in groups for the folders. On a narrow screen, a button shows and hides the list. */
export function SectionSidebar<M>({ label, items, className }: SectionSidebarProps<M>): ReactElement {
  const [open, setOpen] = useState(false);
  const listId = useId();
  const { path } = useSiteLinks();
  // The list closes after the reader goes to a page.
  useEffect(() => setOpen(false), [path]);
  return (
    <nav className={classNames("sp-sidebar", className)} aria-label={`${label} pages`}>
      <button type="button" className="sp-sidebar__toggle" aria-expanded={open} aria-controls={listId} onClick={() => setOpen((value) => !value)}>
        {open ? `Hide the ${label} pages` : `Show the ${label} pages`}
      </button>
      <div id={listId} className="sp-sidebar__lists" data-open={open ? "true" : undefined}>
        <ul className="sp-sidebar__list">
          {items.map((item) =>
            item.kind === "page" ? (
              <PageLink key={item.page.path} page={item.page} />
            ) : (
              <li key={item.id} className="sp-sidebar__group">
                <span className="sp-sidebar__group-label" id={`${listId}-${item.id}`}>
                  {item.label}
                </span>
                <ul className="sp-sidebar__list" aria-labelledby={`${listId}-${item.id}`}>
                  {item.pages.map((page) => (
                    <PageLink key={page.path} page={page} />
                  ))}
                </ul>
              </li>
            ),
          )}
        </ul>
      </div>
    </nav>
  );
}

/**
 * The form of a table of contents:
 *
 * - `auto`: a box on a narrow screen, and a column next to the article from a width of 76rem.
 * - `column`: a column at each width.
 * - `box`: a box at each width. A wide box has two columns of links.
 */
export type TableOfContentsForm = "auto" | "column" | "box";

/** The properties of `TableOfContents`. */
export interface TableOfContentsProps {
  readonly entries: readonly TocEntry[];
  /** The form of the table. The default is `auto`. */
  readonly form?: TableOfContentsForm | undefined;
  /** A class of the site for the `nav` element, for example a class of a CSS module. */
  readonly className?: string | undefined;
}

/** This component shows the links to the headings of levels 2 and 3 of the page. */
export function TableOfContents({ entries, form = "auto", className }: TableOfContentsProps): ReactElement {
  const headingId = useId();
  return (
    <nav className={classNames("sp-toc", className)} data-form={form} aria-labelledby={headingId}>
      <p id={headingId} className="sp-toc__title">
        On this page
      </p>
      <ol className="sp-toc__list">
        {entries.map((entry) => (
          <li key={entry.id} data-depth={entry.depth}>
            <a href={`#${entry.id}`} className="sp-toc__link">
              {entry.text}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}

/** The properties of `PageFooter`. */
export interface PageFooterProps<M> {
  readonly page: ContentPage<M>;
  /** This function gives the address that edits a file, for example on GitHub. Without it, the footer shows only the path. */
  readonly editUrl?: ((sourcePath: string) => string) | undefined;
}

/** This component is the end of a page: the file to edit, and the links to the previous and the next pages. */
export function PageFooter<M>({ page, editUrl }: PageFooterProps<M>): ReactElement {
  const { previous, next } = useContentRegistry<M>().neighbors(page);
  const { Link } = useSiteLinks();
  return (
    <footer className="sp-page-footer">
      <p className="sp-page-footer__edit">
        To change this page, {editUrl ? <a href={editUrl(page.sourcePath)}>edit its file</a> : "edit its file"}: <code>{page.sourcePath}</code>.
      </p>
      {previous || next ? (
        <nav className="sp-page-footer__neighbors" aria-label="Previous and next pages">
          {previous ? (
            <Link href={previous.path} rel="prev" className="sp-page-footer__neighbor" data-direction="previous">
              <span className="sp-page-footer__direction">Previous</span>
              <span className="sp-page-footer__title">{previous.meta.nav ?? previous.meta.title}</span>
            </Link>
          ) : (
            <span />
          )}
          {next ? (
            <Link href={next.path} rel="next" className="sp-page-footer__neighbor" data-direction="next">
              <span className="sp-page-footer__direction">Next</span>
              <span className="sp-page-footer__title">{next.meta.nav ?? next.meta.title}</span>
            </Link>
          ) : null}
        </nav>
      ) : null}
    </footer>
  );
}
