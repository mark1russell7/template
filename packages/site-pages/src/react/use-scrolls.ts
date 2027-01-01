/// <reference lib="dom" />
import { useEffect, useState, type RefObject } from "react";

/**
 * This hook tells if the content of an element is wider than the element, so the element scrolls sideways. A box that
 * scrolls needs a tab stop and a name, because a keyboard scrolls only the box with the focus. A box that does not scroll
 * needs none. The HTML of the build has no size, so the answer is false until the page runs.
 */
export function useScrolls(ref: RefObject<HTMLElement | null>): boolean {
  const [scrolls, setScrolls] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (element === null || typeof ResizeObserver === "undefined") return undefined;
    // The observer calls the function one time at the start
    const observer = new ResizeObserver(() => setScrolls(element.scrollWidth > element.clientWidth + 1));
    observer.observe(element);
    for (const child of element.children) observer.observe(child);
    return () => observer.disconnect();
  }, [ref]);
  return scrolls;
}
