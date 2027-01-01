/** A list of cards. Each card is a link to a page with a title and a short text. */
import type { ReactElement, ReactNode } from "react";
import { classNames } from "@mark1russell7/text/class-names";
import { useSiteLinks } from "./providers.tsx";

/** The properties of `CardGrid`. */
export interface CardGridProps {
  /** The accessible name of the list, when no heading comes before it. */
  readonly label?: string | undefined;
  /** A class of the site for the list. */
  readonly className?: string | undefined;
  /** The cards: `Card` elements. */
  readonly children?: ReactNode;
}

/** This component shows cards in columns. The number of columns comes from the width of the list, not from the width of the window. */
export function CardGrid({ label, className, children }: CardGridProps): ReactElement {
  return (
    // Safari gives a list with no markers no role, so the role is explicit
    <ul className={classNames("sp-cards", className)} role="list" aria-label={label}>
      {children}
    </ul>
  );
}

/** The properties of `Card`. */
export interface CardProps {
  readonly title: string;
  /** The page of the card. The full card is the target of the link. */
  readonly href?: string | undefined;
  /** The level of the heading of the title. The default is 3. */
  readonly level?: 2 | 3 | 4 | undefined;
  /** The short text of the card. */
  readonly text?: ReactNode;
  /** A short mark at the end of the title, for example "New" or a version. */
  readonly badge?: ReactNode;
  /** More content below a line, for example a status or more links. */
  readonly children?: ReactNode;
}

/** This component is one card of a `CardGrid`. */
export function Card({ title, href, level = 3, text, badge, children }: CardProps): ReactElement {
  const { Link } = useSiteLinks();
  const Heading = `h${String(level)}` as "h2" | "h3" | "h4";
  return (
    <li className="sp-cards__card">
      <div className="sp-cards__top">
        <Heading className="sp-cards__title">
          {href === undefined ? (
            title
          ) : (
            <Link href={href} className="sp-cards__link">
              {title}
            </Link>
          )}
        </Heading>
        {badge === undefined ? null : <span className="sp-cards__badge">{badge}</span>}
      </div>
      {text === undefined ? null : <p className="sp-cards__text">{text}</p>}
      {children === undefined ? null : <div className="sp-cards__content">{children}</div>}
    </li>
  );
}
