/**
 * The boxes that clip the content of a page, for the page expressions of the site check. The first-screen count
 * (`screen.ts`) and the text probe (`text-layout.ts`) use it, so the two agree on the part of a text that shows.
 */

/**
 * The source of the functions of a page expression that find the visible part of a box. An expression puts this source after
 * its constants `body` and `root`. The source declares these names:
 *
 * - `cut(a, b)` and `shows(box)`: the part of two boxes that they share, and if a box has more than 1 px on each side,
 * - `parentOf(node)`: the parent in the flat tree, also from a shadow root to its host,
 * - `contentBox(element)`: the part of the page where the content of an element can show,
 * - `selfClip(style, rect)` and `edge(rect)`: the clip of an element on itself, and a rectangle as a box,
 * - `visible(element)`: if the element is not hidden.
 */
export const PAGE_CLIPS: string = `
  const cut = (a, b) => ({ left: Math.max(a.left, b.left), top: Math.max(a.top, b.top), right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom) });
  const shows = (box) => box.right - box.left > 1 && box.bottom - box.top > 1;
  const parentOf = (node) => node.assignedSlot ?? node.parentElement ?? (node.parentNode instanceof ShadowRoot ? node.parentNode.host : null);
  const px = (value, size) => (value.endsWith("%") ? (parseFloat(value) / 100) * size : parseFloat(value) || 0);
  const edge = (r) => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
  // The box that an element cuts from itself and its content: clip and clip-path. A shape that is not inset() cuts at the border box.
  const selfClip = (style, r) => {
    let box;
    if (style.clip && style.clip !== "auto" && (style.position === "absolute" || style.position === "fixed")) {
      const parts = style.clip.replace(/^rect\\(|\\)$/g, "").split(/[\\s,]+/).filter(Boolean);
      if (parts.length === 4) {
        const at = (value, auto, start) => (value === "auto" ? auto : start + (parseFloat(value) || 0));
        box = { top: at(parts[0], r.top, r.top), right: at(parts[1], r.right, r.left), bottom: at(parts[2], r.bottom, r.top), left: at(parts[3], r.left, r.left) };
      }
    }
    if (style.clipPath && style.clipPath !== "none") {
      let shape = edge(r);
      const inset = /^inset\\(([^)]*)\\)/.exec(style.clipPath);
      if (inset) {
        const [top = "0", right = top, bottom = top, left = right] = inset[1].split(/\\s+round\\s+/)[0].trim().split(/\\s+/);
        const width = r.right - r.left;
        const height = r.bottom - r.top;
        shape = { top: r.top + px(top, height), right: r.right - px(right, width), bottom: r.bottom - px(bottom, height), left: r.left + px(left, width) };
      }
      box = box ? cut(box, shape) : shape;
    }
    return box;
  };
  // The box that an element cuts from its content: its border box, on each axis that does not show overflow.
  const contentClip = (style, r) => {
    const paint = /paint|strict|content/.test(style.contain || "");
    const x = paint || style.overflowX !== "visible";
    const y = paint || style.overflowY !== "visible";
    if (!x && !y) return undefined;
    return { left: x ? r.left : -Infinity, right: x ? r.right : Infinity, top: y ? r.top : -Infinity, bottom: y ? r.bottom : Infinity };
  };
  // The part of the page where the content of an element can show: the cut of its own clips and of the clips of each ancestor.
  const chains = new Map();
  const contentBox = (element) => {
    const known = chains.get(element);
    if (known) return known;
    let box = { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity };
    let escape = false;
    for (let e = element; e && e !== body && e !== root; e = parentOf(e)) {
      const style = getComputedStyle(e);
      if (escape && style.position === "static") continue;
      const r = e.getBoundingClientRect();
      const own = selfClip(style, r);
      if (own) box = cut(box, own);
      const content = contentClip(style, r);
      if (content) box = cut(box, content);
      if (style.position === "fixed") break;
      escape = style.position === "absolute";
    }
    chains.set(element, box);
    return box;
  };
  // An element with display: contents has no box, so the check reads the visibility of the first ancestor with a box.
  const visible = (element) => {
    let e = element;
    while (e && getComputedStyle(e).display === "contents") e = parentOf(e);
    if (!e || getComputedStyle(element).visibility !== "visible") return false;
    return typeof e.checkVisibility !== "function" || e.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  };`;
