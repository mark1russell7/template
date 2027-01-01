/**
 * The static module graph of a page. A start budget and the `modulepreload` hints of a page read the same graph, so a hint and the
 * gate of the hints agree.
 *
 * - The roots are the module scripts of the page with no `async`: the `src` of each one, and the static imports of each inline one.
 *   A script with `async` starts when it comes, so the first content does not wait for it.
 * - A `<link rel="modulepreload" data-start>` is a root too. The code of the page loads such a module after the document, so no script
 *   names it.
 * - An edge is a static import or export with a source. A dynamic `import(...)` loads after the start, so it is not an edge.
 * - A dynamic import that the first paint awaits has the comment `first-paint` directly before `import(`. The comment `first-paint:2`
 *   tells that the import starts after the imports of step 1 came. It is not an edge, because a hint needs a static graph.
 *   `awaitedImports` gives it, and `readGraph` follows it with the option `awaited`.
 * - Each import goes through the import map of the page (`pageImportMap`), as in a browser. A bare import has an address only through
 *   the map. With no such entry it is not an edge.
 * - A redirect is a node with its location as its one child. The browser keeps the module under the address of its import.
 * - `styleSheets` and `styleImports` read the style sheets of a page and their `@import` rules.
 */
import { isRecord } from "@mark1russell7/optional/read";
import { attributesOf, pageTags } from "./page-tags.ts";

/** A dynamic import that the first paint awaits: the mark, then the address. The number after the colon is the step. */
const AWAITED_IMPORT = /\/\*\s*first-paint(?::(\d+))?\s*\*\/\s*import\(\s*["']([^"'\n]+)["']\s*[,)]/g;
/** A specifier with an address: a path, a relative path or a URL with a scheme. */
const ADDRESSED = /^(?:\/|\.{1,2}\/|[a-z][a-z\d+.-]*:)/i;
/** The most redirects that the walk of the module map follows from one address. A browser follows 20. */
const MAX_REDIRECTS = 20;

/** One script element of a page, with its place in the text of the page. */
export interface ScriptElement {
  /** The place of its first character, and the place after its last one. */
  readonly start: number;
  readonly end: number;
  /** The attribute `type` in lower case, or an empty text. A data block has a type of data, for example `application/json`. */
  readonly type: string;
  /** True for `type="module"`. */
  readonly module: boolean;
  /** True for a script with the attribute `async`. */
  readonly async: boolean;
  /** The attribute `src`, or undefined for an inline script. */
  readonly src: string | undefined;
  /** The body of the element. */
  readonly code: string;
}

/** This function gives the script elements of a page, in their order. A script in a comment is not an element. */
export function pageScripts(html: string): readonly ScriptElement[] {
  return pageTags(html, ["script"]).map((tag) => {
    const attributes = attributesOf(tag.attributes);
    const type = (attributes.get("type") ?? "").toLowerCase();
    return { start: tag.start, end: tag.end, type, module: type === "module", async: attributes.has("async"), src: attributes.get("src"), code: tag.text };
  });
}

/** This function gives the sources of the static imports and exports of a module or an inline script. */
export function staticImports(code: string): string[] {
  const sources: string[] = [];
  for (const match of code.matchAll(/(?<![\w$.])(?:import|export)(?![\w$])/g)) {
    // The keyword starts a statement: only spaces come before it, after the start of a line or the end of a statement.
    let before = match.index - 1;
    while (before >= 0 && /[^\S\n]/.test(code[before] ?? "")) before--;
    if (before >= 0 && !/[;\n}]/.test(code[before] ?? "")) continue;
    const from = match.index + match[0].length;
    let at = from;
    while (at < code.length && /[\w$*{},\s]/.test(code[at] ?? "")) at++;
    const quote = code[at];
    if (quote !== '"' && quote !== "'") continue;
    const clause = code.slice(from, at).trim();
    // `import "x"` has no clause, and each other form ends with `from`
    if (clause === "" ? match[0] === "export" : !/(?:^|[\s}*])from$/.test(clause)) continue;
    const end = code.indexOf(quote, at + 1);
    const source = end < 0 ? "" : code.slice(at + 1, end);
    if (source !== "" && !source.includes("\n")) sources.push(source);
  }
  return sources;
}

/** One dynamic import that the first paint awaits: its full address, and its step. A step starts after the imports of the steps before it came. */
export interface AwaitedImport {
  readonly address: string;
  readonly step: number;
}

/**
 * This function gives the dynamic imports with the comment `first-paint` of a module or an inline script at the full address `base`.
 * An import with no address is not in the list.
 */
