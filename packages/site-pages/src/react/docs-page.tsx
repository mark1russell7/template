/** The layout of one page of the docs: the sidebar, the title, the table of contents and the text. */
import type { ReactElement, ReactNode } from "react";
import { classNames } from "@mark1russell7/text/class-names";

/** The properties of `DocsPage`. */
export interface DocsPageProps {
  readonly title: string;
  /** One or two sentences below the title. */
  readonly description?: ReactNode;
  /** The name of the group of the page, above the title. */
  readonly group?: ReactNode;
  /** The pages of the section, usually a `SectionSidebar`. */
  readonly sidebar?: ReactNode;
  /** The headings of the page, usually a `TableOfContents`. Without headings, give nothing: the text gets the column. */
  readonly toc?: ReactNode;
  /** The end of the page, usually a `PageFooter`. */
  readonly footer?: ReactNode;
  /** A wide page gives the full width to its components. A `TableOfContents` in it needs the form `box`. */
  readonly wide?: boolean | undefined;
  /** The text of the page loads. A screen reader waits for it. */
  readonly busy?: boolean | undefined;
  /** A class for the text. The default is `prose`, the text styles of `base.css`. */
  readonly bodyClassName?: string | undefined;
  /** A class of the site for the layout. */
  readonly className?: string | undefined;
  readonly children?: ReactNode;
}

/**
 * This component puts the parts of a page in their places. A narrow screen has one column. From 48rem, the sidebar is at the
 * left, and from 76rem the table of contents is at the right. The title comes before the table of contents at each width.
 */
export function DocsPage(props: DocsPageProps): ReactElement {
  const { title, description, group, sidebar, toc, footer, wide = false, busy = false, bodyClassName = "prose", className, children } = props;
  return (
    <div
      className={classNames("sp-layout", className)}
      data-layout={wide ? "wide" : undefined}
      data-sidebar={sidebar ? "" : undefined}
      data-toc={toc ? "" : undefined}
    >
      {sidebar ? <div className="sp-layout__sidebar">{sidebar}</div> : null}
      <article className="sp-layout__article">
        <header className="sp-layout__header">
          {group ? <p className="sp-layout__group">{group}</p> : null}
          <h1 className="sp-layout__title">{title}</h1>
          {description ? <p className="sp-layout__description">{description}</p> : null}
        </header>
        {toc ? <div className="sp-layout__toc">{toc}</div> : null}
        <div className="sp-layout__body">
          <div className={bodyClassName} aria-busy={busy ? true : undefined}>
            {children}
          </div>
          {footer}
        </div>
      </article>
    </div>
  );
}
