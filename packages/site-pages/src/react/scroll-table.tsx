/// <reference lib="dom" />
/** A table in a box that scrolls sideways, so the page does not scroll. */
import { useEffect, useRef, useState, type ReactElement, type ReactNode, type TableHTMLAttributes } from "react";
import { classNames } from "@mark1russell7/text/class-names";
import { useScrolls } from "./use-scrolls.ts";

/** The properties of `ScrollTable`. */
export interface ScrollTableProps {
  /** The accessible name of the box. Without it, the name is the caption of the table, or the nearest heading before the table. */
  readonly label?: string | undefined;
  /** A class of the site for the box. */
  readonly className?: string | undefined;
  /** One `table` element. */
  readonly children?: ReactNode;
}

/** This function gives the name of the table in `box`: its caption, or the text of the nearest heading before the box. */
function tableName(box: HTMLElement): string | undefined {
  const caption = box.querySelector("caption")?.textContent.trim();
  if (caption) return caption;
  for (let node = box.previousElementSibling; node !== null; node = node.previousElementSibling) {
    if (/^H[1-6]$/.test(node.tagName)) return node.textContent.trim() || undefined;
  }
  return undefined;
}

/**
 * This component shows a table. When the table is wider than its box, the box is a named region that takes the focus. Thus a
 * keyboard can scroll it. `scroll-cue.css` shows the edge that has more.
 */
export function ScrollTable({ label, className, children }: ScrollTableProps): ReactElement {
  const box = useRef<HTMLDivElement>(null);
  const scrolls = useScrolls(box);
  const [name, setName] = useState(label);
  useEffect(() => {
    if (box.current) setName(label ?? tableName(box.current) ?? "Table");
  }, [label]);
  return (
    <div ref={box} className={classNames("sp-table", "scroll-cue", className)} {...(scrolls ? { role: "region", "aria-label": name, tabIndex: 0 } : {})}>
      {children}
    </div>
  );
}

/** This component is the `table` component of an MDX page: a Markdown table in a `ScrollTable`. */
export function MarkdownTable(props: TableHTMLAttributes<HTMLTableElement>): ReactElement {
  return (
    <ScrollTable>
      <table {...props} />
    </ScrollTable>
  );
}
