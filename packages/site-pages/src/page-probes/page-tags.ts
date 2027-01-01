/**
 * The reader of the tags of a page. It reads the text one time from the start to the end. Thus its time grows with the length of the
 * page and not faster.
 *
 * It makes no lower-case copy of the page, for two reasons:
 *
 * - The optimizing compiler of V8 can move a `toLowerCase()` from before a loop into the loop. Then each tag made a new copy of the
 *   page, and a page of 190 kB took 850 ms in place of 1 ms (Node.js 24.24).
 * - The lower case of some letters is longer (`İ`), so the places in the copy were not the places in the page.
 */

/** One element of a page: its place, the text of its attributes, and its body when the element holds raw text. */
export interface PageTag {
  readonly name: string;
  /** The place of its first character, and the place after its last one. */
  readonly start: number;
  readonly end: number;
  readonly attributes: string;
  /** The body of a `script`, `style`, `textarea` or `title`, or an empty text. */
  readonly text: string;
}

/** The elements whose body is text. A tag in the body is not an element. */
const RAW: ReadonlySet<string> = new Set(["script", "style", "textarea", "title"]);

/** This function gives the place of the `>` that ends the tag at `at`. A `>` in a quoted value does not end it. */
function tagEnd(html: string, at: number): number {
  let quote = "";
  for (let index = at; index < html.length; index++) {
    const char = html[index] ?? "";
    if (quote !== "") {
      if (char === quote) quote = "";
    } else if ((char === '"' || char === "'") && /[=\s]/.test(html[index - 1] ?? "")) quote = char;
    else if (char === ">") return index;
  }
  return -1;
}

/** This function gives the place of the end tag of `name` from `from`, in upper or lower case. */
function endTag(html: string, name: string, from: number): number {
  for (let at = html.indexOf("</", from); at >= 0; at = html.indexOf("</", at + 2)) {
    const end = at + 2 + name.length;
    if (html.slice(at + 2, end).toLowerCase() === name && /[\s/>]/.test(html[end] ?? "")) return at;
  }
  return -1;
}

/**
 * This function gives the elements of a page with a name of `names` (in lower case), in the order of the page. A tag in a comment, in a
 * quoted value or in the body of a raw element is not an element. An element with no end is not in the list, as in a browser that
 * waits for the rest.
 */
export function pageTags(html: string, names: readonly string[]): PageTag[] {
  const tags: PageTag[] = [];
  let at = html.indexOf("<");
  while (at >= 0) {
    let next = at + 1;
    if (html.startsWith("<!--", at)) {
      const end = html.indexOf("-->", at + 2);
      if (end < 0) return tags;
      next = end + 3;
    } else {
      let nameEnd = at + 1;
      while (/[a-z\d-]/i.test(html[nameEnd] ?? "")) nameEnd++;
      const name = html.slice(at + 1, nameEnd).toLowerCase();
      if (/^[a-z]/.test(name)) {
        const open = tagEnd(html, nameEnd);
        if (open < 0) return tags;
        next = open + 1;
        let text = "";
        if (RAW.has(name)) {
          const close = endTag(html, name, next);
          const closeEnd = close < 0 ? -1 : html.indexOf(">", close);
          if (closeEnd < 0) return tags;
          text = html.slice(next, close);
          next = closeEnd + 1;
        }
        if (names.includes(name)) tags.push({ name, start: at, end: next, attributes: html.slice(nameEnd, open), text });
      }
    }
    at = html.indexOf("<", next);
  }
  return tags;
}

/** One attribute: its name, and its value with quotes or with no quotes. */
const ATTRIBUTE = /([^\s=>"'/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+)))?/g;

/** This function gives the attributes of a tag. The names are in lower case, and an attribute with no value has an empty text. The first one of a name wins. */
export function attributesOf(attributes: string): ReadonlyMap<string, string> {
  const found = new Map<string, string>();
  for (const match of attributes.matchAll(ATTRIBUTE)) {
    const name = (match[1] ?? "").toLowerCase();
    if (!found.has(name)) found.set(name, match[2] ?? match[3] ?? match[4] ?? "");
  }
  return found;
}