export function awaitedImports(code: string, base: string, resolve: ImportResolve = importAddress): AwaitedImport[] {
  const out: AwaitedImport[] = [];
  for (const match of code.matchAll(AWAITED_IMPORT)) {
    const address = resolve(match[2] ?? "", base);
    if (address !== null) out.push({ address, step: Math.max(1, Number(match[1] ?? 1)) });
  }
  return out;
}

/** This function gives the full address of an import from the module at `base`, or null for a bare import. */
export function importAddress(specifier: string, base: string): string | null {
  return ADDRESSED.test(specifier) ? new URL(specifier, base).href : null;
}

/** The full address of an import from the module at `base`, or null for an import with no address. */
export type ImportResolve = (specifier: string, base: string) => string | null;

/** The rules of an import map: each key with its address, or null for a key that the map blocks. */
type ImportRules = Map<string, string | null>;

/** This function gives the full address of a specifier that is a path or a URL. A bare specifier and a bad URL give null. */
function addressOrNull(specifier: string, base: string): string | null {
  try {
    return importAddress(specifier, base);
  } catch {
    return null;
  }
}

/** This function adds the rules of the record `value` to `rules`. A rule that is there stays: the first import map of a page wins. */
function addRules(rules: ImportRules, value: unknown, page: string): void {
  if (!isRecord(value)) return;
  for (const [key, target] of Object.entries(value)) {
    const name = addressOrNull(key, page) ?? key;
    if (key === "" || rules.has(name)) continue;
    const address = typeof target === "string" ? addressOrNull(target, page) : null;
    // A key with "/" at its end needs an address with "/" at its end. The standard blocks each other one.
    rules.set(name, address !== null && name.endsWith("/") && !address.endsWith("/") ? null : address);
  }
}

/** This function gives the address of `name` in `rules`: the exact key, or the longest key with "/" at its end that starts it. No rule gives undefined. */
function ruleAddress(rules: ImportRules, name: string): string | null | undefined {
  const exact = rules.get(name);
  if (exact !== undefined) return exact;
  const prefix = [...rules.keys()].filter((key) => key.endsWith("/") && name.startsWith(key)).sort((a, b) => b.length - a.length)[0];
  if (prefix === undefined) return undefined;
  const target = rules.get(prefix) ?? null;
  if (target === null) return null;
  const address = addressOrNull(`./${name.slice(prefix.length)}`, target);
  // The rest of the name cannot leave the folder of the rule.
  return address?.startsWith(target) === true ? address : null;
}

/**
 * This function gives the resolve of the imports of the page `html` at the full address `page`. It reads each `<script type="importmap">`.
 * It follows the import maps of the HTML standard: the scopes from the longest one, then `imports`. In each of them, the exact key comes
 * first, then the longest prefix. A page with no map gets `importAddress`. A map that is not JSON gives no rule, as in a browser.
 */
export function pageImportMap(html: string, page: string): ImportResolve {
  const imports: ImportRules = new Map();
  const scopes = new Map<string, ImportRules>();
  for (const script of pageScripts(html)) {
    if (script.type !== "importmap" || script.src !== undefined) continue;
    let map: unknown;
    try {
      map = JSON.parse(script.code);
    } catch {
      continue;
    }
    if (!isRecord(map)) continue;
    addRules(imports, map["imports"], page);
    for (const [scope, value] of Object.entries(isRecord(map["scopes"]) ? map["scopes"] : {})) {
      const address = new URL(scope, page).href;
      const rules = scopes.get(address) ?? new Map<string, string | null>();
      addRules(rules, value, page);
      scopes.set(address, rules);
    }
  }
  if (imports.size === 0 && scopes.size === 0) return importAddress;
  const ordered = [...scopes].sort(([a], [b]) => b.length - a.length);
  return (specifier, base) => {
    const own = addressOrNull(specifier, base);
    const name = own ?? specifier;
    for (const [scope, rules] of ordered) {
      if (base !== scope && !(scope.endsWith("/") && base.startsWith(scope))) continue;
      const found = ruleAddress(rules, name);
      if (found !== undefined) return found;
    }
    const found = ruleAddress(imports, name);
    return found === undefined ? own : found;
  };
}

/** The module scripts of a page with no `async`, and the roots of their graph. */
export interface PageModules {
  /** The full address of each such script with `src`, or "(inline)", in the order of the page. */
  readonly scripts: readonly string[];
  /** The full address of each root: the `src` of a script, a static import of an inline script, or a hint with `data-start`. */
  readonly roots: readonly string[];
  /** The address of each import of the page and of its modules, through the import map of the page. */
  readonly resolve: ImportResolve;
  /** Each such script, in the order of the page. A script with `src` has its awaited imports in its module. */
  readonly units: readonly PageScript[];
}

