/// <reference lib="dom" />
/** A block of code with a button that copies the code. */
import { useEffect, useRef, useState, type ComponentProps, type ReactElement } from "react";
import { classNames } from "@mark1russell7/text/class-names";
import { useScrolls } from "./use-scrolls.ts";

/** The time that the button shows its answer, in milliseconds. */
const SHOW_MS = 1600;

/** The properties of `CodeBlock`: those of a `pre` element, and a label. */
export interface CodeBlockProps extends ComponentProps<"pre"> {
  /** A line above the code, for example the name of the file or the language. */
  readonly label?: string | undefined;
}

type Answer = "none" | "copied" | "failed";

const SAID: Readonly<Record<Answer, string>> = { none: "", copied: "The code is on the clipboard.", failed: "The browser did not copy the code." };

/**
 * This component shows code. It takes the properties of a `pre` element, so it is also the `pre` component of an MDX page. A
 * long line scrolls in the block, and `scroll-cue.css` shows that it does. The button copies the text of the code, and tells the result to a screen reader.
 */
export function CodeBlock({ label, className, ...rest }: CodeBlockProps): ReactElement {
  const code = useRef<HTMLPreElement>(null);
  const scrolls = useScrolls(code);
  const [answer, setAnswer] = useState<Answer>("none");
  useEffect(() => {
    if (answer === "none") return undefined;
    const timer = setTimeout(() => setAnswer("none"), SHOW_MS);
    return () => clearTimeout(timer);
  }, [answer]);

  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(code.current?.textContent.trimEnd() ?? "");
      setAnswer("copied");
    } catch {
      // A page with no secure address has no clipboard, and the reader can refuse it
      setAnswer("failed");
    }
  };

  return (
    <div className="sp-code">
      {label === undefined ? null : <span className="sp-code__label">{label}</span>}
      <pre {...rest} ref={code} className={classNames("sp-code__pre", "scroll-cue", className)} {...(scrolls ? { role: "region", "aria-label": label ?? "Code", tabIndex: 0 } : { tabIndex: undefined })} />
      <button type="button" className="sp-code__copy" aria-label="Copy the code" title="Copy the code" data-copied={answer === "copied" ? "true" : undefined} onClick={() => void copy()}>
        <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden focusable={false} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          {answer === "copied" ? <path d="M4 10.5l4 4 8-9" /> : null}
          {answer === "failed" ? <path d="M5 5l10 10M15 5L5 15" /> : null}
          {answer === "none" ? <path d="M7 7h9.5v9.5H7zM13 7V3.5H3.5V13H7" /> : null}
        </svg>
      </button>
      <span className="sp-code__said" aria-live="polite">
        {SAID[answer]}
      </span>
    </div>
  );
}
