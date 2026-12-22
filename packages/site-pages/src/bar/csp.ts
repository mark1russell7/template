/**
 * The Content Security Policy (CSP) of a built page that a step changes. A site with no server gives its policy in
 * `<meta http-equiv="Content-Security-Policy">`. Such a policy can permit inline content only by its hash. The step of
 * the site bar and the step of the scroll cue write an inline style and an inline script into the page. This module
 * adds the hash of each to the policy, so the browser accepts them and the policy stays strict.
 *
 * The step of the workflow starts with no install, so this module imports only `node:` modules.
 */

import { createHash } from "node:crypto";

/** The inline content that a step wrote into a page: the text of each `style` and of each `script`. */
export interface InlineContent {
  styles?: readonly string[];
  scripts?: readonly string[];
}

/** These parts are not markup, so a `meta` in one of them is not a policy. A change of a script breaks its own hash. */
const SKIP = /<!--[\s\S]*?-->|<(script|style|textarea|template|noscript)\b[\s\S]*?<\/\1\s*>/gi;
const META = /<meta\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi;
const attribute = (name: string) => new RegExp(`(\\s${name}\\s*=\\s*)(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, "i");
const EQUIV = attribute("http-equiv");
const CONTENT = attribute("content");

const ENTITIES: Record<string, string> = { amp: "&", quot: '"', apos: "'", lt: "<", gt: ">" };
const decode = (text: string) =>
  text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(amp|quot|apos|lt|gt));/gi, (_, hex?: string, decimal?: string, name?: string) =>
    name !== undefined ? (ENTITIES[name.toLowerCase()] ?? "") : String.fromCodePoint(hex !== undefined ? Number.parseInt(hex, 16) : Number(decimal)),
  );
const encode = (text: string) => text.replaceAll("&", "&amp;").replaceAll('"', "&quot;");

/**
 * This function gives the CSP source of an inline text: `'sha256-…'`. The browser changes each CR LF of a page to LF
 * before it makes the hash, so this function does the same.
 */
export function cspHash(text: string): string {
  return `'sha256-${createHash("sha256").update(text.replace(/\r\n?/g, "\n"), "utf8").digest("base64")}'`;
}

/**
 * This function tells if a list of sources permits each inline text. That is true with `'unsafe-inline'`, but only when
 * the list has no nonce, no hash and no `'strict-dynamic'`: with one of these, a browser ignores `'unsafe-inline'`.
 */
function permitsEachInline(sources: readonly string[]): boolean {
  const lower = sources.map((source) => source.toLowerCase());
  return lower.includes("'unsafe-inline'") && !lower.some((source) => source === "'strict-dynamic'" || /^'(?:nonce|sha256|sha384|sha512)-/.test(source));
}

interface Directive {
  name: string;
  sources: string[];
}

/** This function adds the sources to the directive that controls an inline element: the first one of `names` that is there. */
function permit(directives: Directive[], names: readonly [string, string], hashes: readonly string[]): void {
  if (hashes.length === 0) return;
  const find = (name: string) => directives.find((directive) => directive.name.toLowerCase() === name);
  const own = find(names[0]) ?? find(names[1]);
  const control = own ?? find("default-src");
  if (control === undefined || permitsEachInline(control.sources)) return;
  // 'none' is valid only when it is alone
  const kept = control.sources.filter((source) => source.toLowerCase() !== "'none'");
  const sources = [...kept, ...hashes.filter((hash) => !kept.includes(hash))];
  // `default-src` also controls other content, so the new sources get a directive of their own
  if (own === undefined) directives.push({ name: names[1], sources });
  else own.sources = sources;
}

/**
 * This function gives a policy that permits the inline content by its hashes. The other sources stay. The policy stays
 * as it is when it already permits the content: it has no directive for it, or it has an active `'unsafe-inline'`.
 */
export function permitInline(policy: string, content: InlineContent): string {
  const directives = policy
    .split(";")
    .map((part) => part.trim().split(/\s+/))
    .filter(([name]) => name !== undefined && name !== "")
    .map(([name = "", ...sources]): Directive => ({ name, sources }));
  const before = JSON.stringify(directives);
  permit(directives, ["style-src-elem", "style-src"], (content.styles ?? []).map(cspHash));
  permit(directives, ["script-src-elem", "script-src"], (content.scripts ?? []).map(cspHash));
  if (JSON.stringify(directives) === before) return policy;
  return directives.map(({ name, sources }) => [name, ...sources].join(" ")).join("; ");
}

/**
 * This function adds the hashes of the inline content to each CSP `meta` of a page. Each policy of a page applies, so
 * each one gets the hashes. A page with no such `meta` stays as it is, and so does a report-only policy.
 */
export function permitInlineInPage(html: string, content: InlineContent): string {
  const edit = (part: string) =>
    part.replace(META, (tag) => {
      const equiv = EQUIV.exec(tag);
      if (decode(equiv?.[2] ?? equiv?.[3] ?? equiv?.[4] ?? "").trim().toLowerCase() !== "content-security-policy") return tag;
      const match = CONTENT.exec(tag);
      if (match === null) return tag;
      const policy = decode(match[2] ?? match[3] ?? match[4] ?? "");
      const next = permitInline(policy, content);
      return next === policy ? tag : tag.replace(match[0], () => `${match[1]}"${encode(next)}"`);
    });
  let out = "";
  let at = 0;
  for (const skipped of html.matchAll(SKIP)) {
    out += edit(html.slice(at, skipped.index)) + skipped[0];
    at = skipped.index + skipped[0].length;
  }
  return out + edit(html.slice(at));
}
