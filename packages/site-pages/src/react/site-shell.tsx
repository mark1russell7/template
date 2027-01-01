/// <reference lib="dom" />
/** The frame of a docs site: the link to the content, the head, the main part and the footer. */
import { useEffect, useId, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactElement, type ReactNode } from "react";
import { withoutEndSlash } from "@mark1russell7/files/url-path";
import { classNames } from "@mark1russell7/text/class-names";
import { useSiteLinks } from "./providers.tsx";

/** One link of the head: a section of the site. */
export interface SiteHeadItem {
  /** The path on the site, for example `/docs`. */
  readonly href: string;
  readonly label: string;
}

/** The properties of `SiteHead`. */
export interface SiteHeadProps {
  /** The name of the site. A long name gets an ellipsis, so the head keeps one row. */
  readonly name: string;
  /** The path of the home page. The default is `/`. */
  readonly homeHref?: string | undefined;
  /** The mark before the name, for example an SVG. */
  readonly mark?: ReactNode;
  /** The sections of the site. */
  readonly items: readonly SiteHeadItem[];
  /** The controls at the end of the head, for example the search and `ThemeToggle`. On a narrow screen, they are in the menu. */
  readonly tools?: ReactNode;
  /** A class of the site for the `header` element. */
  readonly className?: string | undefined;
}

/** This function tells if the page that shows is the page `href` or a page below it. */
function isCurrent(path: string | undefined, href: string): boolean {
  if (path === undefined) return false;
  const section = withoutEndSlash(href);
  const page = withoutEndSlash(path);
  return page === section || (section !== "" && page.startsWith(`${section}/`));
}

/**
 * This component is the head of a docs site: the name, the sections and the controls, in one row that stays at the top. Its
 * height is the token `--header-height` at each width, so the page does not move at the load, and no script measures it.
 *
 * On a narrow screen, the sections and the controls are in a menu. The menu closes on Escape, on a click outside, on a click on
 * a link of the menu and when the page changes.
 */
export function SiteHead({ name, homeHref = "/", mark, items, tools, className }: SiteHeadProps): ReactElement {
  const { Link, path } = useSiteLinks();
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const head = useRef<HTMLElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return undefined;
    const close = (event: PointerEvent): void => {
      if (event.target instanceof Node && !head.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);

  const onKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    if (event.key !== "Escape" || !open) return;
    setOpen(false);
    button.current?.focus();
  };

  // The link of the page that shows does not change the path
  const onListClick = (event: MouseEvent<HTMLElement>): void => {
    if (event.target instanceof Element && event.target.closest("a") !== null) setOpen(false);
  };

  return (
    <header ref={head} className={classNames("sp-head", className)} onKeyDown={onKeyDown}>
      <div className="sp-head__row">
        <Link href={homeHref} className="sp-head__brand">
          {mark}
          <span className="sp-head__name">{name}</span>
        </Link>
        <button ref={button} type="button" className="sp-head__menu" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen((value) => !value)}>
          <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden focusable={false}>
            <path d={open ? "M4.5 4.5l11 11M15.5 4.5l-11 11" : "M3 5.5h14M3 10h14M3 14.5h14"} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
          Menu
        </button>
        <div id={panelId} className="sp-head__panel" data-open={open ? "true" : undefined}>
          <nav className="sp-head__nav" aria-label="Main">
            <ul className="sp-head__list" onClick={onListClick}>
              {items.map((item) => (
                <li key={item.href}>
                  <Link href={item.href} className="sp-head__link" aria-current={isCurrent(path, item.href) ? "page" : undefined}>
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          {tools === undefined ? null : <div className="sp-head__tools">{tools}</div>}
        </div>
      </div>
    </header>
  );
}

/** The properties of `SiteShell`. */
export interface SiteShellProps {
  /** The head of the site, usually a `SiteHead`. */
  readonly head: ReactNode;
  /** The footer of the site. */
  readonly footer?: ReactNode;
  /** The page. */
  readonly children?: ReactNode;
}

/** The id of the main part of a page. The link to the content goes to it. */
export const MAIN_ID = "main";

/**
 * This component is the frame of each page: a link that goes to the content, the head, the main part and the footer. The
 * link shows when it has the focus. The footer is at the end of the window when the page is short.
 */
export function SiteShell({ head, footer, children }: SiteShellProps): ReactElement {
  return (
    <div className="sp-shell">
      <a href={`#${MAIN_ID}`} className="sp-shell__skip">
        Go to the content
      </a>
      {head}
      <main id={MAIN_ID} tabIndex={-1} className="sp-shell__main">
        {children}
      </main>
      {footer}
    </div>
  );
}
