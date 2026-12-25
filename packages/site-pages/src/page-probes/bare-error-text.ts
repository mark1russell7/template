/**
 * The static probe of an error text with no error view. The site check finds such a text when a page shows it (`BARE_ERROR_WATCH`). This
 * probe finds the code that can show it, also for an error that no test makes.
 *
 * The probe reads the skeleton of a script: the code with the text of each literal and each comment as spaces. `maskText` of
 * `@mark1russell7/conventions` or a lexer of the site gives it. The probe finds each error handler: a `catch (e) { ... }` block, and a
 * `.catch((e) => ...)` callback. A handler shows a bare error text when its body does these three things:
 *
 * 1. It reads the text of the error: `e.message`, `String(e)`, `${e}`, `+ e`, or a text function with `e` (`messageOf(e)`).
 * 2. It writes to the page: a set of `textContent` or `innerHTML`, a DOM insert, an element builder (`h`, `el`, `s`), or a show
 *    function (`alert`, `toast`, `setStatus`). A set of a state that the next draw shows (`note`, `status`, `problem`) is a write too.
 * 3. It uses no function of the shared error view, and it does not give the whole error to `showError(element, e)`.
 *
 * Each handler counts one time. The read is static, so it does not find a handler that gives the error to a local function which writes
 * the text. Use the count as a ratchet: it only falls.
 */
import { argumentsAt, topLevel } from "./null-text.ts";

/** The names of a shared error view, as a default. A handler that uses one of them shows its error in the view. */
export const SHARED_VIEW_CALLS: readonly string[] = ["errorPanel", "reportShownError", "errorView", "showFault"];

/** One handler that shows the text of an error with no error view. */
export interface BareErrorFind {
  /** The offset of the handler in the skeleton. */
  readonly offset: number;
  /** The kind of the handler: `catch` for a `catch` block, `.catch` for a callback of a promise. */
  readonly handler: "catch" | ".catch";
  /** The name of the error variable of the handler. */
  readonly name: string;
}

/** A `catch (e) {` block, with an optional type of the variable. */
const CATCH_BLOCK = /\bcatch\s*\(\s*([A-Za-z_$][\w$]*)\s*(?::[\w$\s|.]{0,80})?\)\s*\{/g;

/** A `.catch((e) => ...)` or `.catch(e => ...)` callback, with an optional `async` and an optional type. */
const CATCH_CALLBACK = /\.catch\s*\(\s*(?:async\s+)?(?:\(\s*([A-Za-z_$][\w$]*)\s*(?::[\w$\s|.]{0,80})?\)|([A-Za-z_$][\w$]*))\s*=>/g;

/** A write of a text to the page. */
const PAGE_WRITE = new RegExp(
  [
    String.raw`\.(?:textContent|innerText|innerHTML|outerHTML|title)\s*=(?!=)`,
    String.raw`\.(?:append|prepend|replaceChildren|replaceWith|insertAdjacentText|insertAdjacentHTML|appendChild)\s*\(`,
    String.raw`(?<![\w$.])(?:h|el|s)\(\s*["'\x60]`,
    String.raw`(?<![\w$.])(?:alert|toast\w*|hint|say|quiet|noRead|show[A-Z]\w*|set(?:Status|Error|Message|Note|Problem|Fail)\w*|flash|banner)\s*\(`,
    String.raw`(?<![\w$])(?:[\w$]+\.)?(?:note|status|problem|refusal|failure|notice)\w*\s*=(?![=>])`,
  ].join("|"),
);

/** This function escapes a name for a regular expression. A name of a script has `$` as its only special character. */
function escapeName(name: string): string {
  return name.replace(/\$/g, "\\$");
}

/** A part of the name of a function that gives the text of an error: `messageOf`, `errText`. */
const TEXT_FUNCTION = /message|text|problem|words|reason/i;

/** This function tells if a body reads the text of the error `name`. */
function readsText(body: string, name: string): boolean {
  const n = escapeName(name);
  if (new RegExp(`(?<![\\w$.])${n}\\s*(?:\\?\\.|\\.)\\s*message\\b|\\bString\\(\\s*${n}\\s*\\)|\\$\\{\\s*${n}\\s*\\}|\\+\\s*${n}(?![\\w$.(])`).test(body)) return true;
  return [...body.matchAll(new RegExp(`(?<![\\w$])([\\w$]+)\\(\\s*${n}\\s*[,)]`, "g"))].some((match) => TEXT_FUNCTION.test(match[1] ?? ""));
}

/** This function tells if a body starts a function of `names`. */
function startsOne(body: string, names: readonly string[]): boolean {
  return [...body.matchAll(/(?<![\w$])([A-Za-z_$][\w$]*)\s*\(/g)].some((match) => names.includes(match[1] ?? ""));
}

/** This function tells if a body gives the whole error to `showError(<element>, <the error>, ...)`: the shared view in an element. */
function showsWhole(body: string, name: string): boolean {
  return [...body.matchAll(/(?<![\w$])showError\s*\(/g)].some((match) => topLevel(argumentsAt(body, match.index + match[0].length - 1))[1] === name);
}

/** This function gives the offset of the bracket that closes the bracket at `open`, or the end of the text. */
function closeAt(skeleton: string, open: number): number {
  let depth = 0;
  for (let k = open; k < skeleton.length; k++) {
    const c = skeleton[k];
    if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") {
      depth--;
      if (depth === 0) return k;
    }
  }
  return skeleton.length;
}

/** This function tells if a handler body shows the text of the error `name` with no function of the error view `views`. */
export function showsBareError(body: string, name: string, views: readonly string[] = SHARED_VIEW_CALLS): boolean {
  return readsText(body, name) && PAGE_WRITE.test(body) && !startsOne(body, views) && !showsWhole(body, name);
}

/** This function gives each handler of a skeleton that shows the text of its error with no error view, in the order of the offsets. */
export function bareErrorFinds(skeleton: string, views: readonly string[] = SHARED_VIEW_CALLS): BareErrorFind[] {
  const finds: BareErrorFind[] = [];
  for (const m of skeleton.matchAll(CATCH_BLOCK)) {
    const open = m.index + m[0].length - 1;
    const name = m[1] as string;
    if (showsBareError(skeleton.slice(open, closeAt(skeleton, open) + 1), name, views)) finds.push({ offset: m.index, handler: "catch", name });
  }
  for (const m of skeleton.matchAll(CATCH_CALLBACK)) {
    const open = m.index + m[0].indexOf("(");
    const name = (m[1] ?? m[2]) as string;
    const bodyStart = m.index + m[0].length;
    if (showsBareError(skeleton.slice(bodyStart, closeAt(skeleton, open)), name, views)) finds.push({ offset: m.index, handler: ".catch", name });
  }
  return finds.sort((a, b) => a.offset - b.offset);
}
