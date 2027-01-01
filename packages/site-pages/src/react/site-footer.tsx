/** The footer of a docs site: a short text and the links of the project. */
import type { ReactElement, ReactNode } from "react";
import { classNames } from "@mark1russell7/text/class-names";

/** One link of the footer, for example to the source on GitHub. */
export interface SiteFooterLink {
  /**
   * The full address: another site, or a file of this site, for example `llms.txt`. The browser loads it as a new page, not through
   * `SiteLinkProvider`, because a file is not a route. Give a file of this site with the base path of the site.
   */
  readonly href: string;
  readonly label: string;
}

/** The properties of `SiteFooter`. */
export interface SiteFooterProps {
  readonly links?: readonly SiteFooterLink[] | undefined;
  /** A class of the site for the `footer` element. */
  readonly className?: string | undefined;
  /** The text: what the project is, and its license. */
  readonly children?: ReactNode;
}

/** This component is the footer of each page of a site. */
export function SiteFooter({ links = [], className, children }: SiteFooterProps): ReactElement {
  return (
    <footer className={classNames("sp-foot", className)}>
      <div className="sp-foot__row">
        <div className="sp-foot__text">{children}</div>
        {links.length === 0 ? null : (
          <nav aria-label="Project">
            <ul className="sp-foot__list">
              {links.map((link) => (
                <li key={link.href}>
                  <a href={link.href} className="sp-foot__link">
                    {link.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        )}
      </div>
    </footer>
  );
}