/** One module script of a page. */
export interface PageScript {
  /** The full address of the `src`, "(inline)", or "(start)" for the hints with `data-start`. */
  readonly script: string;
  readonly roots: readonly string[];
  /** The marked dynamic imports of an inline script. */
  readonly awaited: readonly AwaitedImport[];
}

/** This function gives the module scripts with no `async` of the page `html` at the full address `page`, and the roots of their graph. */
export function pageModules(html: string, page: string): PageModules {
  const scripts: string[] = [];
  const roots: string[] = [];
  const units: PageScript[] = [];
  const resolve = pageImportMap(html, page);
  for (const script of pageScripts(html)) {
    if (!script.module || script.async) continue;
    if (script.src !== undefined) {
      const address = new URL(script.src, page).href;
      scripts.push(address);
      roots.push(address);
      units.push({ script: address, roots: [address], awaited: [] });
    } else {
      scripts.push("(inline)");
      const own = staticImports(script.code).flatMap((source) => resolve(source, page) ?? []);
      roots.push(...own);
      units.push({ script: "(inline)", roots: own, awaited: awaitedImports(script.code, page, resolve) });
    }
  }
  const starts = linksOf(html, "modulepreload").filter((link) => link.attributes.has("data-start")).map((link) => new URL(link.href, page).href);
  if (starts.length > 0) {
    roots.push(...starts);
    units.push({ script: "(start)", roots: starts, awaited: [] });
  }
  return { scripts, roots, units, resolve };
}

/** One link of a page: its place, its attributes and its `href`. */
interface PageLink {
  readonly start: number;
  readonly end: number;
  readonly attributes: ReadonlyMap<string, string>;
  readonly href: string;
}

/** This function gives the links of a page with the word `rel` in their attribute `rel` and with an address. */
function linksOf(html: string, rel: string): PageLink[] {
  return pageTags(html, ["link"]).flatMap((tag) => {
    const attributes = attributesOf(tag.attributes);
    const href = attributes.get("href") ?? "";
    const words = (attributes.get("rel") ?? "").toLowerCase().split(/\s+/);
    return href !== "" && words.includes(rel) ? [{ start: tag.start, end: tag.end, attributes, href }] : [];
  });
}

/** This function gives the full address of each `<link rel="modulepreload">` of the page `html` at the full address `page`. */
export function modulePreloads(html: string, page: string): string[] {
  return linksOf(html, "modulepreload").map((link) => new URL(link.href, page).href);
}

/** This function takes the hints with the mark `data-start` out of the page `html`. It gives the page with no such hint, and their tags in the order of the page. */
export function takeStartHints(html: string): { readonly html: string; readonly tags: string } {
  let rest = "";
  let tags = "";
  let at = 0;
  for (const link of linksOf(html, "modulepreload")) {
    if (!link.attributes.has("data-start")) continue;
    rest += html.slice(at, link.start);
    tags += html.slice(link.start, link.end);
    at = link.end;
  }
  return { html: rest + html.slice(at), tags };
}

/** One style sheet of a page: its full address, and if it stops the first paint. */
export interface StyleSheet {
  readonly address: string;
  /** A style sheet with no `media`, or with a `media` other than `print`, stops the first paint until it comes. */
  readonly blocking: boolean;
}

/**
 * This function gives each `<link rel="stylesheet">` of the page `html` at the full address `page`, in the order of the page. A link in
 * the body stops the paint of the content after it, so the function reads the whole page and not only the head.
 */
export function styleSheets(html: string, page: string): StyleSheet[] {
  return linksOf(html, "stylesheet").map((link) => ({ address: new URL(link.href, page).href, blocking: (link.attributes.get("media") ?? "").trim().toLowerCase() !== "print" }));
}

/** An `@import` of a style sheet: `@import url("a.css");`, `@import url(a.css);` or `@import "a.css";`. */
const CSS_IMPORT = /@import\s+(?:url\(\s*(["']?)([^"')\s]+)\1\s*\)|(["'])([^"']+)\3)/gi;

/** This function gives a style sheet with no comment. */
function withoutComments(css: string): string {
  let out = "";
  let at = 0;
  for (let open = css.indexOf("/*"); open >= 0; open = css.indexOf("/*", at)) {
    out += css.slice(at, open);
    const close = css.indexOf("*/", open + 2);
    if (close < 0) return out;
    at = close + 2;
  }
  return out + css.slice(at);
}

/** This function gives the full address of each `@import` of the style sheet `css` at the full address `base`. A comment is not an import. */
export function styleImports(css: string, base: string): string[] {
  return [...withoutComments(css).matchAll(CSS_IMPORT)].map((match) => new URL(match[2] ?? match[4] ?? "", base).href);
}

/** One answer of a module address, as the graph needs it. */
export interface GraphAnswer {
  readonly status: number;
  readonly location?: string | undefined;
  readonly text: string;
}

/** One node of the graph: its answer, the full address of each static child, and its marked dynamic imports. */
export interface GraphNode<A extends GraphAnswer> {
  readonly answer: A;
  readonly children: readonly string[];
  readonly awaited: readonly AwaitedImport[];
}

/** The options of a read of a graph. */
export interface GraphRead<A extends GraphAnswer> {
  /** The origin of the site with no path, for example `http://site.test`. The read gets the path of each address of this origin. */
  readonly origin: string;
  /** This function tells if the read follows an address of the origin. The default follows each one. */
  readonly follow?: ((path: string) => boolean) | undefined;
  /** The nodes of an earlier read: a second read adds to them, and reads no address again. */
  readonly nodes?: Map<string, GraphNode<A>> | undefined;
  /** The address of each import: `resolve` of `pageModules`, with the import map of the page. The default has no map. */
  readonly resolve?: ImportResolve | undefined;
  /** Read the marked dynamic imports (the comment `first-paint`) of each module too. The hints do not: a hint needs a static graph. */
  readonly awaited?: boolean | undefined;
}

/** This function tells if an answer is a redirect with a location. */
export function isRedirect(answer: GraphAnswer): boolean {
  return answer.status >= 300 && answer.status < 400 && answer.location !== undefined;
}

/**
 * This function reads the graph from `roots` through `fetch`, one GET of a path with no redirect follow. It reads each address once.
 * An address of another origin, or an address that `follow` refuses, is not a node.
 */
export async function readGraph<A extends GraphAnswer>(roots: readonly string[], fetch: (path: string) => Promise<A>, options: GraphRead<A>): Promise<Map<string, GraphNode<A>>> {
  const { origin } = options;
  const follow = options.follow ?? (() => true);
  const resolve = options.resolve ?? importAddress;
  const nodes = options.nodes ?? new Map<string, GraphNode<A>>();
  const read = async (address: string): Promise<void> => {
    if (nodes.has(address) || new URL(address).origin !== origin || !follow(address.slice(origin.length))) return;
    const placeholder = { answer: { status: 0, text: "" } as A, children: [], awaited: [] };
    nodes.set(address, placeholder);
    const answer = await fetch(address.slice(origin.length));
    const children = isRedirect(answer)
      ? [new URL(answer.location ?? "", address).href]
      : answer.status === 200
        ? staticImports(answer.text).flatMap((source) => resolve(source, address) ?? [])
        : [];
    const awaited = answer.status === 200 ? awaitedImports(answer.text, address, resolve) : [];
    nodes.set(address, { answer, children, awaited });
    await Promise.all([...children, ...(options.awaited === true ? awaited.map((one) => one.address) : [])].map((child) => read(child)));
  };
  await Promise.all(roots.map((root) => read(root)));
  return nodes;
}

/**
 * This function gives the addresses of the module map of a graph: each root, and each static import of a module.
 * The order is that of a walk by levels from the roots. Only an address that gave 200 or a redirect is a module. The location of a redirect is not
 * an address of the module map. So it is not in the list, unless a module imports it.
 */
export function moduleKeys<A extends GraphAnswer>(roots: readonly string[], nodes: ReadonlyMap<string, GraphNode<A>>): string[] {
  const keys: string[] = [];
  const isModule = (address: string): boolean => {
    const answer = nodes.get(address)?.answer;
    return answer !== undefined && (answer.status === 200 || isRedirect(answer));
  };
  // The imports of the module at an address. A redirect gives the imports of the module at its end: the locations are not keys.
  const importsAt = (address: string): readonly string[] => {
    let node = nodes.get(address);
    for (let hops = 0; node !== undefined && isRedirect(node.answer) && hops < MAX_REDIRECTS; hops += 1) node = nodes.get(node.children[0] ?? "");
    return node !== undefined && node.answer.status === 200 ? node.children : [];
  };
  const seen = new Set<string>();
  let level: string[] = [];
  for (const root of roots) {
    if (seen.has(root)) continue;
    seen.add(root);
    level.push(root);
  }
  while (level.length > 0) {
    const next: string[] = [];
    for (const address of level) {
      if (!isModule(address)) continue;
      keys.push(address);
      for (const child of importsAt(address)) {
        if (seen.has(child)) continue;
        seen.add(child);
        next.push(child);
      }
    }
    level = next;
  }
  return keys;
}
