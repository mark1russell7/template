#!/usr/bin/env node
// The bundle of ../site-pages/src/cli.ts of @mark1russell7/site-pages. Do not edit: pnpm build:actions writes it.
import { appendFileSync, createReadStream, existsSync, globSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, delimiter, dirname, extname, isAbsolute, join, normalize, posix, relative, resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import { createHash } from "node:crypto";
import { execFileSync, spawn } from "node:child_process";
import { homedir, tmpdir } from "node:os";
import { stripTypeScriptTypes } from "node:module";
import { createGzip, gzipSync } from "node:zlib";
import { createServer } from "node:http";
import { pipeline } from "node:stream";

/**
* URL paths: the slash at the end of a path, the join of path parts, and the test of a path under a base path.
*
* The functions use `/` as the only separator. They do not read a query, a fragment, a percent escape or the segments
* `.` and `..`. The entry imports no module, so a browser can load it.
*
* Each function reads the characters in a loop, with no regular expression. Thus a long run of slashes costs time that
* grows linearly with the length.
*/
/** The character code of `/`. */
const SLASH = 47;
/** This function gives the index after the last character of `path` that is not a slash. It is 0 for slashes only. */
function endOfName(path) {
	let end = path.length;
	while (end > 0 && path.charCodeAt(end - 1) === SLASH) end -= 1;
	return end;
}
/** This function gives the index of the first character of `path` before `end` that is not a slash. */
function startOfName(path, end) {
	let start = 0;
	while (start < end && path.charCodeAt(start) === SLASH) start += 1;
	return start;
}
/**
* This function gives `path` with exactly one slash at its end. A run of slashes at the end becomes one slash. The empty
* text becomes `/`.
*
* @example
* ```ts
* withEndSlash("/docs"); // "/docs/"
* withEndSlash("/docs/"); // "/docs/"
* withEndSlash(""); // "/"
* ```
*/
function withEndSlash(path) {
	const end = endOfName(path);
	if (end === path.length - 1) return path;
	return end === 0 ? "/" : `${path.slice(0, end)}/`;
}
/**
* This function joins the parts of a URL path with exactly one slash between two parts.
*
* - The result starts with one slash when the first part starts with a slash.
* - The result ends with one slash when the last part ends with a slash.
* - The function ignores each empty part. A part of slashes only adds no name.
* - The function keeps the slashes inside a part.
* - A run of slashes at the start becomes one slash. Thus the result is not a reference to a different host, as
*   `//host/path` is.
*
* @example
* ```ts
* joinUrlPath("/docs/", "/guide", "start/"); // "/docs/guide/start/"
* joinUrlPath("/", "docs"); // "/docs"
* joinUrlPath("/docs", "", "guide"); // "/docs/guide"
* ```
*
* @returns The joined path. It is the empty text when each part is empty, and `/` when each part has slashes only.
*/
function joinUrlPath(...parts) {
	let seen = false;
	let lead = false;
	let trail = false;
	let names = "";
	for (const part of parts) {
		if (part === "") continue;
		if (!seen) lead = part.charCodeAt(0) === SLASH;
		seen = true;
		trail = part.charCodeAt(part.length - 1) === SLASH;
		const end = endOfName(part);
		const start = startOfName(part, end);
		if (start === end) continue;
		const name = part.slice(start, end);
		names = names === "" ? name : `${names}/${name}`;
	}
	if (!seen) return "";
	if (names === "") return "/";
	return `${lead ? "/" : ""}${names}${trail ? "/" : ""}`;
}
/**
* This function tells if `path` is the base path `base` or a path under it. A path is under the base only at a slash.
* Thus `/docs2` is not under `/docs`.
*
* - The function ignores the slashes at the end of `base`. Thus `/docs` and `/docs/` are the same base.
* - The empty base and a base of slashes only are the root. Each path is under the root.
* - The function compares the characters exactly. It does not change the case, the percent escapes or a run of slashes.
*
* @example
* ```ts
* isUnderBase("/docs/x", "/docs/"); // true
* isUnderBase("/docs", "/docs/"); // true
* isUnderBase("/docs2", "/docs"); // false
* ```
*/
function isUnderBase(path, base) {
	const end = endOfName(base);
	if (end === 0) return true;
	if (path.length < end) return false;
	for (let index = 0; index < end; index += 1) if (path.charCodeAt(index) !== base.charCodeAt(index)) return false;
	return path.length === end || path.charCodeAt(end) === SLASH;
}

/**
* This module has the English word forms: a count with a noun, a list of parts, the age of a time and a duration. It is
* the entry `@mark1russell7/text/english`. The root entry has only `countOf`.
*/
/**
* This function gives a count with a noun, for example "1 site" or "1,024 sites". Only the count 1 takes the singular
* noun. Each other count takes the plural noun, also 0 and -1. The count has the digit groups of English and at most
* three decimal places.
*
* @param count - The number of things.
* @param noun - The singular noun.
* @param plural - The plural noun. The default is the singular noun with the letter "s" at the end.
* @returns The count, a space and the noun.
*/
function countOf(count, noun, plural = `${noun}s`) {
	return `${count.toLocaleString("en")} ${count === 1 ? noun : plural}`;
}
/**
* This function joins the parts into an English list, for example "a", "a and b" or "a, b and c". A comma and a space go
* between the parts, and the conjunction goes before the last part. No part gives an empty text. The parts do not change.
*
* @param parts - The parts of the list, in their order.
* @param options - The conjunction and the serial comma.
* @returns The list as one text.
*/
function listOf(parts, options = {}) {
	const { conjunction = "and", serialComma = false } = options;
	if (parts.length < 2) return parts[0] ?? "";
	const comma = serialComma && parts.length > 2 ? "," : "";
	return `${parts.slice(0, -1).join(", ")}${comma} ${conjunction} ${parts[parts.length - 1]}`;
}

/**
* This module has the escapes of plain text for five targets. The targets are HTML content, an HTML attribute, a
* regular expression, one line of Markdown and a GitHub Actions workflow command. Each function changes only the characters that have a meaning in its target.
*/
const HTML = {
	"&": "&amp;",
	"<": "&lt;",
	">": "&gt;"
};
const ATTRIBUTE = {
	...HTML,
	"\"": "&quot;",
	"'": "&#39;"
};
/**
* This function escapes a text for an HTML attribute value in double quotes or in single quotes. It changes `&`, `<`,
* `>`, `"` and `'`. The result is also correct in element content.
*
* @param text - The plain text.
* @returns The text with `&amp;`, `&lt;`, `&gt;`, `&quot;` and `&#39;` in place of the five characters.
*/
function escapeAttribute(text) {
	return text.replace(/[&<>"']/g, (char) => ATTRIBUTE[char] ?? char);
}

/**
* The HTML helpers of the pages: the escape function of the pages and a small inline Markdown renderer.
*/
/**
* This function removes the control characters and the spaces (U+0000 to U+0020) at the two ends
* of a text. A loop does it, because the regular expression `[\u0000- ]+$` backtracks. For a long
* run of these characters, its time grows with the square of the length.
*/
function trimControl(text) {
	let start = 0;
	let end = text.length;
	while (start < end && text.charCodeAt(start) <= 32) start++;
	while (end > start && text.charCodeAt(end - 1) <= 32) end--;
	return text.slice(start, end);
}
/**
* This function gives a URL that a link can hold, or null. It accepts `http:`, `https:` and
* `mailto:` URLs, and relative URLs. It refuses each other scheme, for example `javascript:`.
*
* The URL parser of a browser removes each tab and line break, and the control characters and
* spaces at the two ends. This function removes them before the scheme check, as the browser does.
* Thus a control character before `javascript:` does not hide the scheme.
*/
function safeUrl(url) {
	const trimmed = trimControl(url.trim().replace(/[\t\n\r]/g, ""));
	if (/^(?:https?:|mailto:)/i.test(trimmed)) return trimmed;
	if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed) || /^[/\\]{2}/.test(trimmed)) return null;
	return trimmed;
}
/** This function gives an `<a>` element, or the escaped text when the URL is not safe. */
function link(url, html, attributes = "") {
	const href = safeUrl(url);
	return href === null ? html : `<a href="${escapeAttribute(href)}"${attributes ? ` ${attributes}` : ""}>${html}</a>`;
}
/** The emphasis of a text without code spans or links. The text is already escaped. */
function emphasis(escaped) {
	return escaped.replace(/\*\*([^*]+?)\*\*/g, "<strong>$1</strong>").replace(/(^|[^\w*])\*([^*\s][^*]*?)\*(?![\w*])/g, "$1<em>$2</em>").replace(/(^|[^\w])_([^_\s][^_]*?)_(?![\w])/g, "$1<em>$2</em>");
}
const INLINE = "`([^`]+)`|\\[((?:[^\\]`]|`[^`]*`)+)\\]\\(([^)\\s]+)\\)";
/**
* This function renders inline Markdown as HTML: code spans, links, strong text and emphasis. It
* escapes all other text, so the result is safe.
*/
function inlineMarkdown(markdown) {
	const text = String(markdown ?? "");
	const pattern = new RegExp(INLINE, "g");
	let html = "";
	let last = 0;
	for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
		html += emphasis(escapeAttribute(text.slice(last, match.index)));
		if (match[1] !== void 0) html += `<code>${escapeAttribute(match[1])}</code>`;
		else html += link(match[3] ?? "", inlineMarkdown(match[2] ?? ""));
		last = match.index + match[0].length;
	}
	return html + emphasis(escapeAttribute(text.slice(last)));
}

/**
* The Content Security Policy (CSP) of a built page that a step changes. A site with no server gives its policy in
* `<meta http-equiv="Content-Security-Policy">`. Such a policy can permit inline content only by its hash. The step of
* the site bar and the step of the scroll cue write an inline style and an inline script into the page. This module
* adds the hash of each to the policy, so the browser accepts them and the policy stays strict.
*
* The step of the workflow starts with no install, so this module imports only `node:` modules.
*/
/** These parts are not markup, so a `meta` in one of them is not a policy. A change of a script breaks its own hash. */
const SKIP$1 = /<!--[\s\S]*?-->|<(script|style|textarea|template|noscript)\b[\s\S]*?<\/\1\s*>/gi;
const META = /<meta\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi;
const attribute$1 = (name) => new RegExp(`(\\s${name}\\s*=\\s*)(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, "i");
const EQUIV = attribute$1("http-equiv");
const CONTENT = attribute$1("content");
const ENTITIES = {
	amp: "&",
	quot: "\"",
	apos: "'",
	lt: "<",
	gt: ">"
};
const decode = (text) => text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(amp|quot|apos|lt|gt));/gi, (_, hex, decimal, name) => name !== void 0 ? ENTITIES[name.toLowerCase()] ?? "" : String.fromCodePoint(hex !== void 0 ? Number.parseInt(hex, 16) : Number(decimal)));
const encode = (text) => text.replaceAll("&", "&amp;").replaceAll("\"", "&quot;");
/**
* This function gives the CSP source of an inline text: `'sha256-…'`. The browser changes each CR LF of a page to LF
* before it makes the hash, so this function does the same.
*/
function cspHash(text) {
	return `'sha256-${createHash("sha256").update(text.replace(/\r\n?/g, "\n"), "utf8").digest("base64")}'`;
}
/**
* This function tells if a list of sources permits each inline text. The list must have `'unsafe-inline'`. It must have
* no nonce, no hash and no `'strict-dynamic'`, because with one of these a browser ignores `'unsafe-inline'`.
*/
function permitsEachInline(sources) {
	const lower = sources.map((source) => source.toLowerCase());
	return lower.includes("'unsafe-inline'") && !lower.some((source) => source === "'strict-dynamic'" || /^'(?:nonce|sha256|sha384|sha512)-/.test(source));
}
/** This function adds the sources to the directive that controls an inline element: the first one of `names` that is there. */
function permit(directives, names, hashes) {
	if (hashes.length === 0) return;
	const find = (name) => directives.find((directive) => directive.name.toLowerCase() === name);
	const own = find(names[0]) ?? find(names[1]);
	const control = own ?? find("default-src");
	if (control === void 0 || permitsEachInline(control.sources)) return;
	const kept = control.sources.filter((source) => source.toLowerCase() !== "'none'");
	const sources = [...kept, ...hashes.filter((hash) => !kept.includes(hash))];
	if (own === void 0) directives.push({
		name: names[1],
		sources
	});
	else own.sources = sources;
}
/**
* This function gives a policy that permits the inline content by its hashes. The other sources stay. The policy stays
* as it is when it already permits the content: it has no directive for it, or it has an active `'unsafe-inline'`.
*/
function permitInline(policy, content) {
	const directives = policy.split(";").map((part) => part.trim().split(/\s+/)).filter(([name]) => name !== void 0 && name !== "").map(([name = "", ...sources]) => ({
		name,
		sources
	}));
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
function permitInlineInPage(html, content) {
	const edit = (part) => part.replace(META, (tag) => {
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
	for (const skipped of html.matchAll(SKIP$1)) {
		out += edit(html.slice(at, skipped.index)) + skipped[0];
		at = skipped.index + skipped[0].length;
	}
	return out + edit(html.slice(at));
}

/** The folders of the pages of site-pages. They are always a part of the site. */
const SITE_PAGES = ["releases/", "status/"];
/**
* This function gives the pattern of the meta tag `site-check-other-paths` of an HTML page, or undefined for a page with no
* such tag. It throws an error for a text that is not a regular expression.
*/
function otherPaths(html) {
	for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi)) {
		const value = (name) => {
			const match = new RegExp(`\\s${name}=(?:"([^"]*)"|'([^']*)')`, "i").exec(tag);
			return match?.[1] ?? match?.[2];
		};
		if (value("name") !== "site-check-other-paths") continue;
		const content = value("content") ?? "";
		if (content === "") return void 0;
		try {
			return new RegExp(content);
		} catch {
			throw new Error(`the meta tag site-check-other-paths has "${content}", which is not a regular expression`);
		}
	}
}
/**
* This function gives the rule of the other sites, from the path of the site home (`base`) and the pattern of the site.
* Each folder of a path counts, so `/packing/docs/` is a page of the site `/packing/`. A path that the built site has is
* a page of the site, also when the pattern matches. The Releases page and the Status page are pages of the site too.
*/
function otherSites(base, pattern, has = () => false) {
	if (pattern === void 0) return () => void 0;
	return (path) => {
		const parts = path.split("/").filter(Boolean);
		if (!path.endsWith("/") && parts.at(-1)?.includes(".")) parts.pop();
		for (let count = 1; count <= parts.length; count++) {
			const folder = `${parts.slice(0, count).join("/")}/`;
			if (SITE_PAGES.includes(folder) || has(folder)) return void 0;
			if (pattern.test(`${base}${folder}`)) return folder;
		}
	};
}

/**
* The slash rules of the paths that the commands read: the base path of a site, and a page from the site home.
*
* The functions of the package `@mark1russell7/files` do the work. This file has only the two joins that more than one
* command uses.
*/
/**
* This function gives a base path with one slash at its start and one slash at its end. For example, `repository`,
* `/repository` and `repository/` give `/repository/`. An empty text gives `/`. The function does not read a full URL.
*/
function sitePathOf(base) {
	return joinUrlPath("/", base, "/");
}
/** This function gives the path of a page from the site home, with no slash at its start. The home gives an empty text. */
function pathFromHome(page) {
	return joinUrlPath("/", page).slice(1);
}

/**
* The shared site bar (`site-pages bar`). The Pages workflow writes one bar into each built HTML page of a site.
* Thus each page of each site has the same way to each other page, and no site writes its own bar.
*
* The bar has the portfolio of the owner and the name of the site. It also has a link to each page of the site, to
* GitHub and to npm. The link of the current page has `aria-current="page"`. The bar works at 360 px: its rows wrap.
* Its CSS has its own class names and variables, so the CSS of a site does not change it.
*
* The bar ends with a slot for the controls of the site, for example a theme button. Each element of a page with the
* attribute `data-site-bar-tool` moves into the slot. Thus a site keeps its controls and has no header of its own.
*
* The header of some sites is fixed to the top of the screen. A bar at the start of the body covers it. Such a site
* names a place for the bar with the attribute `data-site-bar-place`, below its header.
*
* The first stop of the keyboard on each page is a skip link. The bar comes after the skip link of the page. When the page
* has no such link at its start, the bar has one of its own.
*
* The site of an owner is at the root of its host, and the other sites of the owner are folders of that host. The bar shows
* these sites apart from the pages of the site.
*/
/** The marker attribute of the bar. The navigation crawl looks for it. */
const BAR_ATTRIBUTE = "data-site-bar";
/** The marker attribute of the element that holds the bar, on a site whose own header is fixed to the top of the screen. */
const BAR_PLACE_ATTRIBUTE = "data-site-bar-place";
/**
* The CSS of the bar. Each rule selects `.spb` or a part of it, so it changes only the bar. The reset of the bar has the weight of
* one class: `:where()` adds no weight. Thus each later rule of the bar wins over the reset.
*
* The rule `a:focus~.spb` is for the skip link of a page, which comes before the bar. With the focus on that link, the bar
* has no layer of its own. Thus the link shows over the bar.
*
* A site gives the bar the colors of its page with `--site-bar-bg` and `--site-bar-rule`, on `:root` or on `body`. The bar keeps
* its own colors with no such value. A bar in a place of the site (`data-site-bar-place`) has no layer, so a fixed header stays over it.
*/
const BAR_CSS = `
.spb{--spb-bg:var(--site-bar-bg,#ffffff);--spb-fg:#151c2e;--spb-muted:#5f6880;--spb-rule:var(--site-bar-rule,#d6dbe5);--spb-accent:#2346c4;--spb-wash:#e7ecfd;
color-scheme:light;position:relative;z-index:2147483000;display:block;margin:0;padding:0;background:var(--spb-bg);color:var(--spb-fg);
border-bottom:1px solid var(--spb-rule);font:400 14px/1.4 system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;
text-align:left;letter-spacing:normal;text-transform:none}
@media (prefers-color-scheme:dark){.spb{--spb-bg:var(--site-bar-bg,#151a2b);--spb-fg:#e6e9f3;--spb-muted:#a3abc2;--spb-rule:var(--site-bar-rule,#2b3350);--spb-accent:#93abff;--spb-wash:#1f2a4f;color-scheme:dark}}
:root[data-theme="dark"] .spb,:root.dark .spb{--spb-bg:var(--site-bar-bg,#151a2b);--spb-fg:#e6e9f3;--spb-muted:#a3abc2;--spb-rule:var(--site-bar-rule,#2b3350);--spb-accent:#93abff;--spb-wash:#1f2a4f;color-scheme:dark}
:root[data-theme="light"] .spb,:root.light .spb{--spb-bg:var(--site-bar-bg,#ffffff);--spb-fg:#151c2e;--spb-muted:#5f6880;--spb-rule:var(--site-bar-rule,#d6dbe5);--spb-accent:#2346c4;--spb-wash:#e7ecfd;color-scheme:light}
.spb :where(*:not(.spb-tools *)){box-sizing:border-box;margin:0;padding:0;font:inherit;letter-spacing:inherit}
.spb-tools{display:flex;align-items:center;gap:8px}
.spb-tools:empty{display:none}
.spb-in{max-width:80rem;margin:0 auto;padding:6px 12px;display:flex;flex-wrap:wrap;align-items:center;gap:4px 16px}
.spb-id{display:flex;align-items:center;gap:6px;min-width:0;margin-right:auto}
.spb-id a{color:var(--spb-fg);text-decoration:none;border-radius:4px;overflow-wrap:anywhere}
.spb-owner{color:var(--spb-muted)!important}
.spb-site{font-weight:700}
.spb-id a:hover,.spb-links a:hover{text-decoration:underline;text-underline-offset:3px}
.spb-sep{color:var(--spb-muted)}
.spb-links{display:flex;flex-wrap:wrap;align-items:center;gap:2px;list-style:none}
.spb-links a{display:inline-block;padding:4px 8px;min-height:32px;line-height:24px;border-radius:6px;color:var(--spb-accent);text-decoration:none;white-space:nowrap}
.spb-links a[aria-current="page"]{background:var(--spb-wash);color:var(--spb-fg);font-weight:600}
.spb-out{color:var(--spb-muted)!important}
.spb-sites{display:flex;flex-wrap:wrap;align-items:center;gap:2px 4px;color:var(--spb-muted)}
.spb a:focus-visible{outline:2px solid var(--spb-accent);outline-offset:1px}
.spb a.spb-skip{position:absolute;left:-9999px;top:0;z-index:1;padding:4px 12px;background:var(--spb-bg);color:var(--spb-accent)}
.spb a.spb-skip:focus{left:8px;top:6px}
a.spb-first{position:fixed;left:-9999px;top:6px;z-index:2147483647;padding:4px 12px;background:Canvas;color:LinkText}
a.spb-first:focus{left:8px}
a:focus~.spb{position:static;z-index:auto}
[${BAR_PLACE_ATTRIBUTE}] .spb{z-index:auto}
@media print{.spb{display:none}}
`;
/** This function gives the path of a page from the site home, with no `index.html`. The home is an empty text. */
function pagePath(file) {
	return file.split(sep).join("/").replace(/(^|\/)index\.html$/, "$1");
}
/**
* This function gives the link of the bar that is the current page: the link with the longest path that starts the
* page path. The home link is current only on the home page.
*/
function currentLink(links, path) {
	let best;
	for (const entry of links) if ((entry.path === "" ? path === "" : path === entry.path || entry.path.endsWith("/") && isUnderBase(path, entry.path)) && (best === void 0 || entry.path.length > best.path.length)) best = entry;
	return best;
}
/** This function gives the links of the bar to the pages of the site, in order: the home, the pages, Releases and Status. */
function barPages(options) {
	const pages = [{
		label: "Home",
		path: ""
	}, ...options.pages.filter((entry) => entry.path !== "")];
	if (options.sitePages) pages.push({
		label: "Releases",
		path: "releases/"
	}, {
		label: "Status",
		path: "status/"
	});
	const seen = /* @__PURE__ */ new Set();
	return pages.filter((entry) => {
		if (seen.has(entry.path)) return false;
		seen.add(entry.path);
		return true;
	});
}
/**
* This function gives the options with each page of another site in `sites` and not in `pages`. The label in the bar stays.
*/
function splitSites(options, other) {
	const sites = options.pages.filter((entry) => other(entry.path) !== void 0);
	return sites.length === 0 ? options : {
		...options,
		pages: options.pages.filter((entry) => !sites.includes(entry)),
		sites: [...options.sites ?? [], ...sites]
	};
}
/** This function gives the HTML of the bar for the page at `path`. */
function barHtml(options, path) {
	const [owner = "", name = ""] = options.repository.split("/");
	const href = (page) => escapeAttribute(`${options.base}${page}`);
	const pages = barPages(options);
	const current = currentLink(pages, path);
	const portfolio = options.portfolio === void 0 ? void 0 : safeUrl(options.portfolio);
	const id = [portfolio ? `<a class="spb-owner" href="${escapeAttribute(portfolio)}">${escapeAttribute(owner)}</a><span class="spb-sep" aria-hidden="true">/</span>` : "", `<a class="spb-site" href="${href("")}">${escapeAttribute(options.siteName ?? name)}</a>`].join("");
	const links = pages.map((entry) => {
		const mark = entry === current ? " aria-current=\"page\"" : "";
		return `<li><a href="${href(entry.path)}" target="_self"${mark}>${escapeAttribute(entry.label)}</a></li>`;
	});
	links.push(`<li><a class="spb-out" href="https://github.com/${escapeAttribute(options.repository)}">GitHub</a></li>`);
	if (options.npm) links.push(`<li><a class="spb-out" href="https://www.npmjs.com/package/${escapeAttribute(options.npm)}">npm</a></li>`);
	const sites = (options.sites ?? []).map((entry) => `<li><a class="spb-out" href="${href(entry.path)}">${escapeAttribute(entry.label)}</a></li>`);
	const others = sites.length === 0 ? "" : `<div class="spb-sites"><span>Other sites</span><ul class="spb-links" aria-label="Other sites">${sites.join("")}</ul></div>`;
	return `<nav class="spb" ${BAR_ATTRIBUTE} aria-label="Site"><div class="spb-in"><div class="spb-id">${id}</div><ul class="spb-links">${links.join("")}</ul>${others}${TOOLS_SLOT}</div></nav>${BAR_END}`;
}
const TOOLS_SLOT = "<div class=\"spb-tools\" data-site-bar-tools></div>";
const BAR_END = "<!--/site-bar-->";
const BAR_PATTERN = /\n?<nav class="spb" data-site-bar[\s\S]*?<\/nav><!--\/site-bar-->/;
const BAR_TOOLS_PATTERN = /<div class="spb-tools" data-site-bar-tools>([\s\S]*?)<\/div><\/div>(?:<span id="spb-end" tabindex="-1"><\/span>)?<\/nav><!--\/site-bar-->$/;
const TOOL_PATTERN = /<([a-z][a-z0-9-]*)\b(?=[^>]*\sdata-site-bar-tool(?=[\s=>/]))[^>]*>([\s\S]*?)<\/\1\s*>/gi;
/**
* This function takes each control of the site (`data-site-bar-tool`) out of the HTML, and gives the HTML and the
* controls in order. An element that holds an element with the same tag stays, because a pattern cannot find its end.
*/
function takeTools(html) {
	const tools = [];
	return {
		html: html.replace(TOOL_PATTERN, (element, tag, inner) => {
			if (new RegExp(`<${tag}[\\s>/]`, "i").test(inner)) return element;
			tools.push(element);
			return "";
		}),
		tools
	};
}
const PLACE_PATTERN = new RegExp(`<[a-z][a-z0-9-]*\\b(?=[^>]*\\s${BAR_PLACE_ATTRIBUTE}(?=[\\s=>/]))[^>]*>`, "i");
const STYLE_ID$1 = "site-bar-css";
const STYLE_PATTERN$1 = /<style id="site-bar-css">[\s\S]*?<\/style>/;
const SP_HEADER_PATTERN = /<header class="sp-header">[\s\S]*?<\/header>\n?/;
const BAR_START = "<div class=\"spb-in\">";
const BAR_LAST = `</div></nav>${BAR_END}`;
/** The mark at the end of the bar. The skip link of the bar goes to it on a page whose `<main>` has no id. */
const SKIP_MARK = "<span id=\"spb-end\" tabindex=\"-1\"></span>";
const BEFORE_SKIP = /\s+|<!--[\s\S]*?-->|<(script|style|noscript|template)\b[^>]*>[\s\S]*?<\/\1\s*>/iy;
const SKIP_LINK = /<a\b(?=[^>]*\shref=(?:"#[^"]+"|'#[^']+'|#[^\s>"']+))[^>]*>[\s\S]*?<\/a\s*>/iy;
const MAIN_ID = /<main\b[^>]*?\sid=(?:"([^"\s]+)"|'([^'\s]+)'|([^\s>"']+))/i;
/**
* This function gives the end of the skip links at the start of the HTML, or undefined when the HTML does not start with one.
* A skip link is a link to a part of the same page. White space, comments, scripts and styles can come before it.
*/
function skipLinksEnd(html) {
	let at = 0;
	let end;
	for (;;) {
		BEFORE_SKIP.lastIndex = at;
		SKIP_LINK.lastIndex = at;
		const before = BEFORE_SKIP.exec(html);
		const link = before === null ? SKIP_LINK.exec(html) : null;
		const part = before ?? link;
		if (part === null) return end;
		at += part[0].length;
		if (link !== null) end = at;
	}
}
const FIRST_PATTERN = /\n<a class="spb-first"[^>]*>[^<]*<\/a>/;
/**
* This function gives a skip link and the bar for a page that starts with no skip link. The link goes to the `<main>` of the
* page when it has an id. Otherwise the link goes to a mark at the end of the bar, so the next stop is the first control
* after the bar. The link is the first link of the bar. On a page with a place, the bar comes after the header of the page.
* Then `first` has the link, for the start of the body.
*/
function withSkipLink(bar, html, placed) {
	const main = MAIN_ID.exec(html);
	const id = main?.[1] ?? main?.[2] ?? main?.[3];
	const link = `<a class="${placed ? "spb-first" : "spb-skip"}" href="#${id ?? "spb-end"}">Skip to the content</a>`;
	const marked = id === void 0 ? bar.replace(BAR_LAST, () => `</div>${SKIP_MARK}</nav>${BAR_END}`) : bar;
	return placed ? {
		first: `\n${link}`,
		bar: marked
	} : {
		first: "",
		bar: marked.replace(BAR_START, () => `${link}${BAR_START}`)
	};
}
/**
* This function writes the bar into the HTML of one page. The bar comes first in `<body>`, after the skip link of the page.
* On a page with an element `data-site-bar-place`, the bar goes into that element.
* A page that does not start with a skip link gets one in the bar. With a place, that link is the first part of the body.
* The CSS of the bar comes last in `<head>`. A bar from an earlier start goes away, so the function can start two times on one page. The header of a
* page of site-pages also goes away. Each control of the site moves into the slot of the bar, and the controls of an
* earlier bar stay in it. The function gives the HTML with no change when the page has no `<body>`. When the page has
* a CSP `meta`, its policy gets the hash of the CSS.
*/
function injectBar(html, bar) {
	if (/<body\b[^>]*>/i.exec(html) === null) return html;
	const old = BAR_PATTERN.exec(html)?.[0] ?? "";
	const kept = BAR_TOOLS_PATTERN.exec(old)?.[1] ?? "";
	const taken = takeTools(html.replace(STYLE_PATTERN$1, "").replace(BAR_PATTERN, "").replace(FIRST_PATTERN, "").replace(SP_HEADER_PATTERN, ""));
	let out = taken.html;
	const slot = `<div class="spb-tools" data-site-bar-tools>${kept}${taken.tools.join("")}</div>`;
	const style = `<style id="${STYLE_ID$1}">${BAR_CSS}</style>`;
	out = /<\/head>/i.test(out) ? out.replace(/<\/head>/i, () => `${style}</head>`) : out.replace(/<body\b[^>]*>/i, (tag) => `${style}${tag}`);
	const tag = /<body\b[^>]*>/i.exec(out);
	const start = tag === null ? 0 : tag.index + tag[0].length;
	const skip = skipLinksEnd(out.slice(start));
	const place = PLACE_PATTERN.exec(out);
	const linked = skip === void 0 ? withSkipLink(bar, out.slice(start), place !== null) : {
		first: "",
		bar
	};
	const filled = linked.bar.replace(TOOLS_SLOT, () => slot);
	const at = place === null ? start + (skip ?? 0) : place.index + place[0].length;
	out = `${out.slice(0, start)}${linked.first}${out.slice(start, at)}\n${filled}${out.slice(at)}`;
	return permitInlineInPage(out, { styles: [BAR_CSS] });
}
/** This function gives the HTML files of a folder, as paths from the folder, in a stable order. */
function htmlFiles(root) {
	const files = [];
	const walk = (folder) => {
		for (const entry of readdirSync(folder, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
			const full = join(folder, entry.name);
			if (entry.isDirectory()) walk(full);
			else if (entry.isFile() && entry.name.endsWith(".html")) files.push(relative(root, full));
		}
	};
	walk(root);
	return files;
}
/**
* This function gives the options for a built site folder. A page that the home page of the folder names as another site
* (`site-check-other-paths`) goes into `sites`, unless the folder has it.
*/
function barOptionsOf(out, options) {
	const home = join(out, "index.html");
	const pattern = existsSync(home) ? otherPaths(readFileSync(home, "utf8")) : void 0;
	return splitSites(options, otherSites(options.base, pattern, (path) => existsSync(join(out, path))));
}
/** This function writes the bar into each HTML page of the built site folder, and gives the number of pages. */
function applyBar(out, given) {
	const options = barOptionsOf(out, given);
	const files = htmlFiles(out);
	for (const file of files) {
		const full = join(out, file);
		const html = readFileSync(full, "utf8");
		const next = injectBar(html, barHtml(options, pagePath(file)));
		if (next !== html) writeFileSync(full, next);
	}
	return files.length;
}
const BAR_HELP = `Usage: site-pages bar --out <dir> [options]

Writes the shared site bar into each HTML page of the built site folder. The bar comes first in the
body of the page, after the skip link of the page. A page with no skip link gets one in the bar.
A site with a header that is fixed to the top names a place for the bar below that header, with
the attribute data-site-bar-place.
The bar has the portfolio of the owner, the name of the site, a link to each page of the site,
GitHub and npm. The bar takes the place of the header of the pages of site-pages.

Options:
  --out <dir>          The built site folder
  --repo <owner/name>  The GitHub repository (default: $GITHUB_REPOSITORY)
  --base </name/>      The path of the site home (default: "/<name>/", or "/" for <owner>.github.io)
  --site-name <name>   The name of the site in the bar (default: the name of the repository)
  --pages <list>       The pages of the site after the home, as label=path pairs separated by
                       commas, for example "Demo=demo/,Docs=docs/". A page that the home page names
                       as another site (the meta tag site-check-other-paths) shows apart, under
                       "Other sites".
  --site-pages         Adds the links to releases/ and status/
  --npm <name>         The npm name of the package, for the npm link
  --portfolio <url>    The portfolio of the owner (default: https://<owner>.github.io/, and no
                       portfolio link on the site <owner>.github.io)
  --help               Shows this text
`;
/** This function parses the value of `--pages`. It gives an Error for a pair with no label or no path. */
function parsePages(text) {
	const pages = [];
	for (const pair of text.split(",").map((entry) => entry.trim()).filter(Boolean)) {
		const at = pair.indexOf("=");
		const label = at < 0 ? "" : pair.slice(0, at).trim();
		const path = at < 0 ? "" : pathFromHome(pair.slice(at + 1).trim());
		if (label === "" || path === "" || path.includes(":") || path.includes("\\")) return /* @__PURE__ */ new Error(`"${pair}" is not a pair of a label and a path from the site home, for example Docs=docs/`);
		pages.push({
			label,
			path
		});
	}
	return pages;
}
/** This function starts the `bar` command with its arguments, without the word `bar`. */
function runBarCli(argv, io) {
	let values;
	try {
		({values} = parseArgs({
			args: [...argv],
			allowPositionals: false,
			options: {
				out: { type: "string" },
				repo: { type: "string" },
				base: { type: "string" },
				"site-name": { type: "string" },
				pages: { type: "string" },
				"site-pages": { type: "boolean" },
				npm: { type: "string" },
				portfolio: { type: "string" },
				help: { type: "boolean" }
			}
		}));
	} catch (error) {
		io.stderr(`site-pages bar: ${error instanceof Error ? error.message : String(error)}\n\n${BAR_HELP}`);
		return 2;
	}
	if (values["help"]) {
		io.stdout(BAR_HELP);
		return 0;
	}
	const usage = (message) => {
		io.stderr(`site-pages bar: ${message}\n\n${BAR_HELP}`);
		return 2;
	};
	const text = (key) => typeof values[key] === "string" && values[key] !== "" ? values[key] : void 0;
	const out = text("out");
	if (out === void 0) return usage("give --out");
	const repository = text("repo") ?? io.env["GITHUB_REPOSITORY"] ?? "";
	const [owner = "", name = ""] = repository.split("/");
	if (owner === "" || name === "") return usage("give --repo <owner/name> or set GITHUB_REPOSITORY");
	const ownerSite = name.toLowerCase() === `${owner.toLowerCase()}.github.io`;
	const rawBase = text("base") ?? (ownerSite ? "/" : `/${name}/`);
	const base = sitePathOf(rawBase);
	const pages = parsePages(text("pages") ?? "");
	if (pages instanceof Error) return usage(pages.message);
	const portfolio = text("portfolio") ?? (ownerSite ? void 0 : `https://${owner.toLowerCase()}.github.io/`);
	const options = {
		repository,
		base,
		siteName: text("site-name"),
		pages,
		sitePages: values["site-pages"] === true,
		npm: text("npm"),
		portfolio
	};
	const folder = isAbsolute(out) ? out : resolve(io.cwd, out);
	let shown;
	let count;
	try {
		shown = barOptionsOf(folder, options);
		count = applyBar(folder, options);
	} catch (error) {
		io.stderr(`site-pages bar: ${error instanceof Error ? error.message : String(error)}\n`);
		return 1;
	}
	if (count === 0) {
		io.stderr(`site-pages bar: ${out} has no HTML page\n`);
		return 1;
	}
	io.stdout(`site-pages bar: the bar is in ${count} pages, with ${barPages(shown).map((entry) => entry.label).join(", ")}.${shown.sites ? ` Other sites: ${shown.sites.map((entry) => entry.label).join(", ")}.` : ""}\n`);
	return 0;
}

/**
* The scroll cue of the built pages (`site-pages cue`). The Pages workflow changes each code block (`pre`) of each
* built HTML page. Each block gets the class `scroll-cue` and a place in the tab order. The page gets the style
* `scroll-cue.css`. Thus a code block that is wider than its box shows a fade at the edge with more content. This
* occurs also on a site that does not use the rehype plugin of site-pages. A box with no overflow has no active scroll
* timeline, so it shows no cue.
*
* A script of the page can make a code block after the load, for example from Markdown or from a template string. Thus
* each page with a script of its own also gets the style and a script. That script gives the cue to each code block
* that the page adds. When a box of the page around a block scrolls in place of the block, the script gives the box
* the cue.
*
* A block with `data-overflow-ok` or with the class `scroll-cue` stays as it is. The text of `script`, `style` and
* `textarea` elements does not change.
*/
/** The attribute of each code block that the step changed. The script of the fallback finds the blocks with it. */
const CUE_ATTRIBUTE = "data-scroll-cue";
const STYLE_ID = "site-cue-css";
const SCRIPT_ID = "site-cue-js";
const STYLE_PATTERN = /<style id="site-cue-css">[\s\S]*?<\/style>/;
const SCRIPT_PATTERN = /<script id="site-cue-js">[\s\S]*?<\/script>/;
/**
* This function gives `scroll-cue.css` of the package, the one source of the style of the cue. It finds the file by the name in
* `exports`, not by a path from this module: the build puts this module in a different folder.
*/
function cueCss() {
	return "/*\n * @mark1russell7/site-pages/scroll-cue.css: a cue on a box that scrolls sideways.\n * The content fades at each edge that has more content. When the box is at an end, the fade of that end goes.\n * The cue uses only CSS. The fade shows along all of the edge, also over cells with their own background color.\n * A browser with no scroll timelines gets two covers that scroll with the content and two shades that stay at the edges.\n * In such a browser, the shade shows only where the content has no background color.\n *\n * Use: give the class scroll-cue to the box, and set --scroll-cue-bg to the background color of the box.\n *   <pre class=\"scroll-cue\">...</pre>\n *   .my-code.scroll-cue { --scroll-cue-bg: #f6f6f8; }\n * The box gets overflow-x: auto. A browser with scroll timelines keeps the background of the box, so a code block keeps\n * the color of its theme. In a browser with no scroll timelines, the background color of the box is --scroll-cue-bg.\n */\n.scroll-cue {\n  --scroll-cue-bg: Canvas;\n  --scroll-cue-shade: color-mix(in srgb, CanvasText 28%, transparent);\n  --scroll-cue-size: 1.25rem;\n  overflow-x: auto;\n  overscroll-behavior-x: contain;\n}\n\n@supports not (animation-timeline: scroll()) {\n  .scroll-cue {\n    background-color: var(--scroll-cue-bg);\n    background-image:\n      linear-gradient(to right, var(--scroll-cue-bg) 40%, transparent),\n      linear-gradient(to left, var(--scroll-cue-bg) 40%, transparent),\n      linear-gradient(to right, var(--scroll-cue-shade), transparent),\n      linear-gradient(to left, var(--scroll-cue-shade), transparent);\n    background-position: left center, right center, left center, right center;\n    background-size:\n      calc(var(--scroll-cue-size) * 2) 100%,\n      calc(var(--scroll-cue-size) * 2) 100%,\n      var(--scroll-cue-size) 100%,\n      var(--scroll-cue-size) 100%;\n    background-repeat: no-repeat;\n    background-attachment: local, local, scroll, scroll;\n  }\n}\n\n@property --scroll-cue-fade-left {\n  syntax: \"<length>\";\n  inherits: false;\n  initial-value: 0px;\n}\n\n@property --scroll-cue-fade-right {\n  syntax: \"<length>\";\n  inherits: false;\n  initial-value: 0px;\n}\n\n@keyframes scroll-cue-fades {\n  0% {\n    --scroll-cue-fade-left: 0px;\n    --scroll-cue-fade-right: calc(var(--scroll-cue-size) * 2);\n  }\n  4% {\n    --scroll-cue-fade-left: calc(var(--scroll-cue-size) * 2);\n  }\n  96% {\n    --scroll-cue-fade-right: calc(var(--scroll-cue-size) * 2);\n  }\n  100% {\n    --scroll-cue-fade-left: calc(var(--scroll-cue-size) * 2);\n    --scroll-cue-fade-right: 0px;\n  }\n}\n\n/*\n * A box with no overflow has no active timeline, so its fades stay at 0 and the mask hides nothing.\n * The rule uses only some of the animation longhands. With all of them, a minifier can write one `animation` line\n * that holds the timeline, and a browser refuses that line. Then the mask stays, and no box shows a cue.\n */\n@supports (animation-timeline: scroll()) {\n  .scroll-cue {\n    -webkit-mask-image: linear-gradient(to right, transparent, #000 var(--scroll-cue-fade-left), #000 calc(100% - var(--scroll-cue-fade-right)), transparent);\n    mask-image: linear-gradient(to right, transparent, #000 var(--scroll-cue-fade-left), #000 calc(100% - var(--scroll-cue-fade-right)), transparent);\n    animation-name: scroll-cue-fades;\n    animation-timing-function: linear;\n    animation-fill-mode: both;\n    animation-timeline: scroll(self inline);\n  }\n\n  /* The mask also hides all that is outside the box. Thus the ring of the keyboard focus goes inside the box. */\n  .scroll-cue:focus-visible {\n    outline-offset: -2px;\n  }\n}\n";
}
/**
* The script of the cue in the browser. It has two jobs.
*
* - It gives the cue to each code block that a script of the page makes, at the start and after it. The rules of
*   `cueAttributes` apply: a block with `data-overflow-ok` or with the class `scroll-cue` of the page stays as it is.
* - A page can put a code block in a box of its own that scrolls, and give the block the width of its text. Then the
*   box scrolls, not the block. When such a box holds only the block and its text is wider than the box, the script
*   gives the box the cue too. The script examines the box again when the size of the block or of the window changes.
* - In a browser with no scroll timelines, the style gives the box the background color `--scroll-cue-bg`. The script
*   sets that variable to the color of each block with the mark. When the block has no color, the script uses the color
*   of its first ancestor with a color. Thus the block keeps the color of its theme.
*/
const CUE_SCRIPT = `(() => { const old = !!window.CSS && !CSS.supports("animation-timeline: scroll()"); const paint = (box) => { box.classList.remove("scroll-cue"); let node = box; let color = ""; while (node) { color = getComputedStyle(node).backgroundColor; if (color !== "transparent" && !/^rgba\\(.*,\\s*0\\)$/.test(color)) break; node = node.parentElement; } box.classList.add("scroll-cue"); if (node) box.style.setProperty("--scroll-cue-bg", color); }; const mark = (box) => { box.classList.add("scroll-cue"); if (!box.hasAttribute("tabindex")) box.tabIndex = 0; box.setAttribute("${CUE_ATTRIBUTE}", ""); }; const watched = new Set(); const outer = (pre) => { if (!pre.isConnected) { watched.delete(pre); sizes?.unobserve(pre); return; } for (let node = pre.parentElement; node && node !== document.body; node = node.parentElement) { const x = getComputedStyle(node).overflowX; if (x === "visible") continue; if ((x !== "auto" && x !== "scroll") || node.textContent.trim() !== pre.textContent.trim()) return; if (node.scrollWidth <= node.clientWidth + 1) return; watched.delete(pre); sizes?.unobserve(pre); if (node.hasAttribute("data-overflow-ok") || node.classList.contains("scroll-cue")) return; mark(node); if (old) paint(node); return; } }; const sizes = window.ResizeObserver ? new ResizeObserver((entries) => { for (const entry of entries) outer(entry.target); }) : undefined; addEventListener("resize", () => { for (const pre of [...watched]) outer(pre); }); const cue = (box) => { if (box.hasAttribute("data-overflow-ok")) return; if (!box.hasAttribute("${CUE_ATTRIBUTE}")) { if (box.classList.contains("scroll-cue")) return; mark(box); } if (old) paint(box); if (!watched.has(box)) { watched.add(box); sizes?.observe(box); outer(box); } }; const scan = (root) => { if (root.nodeType !== 1) return; if (root.matches("pre")) cue(root); for (const box of root.querySelectorAll("pre")) cue(box); }; scan(document.documentElement); new MutationObserver((records) => { for (const record of records) for (const node of record.addedNodes) scan(node); }).observe(document.documentElement, { childList: true, subtree: true }); })();`;
const CLASS_PATTERN = /\sclass\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i;
/**
* This function gives the attributes of one `pre` start tag with the cue. It gives `undefined` when the tag keeps its
* attributes: the tag has `data-overflow-ok`, or it already has the class `scroll-cue`.
*/
function cueAttributes(attributes) {
	if (/\sdata-overflow-ok\b/i.test(attributes)) return void 0;
	const match = CLASS_PATTERN.exec(attributes);
	const classes = match === null ? "" : match[1] ?? match[2] ?? match[3] ?? "";
	if (classes.split(/\s+/).includes("scroll-cue")) return void 0;
	const named = `class="${`${classes.trim()} scroll-cue`.trim()}"`;
	let next = match === null ? `${attributes} ${named}` : attributes.replace(CLASS_PATTERN, () => ` ${named}`);
	if (!/\stabindex\s*=/i.test(next)) next += " tabindex=\"0\"";
	return `${next} ${CUE_ATTRIBUTE}`;
}
/** The text of these elements is not HTML, so the step does not change it. */
const RAW_TEXT$1 = /<(script|style|textarea)\b[\s\S]*?<\/\1\s*>/gi;
/** A script element that can make a code block: each script, but not a JSON data block. */
const PAGE_SCRIPT = /<script\b(?![^>]*\btype\s*=\s*["']?application\/(?:ld\+)?json)[^>]*>/i;
/**
* This function writes the cue into the HTML of one page, and gives the HTML and the number of code blocks that it
* changed. The style comes last in `<head>`, and the script comes last in `<body>`. A style and a script of an earlier
* start go away, so the function can start two times on one page. The script of a page can make a code block. Thus a
* page with a script of its own gets the style and the script also with no changed block. A page with no changed block
* and no script gets no style. When the page has a CSP `meta`, its policy gets the hashes of the style and the script.
*/
function injectCue(html, css) {
	let boxes = 0;
	const source = html.replace(STYLE_PATTERN, "").replace(SCRIPT_PATTERN, "");
	const edit = (part) => part.replace(/<pre\b([^>]*)>/gi, (tag, attributes) => {
		const next = cueAttributes(attributes);
		if (next === void 0) return tag;
		boxes++;
		return `<pre${next}>`;
	});
	let out = "";
	let at = 0;
	for (const raw of source.matchAll(RAW_TEXT$1)) {
		out += edit(source.slice(at, raw.index)) + raw[0];
		at = raw.index + raw[0].length;
	}
	out += edit(source.slice(at));
	if (!(boxes > 0 || source.includes(` ${"data-scroll-cue"}`) || PAGE_SCRIPT.test(source))) return {
		html,
		boxes: 0
	};
	const style = `<style id="${STYLE_ID}">${css}</style>`;
	const script = `<script id="${SCRIPT_ID}">${CUE_SCRIPT}<\/script>`;
	out = /<\/head>/i.test(out) ? out.replace(/<\/head>/i, () => `${style}</head>`) : `${style}${out}`;
	out = /<\/body>/i.test(out) ? out.replace(/<\/body>(?![\s\S]*<\/body>)/i, () => `${script}</body>`) : `${out}${script}`;
	return {
		html: permitInlineInPage(out, {
			styles: [css],
			scripts: [CUE_SCRIPT]
		}),
		boxes
	};
}
/** This function writes the cue into each HTML page of the built site folder, and gives the number of pages and of code blocks. */
function applyCue(out, css) {
	const files = htmlFiles(out);
	let changed = 0;
	let boxes = 0;
	for (const file of files) {
		const full = join(out, file);
		const html = readFileSync(full, "utf8");
		const next = injectCue(html, css);
		boxes += next.boxes;
		if (next.html !== html) {
			writeFileSync(full, next.html);
			changed++;
		}
	}
	return {
		pages: files.length,
		changed,
		boxes
	};
}
const CUE_HELP = `Usage: site-pages cue --out <dir>

Gives each code block (pre) of each HTML page of the built site folder the class scroll-cue and a
place in the tab order, and writes the style scroll-cue.css into each changed page. A code block that
is wider than its box then shows a fade at the edge with more content. A block with the attribute
data-overflow-ok or the class scroll-cue stays as it is. A page with a script also gets a script that
gives the cue to each code block that the page makes in the browser.

Options:
  --out <dir>  The built site folder
  --help       Shows this text
`;
/** This function starts the `cue` command with its arguments, without the word `cue`. */
function runCueCli(argv, io, css = cueCss) {
	let values;
	try {
		({values} = parseArgs({
			args: [...argv],
			allowPositionals: false,
			options: {
				out: { type: "string" },
				help: { type: "boolean" }
			}
		}));
	} catch (error) {
		io.stderr(`site-pages cue: ${error instanceof Error ? error.message : String(error)}\n\n${CUE_HELP}`);
		return 2;
	}
	if (values["help"]) {
		io.stdout(CUE_HELP);
		return 0;
	}
	const out = typeof values["out"] === "string" && values["out"] !== "" ? values["out"] : void 0;
	if (out === void 0) {
		io.stderr(`site-pages cue: give --out\n\n${CUE_HELP}`);
		return 2;
	}
	const result = applyCue(isAbsolute(out) ? out : resolve(io.cwd, out), css());
	if (result.pages === 0) {
		io.stderr(`site-pages cue: ${out} has no HTML page\n`);
		return 1;
	}
	io.stdout(`site-pages cue: ${result.boxes} code blocks in ${result.changed} of ${result.pages} pages got the scroll cue.\n`);
	return 0;
}

const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
/** This function gives the parts of a version, or null when the text is not a SemVer version. */
function parseVersion(version) {
	const match = SEMVER.exec(version);
	if (!match) return null;
	return {
		major: Number(match[1]),
		minor: Number(match[2]),
		patch: Number(match[3]),
		prerelease: match[4] ? match[4].split(".") : []
	};
}
/**
* This function compares two versions by the SemVer precedence. It gives a negative number when `a`
* is older, a positive number when `a` is newer, and 0 for the same version. A text that is not a
* version comes before each version.
*/
function compareVersions(a, b) {
	const x = parseVersion(a);
	const y = parseVersion(b);
	if (!x || !y) return x ? 1 : y ? -1 : a.localeCompare(b);
	const core = x.major - y.major || x.minor - y.minor || x.patch - y.patch;
	if (core !== 0) return core;
	if (x.prerelease.length === 0 || y.prerelease.length === 0) return y.prerelease.length - x.prerelease.length;
	for (let index = 0; index < Math.max(x.prerelease.length, y.prerelease.length); index++) {
		const p = x.prerelease[index];
		const q = y.prerelease[index];
		if (p === void 0) return -1;
		if (q === void 0) return 1;
		if (p === q) continue;
		const pNumber = /^\d+$/.test(p);
		const qNumber = /^\d+$/.test(q);
		if (pNumber && qNumber) return Number(p) - Number(q);
		if (pNumber !== qNumber) return pNumber ? -1 : 1;
		return p < q ? -1 : 1;
	}
	return 0;
}
/**
* This function gives the kind of a version. The oldest version of the list is "first". The caller
* tells if the version is the oldest.
*/
function kindOf$2(version, oldest) {
	if (oldest) return "first";
	const parsed = parseVersion(version);
	if (!parsed) return "patch";
	if (parsed.major > 0 && parsed.minor === 0 && parsed.patch === 0) return "major";
	return parsed.patch === 0 ? "minor" : "patch";
}
/**
* This function reads the version of a git tag. It knows `1.2.3`, `v1.2.3` and the tags of Changesets:
* `name@1.2.3` and `@scope/name@1.2.3`. It gives null for another tag.
*/
function versionOfTag(tag) {
	const match = /^(?:(.+)@)?v?(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.+-]*)?)$/.exec(tag.trim());
	if (!match || match[2] === void 0 || !parseVersion(match[2])) return null;
	return {
		version: match[2],
		package: match[1] ?? null
	};
}

/**
* The git source: the tags with their dates, the commit of the build and the GitHub remote. Each
* function gives an empty result when git or the repository is not available.
*/
/** This function starts git in a folder and gives its output, or null when git fails. */
function git(repoDir, ...args) {
	try {
		return execFileSync("git", args, {
			cwd: repoDir,
			encoding: "utf8",
			stdio: [
				"ignore",
				"pipe",
				"ignore"
			],
			windowsHide: true
		});
	} catch {
		return null;
	}
}
/** This function tells if the clone is shallow. A shallow clone has not all the tags and commits. */
function isShallow(repoDir) {
	return git(repoDir, "rev-parse", "--is-shallow-repository")?.trim() === "true";
}
/** This function gives each tag of the repository with its date. An annotated tag has its own date. */
function gitTagDates(repoDir) {
	const output = git(repoDir, "for-each-ref", "--format=%(refname:strip=2) %(creatordate:iso-strict)", "refs/tags");
	if (!output) return [];
	const tags = [];
	for (const line of output.split(/\r?\n/)) {
		const match = /^(\S+) (\S+)$/.exec(line.trim());
		if (match?.[1] && match[2]) tags.push({
			tag: match[1],
			date: match[2]
		});
	}
	return tags;
}
/**
* This function gives the date of the oldest commit that added a version heading to a changelog,
* or null. The path of the changelog starts at `repoDir`.
*/
function headingDate(repoDir, version, file) {
	const dates = (git(repoDir, "log", "--format=%cI", `-S## ${version}`, "--", file) ?? "").trim().split(/\r?\n/).filter(Boolean);
	return dates[dates.length - 1] ?? null;
}
/**
* This function reads each object `<commit>:<path>` with one process of `git cat-file --batch`. It gives the text of each
* object, or undefined for an object that git does not have.
*/
function readObjects(top, specs) {
	if (specs.length === 0) return [];
	let out;
	try {
		out = execFileSync("git", ["cat-file", "--batch"], {
			cwd: top,
			input: `${specs.join("\n")}\n`,
			maxBuffer: 1 << 28,
			stdio: [
				"pipe",
				"pipe",
				"ignore"
			],
			windowsHide: true
		});
	} catch {
		return specs.map(() => void 0);
	}
	const texts = [];
	let at = 0;
	for (let index = 0; index < specs.length; index += 1) {
		const end = out.indexOf(10, at);
		if (end < 0) {
			texts.push(void 0);
			continue;
		}
		const size = /^[0-9a-f]+ blob (\d+)$/.exec(out.toString("utf8", at, end))?.[1];
		if (size === void 0) {
			texts.push(void 0);
			at = end + 1;
			continue;
		}
		texts.push(out.toString("utf8", end + 1, end + 1 + Number(size)));
		at = end + 1 + Number(size) + 1;
	}
	return texts;
}
/** This function gives the name and the version of the text of a `package.json`, or undefined. */
function manifestOf(text) {
	if (text === void 0) return void 0;
	let manifest;
	try {
		manifest = JSON.parse(text);
	} catch {
		return;
	}
	if (manifest === null || typeof manifest !== "object") return void 0;
	const { name, version } = manifest;
	return typeof name === "string" && typeof version === "string" && parseVersion(version) !== null ? {
		name,
		version
	} : void 0;
}
/**
* This function gives the versions of each package of the repository, by its name, from each `package.json` that git
* tracks at `HEAD`. In CI, `HEAD` is the build commit.
*
* The first version is the version at `HEAD`, and each next version is older. Each version has the time of the commit
* that set it. In a shallow clone, the oldest version has no time. For two packages with one name, the function keeps
* the package with the higher version. A move of a file starts its history again. Outside a repository, it gives no package.
*/
function workspaceVersions(repoDir) {
	const top = git(repoDir, "rev-parse", "--show-toplevel")?.trim();
	if (!top) return {};
	const paths = (git(top, "ls-files", "-z", "--", ":(glob)**/package.json") ?? "").split("\0").filter((path) => path !== "" && !path.includes("\n"));
	const heads = readObjects(top, paths.map((path) => `HEAD:${path}`));
	const chosen = /* @__PURE__ */ new Map();
	paths.forEach((path, index) => {
		const manifest = manifestOf(heads[index]);
		if (manifest === void 0) return;
		const old = chosen.get(manifest.name);
		if (old === void 0 || compareVersions(manifest.version, old.version) > 0) chosen.set(manifest.name, {
			path,
			version: manifest.version
		});
	});
	const files = [...chosen.values()].map(({ path }) => path);
	const log = files.length === 0 ? "" : git(top, "-c", "core.quotePath=false", "log", "--format=%x00%H %cI", "--name-only", "-G\"version\"\\s*:", "HEAD", "--", ...files.map((path) => `:(literal)${path}`)) ?? "";
	const commits = /* @__PURE__ */ new Map();
	for (const entry of log.split("\0")) {
		const [head = "", ...names] = entry.split("\n");
		const [sha, date] = head.split(" ");
		if (sha === void 0 || date === void 0 || Number.isNaN(Date.parse(date))) continue;
		for (const name of names) {
			if (name === "") continue;
			let list = commits.get(name);
			if (list === void 0) {
				list = [];
				commits.set(name, list);
			}
			list.push({
				sha,
				date: new Date(date).toISOString()
			});
		}
	}
	const texts = readObjects(top, files.flatMap((path) => (commits.get(path) ?? []).map(({ sha }) => `${sha}:${path}`)));
	const shallow = isShallow(top);
	const versions = /* @__PURE__ */ new Map();
	let next = 0;
	for (const [name, { path, version }] of chosen) {
		const list = commits.get(path) ?? [];
		const history = [{ version }];
		let complete = true;
		for (const [index, commit] of list.entries()) {
			const at = manifestOf(texts[next + index])?.version;
			const current = history.at(-1);
			if (at === void 0 || current === void 0) {
				complete = false;
				break;
			}
			if (at === current.version) current.since = commit.date;
			else history.push({
				version: at,
				since: commit.date
			});
		}
		next += list.length;
		const oldest = history.at(-1);
		if (shallow && complete && oldest !== void 0) delete oldest.since;
		versions.set(name, history);
	}
	return Object.fromEntries(versions);
}
/** This function gives the full SHA of `HEAD`, or null. */
function headCommit(repoDir) {
	const sha = git(repoDir, "rev-parse", "HEAD")?.trim();
	return sha && /^[0-9a-f]{40}$/.test(sha) ? sha : null;
}
/** This function gives "owner/name" of the GitHub remote "origin", or null. */
function originRepository(repoDir) {
	const url = git(repoDir, "remote", "get-url", "origin")?.trim() ?? "";
	const match = /github\.com[:/]([^/]+)\/(.+?)(?:\.git)?\/?$/.exec(url);
	return match ? `${match[1]}/${match[2]}` : null;
}

/** The name of the format. A new format gets a new name, so that an old reader refuses it. */
const KPI_FORMAT = "kpi/1";
/** The name of the file at the root of the built site. */
const KPI_FILE = "kpi.json";
/** The form of a project and a measure. A double hyphen separates fields in the file name of a reading. */
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** The form of a time in UTC, with or without seconds. */
const UTC_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?Z$/;
/** The form of the date of a target. */
const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** The form of a full commit. */
const COMMIT = /^[0-9a-f]{40}$/;
/** The clock difference between two computers that the check accepts, in milliseconds. */
const CLOCK_MARGIN = 3e5;
/** An error in the data of `kpi.json`. The field `problems` has one line for each fault. */
var KpiError = class extends Error {
	problems;
	constructor(problems) {
		super(`${KPI_FILE} is not correct: ${problems.join(" ")}`);
		this.name = "KpiError";
		this.problems = problems;
	}
};
const isRecord$1 = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value) => typeof value === "string" && value.trim() !== "";
/** This function gives the fault of a time of the data, or an empty list. The name tells which field it is. */
function timeProblems(at, name, now) {
	if (typeof at !== "string" || !UTC_TIME.test(at) || Number.isNaN(Date.parse(at))) return [`${name} is not a time in UTC.`];
	return Date.parse(at) > now + CLOCK_MARGIN ? [`The time of the data ${at} is after the time of the check.`] : [];
}
/** This function tells if a text is a real calendar date in the form `YYYY-MM-DD`. */
function isDate(value) {
	if (typeof value !== "string" || !DATE.test(value)) return false;
	const time = Date.parse(`${value}T00:00:00Z`);
	return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value;
}
/** This function gives the faults of the targets of one measure. Each date comes after the date before it. */
function targetProblems(value, index) {
	if (!Array.isArray(value) || value.length === 0) return [`Measure ${index} has a field targets that is not a list with a target.`];
	const problems = [];
	let last;
	value.forEach((target, at) => {
		const name = `Target ${at} of measure ${index}`;
		if (!isRecord$1(target)) {
			problems.push(`${name} is not an object.`);
			return;
		}
		const { value: amount, by } = target;
		if (typeof amount !== "number" || !Number.isFinite(amount) || amount < 0) problems.push(`${name} has no finite value of 0 or more.`);
		if (!isDate(by)) problems.push(`${name} has no date of the form YYYY-MM-DD in its field by.`);
		else {
			if (last !== void 0 && by <= last) problems.push(`${name} has the date ${by}, which is not after the date ${last} before it.`);
			last = by;
		}
	});
	return problems;
}
/** This function gives the faults of one measure. */
function measureProblems(value, index, seen, now, requireTargets) {
	if (!isRecord$1(value)) return [`Measure ${index} is not an object.`];
	const { id, value: amount, unit, at, notCounted, targets, noTarget } = value;
	const problems = [];
	if (typeof id !== "string" || !SLUG.test(id)) problems.push(`Measure ${index} has no id of lowercase words with single hyphens.`);
	else if (seen.has(id)) problems.push(`The id ${id} occurs two times.`);
	else seen.add(id);
	if (typeof amount !== "number" || !Number.isFinite(amount)) problems.push(`Measure ${index} has no finite number as its value.`);
	if (unit !== void 0 && !isText(unit)) problems.push(`Measure ${index} has a unit that is not a text.`);
	if (at !== void 0) problems.push(...timeProblems(at, `The field at of measure ${index}`, now));
	if (notCounted !== void 0 && !isText(notCounted)) problems.push(`Measure ${index} has a field notCounted that is not a text.`);
	if (targets !== void 0) problems.push(...targetProblems(targets, index));
	if (noTarget !== void 0 && !isText(noTarget)) problems.push(`Measure ${index} has a field noTarget that is not a text.`);
	if (noTarget !== void 0 && targets !== void 0) problems.push(`Measure ${index} has targets and also a reason for no target.`);
	if (requireTargets && targets === void 0 && noTarget === void 0) problems.push(`Measure ${index} (${isText(id) ? id : "no id"}) has no target. Give it targets, or give the reason in its field noTarget.`);
	return problems;
}
/** This function gives the faults of the list of engines. */
function engineProblems(value) {
	if (value === void 0) return [];
	if (!Array.isArray(value)) return ["The field engines is not a list."];
	return value.flatMap((engine, index) => isRecord$1(engine) && isText(engine["name"]) && isText(engine["version"]) ? [] : [`Engine ${index} has no name and version.`]);
}
/**
* This function gives the faults of a parsed `kpi.json`, or an empty list.
*
* @param value - The parsed file.
* @param now - The time of the check, in milliseconds. A time of the data after this time is a fault.
* @param rules - The rules of the project on top of the format.
*/
function kpiProblems(value, now = Date.now(), rules = {}) {
	if (!isRecord$1(value)) return ["The file is not an object."];
	const problems = [];
	if (value["format"] !== "kpi/1") problems.push(`The format is not ${KPI_FORMAT}.`);
	const { project, at, commit, measures } = value;
	if (typeof project !== "string" || !SLUG.test(project)) problems.push("The project is not lowercase words with single hyphens.");
	problems.push(...timeProblems(at, "The field at", now));
	if (typeof commit !== "string" || !COMMIT.test(commit)) problems.push("The commit is not a full commit.");
	if (!Array.isArray(measures) || measures.length === 0) problems.push("The file has no measures.");
	else {
		const seen = /* @__PURE__ */ new Set();
		problems.push(...measures.flatMap((measure, index) => measureProblems(measure, index, seen, now, rules.requireTargets === true)));
	}
	problems.push(...engineProblems(value["engines"]));
	return problems;
}
/** This function gives a copy of a measure with only its known fields. */
function cleanMeasure({ id, value, unit, at, notCounted, targets, noTarget }) {
	return {
		id,
		value,
		...unit === void 0 ? {} : { unit },
		...at === void 0 ? {} : { at },
		...notCounted === void 0 ? {} : { notCounted },
		...targets === void 0 ? {} : { targets: targets.map(({ value: planned, by }) => ({
			value: planned,
			by
		})) },
		...noTarget === void 0 ? {} : { noTarget }
	};
}
/** This function gives a copy of an engine with only its known fields. */
function cleanEngine({ name, version }) {
	return {
		name,
		version
	};
}
/**
* This function gives the checked content of `kpi.json`. The file has only its known fields, in a fixed order.
*
* @throws KpiError when the data is not correct
*/
function kpiFile(input, now, rules) {
	const problems = kpiProblems({
		format: KPI_FORMAT,
		...input
	}, now, rules);
	if (problems.length > 0) throw new KpiError(problems);
	const { project, at, commit, measures, engines } = input;
	const file = {
		format: KPI_FORMAT,
		project,
		at,
		commit,
		measures: measures.map(cleanMeasure)
	};
	return engines === void 0 ? file : {
		...file,
		engines: engines.map(cleanEngine)
	};
}
/**
* This function reads the text of a `kpi.json`.
*
* @throws KpiError when the text is not correct
*/
function readKpi(text, now) {
	let value;
	try {
		value = JSON.parse(text);
	} catch (error) {
		throw new KpiError([`The file is not JSON: ${error instanceof Error ? error.message : String(error)}`]);
	}
	const problems = kpiProblems(value, now);
	if (problems.length > 0) throw new KpiError(problems);
	const { project, at, commit, measures, engines } = value;
	return kpiFile(engines === void 0 ? {
		project,
		at,
		commit,
		measures
	} : {
		project,
		at,
		commit,
		measures,
		engines
	}, now);
}

/**
* The Optional and the Result of the family. An optional is a value that is present (`Some`) or absent (`None`). The
* packages render and Vex use this form. `fromSentinel` and `toSentinel` convert between this form and a sentinel form.
* A result is a value (`Ok`) or an error (`Err`). `fromOptional` and `toOptional` convert between the two.
*/
/** The one absent value. */
const none = Object.freeze({ tag: "none" });
/** This function wraps a value of a step that succeeded. */
const ok = (value) => ({
	tag: "ok",
	value
});
/** This function wraps the error of a step that failed. */
const err = (error) => ({
	tag: "err",
	error
});

/**
* The typed reads of unknown values, for example the value of a parsed JSON text. A reader gives a value of one type,
* or `undefined` for a value of a different type. A decoder gives a `Result`: the value, or the path of the first bad
* field. This entry has no dependency, and the root entry does not change.
*/
/** This function tells if a value is a record: an object that is not an array and not `null`. */
function isRecord(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
/**
* This function tells if a value is a plain object: a record whose prototype is `Object.prototype` or `null`. An object
* literal, a value of `JSON.parse` and `Object.create(null)` are plain objects. An array, a class instance, a `Date` and
* a `Map` are not. An object of a different realm, for example of `node:vm`, has a different `Object.prototype`. Thus
* it is not a plain object.
*/
function isPlainObject(value) {
	if (!isRecord(value)) return false;
	const prototype = Object.getPrototypeOf(value);
	return prototype === Object.prototype || prototype === null;
}
/**
* This function gives a text with no space at its two ends. A value that is not a string gives `undefined`. A string
* of only spaces also gives `undefined`, because an empty text is an absent text in most records.
*/
function readText(value) {
	if (typeof value !== "string") return void 0;
	const text = value.trim();
	return text === "" ? void 0 : text;
}
/** This function gives a finite number. `NaN`, an infinity and a value that is not a number give `undefined`. */
function readNumber(value) {
	return typeof value === "number" && Number.isFinite(value) ? value : void 0;
}
/** This function gives a boolean. A value that is not a boolean gives `undefined`, also the text `"true"`. */
function readBoolean(value) {
	return typeof value === "boolean" ? value : void 0;
}
/** This function gives a record. An array, `null` and a value that is not an object give `undefined`. */
function readRecord(value) {
	return isRecord(value) ? value : void 0;
}
const ISO_TIME = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:[.,](\d+))?)?(Z|[+-]\d{2}(?::\d{2})?))?$/;
const DAYS = [
	31,
	28,
	31,
	30,
	31,
	30,
	31,
	31,
	30,
	31,
	30,
	31
];
function daysIn(year, month) {
	const leap = year % 4 === 0 && year % 100 !== 0 || year % 400 === 0;
	return month === 2 && leap ? 29 : DAYS[month - 1] ?? 0;
}
/**
* This function gives the time of an ISO 8601 text, in milliseconds since 1970-01-01T00:00:00Z. The text is a date, for
* example `2026-11-18`, or a date and a time with a zone, for example `2026-11-18T10:30:00.5+01:00`.
*
* A date with no time is the start of that day in UTC. A time with no zone gives `undefined`, because a local time is
* not one instant. A text that `Date.parse` reads, but that is not ISO 8601, gives `undefined`, for example
* `Wed, 18 Nov 2026 10:30:00 GMT`. A day that its month does not have, for example `2026-02-30`, also gives `undefined`.
*/
function readTime(value) {
	if (typeof value !== "string") return void 0;
	const match = ISO_TIME.exec(value);
	if (match === null) return void 0;
	const [, y, mo, d, h = "00", mi = "00", s = "00", fraction = "", zone = "Z"] = match;
	let offset = 0;
	if (zone !== "Z") {
		const zoneHours = Number(zone.slice(1, 3));
		const zoneMinutes = zone.length > 3 ? Number(zone.slice(4, 6)) : 0;
		if (zoneHours > 23 || zoneMinutes > 59) return void 0;
		offset = (zone.startsWith("-") ? -1 : 1) * (zoneHours * 60 + zoneMinutes);
	}
	return instantOf(Number(y), Number(mo), Number(d), Number(h), Number(mi), Number(s), Number(fraction.padEnd(3, "0").slice(0, 3)), offset);
}
function instantOf(year, month, day, hour, minute, second, milliseconds, offset) {
	if (month < 1 || month > 12 || day < 1 || day > daysIn(year, month) || hour > 23 || minute > 59 || second > 59) return void 0;
	const date = /* @__PURE__ */ new Date(0);
	date.setUTCFullYear(year, month - 1, day);
	date.setUTCHours(hour, minute, second, milliseconds);
	return date.getTime() - offset * 6e4;
}
const MONTHS$1 = [
	"jan",
	"feb",
	"mar",
	"apr",
	"may",
	"jun",
	"jul",
	"aug",
	"sep",
	"oct",
	"nov",
	"dec"
];
const DAYS_OF_WEEK = "mon|tue|wed|thu|fri|sat|sun";
const MONTH_NAMES = MONTHS$1.join("|");
const NAMED_ZONES = {
	ut: 0,
	utc: 0,
	gmt: 0,
	z: 0,
	est: -300,
	edt: -240,
	cst: -360,
	cdt: -300,
	mst: -420,
	mdt: -360,
	pst: -480,
	pdt: -420
};
const MAIL_TIME = new RegExp(String.raw`^(?:(?:${DAYS_OF_WEEK})\s*,\s*)?(\d{1,2})\s+(${MONTH_NAMES})\s+(\d{2,4})\s+(\d{2}):(\d{2})(?::(\d{2}))?\s+([+-]\d{4}|[a-z]{1,3})(?:\s*\([^()]*\))?$`, "i");
const RFC_850_TIME = new RegExp(String.raw`^(?:mon|tues|wednes|thurs|fri|satur|sun)day, (\d{2})-(${MONTH_NAMES})-(\d{2}) (\d{2}):(\d{2}):(\d{2}) GMT$`, "i");
const ASCTIME = new RegExp(String.raw`^(?:${DAYS_OF_WEEK}) (${MONTH_NAMES}) ( \d|\d{2}) (\d{2}):(\d{2}):(\d{2}) (\d{4})$`, "i");
function fullYear(text) {
	const year = Number(text);
	if (text.length === 4) return year;
	return text.length === 2 && year < 50 ? 2e3 + year : 1900 + year;
}
const monthOf = (name) => MONTHS$1.indexOf(name.toLowerCase()) + 1;
/**
* This function gives the time of a date of HTTP or of mail, in milliseconds since 1970-01-01T00:00:00Z. It reads the
* three forms of RFC 9110 and the date and time of RFC 5322, the date of RSS. Some examples:
*
* - `Wed, 18 Nov 2026 10:30:00 GMT`, the IMF-fixdate of RFC 9110
* - `Wednesday, 18-Nov-26 10:30:00 GMT` and `Wed Nov 18 10:30:00 2026`, the obsolete forms of RFC 9110
* - `18 Nov 2026 10:30 -0500 (EST)` and `Wed, 18 Nov 2026 10:30:00 Z`, the forms of RFC 5322 and RSS
*
* Upper case and lower case letters of the names give the same time. The name of the day is not compared with the date.
* A year of two digits from 00 to 49 is from 2000 to 2049. A year of two digits from 50 to 99 is from 1950 to 1999. The
* military zones other than `Z` give `undefined`, because RFC 822 gave them the wrong sign. An ISO 8601 text, a space at
* an end and a day that its month does not have also give `undefined`.
*/
function readHttpTime(value) {
	if (typeof value !== "string") return void 0;
	const mail = MAIL_TIME.exec(value);
	if (mail !== null) {
		const [, day = "", month = "", year = "", hour = "", minute = "", second = "00", zone = ""] = mail;
		const offset = zoneOffset(zone);
		return offset === void 0 ? void 0 : instantOf(fullYear(year), monthOf(month), Number(day), Number(hour), Number(minute), Number(second), 0, offset);
	}
	const old = RFC_850_TIME.exec(value);
	if (old !== null) {
		const [, day = "", month = "", year = "", hour = "", minute = "", second = ""] = old;
		return instantOf(fullYear(year), monthOf(month), Number(day), Number(hour), Number(minute), Number(second), 0, 0);
	}
	const asctime = ASCTIME.exec(value);
	if (asctime === null) return void 0;
	const [, month = "", day = "", hour = "", minute = "", second = "", year = ""] = asctime;
	return instantOf(Number(year), monthOf(month), Number(day.trim()), Number(hour), Number(minute), Number(second), 0, 0);
}
function zoneOffset(zone) {
	if (zone.startsWith("+") || zone.startsWith("-")) {
		const hours = Number(zone.slice(1, 3));
		const minutes = Number(zone.slice(3, 5));
		if (hours > 23 || minutes > 59) return void 0;
		return (zone.startsWith("-") ? -1 : 1) * (hours * 60 + minutes);
	}
	const name = zone.toLowerCase();
	return Object.hasOwn(NAMED_ZONES, name) ? NAMED_ZONES[name] : void 0;
}
/** This function gives the kind of a value. */
function kindOf$1(value) {
	if (value === null) return "null";
	return Array.isArray(value) ? "array" : typeof value;
}
/** This function makes a decoder from a reader. A value that the reader does not read gives an error with the name `expected`. */
function decoderOf(reader, expected) {
	return (value) => {
		const read = reader(value);
		return read === void 0 ? err({
			path: [],
			expected,
			found: kindOf$1(value)
		}) : ok(read);
	};
}
/** This decoder gives a text with no space at its two ends (`readText`). */
const decodeText = decoderOf(readText, "text");
/** This decoder gives a finite number (`readNumber`). */
const decodeNumber = decoderOf(readNumber, "number");
/** This decoder gives a boolean (`readBoolean`). */
const decodeBoolean = decoderOf(readBoolean, "boolean");
/** This decoder gives the time of an ISO 8601 text (`readTime`). */
const decodeTime = decoderOf(readTime, "time");
/** This decoder gives the time of a date of HTTP or of mail (`readHttpTime`). */
const decodeHttpTime = decoderOf(readHttpTime, "HTTP time");
/** This decoder gives a record (`readRecord`). It does not examine the fields. */
const decodeRecord = decoderOf(readRecord, "record");
/**
* This function makes the error of a bad field: its path, the expected value and the kind of the found value. The
* error does not hold the value. A decoder that examines a rule between fields gives its error with this function.
*/
function decodeError(path, expected, value) {
	return {
		path,
		expected,
		found: kindOf$1(value)
	};
}
/** The default limit of the levels of lists and records of `jsonDecoder`: 64. */
const DEFAULT_JSON_DEPTH = 64;
function jsonProblem(value, path, depth, maxDepth) {
	if (value === null || typeof value === "boolean") return void 0;
	if (typeof value === "string") return value.isWellFormed() ? void 0 : decodeError([...path], "a text with no lone surrogate", value);
	if (typeof value === "number") return Number.isFinite(value) ? void 0 : decodeError([...path], "a finite number", value);
	if (!Array.isArray(value) && !isPlainObject(value)) return decodeError([...path], "a JSON value", value);
	if (depth >= maxDepth) return decodeError([...path], `${maxDepth} levels or less of lists and records`, value);
	const fields = value;
	const keys = Array.isArray(value) ? Array.from(value.keys()) : Object.keys(fields);
	for (const key of keys) {
		path.push(key);
		const bad = typeof key === "string" && !key.isWellFormed() ? decodeError([...path], "a key with no lone surrogate", key) : jsonProblem(fields[key], path, depth + 1, maxDepth);
		path.pop();
		if (bad !== void 0) return bad;
	}
}
/**
* This function makes a decoder of a JSON value. The decoder gives the value as it is, or the path of its first node
* that `JSON.stringify` does not write back as the same value:
*
* - a number that is not finite, a text or a key with a lone surrogate
* - `undefined`, a function, a symbol, a `bigint`, a hole of a list, and an object that is not a list or a plain object
* - a list or a record below `maxDepth` levels of lists and records
*
* The decoder reads only own keys that are texts. It does not copy the value.
*/
function jsonDecoder(options = {}) {
	const maxDepth = options.maxDepth ?? 64;
	return (value) => {
		const bad = jsonProblem(value, [], 0, maxDepth);
		return bad === void 0 ? ok(value) : err(bad);
	};
}
/** This decoder gives a JSON value of `DEFAULT_JSON_DEPTH` levels or less (`jsonDecoder`). */
const decodeJson = jsonDecoder();
/**
* The keys that code which writes a record by name must not use. A write of `__proto__` changes the prototype of a
* record. Each record gets `constructor` from its prototype, and each function has a `prototype`.
*/
const UNSAFE_KEYS = Object.freeze([
	"__proto__",
	"constructor",
	"prototype"
]);
const UNSAFE_KEY_SET = new Set(UNSAFE_KEYS);

/**
* The file `reference.json` in the built output folder of a site, format `api-model/1`. The command
* `api-report model` writes it. It has the public API of each package: the entries, their names, the
* declarations and the doc comments. The build of the pages reads it, and writes the reference page.
*
* This package does not import `api-report`, because `api-report` depends on a package that bundles this
* package. Thus the format is the contract between the two packages, and this file declares its types.
*/
/** The name of the format. The command `api-report model` writes the same name. A reader refuses a different name. */
const REFERENCE_FORMAT = "api-model/1";
/** The name of the file in the built output folder of a site. */
const REFERENCE_FILE = "reference.json";
/** The kinds of a name of an entry. */
const NAME_KINDS = /* @__PURE__ */ new Set([
	"declaration",
	"namespace",
	"external",
	"ambient"
]);
/** An error in the data of `reference.json`. The field `problems` has one line for each fault. */
var ReferenceDataError = class extends Error {
	problems;
	constructor(problems) {
		super(`${REFERENCE_FILE} is not correct: ${problems.join(" ")}`);
		this.name = "ReferenceDataError";
		this.problems = problems;
	}
};
/** This function gives the faults of one name of an entry. */
function nameProblems(value, where) {
	if (!isRecord(value)) return [`${where} is not an object.`];
	const problems = [];
	if (typeof value["name"] !== "string" || value["name"] === "") problems.push(`${where} has no name.`);
	if (typeof value["key"] !== "string" || value["key"] === "") problems.push(`${where} has no key.`);
	if (typeof value["isType"] !== "boolean") problems.push(`${where} has no boolean isType.`);
	if (typeof value["kind"] !== "string" || !NAME_KINDS.has(value["kind"])) problems.push(`${where} has no known kind.`);
	return problems;
}
/** This function gives the faults of one package of the file. */
function packageProblems(value, index) {
	const where = `Package ${index}`;
	if (!isRecord(value)) return [`${where} is not an object.`];
	const problems = [];
	if (typeof value["packageName"] !== "string" || value["packageName"] === "") problems.push(`${where} has no packageName.`);
	const entries = value["entries"];
	if (!Array.isArray(entries)) problems.push(`${where} has no list of entries.`);
	else entries.forEach((entry, at) => {
		const place = `Entry ${at} of package ${index}`;
		if (!isRecord(entry) || typeof entry["subpath"] !== "string" || !Array.isArray(entry["names"])) problems.push(`${place} has no subpath and list of names.`);
		else entry["names"].forEach((name, n) => problems.push(...nameProblems(name, `Name ${n} of ${place.toLowerCase()}`)));
	});
	const declarations = value["declarations"];
	if (!isRecord(declarations)) problems.push(`${where} has no object of declarations.`);
	else for (const [key, declaration] of Object.entries(declarations)) if (!(isRecord(declaration) && typeof declaration["text"] === "string" && (declaration["doc"] === void 0 || typeof declaration["doc"] === "string"))) problems.push(`The declaration ${key} of package ${index} has no text, or a doc that is not a text.`);
	return problems;
}
/** This function gives the faults of a parsed `reference.json`, or an empty list. */
function referenceProblems(value) {
	if (!isRecord(value)) return ["The file is not an object."];
	if (value["format"] !== "api-model/1") return [`The format is not ${REFERENCE_FORMAT}. Use the version of api-report that writes this format.`];
	const packages = value["packages"];
	if (!Array.isArray(packages) || packages.length === 0) return ["The file has no packages."];
	return packages.flatMap((item, index) => packageProblems(item, index));
}
/** This function gives a copy of a name with only its known fields. */
function cleanName({ name, key, isType, kind }) {
	return {
		name,
		key,
		isType,
		kind
	};
}
/** This function gives a copy of a package with only its known fields. */
function cleanPackage({ packageName, entries, declarations }) {
	const clean = Object.fromEntries(Object.entries(declarations).map(([key, { text, doc }]) => [key, doc === void 0 ? { text } : {
		text,
		doc
	}]));
	return {
		packageName,
		entries: entries.map(({ subpath, names }) => ({
			subpath,
			names: names.map(cleanName)
		})),
		declarations: clean
	};
}
/**
* This function reads the text of a `reference.json`, and gives the file with only its known fields.
*
* @throws ReferenceDataError when the text is not correct
*/
function readReference(text) {
	let value;
	try {
		value = JSON.parse(text);
	} catch (error) {
		throw new ReferenceDataError([`The file is not JSON: ${error instanceof Error ? error.message : String(error)}`]);
	}
	const problems = referenceProblems(value);
	if (problems.length > 0) throw new ReferenceDataError(problems);
	return {
		format: REFERENCE_FORMAT,
		packages: value.packages.map(cleanPackage)
	};
}

const VERSION_HEADING = /^##\s+\[?v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)\]?(?:\s.*)?$/;
const COMMIT_ENTRY = /^([0-9a-f]{7,40}):\s+([\s\S]*)$/;
const DEPENDENCY_ENTRY = /^(?:Updated dependencies\b|@?[\w.-]+(?:\/[\w.-]+)?@\S+\s*$)/;
const GENERATED_NOTE = /\sby\s+@[\w-]+(?:\[bot\])?\s+in\s+(https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/(\d+))\s*$/;
const FIRST_CONTRIBUTION = /\bmade their first contribution\b/;
/**
* This function gives the first sentence of a text. A full stop, a question mark or an exclamation
* mark ends the sentence when a space and no lowercase letter follow it.
*
* @remarks A mark in a code span does not end the sentence. A text that ends with a colon (a list
* follows) ends with a full stop.
*/
function firstSentence(text) {
	const clean = text.replace(/\s+/g, " ").trim();
	let code = false;
	for (let index = 0; index < clean.length; index++) {
		const char = clean[index];
		if (char === "`") {
			code = !code;
			continue;
		}
		if (code || char !== "." && char !== "?" && char !== "!") continue;
		const next = clean[index + 1];
		if (next === void 0) break;
		if (next === " " && !/^[a-z]/.test(clean.slice(index + 2))) return clean.slice(0, index + 1);
	}
	return clean.replace(/:$/, ".");
}
/**
* This function makes one entry from the lines of a list item. The text is the first paragraph: the
* lines before an empty line or a nested list. It gives null for an entry that is not a change.
*/
function entryOf(lines) {
	const paragraph = [];
	for (const [index, line] of lines.entries()) {
		if (index > 0 && (line.trim() === "" || /^\s+[-*+]\s/.test(line))) break;
		paragraph.push(line.trim());
	}
	const text = paragraph.join(" ");
	const commit = COMMIT_ENTRY.exec(text);
	let body = (commit ? commit[2] : text) ?? "";
	if (body.trim() === "" || DEPENDENCY_ENTRY.test(body.trim()) || FIRST_CONTRIBUTION.test(body)) return null;
	const note = GENERATED_NOTE.exec(body);
	if (note) body = `${body.slice(0, note.index).trimEnd()} ([#${note[2] ?? ""}](${note[1] ?? ""}))`;
	return {
		commit: commit?.[1] ?? null,
		text: firstSentence(body)
	};
}
/**
* This function gives the entries of each version of a changelog, in the sequence of the file.
*
* @remarks An entry is a line that starts with "- " and the indented lines under it. An entry for a
* new dependency version is not a change.
*/
function parseChangelog(markdown) {
	const sections = [];
	let section = null;
	let entry = null;
	const close = () => {
		if (entry && section) section.raw.push(entry);
		entry = null;
	};
	for (const line of markdown.split(/\r?\n/)) {
		const heading = VERSION_HEADING.exec(line);
		if (heading?.[1] !== void 0) {
			close();
			section = {
				version: heading[1],
				heading: line.replace(/^##\s+/, "").trim(),
				raw: []
			};
			sections.push(section);
			continue;
		}
		if (section === null) continue;
		if (line.startsWith("- ")) {
			close();
			entry = [line.slice(2)];
		} else if (entry && (line.trim() === "" || /^\s/.test(line))) entry.push(line);
		else {
			close();
			if (/^#{1,2}\s/.test(line)) section = null;
		}
	}
	close();
	return sections.map(({ version, heading, raw }) => ({
		version,
		heading,
		entries: raw.map(entryOf).filter((change) => change !== null)
	}));
}
const KIND_WORDS$1 = /* @__PURE__ */ new Set([
	"major",
	"minor",
	"patch"
]);
const FILL_WORDS = /* @__PURE__ */ new Set([
	"a",
	"the",
	"this",
	"is",
	"raises",
	"bumps",
	"release",
	"version",
	"bump"
]);
const BREAK_HEADING = /^### Breaking\b/m;
const BREAK_SENTENCE = /\bhas breaking changes\b/;
/**
* This function tells if the text of a version section marks a break. The marks are the heading
* `### Breaking` and the words "has breaking changes", for a text that goes through Changesets.
*
* @remarks A page that counts breaks and {@link changelogFaults} use this one test, so they agree.
*/
function sectionMarksBreak(section) {
	return BREAK_HEADING.test(section) || BREAK_SENTENCE.test(section);
}
/** This function tells if a statement has only the kind of the version and words that state no change. */
function namesOnlyKind(statement) {
	const words = statement.toLowerCase().match(/[\p{L}\p{N}`]+/gu) ?? [];
	return words.some((word) => KIND_WORDS$1.has(word)) && words.every((word) => KIND_WORDS$1.has(word) || FILL_WORDS.has(word));
}
/** This function gives the three numbers of a version without its pre-release text, or null for another text. */
function versionCore(version) {
	const match = /^(\d+)\.(\d+)\.(\d+)(?:-|$)/.exec(version);
	return match ? [
		Number(match[1]),
		Number(match[2]),
		Number(match[3])
	] : null;
}
/** This function compares two versions without their pre-release texts. */
function compareCores(a, b) {
	return (a[0] ?? 0) - (b[0] ?? 0) || (a[1] ?? 0) - (b[1] ?? 0) || (a[2] ?? 0) - (b[2] ?? 0);
}
/**
* This function tells if the version rule makes a release a break. Before 1.0.0, a break raises
* MINOR. From 1.0.0, a break raises MAJOR.
*/
function ruleGivesBreak([major, minor, patch]) {
	if (patch !== 0) return false;
	return major === 0 ? minor > 0 : minor === 0;
}
/** This function gives the version and the body of each version section. Another heading of level 1 or 2 ends a section. */
function versionSections(markdown) {
	const sections = [];
	let section = null;
	for (const line of markdown.split(/\r?\n/)) {
		const heading = VERSION_HEADING.exec(line);
		if (heading?.[1] !== void 0) {
			section = {
				version: heading[1],
				heading: line,
				body: []
			};
			sections.push(section);
		} else if (/^#{1,2}\s/.test(line)) section = null;
		else section?.body.push(line);
	}
	return sections;
}
/**
* This function gives the first statement of a section: the first sentence of its first paragraph,
* else the first change of its lists. A dependency line is not a change.
*/
function firstStatement(section) {
	const first = section.body.join("\n").split(/\n[ \t]*\n/).map((block) => block.trim()).find((block) => block !== "" && !block.startsWith("#"));
	if (first !== void 0 && !/^[-*+]\s/.test(first)) return firstSentence(first);
	const [parsed] = parseChangelog([section.heading, ...section.body].join("\n"));
	return parsed?.entries[0]?.text ?? "";
}
/** This function tells if a section of a fixed group has no change of its own above the level of PATCH. */
function raisedByGroup(text) {
	if (/^### (?:Minor|Major) Changes\b/m.test(text)) return false;
	return text.trim() === "" || /^### Patch Changes\b/m.test(text) || /^No changes in this release\.$/m.test(text);
}
/** This function tells if a section has a line that names a new version of a dependency. */
function hasDependencyLine(section) {
	return section.body.some((line) => {
		const item = /^[-*+]\s+(.*)$/.exec(line)?.[1];
		return item !== void 0 && DEPENDENCY_ENTRY.test((COMMIT_ENTRY.exec(item)?.[2] ?? item).trim());
	});
}
/**
* This function gives the faults of the version sections of a changelog, in the order of the file.
* A section can have two faults: one for its statement and one for its break mark.
*
* @remarks The break rule does not read a pre-release or the oldest section of the file, because
* the oldest section has no earlier release to break. A dependency line does not say why the API
* broke. Thus a section with only dependency lines has a fault on a break of the version rule. The
* option `fixedGroup` removes this fault.
*/
function changelogFaults(markdown, options = {}) {
	const from = options.from === void 0 ? null : versionCore(options.from);
	if (options.from !== void 0 && from === null) throw new RangeError(`"${options.from}" is not a version.`);
	const sections = versionSections(markdown);
	const oldest = sections.map((section) => versionCore(section.version)).filter((core) => core !== null).reduce((low, core) => low === null || compareCores(core, low) < 0 ? core : low, null);
	const faults = [];
	for (const section of sections) {
		const core = versionCore(section.version);
		if (core === null || from !== null && compareCores(core, from) < 0) continue;
		const statement = firstStatement(section);
		const fault = (kind) => {
			faults.push({
				version: section.version,
				kind,
				statement
			});
		};
		if (statement === "" && options.fixedGroup === true) continue;
		const ruled = !section.version.includes("-") && oldest !== null && compareCores(core, oldest) !== 0;
		if (statement === "" && (!hasDependencyLine(section) || ruled && ruleGivesBreak(core))) fault("no-statement");
		else if (statement !== "" && namesOnlyKind(statement)) fault("version-kind-only");
		if (!ruled) continue;
		const text = section.body.join("\n");
		const marked = sectionMarksBreak(text);
		if (!ruleGivesBreak(core)) {
			if (marked) fault("mark-without-break");
		} else if (!marked && !(options.fixedGroup === true && raisedByGroup(text))) fault("break-unmarked");
	}
	return faults;
}
/**
* This function reads the changelog files of a repository against the rules of a version section.
* With a `from` version, it examines the sections of that version and newer. With null, it examines all the sections.
*
* @throws RangeError when `from` is not a version
*/
function changelogReading(changelogs, from) {
	const core = from === null ? null : versionCore(from);
	if (from !== null && core === null) throw new RangeError(`"${from}" is not a version.`);
	let sections = 0;
	const faults = [];
	for (const { file, markdown } of changelogs) {
		for (const section of versionSections(markdown)) {
			const own = versionCore(section.version);
			if (own !== null && (core === null || compareCores(own, core) >= 0)) sections += 1;
		}
		for (const fault of changelogFaults(markdown, from === null ? {} : { from })) faults.push({
			file,
			...fault
		});
	}
	return {
		from,
		sections,
		faults
	};
}
/**
* This function gives the problem of a changelog reading for the build, or null. A reading with a
* `from` version and a fault fails the build. A reading with no `from` version only reports.
*/
function changelogGateProblem(reading, limit = 20) {
	if (reading.from === null || reading.faults.length === 0) return null;
	const lines = reading.faults.slice(0, limit).map((fault) => `  ${fault.file} ${fault.version}: ${fault.kind}${fault.statement === "" ? "" : ` ("${fault.statement.slice(0, 80)}")`}`);
	const more = reading.faults.length > limit ? [`  and ${reading.faults.length - limit} more`] : [];
	return [
		`${reading.faults.length} of ${reading.sections} version sections from ${reading.from} break the rules of a changelog section:`,
		...lines,
		...more
	].join("\n");
}
/**
* This function gives the changes of the text of a GitHub release: one change for each top-level
* list item. Fenced code is not read.
*/
function releaseBodyEntries(body) {
	const entries = [];
	let entry = null;
	let fence = null;
	const close = () => {
		const change = entry ? entryOf(entry) : null;
		if (change) entries.push(change);
		entry = null;
	};
	for (const line of body.split(/\r?\n/)) {
		const fenceMark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
		if (fenceMark !== void 0) {
			close();
			if (fence === null) fence = fenceMark[0] ?? null;
			else if (fenceMark[0] === fence) fence = null;
			continue;
		}
		if (fence !== null) continue;
		const item = /^[-*+]\s+(\S.*)?$/.exec(line);
		if (item) {
			close();
			entry = [item[1] ?? ""];
		} else if (entry && (line.trim() === "" || /^\s/.test(line))) entry.push(line);
		else close();
	}
	close();
	return entries;
}
/**
* This function gives the anchor of a heading on GitHub: lowercase, no punctuation, and a hyphen
* for each space. The anchor of "0.13.2" is "0132".
*/
function headingAnchor(heading) {
	return heading.toLowerCase().trim().replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/\s/g, "-");
}

/** The GraphQL endpoint of GitHub. */
const GITHUB_GRAPHQL = "https://api.github.com/graphql";
/** The REST endpoint of GitHub. */
const GITHUB_API = "https://api.github.com";
const USER_AGENT = "site-pages";
const OPEN_WORK_QUERY = `query OpenWork($owner: String!, $repo: String!, $first: Int!) {
  repository(owner: $owner, name: $repo) {
    pullRequests(states: OPEN, first: $first, orderBy: {field: UPDATED_AT, direction: DESC}) {
      totalCount
      nodes {
        number title url isDraft createdAt updatedAt headRefName
        author { login }
        labels(first: 10) { nodes { name } }
        commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }
      }
    }
    issues(states: OPEN, first: $first, orderBy: {field: UPDATED_AT, direction: DESC}) {
      totalCount
      nodes {
        number title url createdAt updatedAt
        author { login }
        labels(first: 10) { nodes { name } }
      }
    }
  }
}`;
/** This function gives the combined check state of a commit: success, failure, pending or none. */
function checkStateOf(rollup) {
	switch (rollup?.state) {
		case "SUCCESS": return "success";
		case "FAILURE":
		case "ERROR": return "failure";
		case "PENDING":
		case "EXPECTED": return "pending";
		default: return "none";
	}
}
const object$1 = (value) => value !== null && typeof value === "object" ? value : {};
const list = (value) => Array.isArray(value) ? value : [];
const text = (value, fallback = "") => typeof value === "string" ? value : fallback;
const labelsOf = (node) => list(object$1(node["labels"])["nodes"]).map((label) => object$1(label)["name"]).filter((name) => typeof name === "string");
const authorOf = (node) => text(object$1(node["author"])["login"], "ghost");
function failure(error, timeoutMs) {
	if (object$1(error)["name"] === "TimeoutError") return {
		available: false,
		reason: `GitHub did not answer in ${timeoutMs / 1e3} s`
	};
	return {
		available: false,
		reason: `the request failed: ${error instanceof Error ? error.message : String(error)}`
	};
}
function precheck(options) {
	if (!options.owner || !options.repo) return {
		available: false,
		reason: "no repository was given"
	};
	if (!options.token) return {
		available: false,
		reason: "the build had no GitHub token"
	};
	if (typeof (options.fetch ?? globalThis.fetch) !== "function") return {
		available: false,
		reason: "this Node has no fetch"
	};
	return null;
}
/**
* This function reads the open pull requests and issues of a repository with one GraphQL request,
* the most recently updated first. It gives `{ available: false, reason }` without a token or after
* an error. It does not throw.
*/
async function githubOpenWork(options) {
	const stop = precheck(options);
	if (stop) return stop;
	const { owner, repo, token, endpoint = GITHUB_GRAPHQL, first = 50, timeoutMs = 15e3 } = options;
	const fetcher = options.fetch ?? globalThis.fetch;
	try {
		const response = await fetcher(endpoint, {
			method: "POST",
			headers: {
				authorization: `bearer ${token}`,
				"content-type": "application/json",
				"user-agent": USER_AGENT
			},
			body: JSON.stringify({
				query: OPEN_WORK_QUERY,
				variables: {
					owner,
					repo,
					first
				}
			}),
			signal: AbortSignal.timeout(timeoutMs)
		});
		if (!response.ok) return {
			available: false,
			reason: `GitHub answered with HTTP ${response.status}`
		};
		const body = object$1(await response.json());
		const errors = list(body["errors"]);
		if (errors.length > 0) return {
			available: false,
			reason: `GitHub gave an error: ${text(object$1(errors[0])["message"], "no message")}`
		};
		const repository = object$1(body["data"])["repository"];
		if (repository === null || typeof repository !== "object") return {
			available: false,
			reason: `GitHub has no repository ${owner}/${repo}`
		};
		const pulls = object$1(repository["pullRequests"]);
		const open = object$1(repository["issues"]);
		const pullRequests = list(pulls["nodes"]).filter((node) => node !== null && typeof node === "object").map((value) => {
			const node = object$1(value);
			const lastCommit = object$1(object$1(list(object$1(node["commits"])["nodes"])[0])["commit"]);
			return {
				number: Number(node["number"]),
				title: text(node["title"]),
				url: text(node["url"]),
				author: authorOf(node),
				branch: text(node["headRefName"]),
				draft: node["isDraft"] === true,
				createdAt: text(node["createdAt"]),
				updatedAt: text(node["updatedAt"]),
				labels: labelsOf(node),
				checks: checkStateOf(object$1(lastCommit["statusCheckRollup"]))
			};
		});
		const issues = list(open["nodes"]).filter((node) => node !== null && typeof node === "object").map((value) => {
			const node = object$1(value);
			return {
				number: Number(node["number"]),
				title: text(node["title"]),
				url: text(node["url"]),
				author: authorOf(node),
				createdAt: text(node["createdAt"]),
				updatedAt: text(node["updatedAt"]),
				labels: labelsOf(node)
			};
		});
		const total = (value, fallback) => typeof value === "number" ? value : fallback;
		return {
			available: true,
			pullRequests,
			issues,
			totals: {
				pullRequests: total(pulls["totalCount"], pullRequests.length),
				issues: total(open["totalCount"], issues.length)
			}
		};
	} catch (error) {
		return failure(error, timeoutMs);
	}
}
/** This function gives the URL of the page with the relation `rel` from a `Link` header of GitHub, or null. */
function linkedPage(link, rel) {
	if (!link) return null;
	for (const part of link.split(",")) {
		const match = /<([^>]+)>\s*;\s*rel="([a-z]+)"/.exec(part);
		if (match?.[1] && match[2] === rel) return match[1];
	}
	return null;
}
const restHeaders = (token) => ({
	accept: "application/vnd.github+json",
	authorization: `Bearer ${token}`,
	"user-agent": USER_AGENT,
	"x-github-api-version": "2022-11-28"
});
/**
* This function reads the published releases, the newest first, and stops after the first release for which `enough` is true.
* It reads 100 releases on each page, and at most `maxPages` pages.
*/
async function readReleasePages(options, enough) {
	const stop = precheck(options);
	if (stop) return stop;
	const { owner, repo, token = "", endpoint = GITHUB_API, maxPages = 10, timeoutMs = 15e3 } = options;
	const fetcher = options.fetch ?? globalThis.fetch;
	const releases = [];
	let url = `${endpoint}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases?per_page=100`;
	try {
		for (let page = 0; url !== null && page < maxPages; page++) {
			const response = await fetcher(url, {
				headers: restHeaders(token),
				signal: AbortSignal.timeout(timeoutMs)
			});
			if (response.status === 404) return {
				available: false,
				reason: `GitHub has no repository ${owner}/${repo}`
			};
			if (!response.ok) return {
				available: false,
				reason: `GitHub answered with HTTP ${response.status}`
			};
			const body = await response.json();
			if (!Array.isArray(body)) return {
				available: false,
				reason: "GitHub gave no list of releases"
			};
			for (const value of body) {
				const release = object$1(value);
				const tag = release["tag_name"];
				if (release["draft"] === true || typeof tag !== "string") continue;
				const entry = {
					tag,
					name: text(release["name"]) || tag,
					body: text(release["body"]),
					publishedAt: text(release["published_at"]) || text(release["created_at"]),
					url: text(release["html_url"]),
					prerelease: release["prerelease"] === true
				};
				releases.push(entry);
				if (enough(entry)) return {
					available: true,
					releases
				};
			}
			url = linkedPage(response.headers.get("link"), "next");
		}
		return {
			available: true,
			releases
		};
	} catch (error) {
		return failure(error, timeoutMs);
	}
}
/**
* This function reads the published releases of a repository with the REST API, the newest first.
* It skips the drafts. It gives `{ available: false, reason }` without a token or after an error.
* It does not throw.
*
* @remarks The function reads 100 releases on each page, and at most `maxPages` pages (default 10).
*/
async function githubReleases(options) {
	return readReleasePages(options, () => false);
}
/** This function gives the progress of a run from its state and its jobs. A job that has not ended does not count. */
function runProgressOf(run, jobs) {
	const lastJobEnd = jobs.map((job) => job.completed_at).filter((at) => typeof at === "string" && Number.isFinite(Date.parse(at))).reduce((newest, at) => newest === null || Date.parse(at) > Date.parse(newest) ? at : newest, null);
	return {
		status: run.status,
		conclusion: run.conclusion,
		lastJobEnd
	};
}
/**
* This function reads the state of a workflow run and the ends of its jobs with the REST API.
* It gives `{ available: false, reason }` without a token or after an error. It does not throw.
*
* @remarks The function reads 100 jobs on each page, and at most `maxPages` pages (default 10). It reads only the newest try of each job.
*/
async function githubRunProgress(options) {
	const stop = precheck(options);
	if (stop) return stop;
	const { owner, repo, token = "", runId, endpoint = GITHUB_API, maxPages = 10, timeoutMs = 15e3 } = options;
	const fetcher = options.fetch ?? globalThis.fetch;
	const headers = restHeaders(token);
	const base = `${endpoint}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/runs/${encodeURIComponent(runId)}`;
	try {
		const response = await fetcher(base, {
			headers,
			signal: AbortSignal.timeout(timeoutMs)
		});
		if (response.status === 404) return {
			available: false,
			reason: `GitHub has no run ${runId} in ${owner}/${repo}`
		};
		if (!response.ok) return {
			available: false,
			reason: `GitHub answered with HTTP ${response.status}`
		};
		const run = object$1(await response.json());
		if (typeof run["status"] !== "string") return {
			available: false,
			reason: `GitHub gave no state of the run ${runId}`
		};
		const jobs = [];
		let url = `${base}/jobs?filter=latest&per_page=100`;
		for (let page = 0; url !== null; page++) {
			if (page === maxPages) return {
				available: false,
				reason: `the run ${runId} has more than ${maxPages} pages of jobs`
			};
			const jobsResponse = await fetcher(url, {
				headers,
				signal: AbortSignal.timeout(timeoutMs)
			});
			if (!jobsResponse.ok) return {
				available: false,
				reason: `GitHub answered with HTTP ${jobsResponse.status} for the jobs of the run ${runId}`
			};
			for (const value of list(object$1(await jobsResponse.json())["jobs"])) {
				const at = object$1(value)["completed_at"];
				jobs.push({ completed_at: typeof at === "string" ? at : null });
			}
			url = linkedPage(jobsResponse.headers.get("link"), "next");
		}
		const conclusion = typeof run["conclusion"] === "string" ? run["conclusion"] : null;
		return {
			available: true,
			...runProgressOf({
				status: run["status"],
				conclusion
			}, jobs)
		};
	} catch (error) {
		return failure(error, timeoutMs);
	}
}

/**
* A small glob for the changelog files. The syntax has `*` and `?` in one path segment, and `**` for
* zero or more folders.
*/
function segmentPattern(segment) {
	const source = segment.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*").replace(/\?/g, "[^/]");
	return new RegExp(`^${source}$`);
}
const SKIP = /* @__PURE__ */ new Set(["node_modules", ".git"]);
/**
* This function gives the files under `root` that match a pattern, as paths with `/` that start at
* `root`, sorted. It does not go into `node_modules` or `.git`.
*/
function globFiles(root, pattern) {
	const segments = pattern.replace(/\\/g, "/").replace(/^\.\//, "").split("/").filter(Boolean);
	const found = /* @__PURE__ */ new Set();
	const walk = (dir, prefix, index) => {
		const segment = segments[index];
		if (segment === void 0) return;
		const last = index === segments.length - 1;
		if (segment === "**") {
			walk(dir, prefix, index + 1);
			for (const entry of safeList(dir)) if (entry.isDirectory() && !SKIP.has(entry.name)) walk(join(dir, entry.name), `${prefix}${entry.name}/`, index);
			return;
		}
		if (!/[*?]/.test(segment)) {
			const path = join(dir, segment);
			if (!existsSync(path)) return;
			if (last) {
				if (statSync(path).isFile()) found.add(`${prefix}${segment}`);
			} else if (statSync(path).isDirectory()) walk(path, `${prefix}${segment}/`, index + 1);
			return;
		}
		const matcher = segmentPattern(segment);
		for (const entry of safeList(dir)) {
			if (!matcher.test(entry.name) || SKIP.has(entry.name)) continue;
			if (last && entry.isFile()) found.add(`${prefix}${entry.name}`);
			else if (!last && entry.isDirectory()) walk(join(dir, entry.name), `${prefix}${entry.name}/`, index + 1);
		}
	};
	walk(root, "", 0);
	return [...found].sort();
}
function safeList(dir) {
	try {
		return readdirSync(dir, { withFileTypes: true });
	} catch {
		return [];
	}
}

/** The public npm registry. */
const NPM_REGISTRY = "https://registry.npmjs.org";
const object = (value) => value !== null && typeof value === "object" ? value : {};
function message(error) {
	if (object(error)["name"] === "TimeoutError") return "npm did not answer in time";
	return error instanceof Error ? error.message : String(error);
}
/**
* This function reads the publication time of each version of the packages from the npm registry.
* A scope (`@name`) gives each package of the scope. It does not throw. Each failure gives a
* message in `problems`.
*/
async function npmPublishTimes(options) {
	const { registry = NPM_REGISTRY, timeoutMs = 15e3 } = options;
	const fetcher = options.fetch ?? globalThis.fetch;
	const problems = [];
	const times = [];
	if (typeof fetcher !== "function") return {
		times,
		problems: ["this Node has no fetch"]
	};
	const get = async (url) => {
		const response = await fetcher(url, {
			headers: { accept: "application/json" },
			signal: AbortSignal.timeout(timeoutMs)
		});
		if (!response.ok) throw new Error(`HTTP ${response.status}`);
		return response.json();
	};
	const names = /* @__PURE__ */ new Set();
	for (const entry of options.packages.map((name) => name.trim()).filter(Boolean)) {
		if (!/^@[^/]+$/.test(entry)) {
			names.add(entry);
			continue;
		}
		try {
			const found = object(await get(`${registry}/-/v1/search?text=scope:${encodeURIComponent(entry.slice(1))}&size=250`));
			const objects = Array.isArray(found["objects"]) ? found["objects"] : [];
			const before = names.size;
			for (const item of objects) {
				const name = object(object(item)["package"])["name"];
				if (typeof name === "string" && name.startsWith(`${entry}/`)) names.add(name);
			}
			if (names.size === before) problems.push(`npm has no package in the scope ${entry}`);
		} catch (error) {
			problems.push(`npm did not give the packages of ${entry}: ${message(error)}`);
		}
	}
	const queue = [...names].sort();
	const worker = async () => {
		for (let name = queue.shift(); name !== void 0; name = queue.shift()) try {
			const packument = object(await get(`${registry}/${name.replaceAll("/", "%2f")}`));
			const published = object(packument["versions"]);
			for (const [version, date] of Object.entries(object(packument["time"]))) {
				if (version === "created" || version === "modified" || typeof date !== "string") continue;
				if (!(version in published)) continue;
				times.push({
					name,
					version,
					date
				});
			}
		} catch (error) {
			problems.push(`npm did not give the versions of ${name}: ${message(error)}`);
		}
	};
	await Promise.all(Array.from({ length: 4 }, worker));
	times.sort((a, b) => a.name.localeCompare(b.name) || a.date.localeCompare(b.date));
	return {
		times,
		problems
	};
}

/**
* The release data: one entry for each version. The sources are the changelogs of Changesets, the
* GitHub releases, the git tags and the publication times on npm.
*/
/** An error in the release sources, for example a group without a changelog. */
var ReleaseDataError = class extends Error {};
function addChange(changes, entry, packageName) {
	const key = entry.commit ?? `text:${entry.text}`;
	const change = changes.get(key) ?? {
		commit: entry.commit,
		text: entry.text,
		packages: []
	};
	if (packageName && !change.packages.includes(packageName)) change.packages.push(packageName);
	changes.set(key, change);
}
function sortedChanges(changes) {
	return [...changes?.values() ?? []].map((change) => ({
		...change,
		packages: [...change.packages].sort()
	})).sort((a, b) => b.packages.length - a.packages.length || a.text.localeCompare(b.text));
}
/** The earliest of some ISO dates, or null. */
function earliest(dates) {
	let best = null;
	for (const date of dates) {
		if (!date || !Number.isFinite(Date.parse(date))) continue;
		if (best === null || Date.parse(date) < Date.parse(best)) best = date;
	}
	return best;
}
/** The URL path of a git ref: each character that a URL cannot hold is encoded, and "@" and "/" stay. */
function refPath(ref) {
	return encodeURI(ref).replace(/#/g, "%23").replace(/\?/g, "%3F");
}
/** The kind of a version from the step after the previous version of its package. */
function stepKind(version, previous) {
	if (previous === void 0) return "first";
	const now = parseVersion(version);
	const before = parseVersion(previous);
	if (!now || !before) return kindOf$2(version, false);
	if (now.major !== before.major) return "major";
	return now.minor !== before.minor ? "minor" : "patch";
}
/**
* This function gives the releases of the npm versions of some packages, for a repository without
* a changelog and without GitHub releases (version 0.1.3). Each version of each package is one
* release.
*
* - The label is the version when the times name one package. Else it is the name without its
*   scope and the version, for example `service@0.5.8`.
* - The kind comes from the step after the previous version of the same package. The first
*   version of a package is the kind `first`.
* - A version with a prerelease part is not a release. npm also keeps the placeholder
*   `0.0.0-bootstrap.0` of a new package.
* - With `label`, each version has the name of its package, also when the times name one package.
* - With `keep`, the function gives only the versions that `keep` accepts. The kind still comes from each version of the package.
*/
function npmReleases(times, group, options = {}) {
	const stable = times.filter((time) => (!group || time.name === group) && parseVersion(time.version)?.prerelease.length === 0);
	const byPackage = /* @__PURE__ */ new Map();
	for (const time of stable) {
		const list = byPackage.get(time.name) ?? [];
		if (!list.some((each) => each.version === time.version)) list.push(time);
		byPackage.set(time.name, list);
	}
	const shortNames = /* @__PURE__ */ new Map();
	const shortCount = /* @__PURE__ */ new Map();
	for (const name of byPackage.keys()) {
		const short = name.replace(/^@[^/]+\//, "");
		shortNames.set(name, short);
		shortCount.set(short, (shortCount.get(short) ?? 0) + 1);
	}
	const several = options.label ?? byPackage.size > 1;
	const releases = [];
	for (const [name, list] of byPackage) {
		list.sort((a, b) => compareVersions(a.version, b.version));
		const short = shortNames.get(name) ?? name;
		const label = (shortCount.get(short) ?? 0) > 1 ? name : short;
		list.forEach((time, index) => {
			if (options.keep && !options.keep(time.version)) return;
			releases.push({
				version: several ? `${label}@${time.version}` : time.version,
				date: time.date,
				kind: stepKind(time.version, list[index - 1]?.version),
				changes: [{
					commit: null,
					text: `Version ${time.version} of \`${name}\` on npm.`,
					packages: [name]
				}],
				links: [{
					label: "npm",
					url: `https://www.npmjs.com/package/${name}/v/${time.version}`
				}]
			});
		});
	}
	return releases.sort((a, b) => Date.parse(b.date) - Date.parse(a.date) || a.version.localeCompare(b.version));
}
/** The npm package whose versions a release list shows: the group, or else the only package of the npm times. */
function npmLine(times, group) {
	if (group) return group;
	const names = new Set(times.map((time) => time.name));
	return names.size === 1 ? [...names][0] : void 0;
}
/**
* This function adds the lines of their own to the list of a group. A package of the group can have a version that the
* group does not have. The list names that version with its package, because a reader looks for the package by its name.
*/
function withOwnLines(list, times, group) {
	if (!group) return list;
	const versions = new Set(list.map((release) => release.version));
	const own = npmReleases(times.filter((time) => time.name !== group), void 0, {
		label: true,
		keep: (version) => !versions.has(version)
	});
	return own.length === 0 ? list : [...list, ...own].sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
}
/**
* This function merges the release sources into one entry for each version, the newest first.
*
* - The versions: the changelog of `group`, or else each changelog version and each GitHub release.
* - The versions also include each stable npm version of the group, or of the only npm package. A publication with no changelog heading is still a release.
* - The date: the git tag, else the GitHub release, else npm, else the commit of the changelog heading.
* - The changes: the changelog entries, else the list items of the GitHub release text.
* - Without a changelog version and without a GitHub release, each npm version of each package is a release.
* - With `group`, a version of another package that the group does not have is a release with the name of its package.
*
* @throws ReleaseDataError when `group` has no changelog and other changelogs exist
*/
function mergeReleases(sources) {
	const { group, repository, ref = "HEAD", warn = () => {} } = sources;
	const changelogs = sources.changelogs ?? [];
	const inGroup = (packageName) => !group || packageName === null || packageName === group;
	const parsed = changelogs.map((source) => ({
		source,
		sections: parseChangelog(source.markdown)
	}));
	const groupChangelog = group ? parsed.find((entry) => entry.source.name === group) : void 0;
	if (group && parsed.length > 0 && !groupChangelog) throw new ReleaseDataError(`no changelog of ${group}`);
	const githubByVersion = /* @__PURE__ */ new Map();
	for (const release of sources.githubReleases ?? []) {
		const tag = versionOfTag(release.tag);
		if (!tag) continue;
		const list = githubByVersion.get(tag.version) ?? [];
		list.push({
			release,
			package: tag.package
		});
		githubByVersion.set(tag.version, list);
	}
	const versions = /* @__PURE__ */ new Set();
	if (groupChangelog) for (const section of groupChangelog.sections) versions.add(section.version);
	else {
		for (const { sections } of parsed) for (const section of sections) versions.add(section.version);
		for (const [version, list] of githubByVersion) if (list.some((entry) => inGroup(entry.package))) versions.add(version);
	}
	if (versions.size === 0) return withOwnLines(npmReleases(sources.npm ?? [], group), sources.npm ?? [], group);
	const line = npmLine(sources.npm ?? [], group);
	for (const time of sources.npm ?? []) if (time.name === line && parseVersion(time.version)?.prerelease.length === 0) versions.add(time.version);
	const ordered = [...versions].sort((a, b) => compareVersions(b, a));
	const changelogChanges = /* @__PURE__ */ new Map();
	const changelogOf = /* @__PURE__ */ new Map();
	const groupFirst = groupChangelog ? [groupChangelog, ...parsed.filter((entry) => entry !== groupChangelog)] : parsed;
	for (const { source, sections } of groupFirst) for (const section of sections) {
		if (!versions.has(section.version)) continue;
		if (!changelogOf.has(section.version)) changelogOf.set(section.version, {
			source,
			heading: section.heading
		});
		const changes = changelogChanges.get(section.version) ?? /* @__PURE__ */ new Map();
		for (const entry of section.entries) addChange(changes, entry, source.name);
		changelogChanges.set(section.version, changes);
	}
	const tagsByVersion = /* @__PURE__ */ new Map();
	for (const tag of sources.tags ?? []) {
		const parsedTag = versionOfTag(tag.tag);
		if (!parsedTag || !inGroup(parsedTag.package)) continue;
		const list = tagsByVersion.get(parsedTag.version) ?? [];
		list.push(tag);
		tagsByVersion.set(parsedTag.version, list);
	}
	const npmByVersion = /* @__PURE__ */ new Map();
	for (const time of sources.npm ?? []) {
		const list = npmByVersion.get(time.version) ?? [];
		list.push(time);
		npmByVersion.set(time.version, list);
	}
	const dates = /* @__PURE__ */ new Map();
	const missing = [];
	for (const version of ordered) {
		const github = (githubByVersion.get(version) ?? []).filter((entry) => inGroup(entry.package));
		const npm = npmByVersion.get(version) ?? [];
		const npmGroup = group ? npm.filter((time) => time.name === group) : [];
		const changelog = changelogOf.get(version);
		const date = earliest((tagsByVersion.get(version) ?? []).map((tag) => tag.date)) ?? earliest(github.map((entry) => entry.release.publishedAt)) ?? earliest((npmGroup.length > 0 ? npmGroup : npm).map((time) => time.date)) ?? (changelog && sources.headingDate ? sources.headingDate(version, changelog.source.file) : null);
		if (date) dates.set(version, date);
		else missing.push(version);
	}
	if (missing.length > 0) {
		warn(`no source gives a date for ${missing.join(", ")}. The page shows an approximate date.`);
		let newer = sources.now ?? (/* @__PURE__ */ new Date()).toISOString();
		for (const version of ordered) {
			const date = dates.get(version);
			if (date) newer = date;
			else dates.set(version, newer);
		}
	}
	const oldest = ordered[ordered.length - 1];
	return withOwnLines(ordered.map((version) => {
		const github = githubByVersion.get(version) ?? [];
		let changes = changelogChanges.get(version);
		if (!changes) {
			changes = /* @__PURE__ */ new Map();
			for (const { release, package: packageName } of github) for (const entry of releaseBodyEntries(release.body)) addChange(changes, entry, packageName ?? (group || null));
			if (changes.size === 0 && line !== void 0 && npmByVersion.get(version)?.some((time) => time.name === line)) addChange(changes, {
				commit: null,
				text: `Version ${version} of \`${line}\` on npm.`
			}, line);
		}
		const links = [];
		const githubRelease = github.find((entry) => entry.package === group) ?? github.find((entry) => entry.package === null) ?? github[0];
		if (githubRelease?.release.url) links.push({
			label: "GitHub release",
			url: githubRelease.release.url
		});
		else if (repository) {
			const tag = (tagsByVersion.get(version) ?? [])[0];
			if (tag) links.push({
				label: "Tag",
				url: `https://github.com/${repository}/releases/tag/${refPath(tag.tag)}`
			});
		}
		const changelog = changelogOf.get(version);
		if (changelog && repository) links.push({
			label: "Changelog",
			url: `https://github.com/${repository}/blob/${refPath(ref)}/${changelog.source.file}#${headingAnchor(changelog.heading)}`
		});
		const npm = npmByVersion.get(version) ?? [];
		const npmPackage = npm.find((time) => time.name === group) ?? npm[0];
		if (npmPackage) links.push({
			label: "npm",
			url: `https://www.npmjs.com/package/${npmPackage.name}/v/${version}`
		});
		return {
			version,
			date: dates.get(version) ?? sources.now ?? (/* @__PURE__ */ new Date()).toISOString(),
			kind: kindOf$2(version, version === oldest),
			changes: sortedChanges(changes),
			links
		};
	}), sources.npm ?? [], group);
}
/**
* This function gives the oldest version that the changelog gate of a repository examines: the field
* `sitePages.changelogFrom` of its root `package.json`. It gives null when the file or the field is not there.
*
* @throws ReleaseDataError when the field is not a version
*/
function readChangelogFrom(repoDir) {
	const path = join(repoDir, "package.json");
	if (!existsSync(path)) return null;
	let manifest;
	try {
		manifest = JSON.parse(readFileSync(path, "utf8"));
	} catch {
		return null;
	}
	const settings = manifest.sitePages;
	if (settings === void 0 || settings === null || typeof settings !== "object") return null;
	const from = settings.changelogFrom;
	if (from === void 0) return null;
	if (typeof from !== "string" || !/^v?\d+\.\d+\.\d+$/.test(from)) throw new ReleaseDataError(`the field sitePages.changelogFrom of package.json must be a version, for example "0.1.0", not ${JSON.stringify(from)}.`);
	return from;
}
/** The default patterns of the changelog files: the first pattern that finds a file wins. */
const DEFAULT_CHANGELOGS = ["packages/*/CHANGELOG.md", "CHANGELOG.md"];
/**
* This function reads the changelog files of a repository. The npm name of each changelog comes from
* the `package.json` next to it, else from its folder.
*/
function readChangelogs(repoDir, pattern) {
	const patterns = pattern ? [pattern] : DEFAULT_CHANGELOGS;
	for (const candidate of patterns) {
		const files = globFiles(repoDir, candidate);
		if (files.length === 0) continue;
		return files.map((file) => {
			const path = join(repoDir, ...file.split("/"));
			const manifest = join(dirname(path), "package.json");
			let name = basename(dirname(path));
			if (existsSync(manifest)) try {
				const parsed = JSON.parse(readFileSync(manifest, "utf8"));
				if (typeof parsed.name === "string" && parsed.name) name = parsed.name;
			} catch {}
			return {
				name,
				file,
				markdown: readFileSync(path, "utf8")
			};
		});
	}
	return [];
}
/**
* This function reads all the release sources of a repository and merges them. A failure of GitHub
* or npm does not stop it, but gives a warning.
*
* @throws ReleaseDataError when `group` has no changelog and other changelogs exist
*/
async function readReleases(options) {
	const { repoDir, repository, warn = () => {} } = options;
	const changelogs = readChangelogs(repoDir, options.changesets);
	const tags = gitTagDates(repoDir);
	if (isShallow(repoDir)) warn("the clone is shallow, so the release dates are not exact. Check out the full history (fetch-depth 0).");
	let releases = [];
	const [owner = "", repo = ""] = (repository ?? "").split("/");
	if (owner && repo) {
		const result = await githubReleases({
			owner,
			repo,
			token: options.token,
			...options.fetch ? { fetch: options.fetch } : {}
		});
		if (result.available) releases = result.releases;
		else warn(`the releases page has no GitHub releases: ${result.reason}.`);
	}
	let npm = [];
	if (options.packages && options.packages.length > 0) {
		const result = await npmPublishTimes({
			packages: options.packages,
			...options.fetch ? { fetch: options.fetch } : {}
		});
		npm = result.times;
		for (const problem of result.problems) warn(problem);
	}
	return mergeReleases({
		changelogs,
		githubReleases: releases,
		tags,
		npm,
		group: options.group,
		repository,
		ref: options.ref,
		headingDate: (version, file) => headingDate(repoDir, version, file),
		now: options.now,
		warn
	});
}

/**
* The status data: the open work of a roadmap file, and the open pull requests and issues of a
* GitHub repository. The build reads both, so the page shows the state at the time of the build.
*
* @remarks The roadmap parser reads two forms. The first form is each Markdown table with an `ID`
* column and a `Status` column. The second form is each heading "### `id`: Title" under a "##" heading
* that gives the status. The parser is strict: a row whose cells do not match the header stops the
* build with the file and the line.
*/
/** The open classes, in the sequence of the board. */
const OPEN_CLASSES = [
	"waiting",
	"blocked",
	"progress",
	"open",
	"later"
];
/** An error in the roadmap file, with the file and the line. */
var RoadmapParseError = class extends Error {};
const STATUS_KEYWORDS = [
	["open", /\bnot\s+(?:yet\s+)?(?:started|done|fixed|merged|shipped|released)\b|\bto[ -]?do\b/],
	["done", /\b(?:done|shipped|merged|fixed|released|complete|completed|closed|never|dropped|cancell?ed|wontfix)\b|\bwon't do\b/],
	["progress", /\bin[ -]progress\b|\b(?:active|ongoing|started|wip)\b/],
	["waiting", /\b(?:waiting|waits|awaiting|needs)\b/],
	["blocked", /\bblocked\b/],
	["later", /\b(?:later|deferred|postponed|someday)\b/]
];
/**
* This function gives the class of a free-text status: done, progress, waiting, blocked, later or
* open. The first keyword of the text decides. A text without a keyword ("next", "open") is open.
*/
function statusClassOf(text) {
	const lower = String(text ?? "").toLowerCase();
	let best = {
		index: 1e400,
		value: "open"
	};
	for (const [value, pattern] of STATUS_KEYWORDS) {
		const match = pattern.exec(lower);
		if (match && match.index < best.index) best = {
			index: match.index,
			value
		};
	}
	return best.value;
}
/** This function gives the cells of a table row. A "|" in a code span or after "\" is text. */
function splitRow(line) {
	const cells = [];
	let cell = "";
	let code = false;
	const text = line.trim().replace(/^\|/, "").replace(/\|$/, "");
	for (let index = 0; index < text.length; index++) {
		const char = text[index];
		if (char === "\\" && text[index + 1] === "|") {
			cell += "|";
			index++;
		} else if (char === "`") {
			code = !code;
			cell += char;
		} else if (char === "|" && !code) {
			cells.push(cell.trim());
			cell = "";
		} else cell += char;
	}
	cells.push(cell.trim());
	return cells;
}
/** A whitespace character, as `\s` of a regular expression and `String.prototype.trim` read it. */
const SPACE = /\s/;
/** A character that `.` of a regular expression does not match. */
const LINE_TERMINATOR = /[\n\r\u2028\u2029]/;
/** The first whitespace character at or after `lastIndex`. */
const NEXT_SPACE = /\s/g;
/**
* This function replaces each Markdown link `[label](target)` of a text with the result of
* `replace`. The label ends at the first `]`, and the target ends at the first `)`. In `strict`
* mode, the label and the target are not empty, and the target has no whitespace.
*
* @remarks The function reads the text one time. A regular expression for these links can
* backtrack (CodeQL `js/polynomial-redos`). For a long text with many `[` characters, its time
* grows with the square of the length.
*/
function replaceLinks(text, strict, replace) {
	let result = "";
	let copied = 0;
	let close = -1;
	let end = -1;
	let space = -1;
	for (let open = text.indexOf("["); open !== -1; open = text.indexOf("[", open + 1)) {
		if (close <= open) close = text.indexOf("]", open + 1);
		if (close === -1) break;
		if (text[close + 1] !== "(" || strict && close === open + 1) continue;
		const start = close + 2;
		if (end < start) end = text.indexOf(")", start);
		if (end === -1) break;
		if (strict) {
			if (space !== 1e400 && space < start) {
				NEXT_SPACE.lastIndex = start;
				space = NEXT_SPACE.exec(text)?.index ?? 1e400;
			}
			if (end === start || space < end) continue;
		}
		result += text.slice(copied, open) + replace(text.slice(open + 1, close), text.slice(start, end));
		copied = end + 1;
		open = end;
	}
	return result + text.slice(copied);
}
/**
* This function gives the text of an ATX heading without its closing sequence: the whitespace,
* then the `#` characters, then the whitespace at the end. It gives null when the rest has a line
* terminator, as the regular expression `(.*?)\s*#*\s*$` does.
*/
function closeHeading(text) {
	let end = text.length;
	while (end > 0 && SPACE.test(text[end - 1] ?? "")) end--;
	while (end > 0 && text[end - 1] === "#") end--;
	while (end > 0 && SPACE.test(text[end - 1] ?? "")) end--;
	const rest = text.slice(0, end);
	return LINE_TERMINATOR.test(rest) ? null : rest;
}
/** The start of an ATX heading. The text after the whitespace goes to `closeHeading`. */
const HEADING = /^(#{1,6})\s+(\S[\s\S]*)?$/;
/** This function gives the level and the text of an ATX heading line, or null for another line. */
function headingOf(line) {
	const match = HEADING.exec(line);
	const text = match ? closeHeading(match[2] ?? "") : null;
	return match && text !== null ? {
		level: match[1]?.length ?? 0,
		text
	} : null;
}
/** This function gives the plain text of inline Markdown: no code marks, no emphasis, the text of each link. */
function plainText(markdown) {
	return replaceLinks(String(markdown ?? ""), false, (label) => label).replace(/[`*_]/g, "").replace(/\s+/g, " ").trim();
}
/** A cell with no value: empty, or a dash. */
function isEmpty(cell) {
	return cell === void 0 || /^(?:[-–—]|n\/a)?$/i.test(cell.trim());
}
/**
* This function gives the tables of a Markdown file. Each table has its header names in lowercase
* plain text, the nearest heading above it, the line of its header and its rows. Fenced code is not read.
*/
function markdownTables(markdown) {
	const lines = String(markdown).split(/\r?\n/);
	const tables = [];
	let section = "";
	let fence = null;
	for (let index = 0; index < lines.length; index++) {
		const line = lines[index] ?? "";
		const fenceMark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
		if (fenceMark !== void 0) {
			if (fence === null) fence = fenceMark[0] ?? null;
			else if (fenceMark[0] === fence) fence = null;
			continue;
		}
		if (fence !== null) continue;
		const heading = headingOf(line);
		if (heading) {
			section = plainText(heading.text);
			continue;
		}
		if (!line.trim().startsWith("|")) continue;
		const separator = lines[index + 1] ?? "";
		if (!/^\s*(?:\|\s*)?:?-{3,}/.test(separator)) continue;
		const header = splitRow(line).map((name) => plainText(name).toLowerCase());
		const rows = [];
		let next = index + 2;
		for (; next < lines.length && (lines[next] ?? "").trim().startsWith("|"); next++) rows.push({
			line: next + 1,
			cells: splitRow(lines[next] ?? "")
		});
		tables.push({
			section,
			line: index + 1,
			header,
			rows
		});
		index = next - 1;
	}
	return tables;
}
/** The columns whose cells hold the links of an item. */
const LINK_COLUMNS = [
	"where",
	"commit",
	"commits",
	"link",
	"links",
	"pr",
	"prs"
];
/** Words before a reference that do not name a repository. */
const NOT_REPOSITORIES = new Set("a an and also at by commit commits done fixed for from in into issue issues merged of on or plus pr prs run see the then to via with".split(" "));
/** The URL of a link target of the roadmap file: an absolute URL stays, and a relative one goes to GitHub. */
function linkUrl(target, { file = "", repository = "", ref = "HEAD" }) {
	if (/^[a-z][a-z0-9+.-]*:/i.test(target)) return target;
	if (!repository) return null;
	const [path = "", anchor = ""] = target.split("#", 2);
	const resolved = path === "" ? file : posix.normalize(posix.join(posix.dirname(file), path));
	if (resolved.startsWith("..")) return null;
	return `https://github.com/${repository}/blob/${ref}/${resolved}${anchor ? `#${anchor}` : ""}`;
}
/**
* This function gives the word right before the whitespace that ends `text.slice(0, end)`, as the
* regular expression `([A-Za-z][\w.-]*)\s+$` does. The word starts with a letter. The function
* reads only the characters of the word and of the whitespace.
*/
function wordBefore(text, end) {
	let stop = end;
	while (stop > 0 && SPACE.test(text[stop - 1] ?? "")) stop--;
	if (stop === end) return void 0;
	let start = stop;
	while (start > 0 && /[\w.-]/.test(text[start - 1] ?? "")) start--;
	while (start < stop && !/[A-Za-z]/.test(text[start] ?? "")) start++;
	return start < stop ? text.slice(start, stop) : void 0;
}
/**
* This function gives the links of a cell: each Markdown link, then each bare reference in the rest
* of the text. A reference is a pull request ("PR #12", "#12") or a commit hash in a code span.
*
* @remarks A repository name right before a reference ("systems PR #16") applies to it and to the
* next references of the cell. Without a name, a reference belongs to `repository`.
*/
function linksOf(cell, options = {}) {
	const { repository = "" } = options;
	const links = [];
	const seen = /* @__PURE__ */ new Set();
	const add = (label, url) => {
		if (!url || seen.has(url)) return;
		seen.add(url);
		links.push({
			label,
			url
		});
	};
	const rest = replaceLinks(String(cell ?? ""), true, (label, target) => {
		add(plainText(label), linkUrl(target, options));
		return " ";
	});
	if (!repository) return links;
	const [owner, defaultRepo] = repository.split("/");
	let current = defaultRepo;
	let pulls = false;
	const reference = /\bPRs?\s*#(\d+)|(?<![\w/&])#(\d+)\b|`([0-9a-f]{7,40})`/g;
	for (let match = reference.exec(rest); match; match = reference.exec(rest)) {
		const word = wordBefore(rest, match.index);
		if (word && !NOT_REPOSITORIES.has(word.toLowerCase())) current = word;
		const prefix = current === defaultRepo ? "" : `${current} `;
		if (match[1] !== void 0) pulls = true;
		const number = match[1] ?? match[2];
		if (number !== void 0) add(`${prefix}#${number}`, `https://github.com/${owner}/${current}/${pulls ? "pull" : "issues"}/${number}`);
		else if (match[3] !== void 0) add(`${prefix}${match[3].slice(0, 7)}`, `https://github.com/${owner}/${current}/commit/${match[3]}`);
	}
	return links;
}
/**
* The heading of an item: "### `id`: Title". A dash can take the place of the colon. The title goes
* to `closeHeading`.
*/
const ITEM_HEADING = /^###\s+`([^`]+)`\s*[:–—-]\s*(\S[\s\S]*)?$/;
/** The other heading of an item: "### S1 · Title". The ID is one word before the middle dot. */
const ITEM_HEADING_DOT = /^###\s+([A-Za-z0-9][\w.-]*)\s+·\s+(\S[\s\S]*)?$/;
/** This function gives the ID and the title of an item heading, or null for another line. */
function itemHeadingOf(line) {
	for (const pattern of [ITEM_HEADING, ITEM_HEADING_DOT]) {
		const match = pattern.exec(line);
		const title = match ? closeHeading(match[2] ?? "") : null;
		if (match && title !== null) return {
			id: match[1] ?? "",
			title
		};
	}
	return null;
}
/**
* A field of an item heading: "- Area: Docs", "- **Area:** Docs" or "- **Area**: Docs". The label
* matches without case.
*/
const ITEM_FIELD = /^\s*[-*]\s+(\*\*|__)?([A-Za-z][A-Za-z ]*?)(?::\1|\1:)\s*(\S.*)?$/;
/** The fields of an item heading that give the optional fields of an item. */
const ITEM_FIELDS = {
	area: "area",
	owner: "owner",
	"waits for": "needs",
	needs: "needs",
	"depends on": "needs"
};
/**
* This function gives the items of the second form of a roadmap: each heading "### `id`: Title" or
* "### id · Title". The list item "Status:" gives the status. Without it, the "##" heading above
* the item gives the status, for example "Waiting on Mark", "Later" or "Shipped". A heading without
* a status is not an item.
*
* The list items "Area:", "Owner:" and "Waits for:" give the optional fields. The list item
* "Links:" and the other list items give the links. Fenced code is not read.
*/
function headingItems(markdown, options) {
	const lines = String(markdown).split(/\r?\n/);
	const items = [];
	let section = "";
	let current;
	let fence = null;
	for (let index = 0; index < lines.length; index++) {
		const line = lines[index] ?? "";
		const fenceMark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
		if (fenceMark !== void 0) {
			if (fence === null) fence = fenceMark[0] ?? null;
			else if (fenceMark[0] === fence) fence = null;
			continue;
		}
		if (fence !== null) continue;
		const heading = headingOf(line);
		if (heading) {
			const { level } = heading;
			if (level > 3) continue;
			current = void 0;
			if (level === 2) section = plainText(heading.text);
			if (level === 1) section = "";
			if (level !== 3) continue;
			const item = itemHeadingOf(line);
			const id = plainText(item?.id);
			if (!item || isEmpty(id)) continue;
			current = {
				id,
				title: item.title,
				status: section,
				statusClass: statusClassOf(section),
				section,
				line: index + 1,
				links: []
			};
			items.push(current);
			continue;
		}
		if (!current) continue;
		const field = ITEM_FIELD.exec(line);
		const label = (field?.[2] ?? "").trim().toLowerCase();
		const value = (field?.[3] ?? "").trim();
		const key = field ? ITEM_FIELDS[label] : void 0;
		if (field && label === "status") {
			if (!isEmpty(value)) {
				current.status = value;
				current.statusClass = statusClassOf(plainText(value));
			}
		} else if (field && key !== void 0) {
			if (!isEmpty(value)) current[key] = value;
		} else if (/^\s*[-*]\s+/.test(line)) {
			const seen = new Set(current.links.map((link) => link.url));
			for (const link of linksOf(line, options)) if (!seen.has(link.url)) current.links.push(link);
		}
	}
	return items.filter((item) => item.status !== "");
}
/**
* This function gives the items of a roadmap file in the order of the file. It reads two forms:
*
* - Each row of each table with an `ID` column and a `Status` column. The header names match without
*   case. The title comes from `Item`, else from `Title`. `Owner`, `Area` and `Needs` are optional.
*   `Where`, `Commit` and `Links` give the links.
* - Each heading "### `id`: Title" or "### id · Title". The list item "Status:", else the "##"
*   heading above it, gives the status. The list items "Area:", "Owner:" and "Waits for:" give the
*   optional fields, and "Links:" and the other list items give the links.
*
* @throws RoadmapParseError when the cells of a row do not match the header
*/
function roadmapItems(markdown, options = {}) {
	const { file = "ROADMAP.md" } = options;
	const items = [];
	for (const table of markdownTables(markdown)) {
		const column = (...names) => names.map((name) => table.header.indexOf(name)).find((index) => index >= 0) ?? -1;
		const id = column("id");
		const status = column("status");
		if (id < 0 || status < 0) continue;
		const title = column("item", "title");
		const owner = column("owner");
		const area = column("area");
		const needs = column("needs");
		const linkColumns = LINK_COLUMNS.map((name) => table.header.indexOf(name)).filter((index) => index >= 0);
		for (const row of table.rows) {
			if (row.cells.length !== table.header.length) throw new RoadmapParseError(`${file}:${row.line}: the row has ${row.cells.length} cells, and the header has ${table.header.length}`);
			const idText = plainText(row.cells[id]);
			if (isEmpty(idText)) continue;
			const statusText = row.cells[status] ?? "";
			const item = {
				id: idText,
				title: title >= 0 ? row.cells[title] ?? "" : "",
				status: statusText,
				statusClass: statusClassOf(plainText(statusText)),
				section: table.section,
				line: row.line,
				links: linkColumns.flatMap((index) => linksOf(row.cells[index], {
					...options,
					file
				}))
			};
			const optional = (index) => index >= 0 && !isEmpty(row.cells[index]) ? row.cells[index] : void 0;
			const ownerText = optional(owner);
			const areaText = optional(area);
			const needsText = optional(needs);
			if (ownerText !== void 0) item.owner = ownerText;
			if (areaText !== void 0) item.area = areaText;
			if (needsText !== void 0) item.needs = needsText;
			items.push(item);
		}
	}
	const headings = headingItems(markdown, {
		...options,
		file
	});
	return headings.length === 0 ? items : [...items, ...headings].sort((a, b) => a.line - b.line);
}
/**
* This function gives the items of a roadmap file, as the Status page reads them. It fails when the file has no item.
*
* @throws RoadmapParseError when the cells of a row do not match the header
* @throws RoadmapParseError when the roadmap has no item: no table with an ID and a Status column, and no item heading
*/
function parseRoadmap(markdown, options = {}) {
	const { file = "ROADMAP.md" } = options;
	const items = roadmapItems(markdown, options);
	if (items.length === 0) throw new RoadmapParseError(`${file}: no table with an ID column and a Status column, and no heading "### \`id\`: Title"`);
	return items;
}
/** This function puts the roadmap items and the GitHub part into the shape of `status.json`. */
function buildStatusBoard(input) {
	const { items, github, roadmap, repository, commit = null, generatedAt = (/* @__PURE__ */ new Date()).toISOString() } = input;
	return {
		generatedAt,
		commit,
		source: {
			roadmap,
			github: repository
		},
		items,
		pullRequests: github.available ? github.pullRequests : [],
		issues: github.available ? github.issues : [],
		github: github.available ? {
			available: true,
			totals: github.totals
		} : {
			available: false,
			reason: github.reason
		}
	};
}
/**
* This function reads the board of a repository on disk: the roadmap file, and the open work on GitHub.
*
* @throws RoadmapParseError when the roadmap has an incorrect row, or no item: no table with an ID
* and a Status column, and no item heading
*/
async function readStatusBoard(options) {
	const { repoDir, roadmap = null, owner, repo, token, commit = null } = options;
	const repository = `${owner}/${repo}`;
	let items = [];
	if (roadmap) items = parseRoadmap(readFileSync(join(repoDir, ...roadmap.split("/")), "utf8"), {
		file: roadmap,
		repository,
		ref: commit ?? "HEAD"
	});
	const github = await githubOpenWork({
		owner,
		repo,
		token,
		...options.fetch ? { fetch: options.fetch } : {}
	});
	return buildStatusBoard({
		items,
		github,
		roadmap: roadmap || null,
		repository,
		commit,
		...options.generatedAt ? { generatedAt: options.generatedAt } : {}
	});
}

/**
* The dates of the pages. The pages show each date in UTC, so the build and the browser agree.
*/
/** The milliseconds of one day. */
const DAY_MS$2 = 864e5;
const MONTHS = [
	"Jan",
	"Feb",
	"Mar",
	"Apr",
	"May",
	"Jun",
	"Jul",
	"Aug",
	"Sep",
	"Oct",
	"Nov",
	"Dec"
];
/** This function gives the start of the UTC day of a time. */
function utcDay(time) {
	return Math.floor(time / DAY_MS$2) * DAY_MS$2;
}
/** This function gives "Oct 18": the UTC day of a time or of an ISO date. */
function shortDate(date) {
	const day = new Date(date);
	return `${MONTHS[day.getUTCMonth()]} ${day.getUTCDate()}`;
}
/** This function gives "Oct 18, 2026, 19:34 UTC", or "an unknown time" for a date that is not valid. */
function longDate(date) {
	const day = new Date(date);
	if (Number.isNaN(day.getTime())) return "an unknown time";
	const time = `${String(day.getUTCHours()).padStart(2, "0")}:${String(day.getUTCMinutes()).padStart(2, "0")}`;
	return `${shortDate(date)}, ${day.getUTCFullYear()}, ${time} UTC`;
}
/** This function gives "Oct 13–15", or "Sep 30–Oct 2" over the end of a month. */
function dayRange(start, end) {
	if (utcDay(start) === utcDay(end)) return shortDate(start);
	const first = new Date(start);
	const last = new Date(end);
	return first.getUTCMonth() === last.getUTCMonth() ? `${shortDate(start)}–${last.getUTCDate()}` : `${shortDate(start)}–${shortDate(end)}`;
}

/** The elements that the scan skips by default. A script and a style hold code, not text, and a template is not on the page. */
const HTML_SKIP = Object.freeze([
	"script",
	"style",
	"template"
]);
/**
* The elements whose content has no tags. A "<" in a script, a title or a text area does not start a tag. The content of
* such an element that the scan does not skip is text.
*/
const RAW_TEXT = [
	"script",
	"style",
	"title",
	"textarea",
	"xmp",
	"iframe",
	"noembed",
	"noframes"
];
/** This function tells if a character is white space in HTML: space, tab, line feed, form feed or carriage return. */
const isSpace = (char) => char === " " || char === "	" || char === "\n" || char === "\f" || char === "\r";
/** This function tells if a character ends the name of a tag: white space, "/", ">" or the end of the HTML. */
const endsName = (char) => char === "" || char === "/" || char === ">" || isSpace(char);
/**
* This function gives a search in a source. A text that is not after a position is not after a later position either. Thus
* the search keeps each failure and does not do it again, and a scan with many searches stays linear.
*/
function searchIn(source) {
	const missing = /* @__PURE__ */ new Map();
	return (needle, from) => {
		const least = missing.get(needle);
		if (least !== void 0 && from >= least) return -1;
		const index = source.indexOf(needle, from);
		if (index === -1) missing.set(needle, from);
		return index;
	};
}
/** This function reads the start tag at `lt`. It gives undefined for a tag with no ">" after it. */
function readTag(html, lower, lt) {
	let at = lt + 1;
	while (!endsName(lower.charAt(at))) at += 1;
	const name = lower.slice(lt + 1, at);
	const attributes = /* @__PURE__ */ new Map();
	while (at < lower.length) {
		const char = lower.charAt(at);
		if (char === ">") return {
			element: {
				name,
				attributes: Object.fromEntries(attributes),
				start: lt
			},
			end: at + 1
		};
		if (char === "/" || isSpace(char)) {
			at += 1;
			continue;
		}
		const from = at;
		at += 1;
		while (!endsName(lower.charAt(at)) && lower.charAt(at) !== "=") at += 1;
		const key = lower.slice(from, at);
		let value = "";
		let next = at;
		while (isSpace(lower.charAt(next))) next += 1;
		if (lower.charAt(next) === "=") {
			next += 1;
			while (isSpace(lower.charAt(next))) next += 1;
			const quote = lower.charAt(next);
			if (quote === "\"" || quote === "'") {
				const close = lower.indexOf(quote, next + 1);
				if (close === -1) return void 0;
				value = html.slice(next + 1, close);
				at = close + 1;
			} else {
				at = next;
				while (at < lower.length && lower.charAt(at) !== ">" && !isSpace(lower.charAt(at))) at += 1;
				value = html.slice(next, at);
			}
		}
		if (!attributes.has(key)) attributes.set(key, value);
	}
}
/**
* This function gives the start and the end of the end tag of `name` at or after `from`, or undefined. The name of the end
* tag ends at white space, "/" or ">", and the tag ends at the next ">".
*/
function endTagOf(lower, name, from, search) {
	const needle = `</${name}`;
	for (let start = search(needle, from); start !== -1; start = search(needle, start + 1)) {
		if (!endsName(lower.charAt(start + needle.length)) || lower.charAt(start + needle.length) === "") continue;
		const gt = search(">", start + needle.length);
		return gt === -1 ? void 0 : {
			start,
			end: gt + 1
		};
	}
}
/**
* This function scans HTML for its text and its start tags, from the left to the right, in one pass.
*
* - A comment, a tag, a doctype and a processing instruction give no text. Each gives one space.
* - The content of an element of `skip`, to its end tag, gives no text and no element.
* - The content of a script, a style, a title or a text area that the scan does not skip is text with no tags.
* - A "<" starts a tag only before a letter, "/", "!" or "?", as in HTML. Each other "<" is text, as in `1 < 2`.
* - A comment or a skipped element with no end is text, and the scan continues in it. A tag with no ">" ends the scan,
*   and the rest of the HTML is text.
*
* @param html - The HTML, a document or a part of one.
* @param options - The elements to skip. The default is `HTML_SKIP`.
* @returns The text and the start tags.
*/
function scanHtml(html, options = {}) {
	const skip = new Set((options.skip ?? HTML_SKIP).map((name) => name.toLowerCase()));
	const lower = html.replace(/[A-Z]+/g, (upper) => upper.toLowerCase());
	const search = searchIn(lower);
	const unclosed = /* @__PURE__ */ new Set();
	const parts = [];
	const elements = [];
	let at = 0;
	for (let lt = search("<", 0); lt !== -1; lt = search("<", Math.max(at, lt + 1))) {
		const next = lower.charAt(lt + 1);
		let end;
		if (lower.startsWith("<!--", lt)) {
			const close = search("-->", lt + 2);
			if (close === -1) continue;
			end = close + 3;
		} else if (next === "/" || next === "!" || next === "?") {
			const gt = search(">", lt + 2);
			if (gt === -1) break;
			end = gt + 1;
		} else if (next >= "a" && next <= "z") {
			const tag = readTag(html, lower, lt);
			if (tag === void 0) break;
			elements.push(tag.element);
			end = tag.end;
			const { name } = tag.element;
			const skipped = skip.has(name);
			if ((skipped || RAW_TEXT.includes(name)) && !unclosed.has(name)) {
				const close = endTagOf(lower, name, end, search);
				if (close === void 0) unclosed.add(name);
				else {
					parts.push(html.slice(at, lt), " ");
					if (!skipped) parts.push(html.slice(end, close.start), " ");
					at = close.end;
					continue;
				}
			}
		} else continue;
		parts.push(html.slice(at, lt), " ");
		at = end;
	}
	parts.push(html.slice(at));
	return {
		text: parts.join(""),
		elements
	};
}

/**
* The `href` of the default icon: a data URL of `SITE_ICON_SVG`. The icon needs no file and no request.
*
* The value is a literal, not a request of `encodeURIComponent` when the module loads. A bundle that does not use the icon
* then drops it. conventions bundles this package. A request here changes the build of conventions, and then it needs a release.
* A test checks that the literal is the data URL of `SITE_ICON_SVG`.
*/
const SITE_ICON_HREF = "data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2032%2032%22%3E%3Crect%20width%3D%2232%22%20height%3D%2232%22%20rx%3D%227%22%20fill%3D%22%232346c4%22%2F%3E%3Cpath%20d%3D%22M10%207h8l5%205v13H10z%22%20fill%3D%22%23fff%22%2F%3E%3Cpath%20d%3D%22M18%207v5h5z%22%20fill%3D%22%23e7ecfd%22%2F%3E%3C%2Fsvg%3E";
/** This function gives the `link` element of an icon, for the `head` of a page. The default is the icon of `SITE_ICON_HREF`. */
function iconLink(href = SITE_ICON_HREF) {
	return `<link rel="icon" href="${escapeAttribute(href)}">`;
}

/**
* The page shell and the CSS of the standalone pages. The CSS uses variables (`--sp-bg`, `--sp-fg`,
* `--sp-accent` and the others), so a site can change the colors and the fonts with `extraCss`.
*/
const DARK = `color-scheme:dark;--sp-bg:#0e1220;--sp-surface:#151a2b;--sp-sunken:#1c2236;--sp-fg:#e6e9f3;--sp-fg-2:#b3bad0;
--sp-muted:#949cb3;--sp-rule:#2b3350;--sp-rule-strong:#46507a;--sp-accent:#93abff;--sp-accent-strong:#bccbff;--sp-accent-wash:#1f2a4f;
--sp-good-ink:#4cc94c;--sp-warn-ink:#fab219;--sp-bad-ink:#ff8a8a;--sp-grid:#232a40;--sp-axis:#5d6683;`;
/** The default CSS of the pages: the variables, the light and dark themes, and the parts of both pages. */
const BASE_CSS = `
:root{color-scheme:light;--sp-bg:#f5f6f9;--sp-surface:#ffffff;--sp-sunken:#eef1f6;--sp-fg:#151c2e;--sp-fg-2:#454f67;
--sp-muted:#5f6880;--sp-rule:#d6dbe5;--sp-rule-strong:#aeb6c7;--sp-accent:#2346c4;--sp-accent-strong:#172f8f;--sp-accent-wash:#e7ecfd;
--sp-good:#0ca30c;--sp-good-ink:#006300;--sp-warn:#fab219;--sp-warn-ink:#7a5200;--sp-bad:#d03b3b;--sp-bad-ink:#a3262a;
--sp-neutral:#8a91a3;--sp-grid:#e6e9f0;--sp-axis:#9aa1b3;
--sp-font:system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;
--sp-mono:ui-monospace,"Cascadia Mono","SFMono-Regular",Menlo,Consolas,monospace;--sp-radius:6px;--sp-width:64rem}
:root[data-theme="dark"]{${DARK}}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){${DARK}}}
*,*::before,*::after{box-sizing:border-box}
[hidden]{display:none!important}
html{-webkit-text-size-adjust:100%;text-size-adjust:100%}
body{margin:0;background:var(--sp-bg);color:var(--sp-fg);font-family:var(--sp-font);font-size:1rem;line-height:1.55}
a{color:var(--sp-accent);text-underline-offset:2px}
a:hover{color:var(--sp-accent-strong)}
:focus-visible{outline:2px solid var(--sp-accent);outline-offset:2px}
code{font-family:var(--sp-mono);font-size:.9em;background:var(--sp-sunken);border-radius:3px;padding:0 .25em;overflow-wrap:anywhere}
h1,h2,h3{text-wrap:balance}
h1{font-size:2rem;line-height:1.2;letter-spacing:-.02em;margin:.5rem 0 .75rem}
h2{font-size:1.35rem;line-height:1.3;letter-spacing:-.01em;margin:0 0 .5rem}
h3{font-size:1.1rem;line-height:1.3}
p{margin:0 0 .75rem}
button{font:inherit;color:inherit}
.sp-skip{position:absolute;left:-9999px;top:0}
.sp-skip:focus{left:16px;top:8px;z-index:10;background:var(--sp-surface);padding:.25rem .5rem}
.sp-header{background:var(--sp-surface);border-bottom:1px solid var(--sp-rule)}
.sp-header nav{max-width:var(--sp-width);margin:0 auto;padding:.6rem 16px;display:flex;flex-wrap:wrap;align-items:baseline;gap:.25rem 1.25rem}
.sp-home{margin-right:auto;font-weight:700;color:var(--sp-fg);text-decoration:none;overflow-wrap:anywhere}
.sp-header a[aria-current="page"]{color:var(--sp-fg);font-weight:600;text-decoration:none}
.sp-main{max-width:var(--sp-width);margin:0 auto;padding:16px;min-width:0;overflow-wrap:break-word}
.sp-footer{width:calc(100% - 32px);max-width:calc(var(--sp-width) - 32px);margin:2rem auto 0;padding:16px 0;border-top:1px solid var(--sp-rule);color:var(--sp-muted);font-size:.875rem}
.sp-lead{font-size:1.2rem;max-width:60ch;text-wrap:pretty}
.sp-main>p,.sp-section>p{max-width:75ch}
.sp-small{font-size:.875rem}
.sp-muted{color:var(--sp-muted)}
.sp-panel{background:var(--sp-surface);border:1px solid var(--sp-rule);border-radius:var(--sp-radius);padding:16px;min-width:0}
.sp-pill{display:inline-block;border:1px solid var(--sp-rule-strong);border-radius:999px;padding:0 .5rem;font-size:.8125rem;line-height:1.5;color:var(--sp-fg-2);white-space:nowrap}
.sp-pill.sp-accent{border-color:var(--sp-accent);background:var(--sp-accent-wash);color:var(--sp-accent-strong)}
.sp-pill.sp-good{border-color:var(--sp-good);color:var(--sp-good-ink)}
.sp-pill.sp-strong{border-color:var(--sp-accent-strong);background:var(--sp-accent-strong);color:var(--sp-surface);font-weight:700}
.sp-chip{display:inline-flex;align-items:center;gap:.3rem;background:var(--sp-surface);border:1px solid var(--sp-rule-strong);border-radius:999px;padding:.1rem .7rem;font-size:.875rem;color:var(--sp-fg-2);cursor:pointer}
.sp-chip:hover{border-color:var(--sp-accent)}
.sp-chip[aria-pressed="true"]{background:var(--sp-accent-wash);border-color:var(--sp-tone,var(--sp-accent));box-shadow:inset 0 0 0 1px var(--sp-tone,var(--sp-accent));color:var(--sp-fg)}
.sp-count{font-family:var(--sp-mono);font-size:.8125rem;color:var(--sp-muted)}
.sp-ghost{background:none;border:0;padding:.15rem 0;color:var(--sp-accent);text-decoration:underline;text-underline-offset:2px;cursor:pointer;font-size:.875rem}
.sp-callout{background:var(--sp-sunken);border-left:3px solid var(--sp-rule-strong);border-radius:var(--sp-radius);padding:.6rem .8rem}
.sp-visually-hidden{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.sp-section{margin-top:2rem}

/* The releases page */
.sp-legend{display:flex;flex-wrap:wrap;gap:.25rem 1rem;margin:0 0 .5rem;padding:0;list-style:none;color:var(--sp-fg-2);font-size:.875rem}
.sp-legend li{display:inline-flex;align-items:center;gap:.25rem}
.sp-legend svg{flex:none;overflow:visible}
.sp-timeline-box{overflow-x:auto;overflow-y:hidden;max-width:100%;overscroll-behavior-x:contain}
.sp-timeline-box svg{display:block;overflow:visible;max-width:none}
.sp-timeline-wide{display:none}
@media (min-width:1000px){.sp-timeline-narrow{display:none}.sp-timeline-wide{display:block}}
.sp-gap{fill:var(--sp-sunken)}
.sp-grid{stroke:var(--sp-grid);stroke-width:1}
.sp-axis{stroke:var(--sp-axis);stroke-width:1}
.sp-day{fill:var(--sp-fg-2);font-family:var(--sp-font);font-size:12px;font-weight:600}
.sp-day-count{fill:var(--sp-muted);font-family:var(--sp-font);font-size:11px}
.sp-mark{cursor:pointer;outline:none}
.sp-hit{fill:transparent}
.sp-dot{fill:var(--sp-accent);stroke:var(--sp-surface);stroke-width:1.5}
.sp-ring{fill:var(--sp-surface);stroke:var(--sp-accent);stroke-width:2}
.sp-kind-first .sp-dot{fill:var(--sp-good)}
.sp-kind-major .sp-dot{fill:var(--sp-accent-strong)}
.sp-halo{fill:none;stroke:var(--sp-accent);stroke-width:2;pointer-events:none;display:none}
.sp-mark.sp-selected .sp-halo{display:inline}
.sp-label{fill:var(--sp-fg-2);font-family:var(--sp-mono);font-size:12px;paint-order:stroke;stroke:var(--sp-surface);stroke-width:3px;stroke-linejoin:round}
.sp-mark:hover .sp-label,.sp-mark.sp-selected .sp-label{fill:var(--sp-accent-strong)}
.sp-mark.sp-selected .sp-label{font-weight:700}
.sp-mark:focus-visible .sp-hit{stroke:var(--sp-accent);stroke-width:2}
.sp-release{margin:.75rem 0 1rem}
.sp-release-head{display:flex;flex-wrap:wrap;align-items:baseline;gap:.25rem .75rem;margin-bottom:.5rem}
.sp-release-head h2{margin:0;font-family:var(--sp-mono);font-size:1.5rem}
.sp-release-links{display:inline-flex;flex-wrap:wrap;gap:.25rem .75rem;margin-left:auto}
.sp-changes{list-style:none;margin:.5rem 0 0;padding:0}
.sp-change{padding:.5rem 0;border-top:1px solid var(--sp-rule);min-width:0}
.sp-change p{margin:0 0 .25rem;overflow-wrap:anywhere}
.sp-change-meta{display:flex;flex-wrap:wrap;align-items:center;gap:.25rem .75rem}
.sp-commit code{font-size:.8125rem}
.sp-chips{display:inline-flex;flex-wrap:wrap;align-items:center;gap:.25rem}
.sp-chips .sp-ghost{font-size:.8125rem}
@media (max-width:560px){.sp-release-links{margin-left:0;width:100%}}

/* The status page: each class has a tone, and the page always shows the tone with an icon and a label */
.sp-c-waiting{--sp-tone:var(--sp-warn);--sp-ink:var(--sp-warn-ink)}
.sp-c-blocked{--sp-tone:var(--sp-bad);--sp-ink:var(--sp-bad-ink)}
.sp-c-progress{--sp-tone:var(--sp-accent);--sp-ink:var(--sp-accent-strong)}
.sp-c-open{--sp-tone:var(--sp-neutral);--sp-ink:var(--sp-fg-2)}
.sp-c-later{--sp-tone:var(--sp-rule-strong);--sp-ink:var(--sp-muted)}
.sp-c-done{--sp-tone:var(--sp-good);--sp-ink:var(--sp-good-ink)}
.sp-meter{display:flex;gap:2px;height:12px;border-radius:6px;overflow:hidden;background:var(--sp-rule);margin-top:.75rem}
.sp-meter span{display:block;min-width:4px;background:var(--sp-tone)}
.sp-meter-legend{display:flex;flex-wrap:wrap;gap:.25rem 1rem;list-style:none;margin:.5rem 0 1rem;padding:0;color:var(--sp-fg-2);font-size:.875rem}
.sp-meter-legend li{display:inline-flex;align-items:center;gap:.25rem}
.sp-meter-legend strong{font-family:var(--sp-mono);color:var(--sp-ink)}
.sp-swatch{display:inline-block;width:12px;height:10px;border-radius:2px;background:var(--sp-tone)}
.sp-filters{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem 1rem;margin-bottom:.5rem}
.sp-filters>span{display:inline-flex;flex-wrap:wrap;gap:.25rem}
.sp-group{margin-top:1.5rem}
.sp-group h3{display:flex;align-items:center;gap:.5rem;margin:0;padding-bottom:.25rem;color:var(--sp-ink);border-bottom:2px solid var(--sp-tone)}
.sp-group-count{font-family:var(--sp-mono);font-size:.875rem;font-weight:600;color:var(--sp-fg-2);background:var(--sp-sunken);border-radius:999px;padding:0 .5rem}
.sp-table-box{max-width:100%;overflow-x:auto}
table.sp-table{width:100%;border-collapse:collapse;font-size:.9rem}
.sp-table th,.sp-table td{text-align:left;vertical-align:top;padding:.5rem;border-bottom:1px solid var(--sp-rule)}
.sp-table thead th{font-size:.8125rem;font-weight:600;color:var(--sp-muted)}
.sp-table th[scope="row"]{font-family:var(--sp-mono);font-weight:600;white-space:nowrap;border-left:3px solid var(--sp-tone)}
/* Each group of items has a table of its own. Fixed widths put the columns of all the groups on the same lines */
@media (min-width:761px){
.sp-group .sp-table{table-layout:fixed}
.sp-group .sp-table thead th:first-child{width:8rem}
.sp-group .sp-table thead th:nth-child(n+3){width:21%}
.sp-group .sp-table thead th:nth-child(3):last-child{width:36%}
.sp-group .sp-table th[scope="row"]{white-space:normal;overflow-wrap:anywhere}
}
.sp-item{min-width:16rem;overflow-wrap:anywhere}
.sp-item-meta{display:block;margin-top:2px}
.sp-status{color:var(--sp-ink);overflow-wrap:anywhere}
.sp-links{display:inline-flex;flex-wrap:wrap;gap:2px .5rem;overflow-wrap:anywhere}
.sp-done{margin-top:1rem}
.sp-done>summary{cursor:pointer;color:var(--sp-good-ink)}
@media (max-width:760px){
.sp-table thead{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.sp-table,.sp-table tbody,.sp-table tr,.sp-table th,.sp-table td{display:block;width:100%}
.sp-table tr{border:1px solid var(--sp-rule);border-left:4px solid var(--sp-tone);border-radius:var(--sp-radius);padding:.5rem .75rem;margin-top:.5rem;background:var(--sp-surface)}
.sp-table th,.sp-table td{border:0;padding:2px 0}
.sp-table th[scope="row"]{border-left:0}
.sp-table td{display:grid;grid-template-columns:4.5rem minmax(0,1fr);align-items:baseline;gap:.5rem}
.sp-table td::before{content:attr(data-label);font-size:.75rem;color:var(--sp-muted)}
.sp-table td.sp-item{display:block;min-width:0}
.sp-table td.sp-item::before{content:none}
}
.sp-cards{list-style:none;margin:.75rem 0 0;padding:0;display:flex;flex-direction:column;gap:.5rem}
.sp-card{background:var(--sp-surface);border:1px solid var(--sp-rule);border-radius:var(--sp-radius);padding:.5rem .75rem;min-width:0}
.sp-card-title{display:block;font-weight:600;overflow-wrap:anywhere}
.sp-number{font-family:var(--sp-mono);font-weight:400;color:var(--sp-muted)}
.sp-card-meta{display:flex;flex-wrap:wrap;align-items:center;gap:.25rem .75rem;margin-top:.25rem;color:var(--sp-fg-2);font-size:.875rem}
.sp-branch{font-size:.8125rem;min-width:0}
.sp-check{display:inline-flex;align-items:center;gap:.25rem;white-space:nowrap}
.sp-dot-state{display:inline-block;width:9px;height:9px;border-radius:50%;background:var(--sp-neutral)}
.sp-check-success .sp-dot-state{background:var(--sp-good)}
.sp-check-failure .sp-dot-state{background:var(--sp-bad)}
.sp-check-pending .sp-dot-state{background:var(--sp-warn)}
.sp-check-none .sp-dot-state{background:transparent;border:1.5px solid var(--sp-neutral)}
.sp-labels{display:inline-flex;flex-wrap:wrap;gap:4px}
/* A finger needs a larger target than a pointer */
@media (pointer:coarse){.sp-chip{min-height:2.75rem;padding-inline:.9rem}.sp-ghost{min-height:2.75rem}.sp-header a,.sp-done>summary{padding-block:.7rem}.sp-header nav{padding-block:0}.sp-ref-index a{display:inline-block;padding-block:.6rem}.sp-ref-input{min-height:2.75rem}}

/* The reference page */
.sp-ref-input{font:inherit;padding:.3rem .6rem;border:1px solid var(--sp-rule-strong);border-radius:var(--sp-radius);background:var(--sp-surface);color:var(--sp-fg);width:18rem;max-width:100%;min-width:0}
.sp-ref-input:focus-visible{border-color:var(--sp-accent)}
.sp-ref-package{margin-top:2rem;min-width:0}
.sp-ref-package>h2{font-family:var(--sp-mono);overflow-wrap:anywhere}
.sp-ref-entry{margin-top:1.5rem;min-width:0}
.sp-ref-entry>h3{display:flex;flex-wrap:wrap;align-items:baseline;gap:.25rem .75rem;margin:0 0 .5rem;padding-bottom:.25rem;border-bottom:2px solid var(--sp-rule-strong)}
.sp-ref-entry>h3 code{font-size:1rem;background:none;padding:0}
.sp-ref-index{display:flex;flex-wrap:wrap;gap:.25rem .9rem;margin:0 0 .75rem;padding:0;list-style:none;font-family:var(--sp-mono);font-size:.875rem}
.sp-ref-index a{overflow-wrap:anywhere}
.sp-ref-item{background:var(--sp-surface);border:1px solid var(--sp-rule);border-radius:var(--sp-radius);padding:.75rem 16px;margin-top:.75rem;min-width:0;scroll-margin-top:1rem}
.sp-ref-item:target{border-color:var(--sp-accent);box-shadow:0 0 0 1px var(--sp-accent)}
.sp-ref-item h4{display:flex;flex-wrap:wrap;align-items:baseline;gap:.25rem .5rem;margin:0 0 .5rem;font-size:1.05rem}
.sp-ref-item h4 a{font-family:var(--sp-mono);color:var(--sp-fg);text-decoration:none;overflow-wrap:anywhere}
.sp-ref-item h4 a:hover{color:var(--sp-accent)}
.sp-ref-doc{max-width:70ch;color:var(--sp-fg-2)}
.sp-ref-doc p,.sp-ref-doc ul,.sp-ref-doc ol{margin:0 0 .5rem}
.sp-ref-doc ul,.sp-ref-doc ol{padding-left:1.4rem}
.sp-ref-tags{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:.35rem 1rem;margin:.5rem 0}
.sp-ref-tags>div{display:contents}
.sp-ref-tags dt{font-size:.8125rem;font-weight:600;color:var(--sp-muted);padding-top:.1rem}
.sp-ref-tags dd{margin:0;min-width:0}
.sp-ref-tags dd>:last-child{margin-bottom:0}
.sp-ref-deprecated dt{color:var(--sp-bad-ink)}
.sp-ref-code{margin:.5rem 0 0;padding:.6rem .75rem;background:var(--sp-sunken);border-radius:var(--sp-radius);overflow-x:auto;max-width:100%;font-family:var(--sp-mono);font-size:.8125rem;line-height:1.5;tab-size:2}
.sp-ref-code code{background:none;padding:0;font-size:inherit;white-space:pre;overflow-wrap:normal}
.sp-ref-also{color:var(--sp-muted);font-size:.875rem;margin:.75rem 0 0}
@media (max-width:560px){.sp-ref-tags{grid-template-columns:minmax(0,1fr);gap:0}.sp-ref-tags dd{margin-bottom:.5rem}}
@media (prefers-reduced-motion:reduce){*{scroll-behavior:auto!important}}
`;
const NO_SCRIPT_CSS = `.sp-release[hidden],.sp-extra[hidden]{display:block!important}li.sp-extra[hidden]{display:list-item!important}
.sp-chips>.sp-extra[hidden]{display:inline-block!important}[data-sp-js]{display:none!important}`;
/** This function gives the name of the repository: "client" for "mark1russell7/client". */
function repositoryName(repository) {
	return repository.split("/").pop() || repository;
}
/** This function makes the complete HTML document of a page. */
function pageShell(parts, options) {
	const base = withEndSlash(options.base);
	const name = options.siteName || repositoryName(options.repository);
	const nav = (page, label) => `<a href="${escapeAttribute(`${base}${page}/`)}"${parts.current === page ? " aria-current=\"page\"" : ""}>${label}</a>`;
	const commit = options.commit ? ` from ${link(`https://github.com/${options.repository}/commit/${options.commit}`, `<code>${escapeAttribute(options.commit.slice(0, 7))}</code>`)}` : "";
	const data = `${base}data/${parts.current}.json`;
	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${escapeAttribute(`${parts.title} · ${name}`)}</title>
<meta name="description" content="${escapeAttribute(parts.description)}">
${iconLink(options.icon)}
<style>${BASE_CSS}${options.extraCss ? `\n${options.extraCss}` : ""}</style>
<noscript><style>${NO_SCRIPT_CSS}</style></noscript>
</head>
<body>
<a class="sp-skip" href="#main">Skip to the content</a>
<header class="sp-header"><nav aria-label="Site"><a class="sp-home" href="${escapeAttribute(base)}">${escapeAttribute(name)}</a>${nav("releases", "Releases")}${nav("status", "Status")}${options.reference === true || parts.current === "reference" ? nav("reference", "Reference") : ""}</nav></header>
<main id="main" class="sp-main">
${parts.main}
</main>
<footer class="sp-footer"><p>The build made this page at ${escapeAttribute(longDate(options.generatedAt))}${commit}. The data is in <a href="${escapeAttribute(data)}"><code>${escapeAttribute(`data/${parts.current}.json`)}</code></a>.</p></footer>
<script type="module">${parts.script}<\/script>
</body>
</html>
`;
}

/**
* The standalone reference page: each export of each package, with its doc comment and its declaration.
* The build renders the HTML from `reference.json`, and one small inline module adds the filter of the names.
*/
/** The first keyword of a declaration, after the words `export`, `default` and `declare`. */
const HEAD = /^(?:export\s+)?(?:default\s+)?(?:declare\s+)?(abstract\s+class|const\s+enum|function|class|interface|type|enum|namespace|module|const|let|var)\b/;
/** The word of a keyword that is not the word of the page. */
const KIND_WORDS = {
	"abstract class": "class",
	"const enum": "enum",
	module: "namespace",
	const: "constant",
	let: "variable",
	var: "variable"
};
/**
* This function gives the kind of a declaration from its first keyword: `function`, `class`, `interface`,
* `type`, `enum`, `namespace`, `constant` or `variable`. A different text gives `declaration`.
*/
function declarationKind(text) {
	const head = HEAD.exec(text.trimStart())?.[1];
	if (head === void 0) return "declaration";
	const word = head.replace(/\s+/g, " ");
	return KIND_WORDS[word] ?? word;
}
/** The labels of the block tags of a doc comment. A tag that is not in this list shows with its name. */
const TAG_LABELS = {
	param: "Parameter",
	typeParam: "Type parameter",
	template: "Type parameter",
	returns: "Returns",
	return: "Returns",
	throws: "Throws",
	example: "Example",
	remarks: "Remarks",
	see: "See also",
	defaultValue: "Default",
	default: "Default",
	deprecated: "Deprecated"
};
/** The tags for the authors of the code. The page does not show them, also when they have text. */
const HIDDEN_TAGS = /* @__PURE__ */ new Set([
	"internal",
	"privateRemarks",
	"hidden"
]);
/** The tags with a name before their text. */
const NAMED_TAGS = /* @__PURE__ */ new Set([
	"param",
	"typeParam",
	"template"
]);
/** This function replaces each inline tag `{@link target}` or `{@link target | text}` with Markdown. */
function inlineTags(text, anchorOf) {
	return text.replace(/\{@(?:link|linkcode|linkplain)\s+([^\s|}]+)(?:\s*\|\s*|\s+)?([^}]*)\}/g, (_all, target, label) => {
		const shown = label.trim() === "" ? target : label.trim();
		if (/^https?:\/\//i.test(target)) return `[${shown}](${target})`;
		const anchor = anchorOf(target);
		const code = shown === target ? `\`${shown}\`` : shown;
		return anchor === void 0 ? `\`${shown}\`` : `[${code}](#${anchor})`;
	});
}
/** This function gives the HTML of an inline text of a doc comment. */
function inline(text, anchorOf) {
	return inlineMarkdown(inlineTags(text, anchorOf));
}
/** This function gives the mark of a code fence at the start of a line, or undefined. */
function fenceOf(line) {
	return /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
}
/** This function gives the HTML of a code block. */
function codeBlock(lines) {
	return `<pre class="sp-ref-code"><code>${escapeAttribute(lines.join("\n"))}</code></pre>`;
}
/** The start of a list item: its indent, its mark and its text. */
const LIST_ITEM = /^(\s*)(?:[-*]|(\d+)[.)])\s+(.*)$/;
/**
* This function renders the lines of one list. The first line is an item. An item with a deeper indent starts a list in
* the item above it. Each other line continues the text of its item.
*/
function listHtml(lines, anchorOf) {
	const first = LIST_ITEM.exec(lines[0] ?? "");
	const indent = first?.[1]?.length ?? 0;
	const items = [];
	for (const line of lines) {
		const match = LIST_ITEM.exec(line);
		const item = items[items.length - 1];
		if (item === void 0 || match !== null && (match[1] ?? "").length <= indent) items.push({
			text: match?.[3] ?? line.trim(),
			inner: []
		});
		else if (match !== null || item.inner.length > 0) item.inner.push(line);
		else item.text += ` ${line.trim()}`;
	}
	const html = items.map((item) => `<li>${inline(item.text, anchorOf)}${item.inner.length > 0 ? listHtml(item.inner, anchorOf) : ""}</li>`).join("");
	const start = first?.[2];
	if (start === void 0) return `<ul>${html}</ul>`;
	return `<ol${Number(start) === 1 ? "" : ` start="${Number(start)}"`}>${html}</ol>`;
}
/** This function renders lines of a doc comment as HTML: paragraphs, lists and code fences. */
function prose(lines, anchorOf) {
	let html = "";
	let paragraph = [];
	let list = [];
	let code = null;
	let fence = "";
	const flush = () => {
		if (paragraph.length > 0) html += `<p>${inline(paragraph.join(" "), anchorOf)}</p>`;
		if (list.length > 0) html += listHtml(list, anchorOf);
		paragraph = [];
		list = [];
	};
	for (const line of lines) {
		const mark = fenceOf(line);
		if (code !== null) {
			if (mark !== void 0 && mark[0] === fence[0] && mark.length >= fence.length && line.trim() === mark) {
				html += codeBlock(code);
				code = null;
			} else code.push(line);
			continue;
		}
		if (mark !== void 0) {
			flush();
			code = [];
			fence = mark;
			continue;
		}
		if (line.trim() === "") {
			flush();
			continue;
		}
		if (LIST_ITEM.test(line)) {
			if (paragraph.length > 0) {
				html += `<p>${inline(paragraph.join(" "), anchorOf)}</p>`;
				paragraph = [];
			}
			list.push(line);
		} else if (list.length > 0 && /^\s/.test(line)) list.push(line);
		else {
			if (list.length > 0) flush();
			paragraph.push(line.trim());
		}
	}
	if (code !== null) html += codeBlock(code);
	flush();
	return html;
}
/** This function splits a doc comment into its blocks. A tag in a code fence is not a block tag. */
function docBlocks(doc) {
	const blocks = [{
		tag: null,
		lines: []
	}];
	let fence = null;
	for (const line of doc.replace(/\r\n/g, "\n").split("\n")) {
		const mark = fenceOf(line);
		if (fence === null) {
			const tag = /^\s*@(\w+)(?:\s(.*))?$/.exec(line);
			if (tag !== null) {
				blocks.push({
					tag: tag[1] ?? "",
					lines: (tag[2] ?? "").trim() === "" ? [] : [tag[2] ?? ""]
				});
				continue;
			}
			if (mark !== void 0) fence = mark;
		} else if (mark !== void 0 && mark[0] === fence[0] && mark.length >= fence.length) fence = null;
		blocks[blocks.length - 1]?.lines.push(line);
	}
	return blocks;
}
/** This function renders one block tag as a term and its description. A hidden tag or a tag without text gives no HTML. */
function tagHtml(block, anchorOf) {
	const tag = block.tag ?? "";
	if (HIDDEN_TAGS.has(tag) || block.lines.every((line) => line.trim() === "")) return "";
	let label = escapeAttribute(TAG_LABELS[tag] ?? `@${tag}`);
	let lines = block.lines;
	if (NAMED_TAGS.has(tag)) {
		const named = /^\s*(\S+)\s*(?:-\s*)?(.*)$/.exec(lines[0] ?? "");
		if (named !== null) {
			label += ` <code>${escapeAttribute(named[1] ?? "")}</code>`;
			lines = [named[2] ?? "", ...lines.slice(1)];
		}
	}
	const body = tag === "example" && !lines.some((line) => fenceOf(line) !== void 0) ? codeBlock(trimBlank(lines)) : prose(lines, anchorOf);
	return `<div${tag === "deprecated" ? " class=\"sp-ref-deprecated\"" : ""}><dt>${label}</dt><dd>${body}</dd></div>`;
}
/** This function removes the blank lines at the two ends of a list of lines. */
function trimBlank(lines) {
	let start = 0;
	let end = lines.length;
	while (start < end && (lines[start] ?? "").trim() === "") start++;
	while (end > start && (lines[end - 1] ?? "").trim() === "") end--;
	return lines.slice(start, end);
}
/**
* This function renders the text of a doc comment as HTML. The text before the first tag gives paragraphs,
* lists and code blocks. Each block tag, for example `@param`, gives a term and its description. A tag
* `{@link name}` links to the article of the name when the page has it.
*/
function renderDoc(doc, anchorOf = () => void 0) {
	const [main, ...tags] = docBlocks(doc);
	const tagParts = tags.map((block) => tagHtml(block, anchorOf)).filter((part) => part !== "");
	return prose(main?.lines ?? [], anchorOf) + (tagParts.length > 0 ? `<dl class="sp-ref-tags">${tagParts.join("")}</dl>` : "");
}
/** This function gives the import path of an entry: `pkg` for `.`, and `pkg/svg` for `./svg`. */
function importPath(packageName, subpath) {
	return subpath === "." ? packageName : `${packageName}${subpath.slice(1)}`;
}
/** This function gives the text of an anchor: the characters that are not safe in a URL become `-`. */
function anchorText(text) {
	return text.replace(/[^\w$.-]+/g, "-");
}
/** This function gives the text that is equal for the same declaration with the same name in two entries. */
const articleKey = (item) => `${item.name}\n${item.key}`;
/** This function gives the anchors of the articles of a package. Two articles with one anchor text get a number. */
function anchorsOf(model, prefix, used) {
	const byArticle = /* @__PURE__ */ new Map();
	const byName = /* @__PURE__ */ new Map();
	for (const entry of model.entries) for (const item of entry.names) {
		if (byArticle.has(articleKey(item))) continue;
		const base = `${prefix}${anchorText(item.name)}`;
		let anchor = base;
		for (let n = 2; used.has(anchor); n++) anchor = `${base}-${n}`;
		used.add(anchor);
		byArticle.set(articleKey(item), anchor);
		if (!byName.has(item.name)) byName.set(item.name, anchor);
	}
	return {
		byName,
		of: (item) => byArticle.get(articleKey(item)) ?? ""
	};
}
/** This function gives the note of a name without a declaration: an external name or a namespace. */
function noteOf(item) {
	if (item.kind === "external") {
		const from = item.key.slice(0, item.key.lastIndexOf("#"));
		return `<p>The entry exports this name of the package <code>${escapeAttribute(from)}</code>.</p>`;
	}
	if (item.kind === "namespace") return "<p>A namespace of the entry. The names of its members start with its name.</p>";
	return "";
}
/** This function gives the article of one name. */
function article(item, declaration, anchor, anchorOf) {
	const kind = item.kind === "declaration" ? declarationKind(declaration?.text ?? "") : item.kind;
	const pills = `<span class="sp-pill">${escapeAttribute(kind)}</span>${item.isType ? " <span class=\"sp-pill\">type only</span>" : ""}`;
	const text = renderDoc(declaration?.doc ?? "", anchorOf);
	const doc = text === "" ? "" : `<div class="sp-ref-doc">${text}</div>`;
	const code = declaration === void 0 ? noteOf(item) : codeBlock([declaration.text]);
	return `<article class="sp-ref-item" id="${escapeAttribute(anchor)}" data-sp-name="${escapeAttribute(item.name.toLowerCase())}"><h4><a href="#${escapeAttribute(anchor)}">${escapeAttribute(item.name)}</a> ${pills}</h4>${doc}${code}</article>`;
}
/** This function gives the short article of a second name of one declaration. It links to the article of the first name. */
function aliasArticle(item, first, anchors) {
	const anchor = escapeAttribute(anchors.of(item));
	return `<article class="sp-ref-item" id="${anchor}" data-sp-name="${escapeAttribute(item.name.toLowerCase())}"><h4><a href="#${anchor}">${escapeAttribute(item.name)}</a> <span class="sp-pill">same as</span></h4><p>This name has the declaration of <a href="#${escapeAttribute(anchors.of(first))}"><code>${escapeAttribute(first.name)}</code></a>.</p></article>`;
}
/** This function gives the section of one package: a section of each entry, with an article of each name. */
function packageSection(model, anchors) {
	const anchorOf = (name) => anchors.byName.get(name);
	const shown = /* @__PURE__ */ new Set();
	const firsts = /* @__PURE__ */ new Map();
	const entries = model.entries.map((entry) => {
		const path = importPath(model.packageName, entry.subpath);
		const articles = [];
		const again = [];
		for (const item of entry.names) {
			const anchor = anchors.of(item);
			const first = firsts.get(item.key);
			if (shown.has(articleKey(item))) {
				again.push(`<a href="#${escapeAttribute(anchor)}"><code>${escapeAttribute(item.name)}</code></a>`);
				continue;
			}
			shown.add(articleKey(item));
			if (first !== void 0) articles.push(aliasArticle(item, first, anchors));
			else {
				firsts.set(item.key, item);
				articles.push(article(item, Object.hasOwn(model.declarations, item.key) ? model.declarations[item.key] : void 0, anchor, anchorOf));
			}
		}
		const index = entry.names.length > 1 ? `<ul class="sp-ref-index" data-sp-index aria-label="${escapeAttribute(`The names of ${path}`)}">${entry.names.map((item) => `<li><a href="#${escapeAttribute(anchors.of(item))}">${escapeAttribute(item.name)}</a></li>`).join("")}</ul>` : "";
		const none = entry.names.length === 0 ? "<p class=\"sp-muted\">This entry has no declaration file.</p>" : "";
		const also = again.length === 0 ? "" : `<p class="sp-ref-also" data-sp-index>The entry also exports ${listOf(again)}. An earlier entry shows ${again.length === 1 ? "its declaration" : "their declarations"}.</p>`;
		return `<section class="sp-ref-entry" data-sp-group><h3><code>${escapeAttribute(path)}</code> <span class="sp-count">${escapeAttribute(countOf(entry.names.length, "name"))}</span></h3>${index}${none}${articles.join("")}${also}</section>`;
	});
	return `<section class="sp-ref-package" data-sp-group><h2>${escapeAttribute(model.packageName)}</h2>${entries.join("")}</section>`;
}
/**
* This function gives the lead line of the reference page: the counts of the exports and of the doc comments. A comment
* that shows no text on the page does not count. An external name and a namespace have no declaration of the package.
*/
function referenceLead(file) {
	const keys = file.packages.flatMap((model) => [...new Set(model.entries.flatMap((entry) => entry.names.map((item) => item.key)))].map((key) => model.declarations[key]));
	const documented = keys.filter((declaration) => renderDoc(declaration?.doc ?? "") !== "").length;
	const own = keys.filter((declaration) => declaration !== void 0).length;
	const entries = file.packages.reduce((sum, model) => sum + model.entries.length, 0);
	const names = listOf(file.packages.map((model) => model.packageName));
	return `${countOf(keys.length, "export")} in ${countOf(entries, "entry point")} of ${names}. ${documented} of the ${own} declarations have a doc comment.`;
}
/** The ids of the page itself. An article with such a name gets a number. */
const PAGE_IDS = ["main", "sp-ref-filter"];
/** The ES module of the filter of the names. */
const REFERENCE_SCRIPT = String.raw`
const input = document.getElementById("sp-ref-filter");
const count = document.querySelector("[data-sp-count]");
const items = Array.from(document.querySelectorAll("[data-sp-name]"));
const groups = Array.from(document.querySelectorAll("[data-sp-group]"));
const indexes = Array.from(document.querySelectorAll("[data-sp-index]"));
const show = () => {
  const query = input.value.trim().toLowerCase();
  let shown = 0;
  for (const item of items) {
    const hit = query === "" || item.dataset.spName.includes(query);
    item.hidden = !hit;
    if (hit) shown++;
  }
  for (const group of groups) group.hidden = query !== "" && !group.querySelector("[data-sp-name]:not([hidden])");
  for (const index of indexes) index.hidden = query !== "";
  count.textContent = query === "" ? items.length + " names" : shown + " of " + items.length + " names";
};
if (input && count) {
  input.addEventListener("input", show);
  show();
}
`;
/**
* This function renders the reference page of the packages of `reference.json`. Each declaration shows one
* time, in the first entry that exports it. A later entry links to it. A second name of the declaration has a
* short article of its own, so the filter finds each name.
*/
function renderReferencePage(file, options) {
	const used = new Set(PAGE_IDS);
	const many = file.packages.length > 1;
	const sections = file.packages.map((model) => packageSection(model, anchorsOf(model, many ? `${anchorText(model.packageName)}--` : "", used)));
	const lead = referenceLead(file);
	return pageShell({
		title: "Reference",
		description: lead,
		current: "reference",
		main: `<h1>Reference</h1><p class="sp-lead">${escapeAttribute(lead)}</p><div class="sp-filters" data-sp-js><label class="sp-ref-filter" for="sp-ref-filter">Filter the names</label><input class="sp-ref-input" id="sp-ref-filter" type="search" autocomplete="off" spellcheck="false"><span class="sp-count" aria-live="polite" data-sp-count></span></div>${sections.join("")}<p class="sp-small sp-muted">Source: the built declaration files and their doc comments, read by <code>api-report model</code> when the site was built.</p>`,
		script: REFERENCE_SCRIPT
	}, options);
}

/**
* The layout of the release timeline: one mark for each version on a time axis.
*
* @remarks The axis has one band for each day with a release. A run of days without a release
* becomes one narrow band, so the busy days get the width. In a day band, the time is linear. Marks
* that are near each other go into lanes, so that no two labels overlap.
*/
/** This function counts the versions and the kinds. The first release counts as a version only. */
function releaseSummary(releases) {
	const times = releases.map((release) => Date.parse(release.date)).filter(Number.isFinite);
	const count = (kind) => releases.filter((release) => release.kind === kind).length;
	return {
		versions: releases.length,
		major: count("major"),
		minor: count("minor"),
		patch: count("patch"),
		first: times.length > 0 ? new Date(Math.min(...times)).toISOString() : null,
		last: times.length > 0 ? new Date(Math.max(...times)).toISOString() : null
	};
}
/** This function sorts the versions from the oldest to the newest: the sequence of the marks and of the arrow keys. */
function oldestFirst(releases) {
	return [...releases].sort((a, b) => Date.parse(a.date) - Date.parse(b.date) || compareVersions(a.version, b.version));
}
/** The top margin of the plot. */
const PLOT_TOP = 6;
/** The height of the axis labels under the plot. */
const AXIS_HEIGHT = 46;
/** The width of one character of a day label (12 px semibold), and the least space between two labels. */
const DAY_CHAR = 7;
const DAY_GAP = 6;
/**
* This function gives the bands whose day label shows. A label can be wider than its band, and then
* it goes over the bands next to it. The function starts at the newest day, because the page shows
* that end first. It keeps a label when the label touches no label that shows already. The label of
* a run of days with no release shows only when it fits in its band.
*/
function labelledBands(bands) {
	const shown = /* @__PURE__ */ new Set();
	const taken = [];
	const place = (band) => {
		const middle = (band.x0 + band.x1) / 2;
		const half = (band.label.length * DAY_CHAR + DAY_GAP) / 2;
		if (taken.some(([from, to]) => middle - half < to && middle + half > from)) return;
		taken.push([middle - half, middle + half]);
		shown.add(band);
	};
	const newestFirst = [...bands].reverse();
	for (const band of newestFirst) if (!band.empty) place(band);
	for (const band of newestFirst) if (band.empty && band.x1 - band.x0 >= band.label.length * DAY_CHAR + DAY_GAP) place(band);
	return shown;
}
/** This function gives the y of the center line of a lane. */
function laneCenter(layout, lane) {
	return layout.plotBottom - (lane + .5) * layout.laneHeight;
}
/** This function calculates the layout of the timeline at a width. */
function timelineLayout(releases, options) {
	const { width, padX = 30, laneHeight = 38, charWidth = 7.4, gap = 8, emptyWeight = .6 } = options;
	const ordered = oldestFirst(releases).filter((release) => Number.isFinite(Date.parse(release.date)));
	const first = ordered[0];
	const last = ordered[ordered.length - 1];
	if (!first || !last) return {
		width,
		height: 6 + laneHeight + 46,
		plotTop: 6,
		plotBottom: 6 + laneHeight,
		laneHeight,
		lanes: 0,
		bands: [],
		marks: []
	};
	const counts = /* @__PURE__ */ new Map();
	for (const release of ordered) {
		const day = utcDay(Date.parse(release.date));
		counts.set(day, (counts.get(day) ?? 0) + 1);
	}
	const raw = [];
	for (let day = utcDay(Date.parse(first.date)); day <= utcDay(Date.parse(last.date)); day += DAY_MS$2) {
		const count = counts.get(day) ?? 0;
		const previous = raw[raw.length - 1];
		if (count === 0 && previous?.empty) previous.end = day + DAY_MS$2;
		else raw.push({
			start: day,
			end: day + DAY_MS$2,
			count,
			empty: count === 0,
			weight: count === 0 ? emptyWeight : 1
		});
	}
	const unit = (width - 2 * padX) / raw.reduce((sum, band) => sum + band.weight, 0);
	let cursor = padX;
	const bands = raw.map((band) => {
		const x0 = cursor;
		cursor += band.weight * unit;
		return {
			start: band.start,
			end: band.end,
			x0,
			x1: cursor,
			label: dayRange(band.start, band.end - 1),
			count: band.count,
			empty: band.empty
		};
	});
	const xOf = (time) => {
		const band = bands.find((candidate) => time >= candidate.start && time < candidate.end) ?? bands[bands.length - 1];
		if (!band) return padX;
		return band.x0 + (time - band.start) / (band.end - band.start) * (band.x1 - band.x0);
	};
	const laneEnds = [];
	const marks = ordered.map((release) => {
		const time = Date.parse(release.date);
		const x = xOf(time);
		const half = Math.max(release.version.length * charWidth, 24) / 2;
		let lane = laneEnds.findIndex((end) => end + gap <= x - half);
		if (lane === -1) {
			lane = laneEnds.length;
			laneEnds.push(0);
		}
		laneEnds[lane] = x + half;
		return {
			release,
			time,
			x,
			lane,
			half
		};
	});
	const lanes = laneEnds.length;
	const plotBottom = 6 + lanes * laneHeight;
	return {
		width,
		height: plotBottom + 46,
		plotTop: 6,
		plotBottom,
		laneHeight,
		lanes,
		bands,
		marks
	};
}

/**
* The standalone releases page: a lead line, a timeline of the versions and the changes of the
* selected version. The build renders the HTML, and one small inline module adds the interactions.
*/
/** The changes and the package chips that the page shows before "Show all". */
const FIRST_CHANGES = 8;
const FIRST_CHIPS = 4;
/** The y of the mark below the center line of its lane. The label is above the line. */
const MARK_Y = 9;
/** The widths of the two timelines: the narrow one for a phone or a tablet, the wide one for a desktop. */
const NARROW_WIDTH = 640;
const WIDE_WIDTH = 920;
const KIND_INFO = {
	first: {
		label: "First release",
		word: "first release",
		pill: "sp-pill sp-good",
		legend: "The first release"
	},
	major: {
		label: "MAJOR",
		word: "major",
		pill: "sp-pill sp-strong",
		legend: "MAJOR: a change that breaks the API"
	},
	minor: {
		label: "MINOR",
		word: "minor",
		pill: "sp-pill sp-accent",
		legend: "MINOR: new features (before 1.0.0, also a change of the API)"
	},
	patch: {
		label: "PATCH",
		word: "patch",
		pill: "sp-pill",
		legend: "PATCH: fixes and small additions"
	}
};
/** This function gives "Oct 18, 2026" for an ISO date. */
function dayWithYear(date) {
	return `${shortDate(date)}, ${new Date(date).getUTCFullYear()}`;
}
/**
* This function gives the lead line of the releases page, for example "23 versions from Oct 12 to
* Oct 18, 2026. 7 MINOR releases and 15 PATCH releases came after the first release."
*/
function releasesLead(releases) {
	const summary = releaseSummary(releases);
	if (!summary.first || !summary.last) return "The repository has no release yet.";
	const sameYear = new Date(summary.first).getUTCFullYear() === new Date(summary.last).getUTCFullYear();
	const from = sameYear ? shortDate(summary.first) : dayWithYear(summary.first);
	const range = shortDate(summary.first) === shortDate(summary.last) && sameYear ? `on ${dayWithYear(summary.last)}` : `from ${from} to ${dayWithYear(summary.last)}`;
	if (summary.versions === 1) return `1 version, the first release, ${range}.`;
	const kinds = [
		summary.major > 0 ? countOf(summary.major, "MAJOR release") : "",
		summary.minor > 0 ? countOf(summary.minor, "MINOR release") : "",
		summary.patch > 0 ? countOf(summary.patch, "PATCH release") : ""
	].filter(Boolean);
	return `${countOf(summary.versions, "version")} ${range}. ${listOf(kinds)} came after the first release.`;
}
/** The shape of a mark. The first release is a diamond, a MAJOR is a large dot, a MINOR is a dot and a PATCH is a ring. */
function markShape(kind, y) {
	if (kind === "first") return `<rect class="sp-dot" x="-5.5" y="${y - 5.5}" width="11" height="11" transform="rotate(45 0 ${y})"/>`;
	if (kind === "major") return `<circle class="sp-dot" cy="${y}" r="8"/>`;
	if (kind === "minor") return `<circle class="sp-dot" cy="${y}" r="6.5"/>`;
	return `<circle class="sp-ring" cy="${y}" r="4.5"/>`;
}
function legend(releases) {
	return `<ul class="sp-legend">${[
		"major",
		"minor",
		"patch",
		"first"
	].filter((kind) => releases.some((release) => release.kind === kind)).map((kind) => `<li><svg width="18" height="18" viewBox="-9 -9 18 18" aria-hidden="true"><g class="sp-kind-${kind}">${markShape(kind, 0)}</g></svg>${escapeAttribute(KIND_INFO[kind].legend)}</li>`).join("")}</ul>`;
}
const fixed = (value) => value.toFixed(1).replace(/\.0$/, "");
function timelineSvg(releases, width, selected) {
	const layout = timelineLayout(releases, { width });
	const { plotTop, plotBottom } = layout;
	const parts = [];
	const labelled = labelledBands(layout.bands);
	for (const band of layout.bands) {
		const middle = (band.x0 + band.x1) / 2;
		const room = band.x1 - band.x0;
		const count = band.empty ? "no release" : countOf(band.count, "release");
		parts.push(`<g${band.empty ? " class=\"sp-empty-band\"" : ""}>`);
		if (band.empty) parts.push(`<rect class="sp-gap" x="${fixed(band.x0)}" y="${plotTop}" width="${fixed(room)}" height="${plotBottom - plotTop}"/>`);
		parts.push(`<line class="sp-grid" x1="${fixed(band.x0)}" x2="${fixed(band.x0)}" y1="${plotTop}" y2="${plotBottom + 6}"/>`);
		if (labelled.has(band)) parts.push(`<text class="sp-day" x="${fixed(middle)}" y="${plotBottom + 21}" text-anchor="middle">${escapeAttribute(band.label)}</text>`);
		if (room >= count.length * 6 + 6) parts.push(`<text class="sp-day-count" x="${fixed(middle)}" y="${plotBottom + 38}" text-anchor="middle">${escapeAttribute(count)}</text>`);
		parts.push("</g>");
	}
	const lastBand = layout.bands[layout.bands.length - 1];
	if (lastBand) parts.push(`<line class="sp-grid" x1="${fixed(lastBand.x1)}" x2="${fixed(lastBand.x1)}" y1="${plotTop}" y2="${plotBottom + 6}"/>`);
	parts.push(`<line class="sp-axis" x1="${fixed(layout.bands[0]?.x0 ?? 0)}" x2="${fixed(lastBand?.x1 ?? width)}" y1="${plotBottom}" y2="${plotBottom}"/>`);
	const axis = `<g aria-hidden="true">${parts.join("")}</g>`;
	const marks = layout.marks.map((mark) => {
		const { release } = mark;
		const on = release.version === selected;
		const label = `${release.version}, ${KIND_INFO[release.kind].word}, ${shortDate(release.date)}, ${countOf(release.changes.length, "change")}`;
		return `<g class="sp-mark sp-kind-${release.kind}${on ? " sp-selected" : ""}" data-sp-mark data-version="${escapeAttribute(release.version)}" data-x="${fixed(mark.x)}" data-half="${fixed(mark.half)}" transform="translate(${fixed(mark.x)} ${fixed(laneCenter(layout, mark.lane))})" role="button" tabindex="${on ? 0 : -1}" aria-pressed="${on}" aria-label="${escapeAttribute(label)}"><rect class="sp-hit" x="${fixed(-mark.half - 4)}" y="${fixed(-layout.laneHeight / 2 + 1)}" width="${fixed(mark.half * 2 + 8)}" height="${layout.laneHeight - 2}" rx="4"/><circle class="sp-halo" cy="${MARK_Y}" r="11"/>${markShape(release.kind, MARK_Y)}<text class="sp-label" y="-3" text-anchor="middle">${escapeAttribute(release.version)}</text></g>`;
	});
	const name = `The release timeline, ${countOf(layout.marks.length, "version")}. The arrow keys move between the versions.`;
	return `<svg class="sp-timeline" width="${layout.width}" height="${layout.height}" viewBox="0 0 ${layout.width} ${layout.height}" role="group" aria-label="${escapeAttribute(name)}">${axis}${marks.join("")}</svg>`;
}
/** The common scope of all the package names ("@procedures/"), or "" when the names have no common scope. */
function commonScope(releases) {
	const names = new Set(releases.flatMap((release) => release.changes.flatMap((change) => change.packages)));
	const scopes = new Set([...names].map((name) => /^(@[^/]+\/)/.exec(name)?.[1] ?? ""));
	const [scope] = scopes;
	return scopes.size === 1 && scope ? scope : "";
}
function toggleButton(ids, more, less, hidden = "") {
	return `<button type="button" class="sp-ghost" data-sp-js data-sp-toggle aria-controls="${ids}" aria-expanded="false" data-more="${escapeAttribute(more)}" data-less="${escapeAttribute(less)}"><span data-sp-label>${escapeAttribute(more)}</span>${hidden}</button>`;
}
function chips(packages, scope, ids) {
	if (packages.length === 0) return "";
	const id = `k${ids.next++}`;
	const items = packages.map((name, index) => {
		const short = scope && name.startsWith(scope) ? name.slice(scope.length) : name;
		const extra = index >= FIRST_CHIPS;
		return `<span class="sp-pill${extra ? " sp-extra" : ""}" title="${escapeAttribute(name)}"${extra ? " hidden" : ""}>${escapeAttribute(short)}</span>`;
	});
	const more = packages.length - FIRST_CHIPS;
	const button = more > 0 ? toggleButton(id, `+${more} more`, "Fewer", "<span class=\"sp-visually-hidden\"> packages</span>") : "";
	return `<span class="sp-chips" id="${id}">${items.join("")}${button}</span>`;
}
function changeItem(change, index, repository, scope, ids) {
	const extra = index >= FIRST_CHANGES;
	const commit = change.commit ? link(`https://github.com/${repository}/commit/${change.commit}`, `<code>${escapeAttribute(change.commit)}</code>`, `class="sp-commit" title="${escapeAttribute(`Commit ${change.commit} on GitHub`)}"`) : "";
	const meta = commit || change.packages.length > 0 ? `<div class="sp-change-meta">${commit}${chips(change.packages, scope, ids)}</div>` : "";
	return `<li class="sp-change${extra ? " sp-extra" : ""}"${extra ? " hidden" : ""}><p>${inlineMarkdown(change.text)}</p>${meta}</li>`;
}
function details(release, index, selected, repository, scope, ids) {
	const info = KIND_INFO[release.kind];
	const links = release.links.map((each) => link(each.url, escapeAttribute(each.label))).join("");
	const head = `<div class="sp-release-head"><h2 id="h${index}">${escapeAttribute(release.version)}</h2><span class="${info.pill}">${escapeAttribute(info.label)}</span><time class="sp-small sp-muted" datetime="${escapeAttribute(release.date)}">${escapeAttribute(longDate(release.date))}</time>` + (links ? `<span class="sp-release-links sp-small">${links}</span>` : "") + "</div>";
	let body;
	if (release.changes.length === 0) body = "<p class=\"sp-small sp-muted\">The sources have no change entry for this version.</p>";
	else {
		const packages = new Set(release.changes.flatMap((change) => change.packages)).size;
		const count = packages > 0 ? `${countOf(release.changes.length, "change")} in ${countOf(packages, "package")}. The changes with the most packages come first.` : `${countOf(release.changes.length, "change")}.`;
		const listId = `c${index}`;
		const items = release.changes.map((change, position) => changeItem(change, position, repository, scope, ids));
		const all = release.changes.length > FIRST_CHANGES ? toggleButton(listId, `Show all ${release.changes.length} changes`, "Show fewer changes") : "";
		body = `<p class="sp-small sp-muted">${escapeAttribute(count)}</p><ul class="sp-changes" id="${listId}">${items.join("")}</ul>${all}`;
	}
	return `<section class="sp-panel sp-release" id="v${escapeAttribute(release.version)}" data-sp-release data-version="${escapeAttribute(release.version)}" aria-labelledby="h${index}"${selected ? "" : " hidden"}>${head}${body}</section>`;
}
/**
* The inline module of the releases page. It selects a version on a click, with the arrow keys,
* Home, End, Enter and Space. It also opens the long lists and keeps the version in the URL.
*/
const RELEASES_SCRIPT = String.raw`
const boxes = Array.from(document.querySelectorAll("[data-sp-timeline]"));
const panels = new Map(Array.from(document.querySelectorAll("[data-sp-release]"), (panel) => [panel.dataset.version, panel]));
const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
let selected = (document.querySelector("[data-sp-release]:not([hidden])") || {}).dataset?.version;
const markIn = (box, version) => Array.from(box.querySelectorAll("[data-sp-mark]")).find((mark) => mark.dataset.version === version);
function reveal(box, version, smooth) {
  const mark = markIn(box, version);
  if (!mark || box.scrollWidth <= box.clientWidth) return;
  const x = Number(mark.dataset.x);
  const margin = Number(mark.dataset.half) + 16;
  if (x - margin >= box.scrollLeft && x + margin <= box.scrollLeft + box.clientWidth) return;
  box.scrollTo({ left: x - box.clientWidth / 2, behavior: smooth && !reduced ? "smooth" : "auto" });
}
function select(version, box) {
  const panel = panels.get(version);
  if (!panel) return;
  selected = version;
  for (const each of boxes) {
    for (const mark of each.querySelectorAll("[data-sp-mark]")) {
      const on = mark.dataset.version === version;
      mark.classList.toggle("sp-selected", on);
      mark.setAttribute("aria-pressed", String(on));
      mark.setAttribute("tabindex", on ? "0" : "-1");
    }
  }
  for (const [key, each] of panels) each.hidden = key !== version;
  if (box) {
    const mark = markIn(box, version);
    if (mark) mark.focus({ preventScroll: true });
    reveal(box, version, true);
  }
  try {
    history.replaceState(null, "", "#" + encodeURIComponent(panel.id));
  } catch {}
}
for (const box of boxes) {
  box.addEventListener("click", (event) => {
    const mark = event.target.closest("[data-sp-mark]");
    if (mark) select(mark.dataset.version, box);
  });
  box.addEventListener("keydown", (event) => {
    const mark = event.target.closest("[data-sp-mark]");
    if (!mark || event.altKey || event.ctrlKey || event.metaKey) return;
    const marks = Array.from(box.querySelectorAll("[data-sp-mark]"));
    const position = marks.indexOf(mark);
    const targets = { ArrowLeft: position - 1, ArrowRight: position + 1, Home: 0, End: marks.length - 1, Enter: position, " ": position };
    if (!(event.key in targets)) return;
    event.preventDefault();
    const next = marks[Math.max(0, Math.min(marks.length - 1, targets[event.key]))];
    if (next) select(next.dataset.version, box);
  });
}
document.addEventListener("click", (event) => {
  const button = event.target.closest("[data-sp-toggle]");
  const list = button && document.getElementById(button.getAttribute("aria-controls"));
  if (!list) return;
  const open = button.getAttribute("aria-expanded") !== "true";
  for (const extra of list.querySelectorAll(":scope > .sp-extra")) extra.hidden = !open;
  button.setAttribute("aria-expanded", String(open));
  const label = button.querySelector("[data-sp-label]");
  if (label) label.textContent = open ? button.dataset.less : button.dataset.more;
});
// A malformed hash, for example "#100%", must not stop the module. A second link in the same tab changes only the hash,
// so the page follows each change of the hash, not only the hash at its load.
const followHash = () => {
  let hashed = "";
  try {
    hashed = decodeURIComponent(location.hash.slice(1));
  } catch {}
  for (const [version, panel] of panels) if (panel.id === hashed) select(version, null);
};
followHash();
window.addEventListener("hashchange", followHash);
const revealAll = () => { for (const box of boxes) reveal(box, selected, false); };
revealAll();
window.addEventListener("resize", revealAll);
`;
/** This function renders the complete releases page from the data of `releases.json`. */
function renderReleasesPage(releases, options) {
	const newest = releases[0];
	const ordered = oldestFirst(releases);
	const scope = commonScope(releases);
	const ids = { next: 0 };
	const lead = `<p class="sp-lead">${escapeAttribute(releasesLead(releases))}</p>`;
	let content = "";
	if (newest) content = `<div class="sp-panel"><p class="sp-small sp-muted">Each mark is one version, on a time axis in UTC. Select a mark to show its changes.</p>` + legend(releases) + `<div class="sp-timeline-box sp-timeline-narrow" data-sp-timeline>${timelineSvg(ordered, NARROW_WIDTH, newest.version)}</div><div class="sp-timeline-box sp-timeline-wide" data-sp-timeline>${timelineSvg(ordered, WIDE_WIDTH, newest.version)}</div></div>` + releases.map((release, index) => details(release, index, index === 0, options.repository, scope, ids)).join("");
	return pageShell({
		title: "Releases",
		description: releasesLead(releases),
		current: "releases",
		main: `<h1>Releases</h1>${lead}${content}<p class="sp-small sp-muted">Source: the <code>CHANGELOG.md</code> files, the git tags, the GitHub releases and npm, read when the site was built.</p>`,
		script: RELEASES_SCRIPT
	}, options);
}

/**
* The standalone status page: the open work of the roadmap file, the open pull requests and the
* open issues. The build renders the HTML, and one small inline module adds the filters.
*/
/** The label, the icon and the meaning of each class. The page always shows a color with an icon and a label. */
const CLASS_INFO = {
	waiting: {
		label: "Waiting",
		icon: "◷",
		meaning: "It waits for a person or a decision"
	},
	blocked: {
		label: "Blocked",
		icon: "⊘",
		meaning: "Other work must finish first"
	},
	progress: {
		label: "In progress",
		icon: "◐",
		meaning: "Work started"
	},
	open: {
		label: "Open",
		icon: "○",
		meaning: "Nobody started it"
	},
	later: {
		label: "Later",
		icon: "◌",
		meaning: "It is for later"
	},
	done: {
		label: "Done",
		icon: "✓",
		meaning: "It is finished"
	}
};
const CHECK_LABEL = {
	success: "Checks pass",
	failure: "Checks fail",
	pending: "Checks run",
	none: "No checks"
};
/**
* This function gives the lead line of the status page, for example "12 open roadmap items, 9 open
* pull requests and 0 open issues, read at Oct 19, 2026, 14:05 UTC from abc1234."
*/
function statusLead(data) {
	const parts = [];
	if (data.source.roadmap) parts.push(countOf(data.items.filter((item) => item.statusClass !== "done").length, "open roadmap item"));
	if (data.github.available) {
		parts.push(countOf(data.github.totals?.pullRequests ?? data.pullRequests.length, "open pull request"));
		parts.push(countOf(data.github.totals?.issues ?? data.issues.length, "open issue"));
	}
	const commit = data.commit ? data.commit.slice(0, 7) : null;
	const read = `read at ${longDate(data.generatedAt)}${commit ? ` from ${commit}` : ""}`;
	const line = parts.length > 0 ? `${listOf(parts)}, ${read}.` : `Read at ${read.slice(8)}.`;
	return data.github.available ? line : `${line} The build could not read GitHub.`;
}
/** This function gives the part of a URL for a text: "The server stack (R37)" gives "the-server-stack-r37". */
function slugOf(text) {
	return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "other";
}
/** This function gives the sections of the items, in the sequence of the file. */
function sectionsOf(items) {
	const sections = /* @__PURE__ */ new Map();
	for (const item of items) {
		const slug = slugOf(item.section);
		const section = sections.get(slug) ?? {
			slug,
			label: item.section || "Other",
			open: 0,
			done: 0
		};
		if (item.statusClass === "done") section.done++;
		else section.open++;
		sections.set(slug, section);
	}
	return [...sections.values()];
}
/** This function gives the groups of the open items in the sequence of `OPEN_CLASSES`, without the empty groups. */
function openGroups(items) {
	return OPEN_CLASSES.map((statusClass) => ({
		statusClass,
		items: items.filter((item) => item.statusClass === statusClass)
	})).filter((group) => group.items.length > 0);
}
/** This function counts the items of each class. */
function classCounts(items) {
	const counts = {
		waiting: 0,
		blocked: 0,
		progress: 0,
		open: 0,
		later: 0,
		done: 0
	};
	for (const item of items) counts[item.statusClass]++;
	return counts;
}
function roadmapUrl(data) {
	return `https://github.com/${data.source.github}/blob/${data.commit ?? "HEAD"}/${data.source.roadmap ?? ""}`;
}
function meter(items) {
	const counts = classCounts(items);
	const present = ["done", ...OPEN_CLASSES].filter((value) => counts[value] > 0);
	const total = Math.max(1, items.length);
	const summary = present.map((value) => `${counts[value]} ${CLASS_INFO[value].label.toLowerCase()}`).join(", ");
	const parts = present.map((value) => `<span class="sp-c-${value}" style="flex-grow:${(counts[value] / total).toFixed(4)}"></span>`);
	const legend = present.map((value) => `<li class="sp-c-${value}"><span class="sp-swatch"></span>${CLASS_INFO[value].label} <strong>${counts[value]}</strong></li>`);
	return `<div class="sp-meter" role="img" aria-label="${escapeAttribute(`${countOf(items.length, "item")} of the roadmap: ${summary}`)}">${parts.join("")}</div><ul class="sp-meter-legend" aria-hidden="true">${legend.join("")}</ul>`;
}
function itemTable(items, data, columns) {
	const fileUrl = roadmapUrl(data);
	const none = "<span class=\"sp-muted\">—</span>";
	const rows = items.map((item) => {
		const meta = [
			escapeAttribute(item.section),
			item.area ? inlineMarkdown(item.area) : "",
			item.needs ? `needs ${inlineMarkdown(item.needs)}` : ""
		].filter(Boolean).join(" · ");
		const links = item.links.length > 0 ? `<span class="sp-links">${item.links.map((each) => link(each.url, escapeAttribute(each.label))).join("")}</span>` : none;
		return `<tr class="sp-c-${item.statusClass}" data-section="${escapeAttribute(slugOf(item.section))}"><th scope="row">${link(`${fileUrl}?plain=1#L${item.line}`, escapeAttribute(item.id), `title="${escapeAttribute(`The row of ${item.id} in the roadmap file`)}"`)}</th><td data-label="Item" class="sp-item"><span>${item.title ? inlineMarkdown(item.title) : "<span class=\"sp-muted\">No title</span>"}</span><span class="sp-item-meta sp-small sp-muted">${meta}</span></td>` + (columns.owner ? `<td data-label="Owner">${item.owner ? `<span>${inlineMarkdown(item.owner)}</span>` : none}</td>` : "") + `<td data-label="Status"><span class="sp-status"><span aria-hidden="true">${CLASS_INFO[item.statusClass].icon}</span> ${inlineMarkdown(item.status || CLASS_INFO[item.statusClass].label)}</span></td>` + (columns.links ? `<td data-label="Links">${links}</td>` : "") + "</tr>";
	});
	return `<div class="sp-table-box"><table class="sp-table">${"<thead><tr><th scope=\"col\">ID</th><th scope=\"col\">Item</th>" + (columns.owner ? "<th scope=\"col\">Owner</th>" : "") + "<th scope=\"col\">Status</th>" + (columns.links ? "<th scope=\"col\">Links</th>" : "") + "</tr></thead>"}<tbody>${rows.join("")}</tbody></table></div>`;
}
function openWork(data) {
	const items = data.items;
	const open = items.filter((item) => item.statusClass !== "done");
	const done = items.filter((item) => item.statusClass === "done");
	const counts = classCounts(items);
	const columns = {
		owner: items.some((item) => item.owner),
		links: items.some((item) => item.links.length > 0)
	};
	const file = (data.source.roadmap ?? "").split("/").pop() ?? "";
	const classChips = OPEN_CLASSES.map((value) => `<button type="button" class="sp-chip sp-c-${value}" data-sp-class="${value}" aria-pressed="false" title="${escapeAttribute(CLASS_INFO[value].meaning)}"><span aria-hidden="true">${CLASS_INFO[value].icon}</span> ${CLASS_INFO[value].label} <span class="sp-count">${counts[value]}</span></button>`);
	const sectionChips = sectionsOf(items).filter((section) => section.open > 0).map((section) => `<button type="button" class="sp-chip" data-sp-section="${escapeAttribute(section.slug)}" aria-pressed="false">${escapeAttribute(section.label)} <span class="sp-count">${section.open}</span></button>`);
	const filters = `<div class="sp-filters" role="group" aria-label="Filters of the open work" data-sp-js><span role="group" aria-label="Status of the items">${classChips.join("")}</span>` + (sectionChips.length > 1 ? `<span role="group" aria-label="Section of the roadmap">${sectionChips.join("")}</span>` : "") + `<button type="button" class="sp-ghost" data-sp-clear hidden>Clear the filters</button></div>`;
	const label = countOf(open.length, "open item");
	const groups = openGroups(items).map((group) => `<section class="sp-group sp-c-${group.statusClass}" data-sp-group data-class="${group.statusClass}" aria-labelledby="group-${group.statusClass}"><h3 id="group-${group.statusClass}"><span aria-hidden="true">${CLASS_INFO[group.statusClass].icon}</span> ${CLASS_INFO[group.statusClass].label} <span class="sp-group-count" data-sp-group-count>${group.items.length}</span></h3>${itemTable(group.items, data, columns)}</section>`);
	const list = open.length === 0 ? "<p class=\"sp-callout\">The roadmap has no open item.</p>" : `<p class="sp-small sp-muted" aria-live="polite" data-sp-shown data-label="${escapeAttribute(label)}">${open.length} of ${escapeAttribute(label)}</p>` + groups.join("") + "<p class=\"sp-callout\" data-sp-empty hidden>No open item matches the filters.</p>";
	const doneText = done.length === 1 ? "1 item is done." : `${done.length} items are done.`;
	const doneList = done.length === 0 ? `<p class="sp-done sp-small"><span aria-hidden="true">✓</span> No item is done.</p>` : `<details class="sp-done sp-c-done" data-sp-done><summary><span aria-hidden="true">✓</span> ${doneText} <span data-sp-done-label>Show the done items</span></summary><section class="sp-group sp-c-done" data-sp-group data-class="done" aria-label="The done items">${itemTable(done, data, columns)}<p class="sp-callout" data-sp-done-empty hidden>No done item matches the filters.</p></section></details>`;
	return `<section class="sp-section" aria-labelledby="open-work" data-sp-board><h2 id="open-work">Open work</h2><p class="sp-small sp-muted">Each row of a table of ${link(roadmapUrl(data), `<code>${escapeAttribute(file)}</code>`)} with an ID and a status that is not done. The build reads the file, so this list follows each commit.</p>` + meter(items) + (open.length > 0 ? filters : "") + list + doneList + "</section>";
}
/**
* This function renders the measures of `kpi.json`: their values, the date of the data and the engines that made it.
* A measure with its own date shows that date in a column, so that the line above the table stays true.
* A measure that names what it does not count shows that text under the table.
* A measure with targets shows its next target with its unit: the first target on or after the date of its data.
* Without such a target, the cell shows the last target with the word "(past)".
* A measure that gives a reason for no target shows the reason under the table.
*/
function measures(data) {
	const { kpi } = data;
	if (kpi === void 0) return "";
	const ownDates = kpi.measures.some((measure) => measure.at !== void 0);
	const anyTargets = kpi.measures.some((measure) => measure.targets !== void 0);
	const dateCell = (at) => ownDates ? `<td><time datetime="${escapeAttribute(at)}">${escapeAttribute(longDate(at))}</time></td>` : "";
	const targetCell = (measure, at) => {
		if (!anyTargets) return "";
		const targets = measure.targets ?? [];
		const next = targets.find((target) => target.by >= at.slice(0, 10)) ?? targets.at(-1);
		if (next === void 0) return measure.noTarget === void 0 ? "<td></td>" : "<td>No target</td>";
		const day = `${shortDate(next.by)}, ${next.by.slice(0, 4)}`;
		const unit = measure.unit === void 0 ? "" : ` ${escapeAttribute(measure.unit)}`;
		const past = next.by < at.slice(0, 10) ? " (past)" : "";
		return `<td>${next.value}${unit} by <time datetime="${escapeAttribute(next.by)}">${escapeAttribute(day)}</time>${past}</td>`;
	};
	const rows = kpi.measures.map((measure) => {
		const at = measure.at ?? kpi.at;
		return `<tr><th scope="row">${escapeAttribute(measure.id)}</th><td>${measure.value}${measure.unit === void 0 ? "" : ` ${escapeAttribute(measure.unit)}`}</td>${targetCell(measure, at)}${dateCell(at)}</tr>`;
	}).join("");
	const limits = kpi.measures.filter((measure) => measure.notCounted !== void 0).map((measure) => `<p><code>${escapeAttribute(measure.id)}</code> does not count: ${escapeAttribute(measure.notCounted ?? "")}</p>`).join("");
	const reasons = kpi.measures.filter((measure) => measure.noTarget !== void 0).map((measure) => `<p><code>${escapeAttribute(measure.id)}</code> has no target: ${escapeAttribute(measure.noTarget ?? "")}</p>`).join("");
	const engines = kpi.engines ?? [];
	const commit = link(`https://github.com/${data.source.github}/commit/${kpi.commit}`, `<code>${kpi.commit.slice(0, 7)}</code>`);
	return `<section class="sp-section" aria-labelledby="measures"><h2 id="measures">Measures</h2><p>${ownDates ? "The data date of the file is" : "The data of these numbers is from"} <time datetime="${escapeAttribute(kpi.at)}" data-sp-data-date>${escapeAttribute(longDate(kpi.at))}</time>. The build of ${commit} published them.</p>` + (engines.length > 0 ? `<p>The engines of the data: ${listOf(engines.map((engine) => `<code>${escapeAttribute(engine.name)}</code> ${escapeAttribute(engine.version)}`))}.</p>` : "") + `<div class="sp-table-box" tabindex="0" role="region" aria-label="Measures"><table class="sp-table"><thead><tr><th scope="col">Measure</th><th scope="col">Value</th>${anyTargets ? "<th scope=\"col\">Next target</th>" : ""}${ownDates ? "<th scope=\"col\">Data date</th>" : ""}</tr></thead><tbody>${rows}</tbody></table></div>` + limits + reasons + "</section>";
}
/**
* This function renders the reading of the changelogs. It shows the count of the version sections that break
* the rules, and the version that the gate starts from. A repository with no gate sees its count, so the gap stays in view.
*/
function changelog(data) {
	const { changelog: reading } = data;
	if (reading === void 0) return "";
	const count = reading.faults.length;
	const scope = reading.from === null ? `of the ${countOf(reading.sections, "version section")} of the changelogs` : `of the ${countOf(reading.sections, "version section")} from ${escapeAttribute(reading.from)}`;
	const gate = reading.from === null ? "The build does not fail on a fault, because <code>package.json</code> has no field <code>sitePages.changelogFrom</code>." : `The build fails on a fault in a section from ${escapeAttribute(reading.from)}, the field <code>sitePages.changelogFrom</code> of <code>package.json</code>.`;
	const shown = reading.faults.slice(0, 10);
	const list = shown.length === 0 ? "" : `<ul>${shown.map((fault) => `<li><code>${escapeAttribute(fault.file)}</code> ${escapeAttribute(fault.version)}: ${escapeAttribute(fault.kind)}</li>`).join("")}</ul>` + (count > shown.length ? `<p class="sp-small sp-muted">The list shows the first ${shown.length}.</p>` : "");
	return `<section class="sp-section" aria-labelledby="changelog"><h2 id="changelog">Changelog</h2><p data-sp-changelog-faults="${count}">${count === 0 ? "No section" : countOf(count, "section")} ${scope} ${count <= 1 ? "breaks" : "break"} the rules of a changelog section. ${gate}</p>` + list + "</section>";
}
function when(date) {
	const text = escapeAttribute(longDate(date));
	return `<time datetime="${escapeAttribute(date)}" title="${text}" data-sp-rel>${text}</time>`;
}
function labels(names) {
	return names.length === 0 ? "" : `<span class="sp-labels">${names.map((name) => `<span class="sp-pill">${escapeAttribute(name)}</span>`).join("")}</span>`;
}
function githubMissing(data) {
	return `<p class="sp-callout">The build could not read GitHub${data.github.reason ? ` (${escapeAttribute(data.github.reason)})` : ""}. Refer to ${link(`https://github.com/${data.source.github}`, escapeAttribute(data.source.github))} on GitHub.</p>`;
}
function pullRequests(data) {
	const total = data.github.totals?.pullRequests ?? data.pullRequests.length;
	let body;
	if (!data.github.available) body = githubMissing(data);
	else if (data.pullRequests.length === 0) body = `<p class="sp-callout">No pull request is open. Refer to ${link(`https://github.com/${data.source.github}/pulls?q=is%3Apr`, "all the pull requests")}.</p>`;
	else {
		const count = total > data.pullRequests.length ? `The ${data.pullRequests.length} most recently updated of ${countOf(total, "open pull request")}.` : `${countOf(total, "open pull request")}, the most recently updated first.`;
		const cards = data.pullRequests.map((pull) => `<li class="sp-card">${link(pull.url, `<span class="sp-number">#${pull.number}</span> ${escapeAttribute(pull.title)}`, "class=\"sp-card-title\"")}<span class="sp-card-meta"><span class="sp-pill${pull.draft ? "" : " sp-accent"}">${pull.draft ? "Draft" : "Ready"}</span><span class="sp-check sp-check-${pull.checks}"><span class="sp-dot-state" aria-hidden="true"></span>${CHECK_LABEL[pull.checks]}</span><span>by ${escapeAttribute(pull.author)}</span><code class="sp-branch">${escapeAttribute(pull.branch)}</code><span class="sp-muted">updated ${when(pull.updatedAt)}</span>${labels(pull.labels)}</span></li>`);
		body = `<p class="sp-small sp-muted">${escapeAttribute(count)}</p><ul class="sp-cards">${cards.join("")}</ul>`;
	}
	return `<section class="sp-section" aria-labelledby="pull-requests"><h2 id="pull-requests">Pull requests</h2>${body}</section>`;
}
function issues(data) {
	const total = data.github.totals?.issues ?? data.issues.length;
	let body;
	if (!data.github.available) body = githubMissing(data);
	else if (data.issues.length === 0) body = `<p class="sp-callout">No issue is open. To report a problem, ${link(`https://github.com/${data.source.github}/issues/new`, "open an issue")}.</p>`;
	else {
		const count = total > data.issues.length ? `The ${data.issues.length} most recently updated of ${countOf(total, "open issue")}.` : `${countOf(total, "open issue")}, the most recently updated first.`;
		const cards = data.issues.map((issue) => `<li class="sp-card">${link(issue.url, `<span class="sp-number">#${issue.number}</span> ${escapeAttribute(issue.title)}`, "class=\"sp-card-title\"")}<span class="sp-card-meta"><span>by ${escapeAttribute(issue.author)}</span><span class="sp-muted">updated ${when(issue.updatedAt)}</span>${labels(issue.labels)}</span></li>`);
		body = `<p class="sp-small sp-muted">${escapeAttribute(count)}</p><ul class="sp-cards">${cards.join("")}</ul>`;
	}
	return `<section class="sp-section" aria-labelledby="issues"><h2 id="issues">Issues</h2>${body}</section>`;
}
/** The pure helpers of the inline module of the status page. A test reads them from this text. */
const STATUS_SCRIPT_HELPERS = String.raw`
function relativeTime(then, now) {
  const seconds = Math.round((now - then) / 1000);
  if (!Number.isFinite(seconds)) return "at an unknown time";
  if (seconds < 60) return "just now";
  const steps = [[60, "minute"], [3600, "hour"], [86400, "day"], [2592000, "month"], [31536000, "year"]];
  let unit = steps[0];
  for (const step of steps) if (seconds >= step[0]) unit = step;
  const count = Math.floor(seconds / unit[0]);
  return count + " " + unit[1] + (count === 1 ? "" : "s") + " ago";
}
function listOf(text) {
  return (text || "").split(",").filter((part) => part !== "");
}
`;
/**
* The inline module of the status page. It filters the open work by class and by section, keeps the
* filters in the URL, and shows the age of each GitHub time.
*/
const STATUS_SCRIPT = STATUS_SCRIPT_HELPERS + String.raw`
const now = Date.now();
for (const time of document.querySelectorAll("time[data-sp-rel]")) {
  time.textContent = relativeTime(Date.parse(time.dateTime), now) + " (" + time.title + ")";
}
const board = document.querySelector("[data-sp-board]");
if (board) {
  const classChips = Array.from(board.querySelectorAll("[data-sp-class]"));
  const sectionChips = Array.from(board.querySelectorAll("[data-sp-section]"));
  const groups = Array.from(board.querySelectorAll("[data-sp-group]"));
  const shown = board.querySelector("[data-sp-shown]");
  const empty = board.querySelector("[data-sp-empty]");
  const clear = board.querySelector("[data-sp-clear]");
  const done = board.querySelector("[data-sp-done]");
  const query = new URLSearchParams(location.search);
  const state = {
    classes: listOf(query.get("status")).filter((value) => classChips.some((chip) => chip.dataset.spClass === value)),
    sections: listOf(query.get("section")),
  };
  if (done && query.get("done") === "1") done.open = true;
  const apply = (write) => {
    for (const chip of classChips) chip.setAttribute("aria-pressed", String(state.classes.includes(chip.dataset.spClass)));
    for (const chip of sectionChips) chip.setAttribute("aria-pressed", String(state.sections.includes(chip.dataset.spSection)));
    let count = 0;
    for (const group of groups) {
      const isDone = group.dataset.class === "done";
      const classOn = isDone || state.classes.length === 0 || state.classes.includes(group.dataset.class);
      let visible = 0;
      for (const row of group.querySelectorAll("tr[data-section]")) {
        const on = classOn && (state.sections.length === 0 || state.sections.includes(row.dataset.section));
        row.hidden = !on;
        if (on) visible++;
      }
      if (isDone) {
        const none = group.querySelector("[data-sp-done-empty]");
        if (none) none.hidden = visible > 0;
      } else {
        group.hidden = visible === 0;
        const badge = group.querySelector("[data-sp-group-count]");
        if (badge) badge.textContent = String(visible);
        count += visible;
      }
    }
    if (shown) shown.textContent = count + " of " + shown.dataset.label;
    if (empty) empty.hidden = count > 0;
    if (clear) clear.hidden = state.classes.length === 0 && state.sections.length === 0;
    if (done) {
      const label = done.querySelector("[data-sp-done-label]");
      if (label) label.textContent = done.open ? "Hide the done items" : "Show the done items";
    }
    if (!write) return;
    const next = new URLSearchParams(location.search);
    const put = (key, value) => (value ? next.set(key, value) : next.delete(key));
    put("status", state.classes.join(","));
    put("section", state.sections.join(","));
    put("done", done && done.open ? "1" : "");
    const search = next.toString();
    try {
      history.replaceState(null, "", location.pathname + (search ? "?" + search : "") + location.hash);
    } catch {}
  };
  const toggle = (list, value) => (list.includes(value) ? list.filter((each) => each !== value) : list.concat(value));
  board.addEventListener("click", (event) => {
    const chip = event.target.closest("button");
    if (!chip) return;
    if (chip.dataset.spClass) state.classes = toggle(state.classes, chip.dataset.spClass);
    else if (chip.dataset.spSection) state.sections = toggle(state.sections, chip.dataset.spSection);
    else if (chip.hasAttribute("data-sp-clear")) {
      state.classes = [];
      state.sections = [];
    } else return;
    apply(true);
  });
  if (done) done.addEventListener("toggle", () => apply(true));
  apply(false);
}
`;
/** This function renders the complete status page from the data of `status.json`. */
function renderStatusPage(data, options) {
	const lead = statusLead(data);
	const main = `<h1>Status</h1><p class="sp-lead">${escapeAttribute(lead)}</p><p class="sp-small sp-muted">The build reads the roadmap file and GitHub again after each commit and on a schedule.</p>` + measures(data) + changelog(data) + (data.source.roadmap ? openWork(data) : "") + pullRequests(data) + issues(data);
	return pageShell({
		title: "Status",
		description: lead,
		current: "status",
		main,
		script: STATUS_SCRIPT
	}, options);
}

/**
* The `site-pages build` command. It reads the sources. Then it writes the JSON data and the two
* standalone pages into the built output folder of a site.
*/
/** An error in the command line. The CLI shows the help and exits with code 2. */
var UsageError = class extends Error {};
function write(file, content, files) {
	mkdirSync(dirname(file), { recursive: true });
	writeFileSync(file, content);
	files.push(file);
}
/**
* This function reads the sources and writes `data/releases.json`, `data/status.json`,
* `releases/index.html` and `status/index.html` into the output folder. When the output folder has a
* `kpi.json`, the status data and the status page show it. When the output folder has a `reference.json`,
* the function also writes `data/reference.json` and `reference/index.html`, and each page links the reference.
*
* @throws ReleaseDataError, RoadmapParseError, KpiError or ReferenceDataError when a source on disk is not correct
*/
async function build(options) {
	const { repoDir, repository, warn = () => {} } = options;
	const now = options.now ?? (/* @__PURE__ */ new Date()).toISOString();
	const commit = options.commit === void 0 ? headCommit(repoDir) : options.commit;
	const [owner = "", repo = ""] = repository.split("/");
	const out = isAbsolute(options.out) ? options.out : resolve(repoDir, options.out);
	const fetcher = options.fetch ? { fetch: options.fetch } : {};
	const changelogs = readChangelogs(repoDir, options.changesets);
	const reading = changelogs.length === 0 ? void 0 : changelogReading(changelogs, readChangelogFrom(repoDir));
	const problem = reading === void 0 ? null : changelogGateProblem(reading);
	if (problem !== null) throw new ReleaseDataError(problem);
	if (reading !== void 0 && reading.from === null && reading.faults.length > 0) warn(`${reading.faults.length} of ${reading.sections} version sections of the changelogs break the rules of a changelog section. The build does not fail, because package.json has no field sitePages.changelogFrom.`);
	const releases = await readReleases({
		repoDir,
		repository,
		token: options.token,
		changesets: options.changesets,
		packages: options.packages,
		group: options.group,
		ref: commit ?? void 0,
		now,
		warn,
		...fetcher
	});
	const kpiPath = join(out, KPI_FILE);
	const kpi = existsSync(kpiPath) ? readKpi(readFileSync(kpiPath, "utf8"), Date.parse(now)) : void 0;
	const referencePath = join(out, REFERENCE_FILE);
	const reference = existsSync(referencePath) ? readReference(readFileSync(referencePath, "utf8")) : void 0;
	const status = {
		...await readStatusBoard({
			repoDir,
			roadmap: options.roadmap ?? null,
			owner,
			repo,
			token: options.token,
			commit,
			generatedAt: now,
			...fetcher
		}),
		...kpi === void 0 ? {} : { kpi },
		...reading === void 0 ? {} : { changelog: reading }
	};
	if (!status.github.available) warn(`the status page has no GitHub data: ${status.github.reason ?? "no reason"}.`);
	const files = [];
	write(join(out, "data", "releases.json"), `${JSON.stringify(releases, null, 2)}\n`, files);
	write(join(out, "data", "status.json"), `${JSON.stringify(status, null, 2)}\n`, files);
	if (reference !== void 0) write(join(out, "data", "reference.json"), `${JSON.stringify(reference, null, 2)}\n`, files);
	if (!options.dataOnly) {
		const page = {
			repository,
			base: options.base,
			siteName: options.siteName,
			extraCss: options.css ? readFileSync(isAbsolute(options.css) ? options.css : resolve(repoDir, options.css), "utf8") : void 0,
			generatedAt: now,
			commit,
			reference: reference !== void 0
		};
		write(join(out, "releases", "index.html"), renderReleasesPage(releases, page), files);
		write(join(out, "status", "index.html"), renderStatusPage(status, page), files);
		if (reference !== void 0) write(join(out, "reference", "index.html"), renderReferencePage(reference, page), files);
	}
	return {
		files,
		releases,
		status,
		...reference === void 0 ? {} : { reference }
	};
}
/** The help of the CLI. */
const HELP = `Usage: site-pages build --out <dir> [options]

Writes <out>/data/releases.json, <out>/data/status.json, <out>/releases/index.html
and <out>/status/index.html. Start it in the repository, after the build of the site.
When <out>/reference.json exists ("api-report model --out <out>/reference.json" writes
it), it also writes <out>/data/reference.json and <out>/reference/index.html.

Options:
  --out <dir>           The built output folder of the site (necessary)
  --repo <owner/name>   The GitHub repository (default: $GITHUB_REPOSITORY, else the remote "origin")
  --base </name/>       The path of the site home (default: "/<name>/", or "/" for <owner>.github.io)
  --roadmap <file>      The roadmap file (default: none, the status page has only the GitHub part)
  --packages <names>    npm names or a @scope, separated by commas, for the npm dates
  --changesets <glob>   The changelog files (default: packages/*/CHANGELOG.md, else CHANGELOG.md)
  --group <name>        The npm name of the package whose changelog gives the versions
  --token <token>       A GitHub token with read access (default: $GITHUB_TOKEN)
  --css <file>          A CSS file for the pages, after the default CSS
  --site-name <name>    The name of the site in the header (default: the repository name)
  --data-only           Write only the JSON data, not the pages
  -h, --help            Show this help

Usage: site-pages check (--out <dir> | --url <url>) [options]

Opens the pages of the site in a headless Chromium at phone and desktop widths. Start
"site-pages check --help" for its options.

Usage: site-pages freshness --stamps <file> [options]

Examine the data stamps of the measured pages of a site. See
"site-pages freshness --help" for its options.

Usage: site-pages config

Read the site config of a repository for a workflow. See "site-pages config --help".
`;
/**
* The help of the commands that `HELP` does not name. The type of `HELP` is its text, so a new line there breaks the
* public API.
*/
const MORE_HELP = `
Usage: site-pages nav (--out <dir> | --url <url>) [options]

Follow the links of the site from its home page in a headless Chromium. See
"site-pages nav --help" for its options.

Usage: site-pages bar --out <dir> [options]

Write the shared site bar into each HTML page. See "site-pages bar --help" for its options.

Usage: site-pages cue --out <dir>

Give each code block of each HTML page the scroll cue. See "site-pages cue --help".
`;
/**
* This function reads the command line into the options of `build`.
*
* @throws UsageError when the command line is not correct
*/
function parseBuildArgs(argv, io) {
	let parsed;
	try {
		parsed = parseCommandLine(argv);
	} catch (error) {
		throw new UsageError(error instanceof Error ? error.message : String(error));
	}
	const { values, positionals } = parsed;
	if (values.help) return "help";
	if (positionals[0] !== "build" || positionals.length > 1) throw new UsageError(positionals.length === 0 ? "no command was given" : `unknown command: ${positionals.join(" ")}`);
	if (!values.out) throw new UsageError("--out is necessary");
	const repository = values.repo || io.env["GITHUB_REPOSITORY"] || originRepository(io.cwd) || "";
	if (!/^[\w.-]+\/[\w.-]+$/.test(repository)) throw new UsageError(repository ? `--repo must be "owner/name", not "${repository}"` : "give --repo <owner/name> or set GITHUB_REPOSITORY");
	const name = repository.split("/")[1] ?? "";
	const base = sitePathOf(values.base ?? (/\.github\.io$/i.test(name) ? "/" : name));
	const packages = (values.packages ?? []).flatMap((entry) => entry.split(",")).map((entry) => entry.trim()).filter(Boolean);
	const changesets = values.changesets;
	return {
		repoDir: io.cwd,
		repository,
		out: values.out,
		base,
		roadmap: values.roadmap,
		packages,
		changesets,
		group: values.group,
		token: values.token || io.env["GITHUB_TOKEN"] || void 0,
		css: values.css,
		siteName: values["site-name"],
		dataOnly: values["data-only"] === true
	};
}
function parseCommandLine(argv) {
	return parseArgs({
		args: [...argv],
		allowPositionals: true,
		strict: true,
		options: {
			out: { type: "string" },
			repo: { type: "string" },
			base: { type: "string" },
			roadmap: { type: "string" },
			packages: {
				type: "string",
				multiple: true
			},
			changesets: { type: "string" },
			group: { type: "string" },
			token: { type: "string" },
			css: { type: "string" },
			"site-name": { type: "string" },
			"data-only": { type: "boolean" },
			help: {
				type: "boolean",
				short: "h"
			}
		}
	});
}
/**
* This function starts the CLI and gives the exit code. The code is 0 after a build, 1 when a
* source is not correct, and 2 for an incorrect command line.
*/
async function runCli(argv, io) {
	let options;
	try {
		options = parseBuildArgs(argv, io);
	} catch (error) {
		if (!(error instanceof UsageError)) throw error;
		io.stderr(`site-pages: ${error.message}\n\n${HELP}${MORE_HELP}`);
		return 2;
	}
	if (options === "help") {
		io.stdout(`${HELP}${MORE_HELP}`);
		return 0;
	}
	try {
		const result = await build({
			...options,
			warn: (message) => io.stderr(`site-pages: ${message}\n`),
			...io.fetch ? { fetch: io.fetch } : {},
			...io.now ? { now: io.now } : {}
		});
		const open = result.status.items.filter((item) => item.statusClass !== "done").length;
		const github = result.status.github.available ? `${countOf(result.status.pullRequests.length, "open pull request")} and ${countOf(result.status.issues.length, "open issue")}` : "no GitHub data";
		io.stdout(`site-pages: ${countOf(result.releases.length, "release")}, ${countOf(result.status.items.length, "roadmap item")} (${open} open), ${github}.\n` + result.files.map((file) => `  ${file}\n`).join(""));
		return 0;
	} catch (error) {
		if (error instanceof ReleaseDataError || error instanceof RoadmapParseError || error instanceof KpiError || error instanceof ReferenceDataError || error?.code === "ENOENT") {
			io.stderr(`site-pages: ${error.message}\n`);
			return 1;
		}
		throw error;
	}
}

/** The signals that end this process and that a program can handle. No program can handle `SIGKILL`. */
const END_SIGNALS = [
	"SIGINT",
	"SIGTERM",
	"SIGHUP"
];
/** The ends that wait for the end of this process. */
const ends = /* @__PURE__ */ new Set();
const runEnds = () => {
	for (const end of [...ends]) end();
};
const onSignal = (signal) => {
	runEnds();
	unwatch();
	if (process.listenerCount(signal) === 0) process.kill(process.pid, signal);
};
const watch$1 = () => {
	process.on("exit", runEnds);
	for (const signal of END_SIGNALS) process.on(signal, onSignal);
};
const unwatch = () => {
	process.off("exit", runEnds);
	for (const signal of END_SIGNALS) process.off(signal, onSignal);
};
/**
* This function calls `end` one time when this process ends: by an uncaught error, by `process.exit`, or by a signal of
* `END_SIGNALS`. The end is synchronous, because Node.js waits for no promise at the end of a process.
*
* @returns a function that takes `end` away, for a program that stopped before
*/
function atProcessEnd(end) {
	const entry = () => {
		take();
		end();
	};
	const take = () => {
		if (ends.delete(entry) && ends.size === 0) unwatch();
	};
	if (ends.size === 0) watch$1();
	ends.add(entry);
	return take;
}
/** This function tells if a started program still operates. A program that did not start has no process id. */
const lives = (child) => child.pid !== void 0 && child.exitCode === null && child.signalCode === null;
/** This function waits for the exit of a program, at most `ms`. It leaves no timer, so it does not delay the end of this process. */
async function exitIn(child, ms) {
	if (!lives(child)) return;
	await new Promise((resolve) => {
		const done = () => {
			clearTimeout(timer);
			child.off("exit", done);
			resolve();
		};
		const timer = setTimeout(done, ms);
		child.once("exit", done);
	});
}
/** The time that a program gets to stop after `SIGTERM`, in milliseconds. */
const STOP_WAIT_MS = 5e3;
/**
* This function stops a started program. It sends `SIGTERM`, and after `waitMs` it sends `SIGKILL`, which no program can refuse.
*/
async function stopChild(child, waitMs = STOP_WAIT_MS) {
	if (!lives(child)) return;
	child.kill();
	await exitIn(child, waitMs);
	if (!lives(child)) return;
	child.kill("SIGKILL");
	await exitIn(child, 2e3);
}

/**
* A small client of the Chrome DevTools protocol for the `check` command. It starts a Chromium
* browser (Chrome, Edge or the Chromium of Playwright) in headless mode and drives one page. It
* uses only Node.js, so the check needs no package install.
*/
/** The paths that `findBrowser` examines after the option and the Playwright folder. */
function systemBrowsers(platform, env) {
	if (platform === "win32") return [
		env["PROGRAMFILES"],
		env["PROGRAMFILES(X86)"],
		env["LOCALAPPDATA"]
	].filter((root) => !!root).flatMap((root) => [join(root, "Google/Chrome/Application/chrome.exe"), join(root, "Microsoft/Edge/Application/msedge.exe")]);
	if (platform === "darwin") return [
		"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
		"/Applications/Chromium.app/Contents/MacOS/Chromium",
		"/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"
	];
	const names = [
		"google-chrome",
		"google-chrome-stable",
		"chromium",
		"chromium-browser",
		"microsoft-edge"
	];
	const dirs = (env["PATH"] ?? "").split(delimiter).filter(Boolean);
	return names.flatMap((name) => dirs.map((dir) => join(dir, name)));
}
/** The Chromium of the newest `chromium-<n>` folder of Playwright, or undefined. */
function playwrightChromium(platform, env) {
	const root = env["PLAYWRIGHT_BROWSERS_PATH"] || (platform === "win32" ? join(env["LOCALAPPDATA"] ?? homedir(), "ms-playwright") : platform === "darwin" ? join(homedir(), "Library/Caches/ms-playwright") : join(homedir(), ".cache/ms-playwright"));
	if (!existsSync(root)) return void 0;
	const builds = readdirSync(root).map((name) => /^chromium-(\d+)$/.exec(name)).filter((match) => match !== null).sort((a, b) => Number(b[1]) - Number(a[1]));
	for (const [folder] of builds) for (const sub of readdirSync(join(root, folder))) {
		const found = (platform === "win32" ? [join(root, folder, sub, "chrome.exe")] : platform === "darwin" ? [join(root, folder, sub, "Chromium.app/Contents/MacOS/Chromium"), join(root, folder, sub, "Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing")] : [join(root, folder, sub, "chrome")]).find((file) => existsSync(file));
		if (found) return found;
	}
}
/**
* This function finds a Chromium browser. It examines the given path, then `$SITE_CHECK_BROWSER`,
* then the newest Chromium of Playwright, then a Chrome or an Edge of the system.
*
* @returns the path of the executable, or undefined when there is none
*/
function findBrowser(given, env = process.env, platform = process.platform) {
	const named = given || env["SITE_CHECK_BROWSER"];
	if (named) return named;
	return playwrightChromium(platform, env) ?? systemBrowsers(platform, env).find((file) => existsSync(file));
}
/**
* The default time limit of one call of the DevTools protocol, in milliseconds. A call with no reply in this time fails.
* Thus a hung page fails its view, and the job limit does not stop the check.
*/
const CALL_LIMIT_MS = 6e4;
/** This error tells that a call of the DevTools protocol got no reply in its time limit. The page can be hung. */
var NoReplyError = class extends Error {};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** The default wait for the DevTools port of a started browser, in milliseconds. */
const LAUNCH_WAIT_MS = 3e4;
/**
* This function gives the one wait of a browser launch, in milliseconds. It reads `$SITE_CHECK_LAUNCH_MS` when the value is a
* positive whole number, and else it gives `LAUNCH_WAIT_MS`. A busy runner sets a longer wait with this variable.
*/
function launchWaitMs(env = process.env) {
	const text = env["SITE_CHECK_LAUNCH_MS"]?.trim() ?? "";
	const value = /^\d+$/.test(text) ? Number(text) : 0;
	return Number.isSafeInteger(value) && value > 0 ? value : LAUNCH_WAIT_MS;
}
/** The line that Chromium writes when it cannot open its DevTools port. It then stays alive with no port, so no wait helps. */
const NO_PORT_LINE = /cannot start http server for devtools/i;
/** This error tells that a started browser wrote no DevTools port in the wait. A busy machine can cause it, so `launch` tries once more. */
var NoPortError = class extends Error {};
/**
* This function starts the browser in headless mode with a new profile, and connects to its page.
* The browser picks a free port, so two checks can run at the same time.
*
* The wait for the DevTools port is `timeoutMs`, and by default the one setting of `launchWaitMs`. When the browser writes no
* port in the wait, this function stops it, makes a new profile folder, and starts the browser one more time. A second start
* with no port fails. A browser that stops or does not start fails at once, with no new try. A browser that writes that it
* cannot open its port ends the wait at once. Each error has the last lines that the browser wrote to its standard error.
*
* Each call of the page gets no more than `callMs` for its reply (see `CALL_LIMIT_MS`).
*
* The browser also stops when this process ends with no call of `close`: by an uncaught error, by `process.exit` or by a signal.
* Only a `SIGKILL` of this process can leave the browser.
*
* @throws Error when the browser does not start in `timeoutMs`, also after the second start
*/
async function launch(executable, timeoutMs = launchWaitMs(), callMs = CALL_LIMIT_MS) {
	try {
		return await launchOnce(executable, timeoutMs, callMs);
	} catch (error) {
		if (!(error instanceof NoPortError)) throw error;
		process.stderr.write(`site-pages check: ${error.message}, so the check starts the browser one more time with a new profile\n`);
		return launchOnce(executable, timeoutMs, callMs);
	}
}
async function launchOnce(executable, timeoutMs, callMs) {
	const profile = mkdtempSync(join(tmpdir(), "site-check-"));
	const args = [
		"--headless=new",
		"--remote-debugging-port=0",
		`--user-data-dir=${profile}`,
		"--no-first-run",
		"--no-default-browser-check",
		"--disable-gpu",
		"--enable-unsafe-swiftshader",
		"--disable-extensions",
		"--disable-background-networking",
		"--disable-sync",
		"--hide-scrollbars",
		"--mute-audio",
		...process.platform === "linux" ? ["--no-sandbox"] : [],
		"about:blank"
	];
	const child = spawn(executable, args, { stdio: [
		"ignore",
		"ignore",
		"pipe"
	] });
	let exited;
	let output = "";
	child.stderr?.setEncoding("utf8").on("data", (text) => output = (output + text).slice(-2e3));
	const withOutput = (message) => output.trim() === "" ? message : `${message}. The browser wrote:\n${output.trim()}`;
	child.once("exit", (code, signal) => exited = `the browser stopped (code ${code}, signal ${signal})`);
	child.once("error", (error) => exited = `the browser did not start: ${error.message}`);
	const closed = new Promise((resolve) => child.once("close", resolve));
	const forget = atProcessEnd(() => {
		child.kill("SIGKILL");
		try {
			rmSync(profile, {
				recursive: true,
				force: true,
				maxRetries: 5,
				retryDelay: 100
			});
		} catch {}
	});
	const stop = async () => {
		await stopChild(child);
		forget();
		child.stderr?.destroy();
		try {
			rmSync(profile, {
				recursive: true,
				force: true,
				maxRetries: 10,
				retryDelay: 200
			});
		} catch (error) {
			process.stderr.write(`site-pages check: the browser profile ${profile} stays in the temporary folder: ${error instanceof Error ? error.message : String(error)}\n`);
		}
	};
	try {
		const portFile = join(profile, "DevToolsActivePort");
		const end = Date.now() + timeoutMs;
		let port = "";
		while (port === "") {
			if (exited !== void 0) {
				await Promise.race([closed, sleep(500)]);
				throw new Error(withOutput(`${executable}: ${exited}`));
			}
			if (NO_PORT_LINE.test(output)) throw new NoPortError(withOutput(`${executable}: the browser cannot open its DevTools port`));
			if (Date.now() > end) throw new NoPortError(withOutput(`${executable}: no DevTools port after ${timeoutMs} ms`));
			if (existsSync(portFile)) port = readFileSync(portFile, "utf8").split("\n")[0]?.trim() ?? "";
			if (port === "") await sleep(100);
		}
		let target;
		while (target === void 0) {
			target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((entry) => entry.type === "page");
			if (target === void 0) {
				if (Date.now() > end) throw new Error(`${executable}: no page target after ${timeoutMs} ms`);
				await sleep(100);
			}
		}
		const page = await connect(target.webSocketDebuggerUrl, callMs);
		return {
			page: page.page,
			close: async () => {
				page.close();
				await stop();
			}
		};
	} catch (error) {
		await stop();
		throw error;
	}
}
async function connect(url, callMs) {
	const socket = new WebSocket(url);
	await new Promise((resolve, reject) => {
		socket.addEventListener("open", () => resolve(), { once: true });
		socket.addEventListener("error", () => reject(/* @__PURE__ */ new Error(`no connection to ${url}`)), { once: true });
	});
	let sequence = 0;
	const pending = /* @__PURE__ */ new Map();
	const listeners = /* @__PURE__ */ new Map();
	socket.addEventListener("message", (event) => {
		const message = JSON.parse(String(event.data));
		if (message.id !== void 0) {
			const call = pending.get(message.id);
			pending.delete(message.id);
			if (message.error) call?.reject(new Error(message.error.message));
			else call?.resolve(message.result ?? {});
		} else if (message.method) for (const listener of listeners.get(message.method) ?? []) listener(message.params ?? {});
	});
	socket.addEventListener("close", () => {
		for (const call of pending.values()) call.reject(/* @__PURE__ */ new Error("the browser closed the connection"));
		pending.clear();
	});
	const page = {
		send: (method, params = {}, sessionId) => new Promise((resolve, reject) => {
			const id = ++sequence;
			const timer = setTimeout(() => {
				pending.delete(id);
				reject(new NoReplyError(`the browser did not answer ${method} in ${callMs} ms`));
			}, callMs);
			const done = () => clearTimeout(timer);
			pending.set(id, {
				resolve: (value) => (done(), resolve(value)),
				reject: (error) => (done(), reject(error))
			});
			socket.send(JSON.stringify(sessionId === void 0 ? {
				id,
				method,
				params
			} : {
				id,
				method,
				params,
				sessionId
			}));
		}),
		on: (method, listener) => listeners.set(method, [...listeners.get(method) ?? [], listener]),
		once: (method, ms) => {
			const event = new Promise((resolve, reject) => {
				const timer = setTimeout(() => {
					remove();
					reject(/* @__PURE__ */ new Error(`no ${method} after ${ms} ms`));
				}, ms);
				const listener = (params) => {
					clearTimeout(timer);
					remove();
					resolve(params);
				};
				const remove = () => listeners.set(method, (listeners.get(method) ?? []).filter((entry) => entry !== listener));
				page.on(method, listener);
			});
			event.catch(() => void 0);
			return event;
		},
		evaluate: async (expression) => {
			const reply = await page.send("Runtime.evaluate", {
				expression,
				awaitPromise: true,
				returnByValue: true
			});
			if (reply.exceptionDetails) throw new Error(reply.exceptionDetails.exception?.description ?? reply.exceptionDetails.text ?? "the expression failed");
			return reply.result?.value;
		},
		call: async (source, ...args) => {
			const target = await page.send("Runtime.evaluate", { expression: "globalThis" });
			const reply = await page.send("Runtime.callFunctionOn", {
				functionDeclaration: source,
				objectId: target.result?.objectId,
				arguments: args.map((value) => ({ value })),
				awaitPromise: true,
				returnByValue: true
			});
			if (reply.exceptionDetails) throw new Error(reply.exceptionDetails.exception?.description ?? reply.exceptionDetails.text ?? "the function failed");
			return reply.result?.value;
		}
	};
	return {
		page,
		close: () => socket.close()
	};
}

/** The name of the binding that the check adds to the page. */
const INPUT_BINDING = "__siteCheckInput";
/**
* This function gives the commands of the DevTools protocol for a pointer command, in order. A mouse click is a move, a press
* and a release of the left button. A tap is a start and an end of one touch, and the browser then makes the click.
*/
function inputCalls(command) {
	const { x, y } = command;
	const mouse = (type, extra = {}) => ({
		method: "Input.dispatchMouseEvent",
		params: {
			type,
			x,
			y,
			...extra
		}
	});
	switch (command.kind) {
		case "move": return [mouse("mouseMoved")];
		case "down": return [mouse("mousePressed", {
			button: "left",
			buttons: 1,
			clickCount: 1
		})];
		case "up": return [mouse("mouseReleased", {
			button: "left",
			buttons: 0,
			clickCount: 1
		})];
		case "click": return [
			mouse("mouseMoved"),
			mouse("mousePressed", {
				button: "left",
				buttons: 1,
				clickCount: 1
			}),
			mouse("mouseReleased", {
				button: "left",
				buttons: 0,
				clickCount: 1
			})
		];
		case "tap": return [{
			method: "Input.dispatchTouchEvent",
			params: {
				type: "touchStart",
				touchPoints: [{
					x,
					y,
					id: 0
				}]
			}
		}, {
			method: "Input.dispatchTouchEvent",
			params: {
				type: "touchEnd",
				touchPoints: []
			}
		}];
	}
}
/** This function reads the payload of the binding. It gives undefined for a payload that is not a pointer command. */
function readCommand(payload) {
	if (typeof payload !== "string") return void 0;
	let value;
	try {
		value = JSON.parse(payload);
	} catch {
		return;
	}
	if (typeof value !== "object" || value === null) return void 0;
	const { id, kind, x, y } = value;
	if (typeof id !== "number" || typeof x !== "number" || typeof y !== "number" || !Number.isFinite(x) || !Number.isFinite(y)) return void 0;
	if (kind !== "move" && kind !== "down" && kind !== "up" && kind !== "click" && kind !== "tap") return void 0;
	return {
		id,
		kind,
		x,
		y
	};
}
/**
* This function adds the binding to the page, and sends each pointer command of a probe to the browser.
* It also turns on the focus emulation. Thus the page acts as the page of a window with the focus.
* A click moves the focus, and the events of the focus fire. Call it once for each page, after `Runtime.enable`.
*/
async function enablePointerInput(page) {
	let touch = false;
	await page.send("Runtime.addBinding", { name: INPUT_BINDING });
	await page.send("Emulation.setFocusEmulationEnabled", { enabled: true });
	page.on("Runtime.bindingCalled", (params) => {
		if (params["name"] !== "__siteCheckInput") return;
		const command = readCommand(params["payload"]);
		if (command === void 0) return;
		const contextId = typeof params["executionContextId"] === "number" ? params["executionContextId"] : void 0;
		(async () => {
			let error = null;
			try {
				if (command.kind === "tap" && !touch) {
					touch = true;
					await page.send("Emulation.setTouchEmulationEnabled", {
						enabled: true,
						maxTouchPoints: 1
					});
				}
				for (const call of inputCalls(command)) await page.send(call.method, call.params);
			} catch (cause) {
				error = cause instanceof Error ? cause.message : String(cause);
			}
			const expression = `globalThis.__siteCheckInputDone && globalThis.__siteCheckInputDone(${String(command.id)}, ${JSON.stringify(error)})`;
			await page.send("Runtime.evaluate", {
				expression,
				...contextId === void 0 ? {} : { contextId }
			}).catch(() => void 0);
		})();
	});
	return { reset: async () => {
		if (!touch) return;
		touch = false;
		await page.send("Emulation.setTouchEmulationEnabled", { enabled: false });
	} };
}
/**
* The code of the probe wrapper for the pointer: the objects `mouse` and `touchscreen`.
* A target is a selector, an element or a point `{ x, y }` in CSS pixels. The code scrolls an element to the middle of the screen.
* It fails when another element covers the middle of the element, because then a person cannot press it.
*/
const POINTER_API = `
  const __waits = new Map();
  let __sequence = 0;
  globalThis.__siteCheckInputDone = (id, error) => { const wait = __waits.get(id); __waits.delete(id); if (wait) { if (error) wait.reject(new Error(error)); else wait.resolve(); } };
  const __send = (kind, x, y) => {
    if (typeof globalThis.${INPUT_BINDING} !== "function") return Promise.reject(new Error("this page has no trusted pointer input"));
    return new Promise((resolve, reject) => {
      const id = ++__sequence;
      __waits.set(id, { resolve, reject });
      globalThis.${INPUT_BINDING}(JSON.stringify({ id, kind, x, y }));
    });
  };
  const __deepHit = (x, y) => { let hit = document.elementFromPoint(x, y); while (hit && hit.shadowRoot) { const inner = hit.shadowRoot.elementFromPoint(x, y); if (!inner || inner === hit) break; hit = inner; } return hit; };
  const __name = (e) => e ? e.tagName.toLowerCase() + (e.id ? "#" + e.id : "") + (typeof e.className === "string" && e.className.trim() ? "." + e.className.trim().split(/\\s+/).slice(0, 3).join(".") : "") : "nothing";
  const __point = (target) => {
    if (target && typeof target === "object" && !(target instanceof Element)) {
      if (typeof target.x !== "number" || typeof target.y !== "number") throw new Error("a point needs the numbers x and y");
      return { x: target.x, y: target.y };
    }
    const el = __el(target);
    el.scrollIntoView({ block: "center", inline: "center" });
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) throw new Error("the element has no size: " + __name(el));
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    const hit = __deepHit(x, y);
    if (hit !== el && !el.contains(hit)) throw new Error("a person cannot press " + __name(el) + ": " + __name(hit) + " covers its middle");
    return { x, y };
  };
  const mouse = {
    move: (target) => { const p = __point(target); return __send("move", p.x, p.y); },
    down: (target) => { const p = __point(target); return __send("down", p.x, p.y); },
    up: (target) => { const p = __point(target); return __send("up", p.x, p.y); },
    click: (target) => { const p = __point(target); return __send("click", p.x, p.y); },
  };
  const touchscreen = {
    tap: (target) => { const p = __point(target); return __send("tap", p.x, p.y); },
  };`;

/**
* The measurements that the `check` command makes in the page. Each is a string of JavaScript that
* the browser evaluates, so the code can use only the APIs of the page.
*/
/** The source of a page function that gives the name of an element for a problem: its tag, its id and at most 3 classes. */
const ELEMENT_NAME = `(e) => e.tagName.toLowerCase() + (e.id ? "#" + e.id : "") + (typeof e.className === "string" && e.className.trim() ? "." + e.className.trim().split(/\\s+/).slice(0, 3).join(".") : "")`;
/**
* This expression measures the page. An element counts as past the edge when its right side is
* more than half a pixel past the width of the document. These elements do not count:
* - an element in a container that scrolls or clips (`overflow-x` other than `visible`, below `body`),
* - an element of zero size, a hidden element, or a fixed element that is fully past the edge (a closed drawer),
* - an element in a fixed element, or that fixed element itself, with no text and no image past the edge. The screen cuts only an empty part of the box,
* - an element in `.sr`, `.sr-only`, `.visually-hidden` or `.skip` (text for screen readers and skip links),
* - an element in a `pre`, other than the `pre` itself.
* Of a chain of elements past the edge, only the outermost one counts.
*
* `past` skips each element in a container that scrolls or clips, so `cut` examines those containers.
* A box is the nearest element around a text, below `body`, with `overflow-x` other than `visible`. Its content is wider
* than the box by more than 1 px. An element with `overflow-x: clip` is always a box, because it can report no overflow.
* The text counts when a line of it ends more than 1 px past the right edge of the box.
*
* A box that scrolls counts only for text in a table (`table`, `role="table"` or `role="grid"`) or in a code block (`pre`).
* A hex view, a row of tabs and a carousel in such a box are meant to scroll, and they do not count.
* A box that clips counts for each text, because a visitor cannot reach that text. These texts do not count:
* - a text in a box with `text-overflow` other than `clip` (a person chose the ellipsis),
* - a text in an element with `data-overflow-ok`, or in that element itself (a person chose the overflow),
* - a text in a box that scrolls with the class `scroll-cue`, and with an animation or a background image for its shade,
* - a text in `.sr`, `.sr-only`, `.visually-hidden`, `.skip`, `[aria-hidden="true"]`, `select`, `textarea` or `svg`,
* - a text in a fixed element, which the box does not clip,
* - a text that is not visible, or with an element around it of 1 px or less or with `opacity: 0`.
* Only the first text of a box counts. An element with no text does not count. Vertical overflow does not count.
*/
const MEASURE = `(() => {
  const root = document.documentElement;
  const w = root.clientWidth;
  const name = ${ELEMENT_NAME};
  const inScroller = (e) => {
    for (let p = e.parentElement; p && p !== document.body && p !== root; p = p.parentElement) {
      if (getComputedStyle(p).overflowX !== "visible") return true;
    }
    return false;
  };
  const inFixed = (e) => {
    for (let p = e; p && p !== document.body && p !== root; p = p.parentElement) {
      if (getComputedStyle(p).position === "fixed") return true;
    }
    return false;
  };
  const contentPast = (e) => {
    for (const m of e.querySelectorAll("img,svg,canvas,video")) if (m.getBoundingClientRect().right > w + 0.5) return true;
    const walker = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    while (walker.nextNode()) {
      if (walker.currentNode.textContent.trim() === "") continue;
      range.selectNodeContents(walker.currentNode);
      for (const b of range.getClientRects()) if (b.width > 0 && b.right > w + 0.5) return true;
    }
    return false;
  };
  const counts = (e) => {
    const r = e.getBoundingClientRect();
    if (r.width === 0 || r.height === 0 || r.right <= w + 0.5) return false;
    if (e.closest(".sr,.sr-only,.visually-hidden,.skip")) return false;
    if (e.closest("pre") && e.tagName !== "PRE") return false;
    const s = getComputedStyle(e);
    if (s.visibility === "hidden" || s.display === "none") return false;
    if (s.position === "fixed" && r.left >= w) return false;
    if (inFixed(e) && !contentPast(e)) return false;
    return !inScroller(e);
  };
  const over = new Set([...document.querySelectorAll("body *")].filter(counts));
  const past = [...over]
    .filter((e) => { for (let p = e.parentElement; p; p = p.parentElement) if (over.has(p)) return false; return true; })
    .map((e) => name(e) + " right=" + Math.round(e.getBoundingClientRect().right));
  const clipped = [...document.querySelectorAll("textarea")]
    .filter((e) => { const s = getComputedStyle(e); return (s.overflowY === "hidden" || s.overflowY === "clip") && e.getBoundingClientRect().height > 0 && e.scrollHeight > e.clientHeight + 1; })
    .map((e) => name(e) + " " + e.scrollHeight + ">" + e.clientHeight);
  const boxOf = (e) => {
    for (let p = e; p && p !== document.body && p !== root; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (s.overflowX === "clip" || (s.overflowX !== "visible" && p.scrollWidth > p.clientWidth + 1)) return p;
      if (s.position === "fixed") return undefined;
    }
    return undefined;
  };
  const shown = (e) => {
    if (e.closest(".sr,.sr-only,.visually-hidden,.skip,[aria-hidden=true],select,textarea,svg")) return false;
    if (getComputedStyle(e).visibility !== "visible") return false;
    for (let p = e; p && p !== root; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (s.opacity === "0") return false;
      if (s.display === "contents") continue;
      const r = p.getBoundingClientRect();
      if (r.width <= 1 || r.height <= 1) return false;
    }
    return true;
  };
  const cueShows = (box) => { const s = getComputedStyle(box); return s.animationName !== "none" || s.backgroundImage !== "none"; };
  const cuts = new Map();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    const e = t.parentElement;
    if (!e || !t.data.trim()) continue;
    const box = boxOf(e);
    if (!box || cuts.has(box)) continue;
    const s = getComputedStyle(box);
    if (s.textOverflow !== "clip") continue;
    const scrolls = s.overflowX === "auto" || s.overflowX === "scroll";
    const table = e.closest("table,[role=table],[role=grid]");
    const code = e.closest("pre");
    const inTable = !!table && box.contains(table);
    const inCode = !inTable && !!code && box.contains(code);
    if (scrolls && !inTable && !inCode) continue;
    const left = box.getBoundingClientRect().left + box.clientLeft;
    range.selectNodeContents(t);
    const end = Math.max(...[...range.getClientRects()].filter((r) => r.width > 0).map((r) => r.right));
    if (end <= left + box.clientWidth + 1) continue;
    const hasCue = scrolls && box.classList.contains("scroll-cue");
    if (e.closest("[data-overflow-ok]") || (hasCue && cueShows(box)) || !shown(e)) continue;
    cuts.set(box, { ...(hasCue ? { deadCue: true } : {}), kind: scrolls ? (inTable ? "table" : "code") : "clip", box: name(box), element: name(scrolls ? (inTable ? table : code) : e), scrollWidth: Math.max(box.scrollWidth, Math.ceil(end - left)), clientWidth: box.clientWidth, text: t.data.trim().replace(/\\s+/g, " ").slice(0, 40) });
  }
  return {
    innerWidth,
    scrollWidth: root.scrollWidth,
    height: Math.max(root.scrollHeight, document.body ? document.body.scrollHeight : 0),
    text: (document.body ? document.body.innerText : "").trim().length,
    past: past.slice(0, 8),
    clipped: clipped.slice(0, 8),
    cut: [...cuts.values()].slice(0, 8),
  };
})()`;
/**
* This function wraps the code of a probe file into an expression. The code is the body of an async
* function with these names:
* - `check(name, ok, detail)` records a check and its detail. The report keeps the detail of each check, also of a passed check,
* - `wait(ms)` waits,
* - `until(fn, ms)` waits until `fn()` gives a true value, at most `ms` (default 5000), and returns the value,
* - `$(selector)` and `$$(selector)` find elements,
* - `type(element, text)` writes the text into an input or a text area, with an `input` event,
* - `click(element)` clicks an element, or the first element of a selector. The click is an event that the script makes: it does not move the focus,
* - `button(within, text)` finds the button with a text in an area, for example `click(button("#presets", "A quote"))`. It fails when the area has no such button,
* - `mouse.move(target)`, `mouse.down(target)`, `mouse.up(target)` and `mouse.click(target)` give trusted mouse input, like the mouse of a person,
* - `touchscreen.tap(target)` gives a trusted tap of one finger. Each of these functions waits until the browser has handled the input.
*   A target is a selector, an element or a point `{ x, y }`. An element that another element covers fails the call.
* An exception stops the probe, and it counts as a failed check.
*/
function probeExpression(code) {
	return `(async () => {
  const __checks = [];
  const __text = (v) => { if (v === undefined) return undefined; if (typeof v === "string") return v; try { return JSON.stringify(v); } catch { return String(v); } };
  const check = (name, ok, detail) => { __checks.push({ name: String(name), ok: !!ok, ...(detail === undefined ? {} : { detail: __text(detail) }) }); return !!ok; };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 5000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) return v; await wait(50); } };
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const __el = (e) => { const el = typeof e === "string" ? document.querySelector(e) : e; if (!el) throw new Error("no element: " + e); return el; };
  const type = (e, text) => { const el = __el(e); el.focus(); el.value = text; el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); };
  const click = (e) => __el(e).click();
  const __words = (s) => s.replace(/\\s+/g, " ").trim();
  const button = (within, text) => {
    const areas = typeof within === "string" ? $$(within) : [__el(within)];
    if (!areas.length) throw new Error("no element: " + within);
    const all = areas.flatMap((area) => [...area.querySelectorAll("button")]);
    const found = all.find((e) => __words(e.textContent) === __words(text));
    if (!found) throw new Error("no button " + JSON.stringify(text) + (typeof within === "string" ? " in " + within : "") + ". The buttons are: " + (all.map((e) => JSON.stringify(__words(e.textContent))).join(", ") || "none"));
    return found;
  };
${POINTER_API}
  try {
    await (async () => {
${code}
    })();
  } catch (e) {
    __checks.push({ name: "the probe runs to its end", ok: false, detail: String((e && e.stack) || e) });
  }
  return __checks;
})()`;
}

/**
* The one reader of a mode field of the site check. A mode field is a field of `sitePages` in the package.json of the working
* folder, with a closed set of values. Its users are the bare error texts (`bareErrors`), the wide-font
* pass (`wideFont`) and the text probe (`textLayout`). The probe of the main element (`mainText`) and the text with no script
* (`noScript`) use it too. The probe of the word null (`nullText`) also uses it.
*/
/**
* This function reads the field `sitePages.<field>` of the package.json in `cwd`. No file, a file that is not JSON, or no field
* gives `fallback`. A value that is not one of `modes` gives an Error.
*/
function readModeField(cwd, field, modes, fallback) {
	let manifest;
	try {
		manifest = JSON.parse(readFileSync(join(cwd, "package.json"), "utf8"));
	} catch {
		return fallback;
	}
	const pages = typeof manifest === "object" && manifest !== null ? manifest.sitePages : void 0;
	const value = typeof pages === "object" && pages !== null ? pages[field] : void 0;
	if (value === void 0) return fallback;
	const words = modes.length === 2 ? modes.join(" or ") : `${modes.slice(0, -1).join(", ")} or ${String(modes.at(-1))}`;
	return modes.includes(value) ? value : /* @__PURE__ */ new Error(`the field sitePages.${field} of package.json must be ${words}, not ${JSON.stringify(value)}`);
}

/**
* The modes and the floor of the text for a reader with no script (`noscript.ts`). The measure needs the package
* `@mark1russell7/text`, and the site audit starts the check from its source with no install. Thus `check.ts` imports only
* this file, and the command `site-pages` gives it the measure.
*
* The mode `report` gives the problems in `noScript` of the view, and the view does not fail. The mode `fail` fails the view, and
* the mode `off` skips the read. The command has the default `report` before the day `NO_SCRIPT_FAILS_FROM`, and `fail` from that
* day. A site chooses its mode with the field `sitePages.noScript` of its package.json, or with `--no-script`.
*/
/** The modes, for the CLI and package.json. */
const NO_SCRIPT_MODES = [
	"fail",
	"report",
	"off"
];
/** The first day, in UTC, on which the command fails such a page. It applies to a site that gives no mode. */
const NO_SCRIPT_FAILS_FROM = "2027-01-15";
/** This function reads the field `sitePages.noScript` of the package.json in `cwd`. No field gives the default of the day `now`. */
function readNoScriptMode(cwd, now = /* @__PURE__ */ new Date()) {
	return readModeField(cwd, "noScript", NO_SCRIPT_MODES, now.toISOString().slice(0, 10) < "2027-01-15" ? "report" : "fail");
}

/**
* The probe of `site-pages check` in TypeScript. A probe source can be TypeScript, so the typecheck of the site examines it.
* The check removes its types before it runs the probe, so a site needs no build step for its probe.
*/
/** A probe file in TypeScript: `.ts`, `.mts` or `.cts`. */
const TYPESCRIPT_PROBE = /\.[cm]?ts$/i;
/**
* This function gives the JavaScript of a probe in TypeScript. It removes the types, and the line `export {};` that makes the
* file a module for the typecheck. Each line stays at its position, so the line of an error is the line of the source. Syntax
* that is not only types (an `enum`, a `namespace`) causes an error.
*/
function probeScript(source) {
	return stripTypeScriptTypes(source, { mode: "strip" }).replace(/^export \{\s*\};?[ \t]*$/m, "");
}

/**
* The header of the home page that the service worker of the offline shell gives in place of a page that it does not keep.
* The gate `site-pages check --offline` reads it. Thus a page of the check that the worker does not keep fails.
*
* This file is in the folder of the check, because the site-pages action starts the check from a sparse checkout of this folder.
*/
const FALLBACK_HEADER = "x-site-offline";

/** Each check of the two commands. Each problem of a command names one of these ids. */
const CHECKS = {
	"page-opens": { title: "The page does not open, or the browser does not answer." },
	island: { title: "An island of the page does not start." },
	width: { title: "The page is wider than the screen, or a box cuts its content." },
	"width-390": {
		title: "The page is wider than a common phone, or a box cuts its content there.",
		failsFrom: "2027-01-25"
	},
	"text-shown": { title: "The page shows no text." },
	"text-layout": { title: "A text is past the left edge, on a text, or cut." },
	"main-text": { title: "The page shows no main element, or its main element shows no text." },
	"no-script": { title: "The HTML of the page has no h1 or too little text for a reader with no script." },
	labels: { title: "The label of a control leaves out its visible text." },
	contrast: { title: "A text has too little contrast to its background." },
	"one-bar": { title: "The page has no bar at its top, or more than one." },
	"null-text": { title: "The page shows the word null or undefined." },
	"first-screen": { title: "The count of the first screen failed." },
	probe: { title: "A check of the probe of the site failed." },
	"bare-errors": { title: "The page shows an error text outside an error view." },
	"wide-font": { title: "The page fits only by the width of its fonts." },
	offline: { title: "The service worker does not keep the page." },
	exception: { title: "The page has an exception that no code catches." },
	"console-error": { title: "The page writes a console error." },
	security: { title: "The browser refuses a part of the page by a security rule." },
	"request-failed": { title: "A request of the page failed." },
	"http-status": { title: "A request of the page gets an error status." },
	"nav-reach": { title: "No chain of links from home reaches a page of the sitemap." },
	"nav-clicks": { title: "A page is too many clicks from home." },
	"nav-status": { title: "A link goes to a page with an error status." },
	"nav-home": { title: "A page shows no link back to home." },
	"nav-bar": { title: "A page has no site bar." },
	"nav-bar-repeat": { title: "The header of a page repeats a link of the site bar." },
	"nav-new-tab": { title: "A link of the site opens a new tab." },
	"nav-click": { title: "A click on a link does not show its page." },
	"nav-depth": {
		title: "At one of the two widths, a page is too many clicks from home, or no link that a reader can open reaches it.",
		failsFrom: "2027-01-18"
	},
	"nav-bar-width": {
		title: "The site bar goes past the right edge of the screen.",
		failsFrom: "2027-01-18"
	},
	"nav-bar-cover": {
		title: "The site bar covers a control of the page, or the page covers a link of the bar.",
		failsFrom: "2027-01-25"
	}
};
/** This function splits findings into the problems that fail the command and the warnings before the day of their check. It gives each text one time. */
function splitFindings(findings, days = {}) {
	const today = days.today ?? (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
	const problems = /* @__PURE__ */ new Set();
	const warnings = /* @__PURE__ */ new Set();
	for (const { id, text } of findings) {
		const { failsFrom } = (days.checks ?? CHECKS)[id];
		if (failsFrom !== void 0 && today < failsFrom) warnings.add(`${text} (a warning: the check ${id} fails from ${failsFrom})`);
		else problems.add(text);
	}
	return {
		problems: [...problems],
		warnings: [...warnings]
	};
}

/**
* The size budgets of `site-pages check`. A budget is a glob of the files of the built site and a limit of the gzip size of each
* file. A file over its limit fails the check. A budget with no file fails too, so a new file name does not escape its limit.
* The code reads the files on disk. It needs no browser.
*/
/**
* This function reads a budget of the form `<glob>=<size>`, for example `assets/index-*.js=280kB`. The size is a number with
* the unit `B`, `kB` (1000 bytes) or `MB` (1000000 bytes). A number with no unit is in kB. A bad entry gives an Error.
*/
function parseBudget(entry) {
	const split = entry.lastIndexOf("=");
	const pattern = entry.slice(0, split).trim();
	const size = /^(\d+(?:\.\d+)?)\s*(B|kB|MB)?$/.exec(entry.slice(split + 1).trim());
	if (split <= 0 || pattern === "" || size === null) return /* @__PURE__ */ new Error(`--budget must be <glob>=<size>, for example assets/*.js=280kB, not "${entry}"`);
	const unit = size[2] === "B" ? 1 : size[2] === "MB" ? 1e6 : 1e3;
	return {
		pattern: pattern.replace(/\\/g, "/").replace(/^\/+/, ""),
		limit: Math.round(Number(size[1]) * unit)
	};
}
/** This function gives a size in bytes as text in kB, with one decimal. */
function kilobytes(bytes) {
	return `${(bytes / 1e3).toFixed(1)} kB`;
}
/** This function measures each file of each budget in the site folder `out`, and gives the result of each budget. */
function checkBudgets(out, budgets) {
	return budgets.map(({ pattern, limit }) => {
		const files = globSync(pattern, { cwd: out }).map((file) => file.replace(/\\/g, "/")).sort().map((file) => {
			const body = readFileSync(join(out, file));
			return {
				file,
				bytes: body.length,
				gzip: gzipSync(body, { level: 9 }).length
			};
		}).sort((a, b) => b.gzip - a.gzip);
		const problems = files.length === 0 ? [`no file of the site matches the budget ${pattern}`] : files.filter((file) => file.gzip > limit).map((file) => `${file.file} is ${kilobytes(file.gzip)} (gzip), over the budget ${pattern} of ${kilobytes(limit)}`);
		return {
			pattern,
			limit,
			files,
			ok: problems.length === 0,
			problems
		};
	});
}
/** This function gives the log line of a budget. */
function budgetLine(result) {
	const largest = result.files[0];
	const size = largest === void 0 ? "no file" : `${kilobytes(largest.gzip)} (gzip) in ${largest.file}`;
	const problems = result.problems.length > 0 ? `\n  - ${result.problems.join("\n  - ")}` : "";
	return `${result.ok ? "PASS" : "FAIL"} budget ${result.pattern}: ${size}, the limit is ${kilobytes(result.limit)}, ${result.files.length} file(s)${problems}`;
}

/**
* The contrast probe of the site check. It finds a text that a visitor cannot read well. The limits are those of WCAG 1.4.3. A
* text needs a contrast of 4.5 to 1 to its background, and a large text needs 3 to 1. The probe reads each scheme, because the
* colors are different.
*
* The probe reads the computed colors, with the opacity of each element around the text. It gives no answer when it cannot know
* the background. Examples are an image, a gradient, a filter and a blend mode. An element out of the flow with no color of its
* own is also an example. `skipped` counts these texts. A test compares the probe with the rule `color-contrast` of axe-core on the same page.
*
* The mode `report`, the default, gives the problems in `contrast` of the view, and the view does not fail. A site turns the
* failure on with the field `sitePages.contrast` of its package.json, or with `--contrast fail`. The mode `off` skips the probe.
*/
/** The modes, for the CLI and package.json. */
const CONTRAST_MODES = [
	"fail",
	"report",
	"off"
];
/** The probe gives at most this number of entries for a view. */
const CONTRAST_LIMIT = 10;
/**
* This page expression gives the `ContrastReading` of the page. It draws each computed color on a canvas of one pixel, so it
* reads each color format of CSS. The text of a control that is off has no limit, as in WCAG. A text with `aria-hidden`
* counts, because a visitor sees it. A text of one letter and a text with no letter and no digit are symbols, so they do not
* count. The script runs in the page, so it has its own form of the formula in `contrast-ratio.ts`. A test compares the two.
*/
const CONTRAST = `(() => {
  const name = ${ELEMENT_NAME};
  const root = document.documentElement;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  const colors = new Map();
  const rgba = (value) => {
    let found = colors.get(value);
    if (found === undefined) {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = "#000";
      context.fillStyle = value;
      context.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
      found = [r, g, b, a / 255];
      colors.set(value, found);
    }
    return found;
  };
  // The color of a layer with the color of the layer below it
  const over = (top, below) => {
    const alpha = top[3] + below[3] * (1 - top[3]);
    if (alpha === 0) return [0, 0, 0, 0];
    const mix = (i) => (top[i] * top[3] + below[i] * below[3] * (1 - top[3])) / alpha;
    return [mix(0), mix(1), mix(2), alpha];
  };
  const fade = (color, opacity) => [color[0], color[1], color[2], color[3] * opacity];
  // What an element adds behind its content. The probe reads each element one time.
  const layers = new Map();
  const layerOf = (e) => {
    let found = layers.get(e);
    if (found === undefined) {
      const s = getComputedStyle(e);
      const painted = ["::before", "::after"].some((which) => {
        const p = getComputedStyle(e, which);
        return p.content !== "none" && p.position !== "static" && (p.backgroundImage !== "none" || rgba(p.backgroundColor)[3] > 0);
      });
      found = {
        color: rgba(s.backgroundColor),
        opacity: Number(s.opacity),
        unknown: s.backgroundImage !== "none" || painted,
        effect: s.filter !== "none" || s.mixBlendMode !== "normal" || (s.backdropFilter ?? "none") !== "none",
        out: s.position === "absolute" || s.position === "fixed" || s.float !== "none",
        hidden: (s.overflow !== "visible" && s.display !== "inline" && (e.clientWidth <= 1 || e.clientHeight <= 1)) || s.clipPath.startsWith("inset(50%"),
      };
      layers.set(e, found);
    }
    return found;
  };
  const isOff = (e) => e.closest(":disabled, [aria-disabled=true], [inert]") !== null || (e.closest("label")?.control?.disabled ?? false);
  // The color of the window behind the page. The system color Canvas follows the color scheme of the root.
  const probe = document.createElement("div");
  probe.style.cssText = "display:none;background-color:Canvas";
  root.append(probe);
  const base = [...rgba(getComputedStyle(probe).backgroundColor).slice(0, 3), 1];
  probe.remove();
  const linear = (channel) => {
    const share = channel / 255;
    return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
  };
  const luminance = (color) => 0.2126 * linear(color[0]) + 0.7152 * linear(color[1]) + 0.0722 * linear(color[2]);
  const hex = (color) => "#" + [0, 1, 2].map((i) => Math.round(color[i]).toString(16).padStart(2, "0")).join("");
  const low = new Map();
  let texts = 0;
  let skipped = 0;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const text = node.nodeValue.replace(/\\s+/g, " ").trim();
    const e = node.parentElement;
    if (text.length < 2 || !/[\\p{L}\\p{N}]/u.test(text) || e === null || e.closest("svg, script, style, noscript, template, option") !== null) continue;
    if (!e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || isOff(e)) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const box = range.getBoundingClientRect();
    if (box.width <= 1 || box.height <= 1) continue;
    const s = getComputedStyle(e);
    let front = rgba(s.webkitTextFillColor ?? s.color);
    let back = [0, 0, 0, 0];
    let known = s.webkitBackgroundClip !== "text" && s.backgroundClip !== "text";
    let shown = true;
    for (let at = e; at !== null; at = at.parentElement) {
      const layer = layerOf(at);
      if (layer.hidden) shown = false;
      if (layer.effect) known = false;
      if (back[3] < 1) {
        if (layer.unknown) known = false;
        front = over(front, layer.color);
        back = over(back, layer.color);
        // The element behind an element that is out of the flow is not always its parent
        if (layer.out && back[3] < 1) known = false;
      }
      if (layer.opacity < 1) {
        front = fade(front, layer.opacity);
        back = fade(back, layer.opacity);
      }
    }
    if (!shown) continue;
    if (!known) {
      skipped += 1;
      continue;
    }
    texts += 1;
    front = over(front, base);
    back = over(back, base);
    const [dark, light] = [luminance(front), luminance(back)].sort((a, b) => a - b);
    const ratio = (light + 0.05) / (dark + 0.05);
    const size = Number.parseFloat(s.fontSize);
    const least = size >= 24 || (size >= 18.66 && Number(s.fontWeight) >= 700) ? 3 : 4.5;
    if (ratio >= least) continue;
    const entry = { element: name(e), text: text.slice(0, 60), color: hex(front), background: hex(back), ratio: Math.floor(ratio * 100) / 100, least };
    const key = [entry.element, entry.color, entry.background, least].join(" ");
    if (!low.has(key)) low.set(key, entry);
  }
  return { low: [...low.values()].sort((a, b) => a.ratio - b.ratio).slice(0, ${String(10)}), texts, skipped };
})()`;
/** This function gives the problems of a reading, each with the way to correct it. */
function contrastProblems(reading) {
	return reading.low.map((low) => `a text has a contrast of ${low.ratio.toFixed(2)} to 1, and the least is ${String(low.least)} to 1: ${low.element} shows "${low.text}" in ${low.color} on ${low.background}. Use a color that is farther from the background.`);
}
/**
* This function reads the mode from the field `sitePages.contrast` of the package.json in `cwd`. No file or no field gives
* `report`. A field with another value gives an Error.
*/
function readContrastMode(cwd) {
	return readModeField(cwd, "contrast", CONTRAST_MODES, "report");
}

/**
* The bar probe of the site check. Each page has one bar at its top: the site bar, the head of the kit or a head of the site. Two
* bars take the first screen of a phone, and a page with none gives no way to the rest of the site. Two bars come when a site
* keeps its own head and the build adds the site bar.
*
* The mode `report`, the default, gives the problem in `oneBar` of the view, and the view does not fail. A site turns the
* failure on with the field `sitePages.oneBar` of its package.json, or with `--one-bar fail`. The mode `off` skips the probe.
*/
/** The modes, for the CLI and package.json. */
const ONE_BAR_MODES = [
	"fail",
	"report",
	"off"
];
/**
* This page expression gives the name of each bar that shows. A bar is the site bar (`data-site-bar`), or a `header` element of
* the page. A `header` in an article, a section, an aside or the main part is not a bar. A bar in a bar is one bar.
*/
const BARS = `(() => {
  const name = ${ELEMENT_NAME};
  const all = [...document.querySelectorAll('[data-site-bar], header, [role="banner"]')].filter((e) =>
    (e.hasAttribute("data-site-bar") || e.closest("main, article, section, aside, dialog, [role=main], [role=dialog]") === null) &&
    e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && e.getBoundingClientRect().height > 1);
  return all.filter((e) => !all.some((other) => other !== e && other.contains(e))).map(name);
})()`;
/** This function gives the problem of the bars of a page, or an empty list for one bar. */
function oneBarProblems(bars) {
	if (bars.length === 1) return [];
	if (bars.length === 0) return ["the page has no bar at its top: no site bar and no header element. Use SiteHead of the React kit, or the site bar."];
	return [`the page has ${String(bars.length)} bars at its top: ${bars.join(", ")}. Keep one: the site bar or the head of the site.`];
}
/**
* This function reads the mode from the field `sitePages.oneBar` of the package.json in `cwd`. No file or no field gives
* `report`. A field with another value gives an Error.
*/
function readOneBarMode(cwd) {
	return readModeField(cwd, "oneBar", ONE_BAR_MODES, "report");
}

/**
* A static file server for the `check` command. It serves a built site folder at the path of the
* site home, as GitHub Pages does. Thus the links of the site work as on the live site.
*/
const TYPES = {
	".html": "text/html; charset=utf-8",
	".js": "text/javascript; charset=utf-8",
	".mjs": "text/javascript; charset=utf-8",
	".css": "text/css; charset=utf-8",
	".json": "application/json; charset=utf-8",
	".svg": "image/svg+xml",
	".png": "image/png",
	".jpg": "image/jpeg",
	".jpeg": "image/jpeg",
	".gif": "image/gif",
	".webp": "image/webp",
	".avif": "image/avif",
	".ico": "image/x-icon",
	".woff": "font/woff",
	".woff2": "font/woff2",
	".ttf": "font/ttf",
	".otf": "font/otf",
	".wasm": "application/wasm",
	".txt": "text/plain; charset=utf-8",
	".md": "text/markdown; charset=utf-8",
	".xml": "application/xml",
	".webmanifest": "application/manifest+json",
	".map": "application/json; charset=utf-8"
};
/**
* This function maps the path of a request to a file of the folder, as GitHub Pages does. A folder
* gives its `index.html`. For a path with no extension, the function also tries `<path>.html`.
*
* @returns the absolute file, or undefined when the path is outside the base or the file is missing
*/
function resolveFile(root, base, pathname) {
	let decoded;
	try {
		decoded = decodeURIComponent(pathname);
	} catch {
		return;
	}
	const home = withEndSlash(base);
	if (decoded === home.slice(0, -1)) decoded = home;
	if (!decoded.startsWith(home)) return void 0;
	const top = resolve(root);
	const file = normalize(join(top, decoded.slice(home.length)));
	if (file !== top && !file.startsWith(top + sep)) return void 0;
	return [
		file,
		join(file, "index.html"),
		`${file}.html`
	].find((candidate) => existsSync(candidate) && statSync(candidate).isFile());
}
/** A header name: the token characters of RFC 9110. */
const HEADER_NAME = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
/**
* This function reads one header of the option `--header`, in the form `name: value`. The name has the token characters of
* RFC 9110. The value is not empty and has no line break.
*
* @returns the name in lower case and the value, or an Error that tells the problem
*/
function parseHeader(entry) {
	const at = entry.indexOf(":");
	const name = at < 0 ? "" : entry.slice(0, at).trim();
	const value = at < 0 ? "" : entry.slice(at + 1).trim();
	if (!HEADER_NAME.test(name) || value === "" || /[\r\n]/.test(value)) return /* @__PURE__ */ new Error(`--header must be <name>: <value>, not "${entry}"`);
	return [name.toLowerCase(), value];
}
/**
* This function reads the headers of the server of `--out` from the field `sitePages.headers` of the `package.json` in `cwd`.
* The field is an object of header names and values. Thus the build config of a site and its check can read one policy.
*
* @returns the headers by name in lower case (none when the file or the field is missing), or an Error that tells the problem
*/
function readHeaders(cwd) {
	let manifest;
	try {
		manifest = JSON.parse(readFileSync(join(cwd, "package.json"), "utf8"));
	} catch {
		return {};
	}
	const pages = typeof manifest === "object" && manifest !== null ? manifest.sitePages : void 0;
	const value = typeof pages === "object" && pages !== null ? pages.headers : void 0;
	if (value === void 0) return {};
	if (typeof value !== "object" || value === null || Array.isArray(value)) return /* @__PURE__ */ new Error(`the field sitePages.headers of package.json must be an object of header names and values, not ${JSON.stringify(value)}`);
	const headers = {};
	for (const [name, text] of Object.entries(value)) {
		const header = typeof text === "string" ? parseHeader(`${name}: ${text}`) : /* @__PURE__ */ new Error("");
		if (header instanceof Error) return /* @__PURE__ */ new Error(`the field sitePages.headers of package.json has a bad header ${JSON.stringify(name)}: ${JSON.stringify(text)}`);
		headers[header[0]] = header[1];
	}
	return headers;
}
/** The types that GitHub Pages sends with gzip. */
const GZIP_TYPES = /^(?:text\/|application\/(?:json|xml|wasm|manifest\+json)|image\/svg\+xml)/;
/**
* This function serves the folder at `base` on a free port of 127.0.0.1. A missing file gives the
* status 404 with the `404.html` of the folder, when it has one. The server adds `headers` to each
* file that it sends, for example the content security policy of the live host.
*/
async function serve(root, base, headers = {}, options = {}) {
	const server = createServer((request, response) => {
		const pathname = new URL(request.url ?? "/", "http://localhost").pathname;
		const home = withEndSlash(base);
		if (pathname === home.slice(0, -1) && home !== "/") {
			response.writeHead(301, { location: home }).end();
			return;
		}
		const file = resolveFile(root, base, pathname);
		const missing = join(resolve(root), "404.html");
		const send = file ?? (existsSync(missing) ? missing : void 0);
		if (send === void 0) {
			response.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end(`404: ${pathname}\n`);
			return;
		}
		const type = TYPES[extname(send).toLowerCase()] ?? "application/octet-stream";
		const gzip = options.asHost === true && GZIP_TYPES.test(type) && /\bgzip\b/.test(String(request.headers["accept-encoding"] ?? ""));
		response.writeHead(file ? 200 : 404, {
			...headers,
			"content-type": type,
			"cache-control": options.asHost === true ? "max-age=600" : "no-store",
			...gzip ? {
				"content-encoding": "gzip",
				vary: "Accept-Encoding"
			} : {}
		});
		const body = createReadStream(send);
		if (gzip) pipeline(body, createGzip(), response, () => void 0);
		else body.pipe(response);
	});
	await new Promise((done, fail) => {
		server.once("error", fail);
		server.listen(0, "127.0.0.1", () => done());
	});
	const address = server.address();
	if (address === null || typeof address === "string") throw new Error("the server has no port");
	return {
		url: `http://127.0.0.1:${address.port}${withEndSlash(base)}`,
		close: () => new Promise((done) => {
			server.close(() => done());
			server.closeAllConnections();
		})
	};
}

/**
* Bare error texts. A page that shows `TypeError: Failed to fetch` gives the user no context, no retry and nothing to copy or
* report. An error view gives all of them. This file finds the texts of an error that a page shows outside an error view.
*
* A script starts in each page before its own scripts (`BARE_ERROR_WATCH`). It watches each text that the page adds or changes,
* also a text that shows for a short time only. `BARE_ERRORS` reads what it found. A repository turns the failure on with the
* field `sitePages.bareErrors` of its package.json, or with `--bare-errors fail`. Until then the check reports the texts only.
*/
/** The modes, for the CLI and package.json. */
const BARE_ERROR_MODES = ["fail", "report"];
/** The most texts that one view records. */
const MAX_BARE_ERRORS = 20;
/**
* The shape of the text of a thrown value, for example `Error: x`, `TypeError: x` or `DOMException: x`. It also matches the
* messages of the browser that a page shows when it puts `error.message` on the screen.
* The name of a thrown value starts with a capital letter, so a name in code (for example `isApiError: x`) does not match.
*/
const BARE_ERROR_SHAPE = String.raw`(?:^|[\s("'\[:])(?:[A-Z][A-Za-z]*)?(?:Error|Exception): \S|Failed to fetch|NetworkError when attempting to fetch|Cannot read propert(?:y|ies) of (?:undefined|null)|is not a function|\[object Object\]|Unexpected token .{1,20} in JSON`;
/** The elements whose text is an example, not a message: code, and the text of a form field. */
const BARE_ERROR_SKIP = "pre, code, kbd, samp, textarea, script, style, template, noscript, [hidden], [aria-hidden=true]";
/** The error views. A text inside one is not bare. */
const ERROR_VIEWS = "otel-error, [data-error-view]";
const KEY = "site-check.bare-errors";
/**
* A script that each page starts before its own scripts. It records each text with the shape of an error that the page adds or
* changes outside an error view. It records the element and the text, at most `MAX_BARE_ERRORS` of them.
*/
const BARE_ERROR_WATCH = `(() => {
  const shape = new RegExp(${JSON.stringify(BARE_ERROR_SHAPE)});
  const skip = ${JSON.stringify(BARE_ERROR_SKIP)};
  const views = ${JSON.stringify(ERROR_VIEWS)};
  const found = [];
  const seen = new Set();
  Object.defineProperty(globalThis, Symbol.for(${JSON.stringify(KEY)}), { value: found });
  const name = (element) => element.tagName.toLowerCase() + (element.id ? "#" + element.id : element.classList.length > 0 ? "." + element.classList[0] : "");
  const look = (node) => {
    const element = node.parentElement;
    if (found.length >= ${20} || !element || element.closest(skip) || element.closest(views)) return;
    const texts = [node.data];
    // The text of the element too, for a message in two nodes. Not when it has code in it: that is an example.
    if (!element.querySelector(skip)) texts.push(element.textContent ?? "");
    const text = texts.map((each) => each.replace(/\\s+/g, " ").trim()).find((each) => shape.test(each));
    if (text === undefined) return;
    const entry = name(element) + ': "' + text.slice(0, 160) + '"';
    if (seen.has(entry)) return;
    seen.add(entry);
    found.push(entry);
  };
  const walk = (root) => {
    if (root.nodeType === 3) return look(root);
    if (root.nodeType !== 1) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) look(node);
  };
  new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === "characterData") look(record.target);
      else for (const node of record.addedNodes) walk(node);
    }
  }).observe(document, { subtree: true, childList: true, characterData: true });
})();`;
/** The expression that gives the texts that `BARE_ERROR_WATCH` found in the page. */
const BARE_ERRORS = `[...(globalThis[Symbol.for(${JSON.stringify(KEY)})] ?? [])]`;
/** The problem of one bare error text. */
function bareErrorProblem(entry) {
	return `an error text with no error view: ${entry}`;
}
/**
* This function reads the mode from the field `sitePages.bareErrors` of the package.json in `cwd`. No file or no field gives
* `report`. A field with another value gives an Error.
*/
function readBareErrorMode(cwd) {
	return readModeField(cwd, "bareErrors", BARE_ERROR_MODES, "report");
}

/**
* The label probe of the site check. It finds a control whose accessible name leaves out its visible text. A visitor who
* speaks the visible words to voice control gets no match for such a control (WCAG 2.5.3, "Label in Name").
*
* The probe is a copy of the rule `label-content-name-mismatch` of axe-core 4.14, because the site check starts with no
* install. A test compares the copy with the real axe-core on the same page.
*
* The mode `report` gives the problems in `labels` of the view, and the view does not fail. The mode `fail` fails the view, and
* the mode `off` skips the probe. The command has the default `report` before the day `LABELS_FAILS_FROM`, and `fail` from that
* day. A site chooses its mode with the field `sitePages.labels` of its package.json, or with `--labels`.
* A control of a package that the site cannot change goes to the accepted list `sitePages.labelsAccept`.
*/
/** The modes, for the CLI and package.json. */
const LABEL_MODES = [
	"fail",
	"report",
	"off"
];
/**
* The first day, in UTC, on which the command fails a page with such a control. It applies to a site that gives no mode.
*
* On 2026-12-28, a read of the 65 public sites at 360 and 1280 px found 21 sites with such a control. The read had at most 6
* pages of each site. The day gives each of them four weeks for its repair.
*/
const LABELS_FAILS_FROM = "2027-01-25";
/** The largest number of controls that the page expression gives. */
const LABEL_LIMIT = 8;
/**
* This function gives a page expression with the `Label` of each control that fails, without the accepted controls.
*
* A control counts when its role takes the name from its content and it has a label. It fails when the words of its
* visible text are not together and in order in the label. A child with `aria-hidden` still counts as visible text.
* These controls do not count, because axe cannot decide them:
* - a control with a check role, for example `switch` or `checkbox`,
* - a control with a text or a label of one letter, or of symbols only.
*
* The copy does not read an icon font, so the name of an icon in the text can give a false problem. `labelsAccept`
* takes such a control.
*/
function labelsExpression(accepted = []) {
	return `(() => {
  const accepted = ${JSON.stringify(accepted.map((entry) => entry.selector))};
  const root = document.documentElement;
  const name = ${ELEMENT_NAME};
  const NAMED_BY_CONTENT = new Set(["button", "checkbox", "gridcell", "link", "menuitem", "menuitemcheckbox", "menuitemradio", "option", "radio", "switch", "tab", "treeitem"]);
  const VALUE_ROLES = new Set(["switch", "checkbox", "radio", "menuitemcheckbox", "menuitemradio"]);
  const roleOf = (e) => {
    const own = (e.getAttribute("role") ?? "").trim().split(/\\s+/)[0].toLowerCase();
    if (own !== "") return own;
    if (e.localName === "button") return "button";
    return (e.localName === "a" || e.localName === "area") && e.hasAttribute("href") ? "link" : "";
  };
  const onScreen = (e) => {
    if (getComputedStyle(e).visibility !== "visible") return false;
    for (let p = e; p && p !== root; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (s.display === "contents") continue;
      if (s.display === "none") return false;
      const r = p.getBoundingClientRect();
      if (r.width <= 1 || r.height <= 1) return false;
    }
    return true;
  };
  const visibleText = (e) => [...e.childNodes].map((c) => {
    if (c.nodeType === 3) return onScreen(e) ? c.nodeValue : "";
    if (c.nodeType !== 1) return "";
    return c.localName === "br" ? " " : visibleText(c);
  }).join("");
  const labelOf = (e) => {
    const ids = (e.getAttribute("aria-labelledby") ?? "").trim().split(/\\s+/).filter((id) => id !== "");
    const named = ids.map((id) => document.getElementById(id)?.textContent ?? "").join(" ").trim();
    return named !== "" ? named : (e.getAttribute("aria-label") ?? "").trim();
  };
  const SYMBOLS = /[\\u1D00-\\u1DFF\\u20A0-\\u20FF\\u2100-\\u27BF\\uE000-\\uF8FF\\p{Extended_Pictographic}\\p{P}]/gu;
  const readable = (text) => {
    const s = text.trim().toLowerCase();
    if (s === "" || s === "aa" || s === "abc" || (s.length === 1 && !/\\d/.test(s))) return false;
    return s.replace(SYMBOLS, " ").trim() !== "";
  };
  const words = (text) => {
    let s = text.toLowerCase().normalize("NFKD");
    for (let last; last !== s;) { last = s; s = s.replace(/\\([^()]*\\)/g, ""); }
    s = s.replace(/[^\\p{L}\\p{N}]/gu, " ").replace(/\\s+/g, " ").trim();
    return [...new Intl.Segmenter(undefined, { granularity: "word" }).segment(s)].map((part) => part.segment.trim()).filter((part) => part !== "");
  };
  const together = (all, some) => {
    for (let i = 0; i + some.length <= all.length; i += 1) if (some.every((word, j) => word === all[i + j])) return true;
    return false;
  };
  const labels = [];
  for (const e of document.querySelectorAll("[aria-label],[aria-labelledby]")) {
    const role = roleOf(e);
    if (!NAMED_BY_CONTENT.has(role) || VALUE_ROLES.has(role) || e.closest("[aria-hidden=true]") || !onScreen(e)) continue;
    const label = labelOf(e);
    const text = visibleText(e).replace(/\\s+/g, " ").trim();
    if (!readable(label) || !readable(text)) continue;
    const textWords = words(text);
    if (textWords.length === 0 || together(words(label), textWords)) continue;
    if (accepted.some((selector) => e.matches(selector))) continue;
    labels.push({ element: name(e), label: label.slice(0, 80), text: text.slice(0, 80) });
  }
  return labels.slice(0, ${String(8)});
})()`;
}
/** This function gives the text of the problem of one control. */
function labelProblem(label) {
	return `a label leaves out the visible text: ${label.element} has the label "${label.label}" and shows "${label.text}". Start the label with the visible text, and put a space between elements.`;
}
/**
* This function reads the mode from the field `sitePages.labels` of the package.json in `cwd`. No file or no field gives the
* default of the day `now`. A field with another value gives an Error.
*/
function readLabelMode(cwd, now = /* @__PURE__ */ new Date()) {
	return readModeField(cwd, "labels", LABEL_MODES, now.toISOString().slice(0, 10) < "2027-01-25" ? "report" : "fail");
}
/**
* This function reads the accepted list from the field `sitePages.labelsAccept` of the package.json in `cwd`. No file or
* no field gives an empty list. An entry with no selector or with no reason gives an Error.
*/
function readAcceptedLabels(cwd) {
	let manifest;
	try {
		manifest = JSON.parse(readFileSync(join(cwd, "package.json"), "utf8"));
	} catch {
		return [];
	}
	const value = manifest?.sitePages?.labelsAccept;
	if (value === void 0) return [];
	const filled = (entry) => typeof entry === "string" && entry.trim() !== "";
	if (!Array.isArray(value) || !value.every((entry) => filled(entry?.selector) && filled(entry?.reason))) return /* @__PURE__ */ new Error("the field sitePages.labelsAccept of package.json must be a list of { \"selector\": \"...\", \"reason\": \"...\" }");
	return value.map(({ selector, reason }) => ({
		selector,
		reason
	}));
}

/**
* The wide-font pass of the site check. A page can fit a phone in the fonts of one computer and not in the fonts of another.
* On 2026-12-03 a site fitted 360 px on Windows. The Linux fonts of CI made it 373 px wide, because of long words in its cards.
* After the measure of a view, the check gives each element of text a wide font. Then it measures the view again. A width
* problem that shows only in the wide font is a page that fits by the width of its font, not by its layout. Each computer
* finds it: the page fails before a computer with wider fonts shows it.
*
* The mode `report` gives the problems in `wideFont` of the view, and the view does not fail. The mode `fail` fails the view, and
* the mode `off` skips the pass. The command has the default `report` before the day `WIDE_FONT_FAILS_FROM`, and `fail` from that
* day. A site chooses its mode with the field `sitePages.wideFont` of its package.json, or with `--wide-font`.
*/
/** The modes, for the CLI and package.json. */
const WIDE_FONT_MODES = [
	"fail",
	"report",
	"off"
];
/**
* The first day, in UTC, on which the command fails a page that fits only by the width of its fonts. It applies to a site that
* gives no mode.
*
* On 2026-12-30, the site check read 64 public sites, and 4 sites had such a page. The day gives each of them time for its repair.
*/
const WIDE_FONT_FAILS_FROM = "2027-01-25";
/**
* The wide fonts, in order. Verdana is on Windows and macOS. DejaVu Sans, of almost the same width, is on most Linux systems,
* also on the runners of GitHub. Both are approximately 10 % wider than Arial.
*/
const WIDE_FONT_FAMILY = "Verdana, \"DejaVu Sans\", \"Bitstream Vera Sans\", sans-serif";
/**
* The fonts that the pass keeps, as a pattern of their names: monospace fonts and icon fonts. A code block keeps its columns,
* and an icon font keeps its ligatures: in a text font, the icon `arrow_forward` is a long word.
*/
const WIDE_FONT_KEEP = "mono|courier|consolas|menlo|icon|symbol|awesome|emoji|glyph";
/**
* This page expression gives each HTML element of the body the wide font, with `!important`, in place of its own font. It keeps
* each element whose computed font matches `WIDE_FONT_KEEP`. It reads each computed font before it changes one. Then it waits
* for the fonts and two frames, and gives the count of the changed elements.
*/
const WIDE_FONT = `(async () => {
  const keep = new RegExp(${JSON.stringify(WIDE_FONT_KEEP)}, "i");
  const body = document.body;
  if (!body) return 0;
  const changed = [body, ...body.querySelectorAll("*")].filter((element) => element instanceof HTMLElement && !keep.test(getComputedStyle(element).fontFamily));
  for (const element of changed) element.style.setProperty("font-family", ${JSON.stringify(WIDE_FONT_FAMILY)}, "important");
  if (document.fonts) await document.fonts.ready;
  await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  return changed.length;
})()`;
/** The problem of one width problem in the wide font. */
function wideFontProblem(problem) {
	return `in a wide font: ${problem}`;
}
/**
* This function reads the mode from the field `sitePages.wideFont` of the package.json in `cwd`. No file or no field gives
* `report` before the day `WIDE_FONT_FAILS_FROM`, and `fail` from that day. A field with another value gives an Error.
*/
function readWideFontMode(cwd, now = /* @__PURE__ */ new Date()) {
	return readModeField(cwd, "wideFont", WIDE_FONT_MODES, now.toISOString().slice(0, 10) < "2027-01-25" ? "report" : "fail");
}

/**
* The probe of the main element of the site check. A page with a header and an empty `<main>` shows text, so the check of the text of
* the page passes. This probe finds such a page, for example when the script of its content did not start.
*
* The mode `report`, the default, gives the problem in `mainText` of the view, and the view does not fail. A site turns the
* failure on with the field `sitePages.mainText` of its package.json, or with `--main-text fail`. The mode `off` skips the probe.
*/
/** The modes, for the CLI and package.json. */
const MAIN_TEXT_MODES = [
	"fail",
	"report",
	"off"
];
/**
* This expression counts the main elements of the page and the characters of their text. An element that the page hides does
* not count, because the browser gives the text of a hidden element too.
*/
const MAIN_TEXT = `(() => {
  const shown = [...document.querySelectorAll('main, [role="main"]')].filter((e) => e.checkVisibility());
  return { shown: shown.length, text: shown.reduce((sum, e) => sum + e.innerText.trim().length, 0) };
})()`;
/** This function gives the problem of the main element of a page: no such element, or one with no text. */
function mainTextProblems({ shown, text }) {
	if (shown === 0) return ["the page shows no main element"];
	return text === 0 ? ["the main element shows no text"] : [];
}
/** This function reads the field `sitePages.mainText` of the package.json in `cwd`. */
function readMainTextMode(cwd) {
	return readModeField(cwd, "mainText", MAIN_TEXT_MODES, "report");
}

/**
* The rule of the words null and undefined in a visible text. The null probe of the site check (`null-text.ts`) and the page probes
* (`../page-probes/null-text.ts`) use this one rule. The file is in this folder, because some workflows get only the folder
* `check` of the package. It has no import, so a browser can load it too.
*/
/** The words that a DOM write of null or undefined shows. A word inside a name (`nullable`, `a.null`, `un-defined`) is not a hit. */
const NULL_WORD = /(?<![\w.$-])(null|undefined)(?![\w-])/;
/** The most characters of the text around a hit in a report. */
const SNIPPET = 60;
/**
* This function gives each line of a visible text that shows the word null or undefined, as a short snippet around the word.
* `allow` lists texts that a page can show, for example a page that explains the class. A line that holds one of them is not a hit.
*/
function nullTexts(text, allow = []) {
	const hits = [];
	for (const raw of text.split(/\r?\n/)) {
		const line = raw.replace(/\s+/g, " ").trim();
		const match = NULL_WORD.exec(line);
		if (match === null || allow.some((part) => line.includes(part))) continue;
		const from = Math.max(0, match.index - SNIPPET / 2);
		hits.push(`${from > 0 ? "…" : ""}${line.slice(from, from + SNIPPET)}${from + SNIPPET < line.length ? "…" : ""}`);
	}
	return hits;
}

/**
* The probe of the text "null" and the text "undefined" of the site check. A write of a null value into a page shows that word, and
* the page still opens, fits and logs nothing. This probe finds the word in the text that a person reads. The rule of the word is
* `NULL_WORD` of `null-word.ts`. The page probes use it too, so this check and a browser test of an app agree.
*
* The word is also correct in many texts, for example "the null hypothesis". So the mode `off` is the default. A site turns the probe
* on with the field `sitePages.nullText` of its package.json, or with `--null-text`. The mode `report` gives the texts in `nullText`
* of the view, and `fail` also fails the view.
*/
/** The modes, for the CLI and package.json. */
const NULL_TEXT_MODES = [
	"fail",
	"report",
	"off"
];
/** The most texts that one view gives. */
const NULL_TEXT_LIMIT = 20;
/** The elements whose text is an example or no text of the page, and the elements that a site marks with `data-null-ok`. */
const NULL_TEXT_SKIP = "pre, code, kbd, samp, script, style, template, noscript, [data-null-ok]";
/**
* This page expression gives each `NullText` of the page, at most `NULL_TEXT_LIMIT`. It also reads each open shadow root, and the value
* and the placeholder of each text field. It does not read a hidden element, a hidden field, a password or an element of
* `NULL_TEXT_SKIP`. An element with `opacity: 0` is hidden too.
*/
const NULL_TEXT = `(() => {
  const word = new RegExp(${JSON.stringify(NULL_WORD.source)});
  const skip = ${JSON.stringify(NULL_TEXT_SKIP)};
  const name = ${ELEMENT_NAME};
  const found = [];
  const look = (e, text) => {
    const line = text.replace(/\\s+/g, " ").trim();
    if (found.length < ${String(20)} && word.test(line)) found.push({ element: name(e), text: line });
  };
  const visit = (e) => {
    if (e.matches(skip)) return;
    const seen = e.checkVisibility({ visibilityProperty: true, opacityProperty: true });
    if (e.localName === "input" || e.localName === "textarea") {
      if (seen && e.type !== "hidden" && e.type !== "password") for (const text of [e.value, e.placeholder]) look(e, text);
      return;
    }
    if (seen) look(e, [...e.childNodes].map((node) => (node.nodeType === 3 ? node.data : " ")).join(""));
    if (e.shadowRoot) for (const child of e.shadowRoot.children) visit(child);
    for (const child of e.children) visit(child);
  };
  visit(document.body);
  return found;
})()`;
/** This function gives the problem of each text, with the way to correct it. */
function nullTextProblems(found) {
	return found.map(({ element, text }) => `the page shows the word null or undefined: ${element} "${nullTexts(text).join(" ")}". Give a text for the empty value, or add data-null-ok to the element.`);
}
/**
* This function reads the mode from the field `sitePages.nullText` of the package.json in `cwd`. No file or no field gives `off`.
* A field with another value gives an Error.
*/
function readNullTextMode(cwd) {
	return readModeField(cwd, "nullText", NULL_TEXT_MODES, "off");
}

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
const PAGE_CLIPS = `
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

/**
* The text probe of the site check. It finds three faults that the width of a page does not show, because the page does not
* scroll for them:
*
* - a text that starts past the left edge of the screen: a page does not scroll to the left,
* - two texts that overlap: for example a badge that goes out of its column onto the text of the next column,
* - a placeholder that its field cuts: the visitor sees only the start of the hint.
*
* The mode `report`, the default, gives the problems in `textLayout` of the view, and the view does not fail. A site turns the
* failure on with the field `sitePages.textLayout` of its package.json, or with `--text-layout fail`. The mode `off` skips the
* probe. A screenshot gate of another package can also evaluate `TEXT_LAYOUT` in its own page.
*/
/** The modes, for the CLI and package.json. */
const TEXT_LAYOUT_MODES = [
	"fail",
	"report",
	"off"
];
/** The largest number of texts of each kind that the page expression gives. */
const TEXT_LAYOUT_LIMIT = 5;
/**
* This page expression gives the `TextLayout` of the page. It reads the boxes of the lines of each text node, also in each open
* shadow root. It cuts each box to the clips of its ancestors (`PAGE_CLIPS`), so the hidden part of a text does not count.
* A hidden text and a text for a screen reader (`.sr`, `.sr-only`, `.visually-hidden`, `.skip`) do not count.
*
* A text counts as past the left edge when a line starts more than 1 px left of the screen. These texts do not count:
* - a text in an element with `data-overflow-ok`, or in a box that a visitor scrolled to the right,
* - a text fully left of the screen, in an absolute, fixed or moved box. A closed drawer and a skip link hide this way.
*
* Two texts overlap when their boxes share more than 2 px on each axis. A box of a line is cut to the height of its font, so
* lines with a small line height do not count. These pairs do not count:
* - two texts of one element, or of an element and an element in it,
* - two texts of different layers. A fixed or sticky box, a dialog and a popover are layers that cover the page on purpose,
* - a text in an element with `data-overlap-ok`,
* - a box fully left of the page or above it.
*
* A placeholder of an `input` counts when its text is more than 1 px wider than the field without its padding. A canvas gives
* the width of the text in the font of the placeholder. The field also counts when it has a value, because the visitor can
* delete the value. These fields do not count:
* - a hidden field, and a type with no placeholder, for example a checkbox,
* - a field with `text-overflow` other than `clip`, or in an element with `data-overflow-ok`.
*/
const TEXT_LAYOUT = `(() => {
  const root = document.documentElement;
  const body = document.body;
  if (!body) return { under: [], overlap: [], placeholder: [] };
  const name = ${ELEMENT_NAME};
  ${PAGE_CLIPS}
  const some = (element, test) => {
    for (let e = element; e; e = parentOf(e)) if (test(e)) return true;
    return false;
  };
  const forReader = (e) => e.matches(".sr,.sr-only,.visually-hidden,.skip");
  const moved = (e) => {
    const style = getComputedStyle(e);
    return style.position === "absolute" || style.position === "fixed" || (style.transform || "none") !== "none" || (style.translate || "none") !== "none";
  };
  const scrolled = (e) => e !== body && e !== root && e.scrollLeft > 0 && /auto|scroll/.test(getComputedStyle(e).overflowX);
  const layerOf = (element) => {
    for (let e = element; e && e !== body && e !== root; e = parentOf(e)) {
      const position = getComputedStyle(e).position;
      if (position === "fixed" || position === "sticky" || e.matches("dialog,[popover]")) return e;
    }
    return null;
  };
  const under = new Map();
  const cutHints = [];
  const boxes = [];
  let ruler;
  const hint = (field) => {
    const words = (field.placeholder || "").trim();
    if (words === "" || !/^(text|search|url|tel|email|password|number)$/.test(field.type) || cutHints.length >= ${String(5)}) return;
    const style = getComputedStyle(field);
    if (!visible(field) || field.clientWidth === 0 || style.textOverflow !== "clip" || some(field, (e) => forReader(e) || e.hasAttribute("data-overflow-ok"))) return;
    ruler ??= document.createElement("canvas").getContext("2d");
    if (!ruler) return;
    const font = getComputedStyle(field, "::placeholder");
    ruler.font = [font.fontStyle, font.fontWeight, font.fontSize, font.fontFamily].join(" ");
    const width = ruler.measureText(words).width + (parseFloat(font.letterSpacing) || 0) * words.length;
    const room = field.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0);
    if (width > room + 1) cutHints.push(name(field) + " " + JSON.stringify(words.slice(0, 30)) + ": " + Math.round(width) + " px of text in " + Math.round(room) + " px");
  };
  const range = document.createRange();
  const text = (node) => {
    const parent = parentOf(node);
    if (!parent || !/\\S/.test(node.data) || /^(script|style|template|noscript)$/.test(parent.localName)) return;
    if (!visible(parent) || some(parent, forReader)) return;
    range.selectNodeContents(node);
    const lines = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
    if (lines.length === 0) return;
    const clip = contentBox(parent);
    const owner = node.parentElement ?? parent;
    const label = name(owner) + " " + JSON.stringify(node.data.trim().replace(/\\s+/g, " ").slice(0, 30));
    const past = lines.filter((r) => r.left < -1 && shows(cut(edge(r), clip)) && (r.right > 0 || !some(parent, moved)));
    if (past.length > 0 && !under.has(owner) && !some(parent, (e) => e.hasAttribute("data-overflow-ok") || scrolled(e))) {
      under.set(owner, label + " from " + Math.round(Math.min(...past.map((r) => r.left))));
    }
    if (some(parent, (e) => e.hasAttribute("data-overlap-ok"))) return;
    const size = parseFloat(getComputedStyle(parent).fontSize) || 0;
    const layer = layerOf(parent);
    for (const r of lines) {
      // The box of a line is taller than its letters. Two lines with a small line height share this room, but no letter.
      const trim = size > 0 ? Math.max(0, (r.bottom - r.top - size) / 2) : 0;
      const box = cut({ left: r.left, top: r.top + trim, right: r.right, bottom: r.bottom - trim }, clip);
      const onPage = box.right + (globalThis.scrollX || 0) > 0 && box.bottom + (globalThis.scrollY || 0) > 0;
      if (onPage && box.right - box.left > 2 && box.bottom - box.top > 2) boxes.push({ ...box, owner, layer, label });
    }
  };
  const walk = (start) => {
    const walker = document.createTreeWalker(start, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.nodeType === Node.TEXT_NODE) text(node);
      else if (node.localName === "input") hint(node);
      else if (node.shadowRoot) walk(node.shadowRoot);
    }
  };
  walk(body);
  boxes.sort((a, b) => a.top - b.top);
  const overlap = [];
  for (let i = 0; i < boxes.length && overlap.length < ${String(5)}; i++) {
    const a = boxes[i];
    for (let j = i + 1; j < boxes.length && boxes[j].top < a.bottom - 2 && overlap.length < ${String(5)}; j++) {
      const b = boxes[j];
      if (a.layer !== b.layer || Math.min(a.right, b.right) - Math.max(a.left, b.left) <= 2 || Math.min(a.bottom, b.bottom) - b.top <= 2) continue;
      if (some(a.owner, (e) => e === b.owner) || some(b.owner, (e) => e === a.owner)) continue;
      overlap.push(a.label + " on " + b.label + " at " + Math.round(Math.max(a.left, b.left)) + "," + Math.round(b.top));
    }
  }
  return { under: [...under.values()].slice(0, ${String(5)}), overlap, placeholder: cutHints };
})()`;
/** This function gives the problems of a `TextLayout`, each with the way to correct it. */
function textLayoutProblems(layout) {
	return [
		...layout.under.map((entry) => `text starts past the left edge of the screen: ${entry}. Move the text into the screen, or add data-overflow-ok to its box.`),
		...layout.overlap.map((entry) => `two texts overlap: ${entry}. Give each text its own space, or add data-overlap-ok to its box.`),
		...(layout.placeholder ?? []).map((entry) => `a field cuts its placeholder: ${entry}. Make the field wider or the words shorter, or add data-overflow-ok to the field.`)
	];
}
/**
* This function reads the mode from the field `sitePages.textLayout` of the package.json in `cwd`. No file or no field gives
* `report`. A field with another value gives an Error.
*/
function readTextLayoutMode(cwd) {
	return readModeField(cwd, "textLayout", TEXT_LAYOUT_MODES, "report");
}

/**
* The check of the `404.html` of a built site. GitHub Pages serves this file for each unknown path. A copy of the
* home page gives each wrong address the title of the home page. It also has no rule for search engines.
*
* The command has the default mode `report` before the day `NOT_FOUND_FAILS_FROM`, and `fail` from that day. A site chooses its
* mode with the field `sitePages.notFound` of its package.json, or with `--not-found`.
*
* The code reads the files on disk. It needs no browser and no npm package.
* The shared actions start the check with no install.
*/
/** The modes, for the CLI and package.json. */
const NOT_FOUND_MODES = [
	"fail",
	"report",
	"off"
];
/**
* The first day, in UTC, on which the command fails a site with such a `404.html`. It applies to a site that gives no mode.
*
* The page that `staticSitePlugin` writes by default has its own title and a `noindex` rule, so it passes on that day.
*/
const NOT_FOUND_FAILS_FROM = "2027-01-25";
/** This function gives the value of an attribute of a tag, or undefined. The value has quotes, or it ends at a space. */
function attribute(tag, name) {
	const match = new RegExp(`\\s${name}=(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, "i").exec(tag);
	return match?.[1] ?? match?.[2] ?? match?.[3];
}
/** This function tells if a page has a `robots` rule with the word `noindex` or `none`. */
function hasNoindex(html) {
	return (html.match(/<meta\s[^<>]*>/gi) ?? []).some((tag) => {
		const words = (attribute(tag, "content") ?? "").toLowerCase().split(",").map((word) => word.trim());
		return attribute(tag, "name")?.toLowerCase() === "robots" && (words.includes("noindex") || words.includes("none"));
	});
}
/** This function gives the text of the first title element of a page, or undefined. */
function titleOf(html) {
	const open = /<title(?:\s[^<>]*)?>/i.exec(html);
	if (open === null) return void 0;
	const start = open.index + open[0].length;
	const end = html.toLowerCase().indexOf("</title", start);
	return end < 0 ? void 0 : html.slice(start, end).trim();
}
/** This function gives the problems of a `404.html`: no `noindex` rule, or the title of the home page. */
function notFoundProblems(html, home) {
	const problems = [];
	if (!hasNoindex(html)) problems.push("404.html has no <meta name=\"robots\" content=\"noindex\" />. A search engine can keep a wrong address.");
	const title = titleOf(html);
	if (title === void 0 || title === "") problems.push("404.html has no title.");
	else if (home !== void 0 && title === titleOf(home)) problems.push(`404.html has the title of the home page: "${title}". Give it a title of its own.`);
	return problems;
}
/** This function reads a file, or gives undefined when the folder does not have it. */
function readPage(file) {
	try {
		return readFileSync(file, "utf8");
	} catch {
		return;
	}
}
/**
* This function examines the `404.html` of the site folder `out`. A site with no `404.html` gives undefined: GitHub Pages then
* shows its own page. The mode `off` also gives undefined.
*/
function checkNotFound(out, mode) {
	if (mode === "off") return void 0;
	const html = readPage(join(out, "404.html"));
	return html === void 0 ? void 0 : {
		mode,
		problems: notFoundProblems(html, readPage(join(out, "index.html")))
	};
}
/**
* This function reads the mode from the field `sitePages.notFound` of the package.json in `cwd`. No file or no field gives the
* default of the day `now`. A field with another value gives an Error.
*/
function readNotFoundMode(cwd, now = /* @__PURE__ */ new Date()) {
	return readModeField(cwd, "notFound", NOT_FOUND_MODES, now.toISOString().slice(0, 10) < "2027-01-25" ? "report" : "fail");
}

function checked$1(name, values) {
	if (values.length === 0) throw new RangeError(`${name}: the list is empty.`);
	for (const v of values) if (Number.isNaN(v)) throw new RangeError(`${name}: the list has a NaN.`);
}
/** A new list with the values from the smallest to the largest. */
function sorted$1(values) {
	return [...values].sort((a, b) => a - b);
}
/**
* The median: the middle value, or the midpoint `(a + b) / 2` of the two middle values. The midpoint is correctly
* rounded. `quantile(values, 0.5)` computes `a + 0.5 * (b - a)`, which can differ from it in the last bit.
*/
function median$1(values) {
	checked$1("median", values);
	const s = sorted$1(values);
	const middle = Math.floor(s.length / 2);
	return s.length % 2 === 1 ? s[middle] : (s[middle - 1] + s[middle]) / 2;
}

function levelOf(name, level) {
	if (!(level > 0 && level < 1)) throw new RangeError(`${name}: the level is more than 0 and less than 1, not ${level}.`);
	return (1 - level) / 2;
}
/** The chance of each count k from 0 to n of X ~ Binomial(n, p), from the logs of the terms. */
function binomialTerms(n, p) {
	if (p === 0) return Array.from({ length: n + 1 }, (_, k) => k === 0 ? 1 : 0);
	if (p === 1) return Array.from({ length: n + 1 }, (_, k) => k === n ? 1 : 0);
	const [logP, logQ] = [Math.log(p), Math.log1p(-p)];
	const terms = [];
	let logChoose = 0;
	for (let k = 0; k <= n; k++) {
		if (k > 0) logChoose += Math.log((n - k + 1) / k);
		terms.push(Math.exp(logChoose + k * logP + (n - k) * logQ));
	}
	return terms;
}
/**
* The distribution-free interval of the median of a sample. It needs no assumption about the shape of the
* distribution. It is x_(k) to x_(n + 1 - k), for the largest k whose two tails each hold (1 - level) / 2 or less.
* For 11 values at the level 0.95, it is x_(2) to x_(10), with the coverage 0.988.
*
* A sample of 5 values or fewer has no rank with that coverage. Then the interval is the full range, and `coverage`
* is less than `level`.
*/
function medianInterval(values, level = .95) {
	if (values.length === 0) throw new RangeError("medianInterval: the list is empty.");
	for (const v of values) if (Number.isNaN(v)) throw new RangeError("medianInterval: the list has a NaN.");
	const tail = levelOf("medianInterval", level);
	const s = sorted$1(values);
	const n = s.length;
	const terms = binomialTerms(n, .5);
	let k = 0;
	let below = terms[0];
	while (k + 1 <= n / 2 && below <= tail) {
		k += 1;
		below += terms[k];
	}
	const rank = Math.max(1, k);
	let left = 0;
	for (let i = 0; i < rank; i++) left += terms[i];
	return {
		low: s[rank - 1],
		high: s[n - rank],
		rank,
		coverage: Math.max(0, 1 - 2 * left)
	};
}

/**
* The limits of a time gate from earlier runs. The rule of the gate limits: a limit is the worst value of 5 or more CI
* runs plus their spread (max - min), with no factor. A limit goes away from the data at its last digit, so each run of
* the limit stays inside it.
*
* `aaLimits` gives the margin and the noise cap of `timeVerdict` for each family of cases from the A/A records of the jobs.
* A job whose A/A spread is far above the other jobs goes out by the robust z-score, and the result names it.
*/
/**
* This function gives the limit of the rule of the gate limits. For `lower`, the limit is the worst value plus the spread.
* For `higher`, it is the worst value minus the spread. It rounds the limit away from the values to `digits` decimals.
* It refuses fewer values than `minimum` and a value that is not finite.
* With a `target`, the limit is not worse than the target.
* With the option `spread` set to `worse-half`, the spread is the distance from the median to the worst value.
*/
function runLimit(values, options = {}) {
	const minimum = options.minimum ?? 5;
	const digits = options.digits ?? 4;
	const better = options.better ?? "lower";
	if (!(Number.isSafeInteger(minimum) && minimum >= 1)) throw new RangeError(`runLimit: the minimum is a whole number of 1 or more, not ${minimum}.`);
	if (!(Number.isSafeInteger(digits) && digits >= 0 && digits <= 12)) throw new RangeError(`runLimit: the digits are a whole number from 0 to 12, not ${digits}.`);
	if (options.bound !== void 0 && !Number.isFinite(options.bound)) throw new RangeError(`runLimit: the bound is a finite number, not ${options.bound}.`);
	const { bound, target } = options;
	if (target !== void 0 && !Number.isFinite(target)) throw new RangeError(`runLimit: the target is a finite number, not ${target}.`);
	if (target !== void 0 && bound !== void 0 && (better === "lower" ? bound > target : bound < target)) throw new RangeError(`runLimit: the bound ${bound} is past the target ${target}, so no limit is possible.`);
	const rule = options.spread ?? "range";
	if (rule !== "range" && rule !== "worse-half") throw new RangeError(`runLimit: the spread is "range" or "worse-half", not ${String(rule)}.`);
	for (const v of values) if (!Number.isFinite(v)) throw new RangeError(`runLimit: each value is a finite number, not ${v}.`);
	if (values.length < minimum) throw new RangeError(`runLimit: a limit needs ${minimum} values or more, not ${values.length}.`);
	const high = Math.max(...values);
	const low = Math.min(...values);
	const center = rule === "range" ? void 0 : median$1(values);
	const spread = center === void 0 ? high - low : better === "lower" ? high - center : center - low;
	const scale = 10 ** digits;
	if (better === "lower") {
		const raw = Math.max(high + spread, options.bound ?? -1e400);
		return {
			limit: Math.min(Math.ceil(raw * scale - 1e-9) / scale, target ?? 1e400),
			worst: high,
			spread,
			values: [...values]
		};
	}
	const raw = Math.min(low - spread, options.bound ?? 1e400);
	return {
		limit: Math.max(Math.floor(raw * scale + 1e-9) / scale, target ?? -1e400),
		worst: low,
		spread,
		values: [...values]
	};
}

/**
* The budget verdict of one build: is the median of a measure of each case at most an absolute limit? An example is the
* claim "the median blocking time of this page is at most 450 ms". The time verdict and the limit verdict judge a ratio
* of two arms, so they cannot use a value of 0. Their A/A band is also a ratio.
*/
/** This function gives the values of each case, and it refuses a value out of range or a round that comes twice. */
function valuesOfCases(name, rounds) {
	const seen = /* @__PURE__ */ new Set();
	const out = /* @__PURE__ */ new Map();
	for (const r of rounds) {
		if (!(Number.isFinite(r.value) && r.value >= 0)) throw new RangeError(`budgetVerdict: the value of ${JSON.stringify(r.case)} in ${name} is finite and 0 or more, not ${r.value}.`);
		const key = JSON.stringify([r.case, r.round]);
		if (seen.has(key)) throw new RangeError(`budgetVerdict: the round ${r.round} of ${JSON.stringify(r.case)} comes twice in ${name}.`);
		seen.add(key);
		out.set(r.case, [...out.get(r.case) ?? [], r.value]);
	}
	return out;
}
/** This function gives the verdict of one case. */
function caseBudget(name, values, aaValues, options, level) {
	const { limit, maxDifference } = options;
	const interval = medianInterval(values, level);
	const middle = median$1(values);
	const aaMedian = aaValues.length > 0 ? median$1(aaValues) : void 0;
	const difference = aaMedian === void 0 ? void 0 : Math.abs(middle - aaMedian);
	const aaCoverage = aaValues.length > 0 ? medianInterval(aaValues, level).coverage : 0;
	const facts = `median ${round$6(middle)} of ${values.length} rounds, interval ${round$6(interval.low)} to ${round$6(interval.high)}, limit ${limit}, A/A median ${aaMedian === void 0 ? "none" : round$6(aaMedian)} of ${aaValues.length} rounds, difference ${difference === void 0 ? "none" : round$6(difference)}`;
	const decide = (outcome, why) => ({
		case: name,
		rounds: values.length,
		aaRounds: aaValues.length,
		median: middle,
		aaMedian,
		difference,
		low: interval.low,
		high: interval.high,
		coverage: interval.coverage,
		outcome,
		reason: `The case ${JSON.stringify(name)} has the outcome "${outcome}": ${why} (${facts}).`
	});
	if (difference === void 0) return decide("cannot decide", "the A/A arm does not have the case");
	if (interval.coverage < level || aaCoverage < level) return decide("cannot decide", `an arm has too few rounds for the level ${level}`);
	if (difference > maxDifference) return decide("cannot decide", `the A/A difference is above ${maxDifference}`);
	if (interval.high <= limit) return decide("within", "the interval is at or below the limit");
	if (interval.low > limit) return decide("beyond", "the interval is above the limit");
	return decide("cannot decide", "the interval holds the limit");
}
/**
* This function gives the verdict of the claim "the median of each case is at most `limit`". The arm `aa` is a second
* arm of the same build, and it shows the noise of the run as a difference. Values of 0 are valid.
* - A case is `cannot decide` when the A/A arm does not have it, or when an arm has too few rounds for the level.
* - A case is also `cannot decide` when the medians of the two arms differ by more than `maxDifference`.
* - Other cases are `within` when the high end of the interval is at most the limit.
* - They are `beyond` when the low end of the interval is above the limit.
* - The verdict is `beyond` when a case is `beyond`, and `within` when each case is `within`.
* - Each other verdict is `cannot decide`, and so is a verdict with no cases.
*/
function budgetVerdict(rounds, aa, options) {
	const { limit, maxDifference } = options;
	const level = options.caseLevel ?? .95;
	if (!(limit >= 0 && Number.isFinite(limit))) throw new RangeError(`budgetVerdict: the limit is finite and 0 or more, not ${limit}.`);
	if (!(maxDifference >= 0 && Number.isFinite(maxDifference))) throw new RangeError(`budgetVerdict: the largest difference is finite and 0 or more, not ${maxDifference}.`);
	const values = valuesOfCases("the rounds", rounds);
	const aaValues = valuesOfCases("the A/A arm", aa);
	return verdictOf$2([...values.keys()].sort().map((name) => caseBudget(name, values.get(name) ?? [], aaValues.get(name) ?? [], options, level)), {
		limit,
		maxDifference,
		level
	});
}
/** This function gives the verdict of a list of case verdicts. */
function verdictOf$2(cases, claim) {
	const facts = {
		...claim,
		cases
	};
	if (cases.length === 0) return {
		outcome: "cannot decide",
		reason: "The verdict has no cases.",
		...facts
	};
	const first = cases.find((c) => c.outcome === "beyond") ?? cases.find((c) => c.outcome === "cannot decide");
	if (first === void 0) {
		const top = cases.reduce((a, b) => b.high > a.high ? b : a);
		return {
			outcome: "within",
			reason: `Each of the ${cases.length} cases is within. The largest is this one: ${top.reason}`,
			...facts
		};
	}
	const count = cases.filter((c) => c.outcome === first.outcome).length;
	return {
		outcome: first.outcome,
		reason: `${count} of ${cases.length} cases have this outcome. The first is this one: ${first.reason}`,
		...facts
	};
}
function round$6(x) {
	return Math.round(x * 1e4) / 1e4;
}

function checked(name, values) {
	if (values.length === 0) throw new RangeError(`${name}: the list is empty.`);
	for (const v of values) if (Number.isNaN(v)) throw new RangeError(`${name}: the list has a NaN.`);
}
/** A new list with the values from the smallest to the largest. */
function sorted(values) {
	return [...values].sort((a, b) => a - b);
}
/**
* The median: the middle value, or the midpoint `(a + b) / 2` of the two middle values. The midpoint is correctly
* rounded. `quantile(values, 0.5)` computes `a + 0.5 * (b - a)`, which can differ from it in the last bit.
*/
function median(values) {
	checked("median", values);
	const s = sorted(values);
	const middle = Math.floor(s.length / 2);
	return s.length % 2 === 1 ? s[middle] : (s[middle - 1] + s[middle]) / 2;
}
/** The summary of no value. It is the unit of `mergeRunning`. */
const EMPTY_RUNNING = Object.freeze({
	n: 0,
	sum: 0,
	min: 1e400,
	max: -1e400,
	m2: 0
});
const HALF_LOG_2PI_E = .5 * Math.log(2 * Math.PI * Math.E);
/** The share of a golden section: `(sqrt(5) - 1) / 2`. */
const INVERSE_GOLDEN = (Math.sqrt(5) - 1) / 2;

/**
* The gate of the slow phone pass. A file of the site keeps the numbers of its earlier runs, and each limit comes from them.
* A limit is the worst median plus the spread of the medians. A run measures two arms of the same build. Their difference is the noise
* of the run.
*
* The verdict is `budgetVerdict` of `@mark1russell7/rigor-bench`. A run with too much noise cannot decide, and it does not fail.
* But a run fails when each time is above the limit by more than the noise. It also fails when an arm lost too many times.
*/
/** The format of the file with the limits. */
const SLOW_PHONE_FORMAT = "site-pages-slow-phone/1";
/** The fewest runs that give a limit. With fewer runs, the budget of the measure is its limit. */
const SLOW_PHONE_RUNS = 5;
/** The fewest times of each arm. A lost round is often a round that was too slow, so more than one lost round of 7 is no result. */
const ARM_TIMES = 6;
/** The largest difference between the arms of a measure with too few runs, as a part of its budget. */
const YOUNG_NOISE = .25;
/** This function gives the time of a measure in a round, or undefined when the round did not see it. */
function timeOf(round, measure) {
	if (measure === "firstPaint") return round.firstPaintMs;
	if (measure === "press") return round.pressMs;
	if (measure === "frame") return round.frameMs;
	return Object.hasOwn(round.marks, measure.slice(5)) ? round.marks[measure.slice(5)] : void 0;
}
/** This function tells if a value is a time: a finite number of 0 or more. */
const isTime = (value) => typeof value === "number" && Number.isFinite(value) && value >= 0;
/**
* This function checks the content of the file with the limits. `names` has each measure that the pass takes, and `where`
* names the file in the message.
*/
function slowPhoneLimits(value, names, where) {
	if (!isRecord(value) || value["format"] !== "site-pages-slow-phone/1") return /* @__PURE__ */ new Error(`${where} does not have the format ${SLOW_PHONE_FORMAT}`);
	const { measures, runs } = value;
	if (!isRecord(measures) || Object.keys(measures).length === 0) return /* @__PURE__ */ new Error(`${where}: measures must be an object with one measure or more`);
	if (!Array.isArray(runs)) return /* @__PURE__ */ new Error(`${where}: runs must be a list`);
	const ids = /* @__PURE__ */ new Set();
	for (const [index, entry] of runs.entries()) {
		const at = `${where}: run ${index + 1}`;
		if (!isRecord(entry) || typeof entry["run"] !== "string" || entry["run"] === "" || !isRecord(entry["times"])) return /* @__PURE__ */ new Error(`${at} must have a name in run and its numbers in times`);
		if (ids.has(entry["run"])) return /* @__PURE__ */ new Error(`${at} has the name ${JSON.stringify(entry["run"])} of an earlier run`);
		ids.add(entry["run"]);
		for (const [name, time] of Object.entries(entry["times"])) if (!isRecord(time) || !isTime(time["median"]) || !isTime(time["difference"])) return /* @__PURE__ */ new Error(`${at}: ${name} must have a median and a difference of 0 or more`);
	}
	const limits = {
		measures,
		runs
	};
	for (const [name, measure] of Object.entries(measures)) {
		if (!names.includes(name)) return /* @__PURE__ */ new Error(`${where}: the pass does not take the measure ${JSON.stringify(name)}. It takes ${names.join(", ")}`);
		if (!isRecord(measure) || measure["budget"] !== void 0 && !(isTime(measure["budget"]) && measure["budget"] > 0)) return /* @__PURE__ */ new Error(`${where}: the budget of ${name} must be a number above 0`);
		const count = runsOf(limits, name).length;
		if (measure["budget"] === void 0 && count < 5) return /* @__PURE__ */ new Error(`${where}: ${name} needs a budget, because ${count} of the ${5} necessary runs have it`);
	}
	return limits;
}
/** This function reads the file with the limits. A missing file is an Error too, so a wrong path does not turn the gate off. */
function readSlowPhoneLimits(file, names, where) {
	let value;
	try {
		value = JSON.parse(readFileSync(file, "utf8"));
	} catch (error) {
		return /* @__PURE__ */ new Error(`${where}: the file does not read as JSON: ${error instanceof Error ? error.message : String(error)}`);
	}
	return slowPhoneLimits(value, names, where);
}
/** This function gives the numbers of a measure in each earlier run that has it. */
function runsOf(limits, measure) {
	return limits.runs.flatMap((run) => Object.hasOwn(run.times, measure) ? [run.times[measure]] : []);
}
/**
* This function gives the limit of a measure and the largest difference between its two arms. A budget that each earlier run
* holds is an upper bound of the limit. A budget below an earlier run is a goal, and the limit comes from the runs.
*/
function slowPhoneLimit(limits, measure) {
	const found = runsOf(limits, measure);
	const budget = limits.measures[measure]?.budget;
	if (found.length < 5) {
		if (budget === void 0) throw new RangeError(`${measure} has no budget and ${found.length} runs`);
		return {
			limit: budget,
			maxDifference: budget * YOUNG_NOISE,
			runs: found.length
		};
	}
	const { limit, worst } = runLimit(found.map((time) => time.median), {
		minimum: 5,
		digits: 1
	});
	const noise = runLimit(found.map((time) => time.difference), {
		minimum: 5,
		digits: 1,
		spread: "worse-half"
	});
	return {
		limit: budget !== void 0 && worst <= budget ? Math.min(limit, budget) : limit,
		maxDifference: noise.limit,
		runs: found.length
	};
}
/** This function gives the verdict of each measure of the file over the rounds of the two arms. */
function slowPhoneGate(limits, rounds) {
	const times = {};
	const verdicts = Object.keys(limits.measures).map((measure) => {
		const limit = slowPhoneLimit(limits, measure);
		const arm = (name) => rounds.flatMap((round, index) => {
			const value = round.arm === name ? timeOf(round, measure) : void 0;
			return value === void 0 ? [] : [{
				case: measure,
				round: index,
				value
			}];
		});
		const [a, b] = [arm("a"), arm("b")];
		const values = [...a, ...b].map(({ value }) => value);
		if (Math.min(a.length, b.length) < ARM_TIMES) {
			const all = (name) => rounds.filter((round) => round.arm === name).length;
			return {
				measure,
				...limit,
				outcome: "missing",
				reason: `${a.length} of ${all("a")} rounds of the arm a and ${b.length} of ${all("b")} of the arm b saw the time. Each arm needs ${ARM_TIMES}.`
			};
		}
		const middle = median(values);
		const difference = Math.abs(median(a.map(({ value }) => value)) - median(b.map(({ value }) => value)));
		times[measure] = {
			median: middle,
			difference
		};
		const { outcome, cases, reason } = budgetVerdict(a, b, limit);
		const least = Math.min(...values);
		if (outcome === "cannot decide" && least > limit.limit + difference) return {
			measure,
			median: middle,
			...limit,
			outcome: "beyond",
			reason: `Each time is above the limit by more than the difference of the arms: the least time is ${least} ms, and the difference is ${difference} ms.`
		};
		return {
			measure,
			median: middle,
			...limit,
			outcome,
			reason: cases[0]?.reason ?? reason
		};
	});
	return {
		ok: verdicts.every(({ outcome }) => outcome !== "beyond" && outcome !== "missing"),
		verdicts,
		times
	};
}
/** The word of each outcome in the log. A run that cannot decide is not a pass, so it has a word of its own. */
const WORDS = {
	within: "PASS",
	beyond: "FAIL",
	missing: "FAIL",
	"cannot decide": "NO READ"
};
/** This function gives the log lines of the gate: one line for each measure. */
function slowPhoneGateLines(gate) {
	return gate.verdicts.map(({ measure, limit, outcome, reason }) => `${WORDS[outcome]} slow phone ${measure}: ${outcome}, the limit is ${limit} ms. ${reason}`);
}
/** This function gives the lines of the Markdown summary of the gate. `cell` makes a text safe for a cell. */
function slowPhoneGateTable(gate, cell) {
	return [
		"| Limit of the slow phone | Median | Limit | Runs of the limit | Result | Reason |",
		"| --- | ---: | ---: | ---: | --- | --- |",
		...gate.verdicts.map(({ measure, median: middle, limit, runs, outcome, reason }) => {
			const result = outcome === "beyond" || outcome === "missing" ? `**${outcome}**` : outcome;
			return `| \`${cell(measure)}\` | ${middle === void 0 ? "none" : `${Math.round(middle * 100) / 100} ms`} | ${limit} ms | ${runs} | ${result} | ${cell(reason)} |`;
		}),
		""
	];
}

/**
* The slow phone pass of the `check` command. It opens the first page of the check in a phone with a slow network and CPU.
* It measures two times:
*
* - The first paint: from the start of the page to its first text or picture (`first-contentful-paint`).
* - The time from a press on a link to the first paint of the next page.
*
* The network, the CPU and the screen are the mobile values of Lighthouse. Each request takes 150 ms more. The network
* gives 1.6 Mbit/s down, and the CPU is 4 times slower. Each round starts a new browser, so its cache is empty.
*
* A third time is possible: the work of the main thread for one frame of a moving picture, for example after a key press.
*
* With no file of limits, the pass is a measure and does not fail the check. With the file, it is a gate (`slow-phone-limits.ts`).
* Then it measures two arms of the same build. The limits come from earlier runs on the same kind of computer.
*
* The pass throttles the page. The requests of a service worker have no throttle.
*/
/** The screen, the network and the CPU of the phone. They are the mobile values of Lighthouse. */
const SLOW_PHONE = {
	width: 412,
	height: 823,
	scale: 1.75,
	/** The latency of each request, in milliseconds. */
	latencyMs: 150,
	/** The speeds of the network, in bytes per second: 1.6 Mbit/s down and 750 kbit/s up. */
	down: 2e5,
	up: 93750,
	/** The CPU is slower by this factor. */
	cpu: 4
};
/** The largest count of rounds. */
const SLOW_PHONE_MAX_ROUNDS = 25;
/** The fields of `SlowPhoneFrame`. */
const FRAME_FIELDS = [
	"focus",
	"key",
	"ready"
];
/** This function gives the problem of a count of rounds, or undefined for a correct count. */
function roundsProblem(rounds, gated, where) {
	if (typeof rounds !== "number" || !Number.isInteger(rounds) || rounds < 1 || rounds > 25 || rounds % 2 === 0) return /* @__PURE__ */ new Error(`${where}: rounds must be an odd whole number from 1 to ${25}, not ${JSON.stringify(rounds)}`);
	if (gated && rounds < 7) return /* @__PURE__ */ new Error(`${where}: rounds must be ${7} or more with a file of limits, not ${rounds}`);
}
/** This function checks the field `frame`. */
function frameProblem(frame, where) {
	if (!isRecord(frame)) return /* @__PURE__ */ new Error(`${where}: frame must be an object with the fields ${FRAME_FIELDS.join(", ")}`);
	const unknown = Object.keys(frame).find((field) => !FRAME_FIELDS.some((known) => known === field));
	if (unknown !== void 0) return /* @__PURE__ */ new Error(`${where}: frame has the field ${JSON.stringify(unknown)}: the fields are ${FRAME_FIELDS.join(", ")}`);
	for (const field of FRAME_FIELDS) if (frame[field] !== void 0 && (typeof frame[field] !== "string" || frame[field] === "")) return /* @__PURE__ */ new Error(`${where}: ${field} of frame must be a text`);
	if (typeof frame["key"] === "string" && keyOf(frame["key"]) === void 0) return /* @__PURE__ */ new Error(`${where}: key of frame must be one letter, one digit, Enter or Space, not ${JSON.stringify(frame["key"])}`);
}
/**
* This function gives the settings with a different count of rounds, for the option `--slow-phone`. With no settings, it gives
* settings with the rounds only.
*/
function withRounds(options, rounds, where) {
	return roundsProblem(rounds, options?.limits !== void 0, where) ?? {
		marks: [],
		...options,
		rounds
	};
}
/**
* This function checks the settings of the pass. `where` names their source in the message. The field `limits` is the path of
* a file from the folder `cwd`, and the function reads the file.
*/
function slowPhoneOptions(value, where, cwd = ".") {
	if (typeof value !== "object" || value === null || Array.isArray(value)) return /* @__PURE__ */ new Error(`${where} must be an object with the field rounds, not ${JSON.stringify(value)}`);
	const { rounds, marks = [], frame, limits, ...others } = value;
	const unknown = Object.keys(others);
	if (unknown.length > 0) return /* @__PURE__ */ new Error(`${where} has the field ${JSON.stringify(unknown[0])}: the fields are rounds, marks, frame and limits`);
	const wrong = roundsProblem(rounds, limits !== void 0, where) ?? (frame === void 0 ? void 0 : frameProblem(frame, where));
	if (wrong !== void 0) return wrong;
	if (!Array.isArray(marks) || !marks.every((mark) => typeof mark === "string" && mark !== "")) return /* @__PURE__ */ new Error(`${where}: marks must be a list of names of performance marks`);
	const options = {
		rounds,
		marks,
		...frame === void 0 ? {} : { frame }
	};
	if (limits === void 0) return options;
	if (typeof limits !== "string" || limits === "") return /* @__PURE__ */ new Error(`${where}: limits must be the path of a file`);
	const names = [
		"firstPaint",
		"press",
		...frame === void 0 ? [] : ["frame"],
		...marks.map((mark) => `mark:${mark}`)
	];
	const read = readSlowPhoneLimits(resolve(cwd, limits), names, limits);
	return read instanceof Error ? read : {
		...options,
		limits: read
	};
}
/**
* This function reads the settings of the pass from the field `sitePages.slowPhone` of the `package.json` in `cwd`.
*
* @returns the settings, undefined when the file or the field is missing, or an Error that tells the problem
*/
function readSlowPhone(cwd) {
	let manifest;
	try {
		manifest = JSON.parse(readFileSync(join(cwd, "package.json"), "utf8"));
	} catch {
		return;
	}
	const value = manifest?.sitePages?.slowPhone;
	return value === void 0 ? void 0 : slowPhoneOptions(value, "the field sitePages.slowPhone of package.json", cwd);
}
/** This function gives the middle value of a list, or undefined for an empty list. A list with an even count gives the lower one of its two middle values. */
function middleOf(values) {
	return [...values].sort((a, b) => a - b)[Math.floor((values.length - 1) / 2)];
}
/** This function gives the middle value of each time over the rounds. */
function middleRound(rounds, marks) {
	const seen = (values) => middleOf(values.filter((value) => value !== void 0));
	const times = marks.flatMap((mark) => {
		const time = seen(rounds.map((round) => round.marks[mark]));
		return time === void 0 ? [] : [[mark, time]];
	});
	return {
		firstPaintMs: seen(rounds.map((round) => round.firstPaintMs)),
		pressMs: seen(rounds.map((round) => round.pressMs)),
		frameMs: seen(rounds.map((round) => round.frameMs)),
		marks: Object.fromEntries(times)
	};
}
/** The name of the function that gives an event of the page to the check. */
const TELL = "__siteCheckSlowPhone";
/**
* A script that each page starts before its own scripts. It tells the first paint, a press of a link, and a change of the
* address in the same page. A page that the browser made ready before the press starts to count at its activation.
*/
const WATCH = `(() => {
  if (window.top !== window) return;
  const tell = (kind, since) => globalThis.${TELL}(JSON.stringify({ kind, since, at: performance.timeOrigin + since, path: location.pathname }));
  new PerformanceObserver((list) => {
    const active = performance.getEntriesByType("navigation")[0]?.activationStart ?? 0;
    for (const entry of list.getEntriesByName("first-contentful-paint")) tell("paint", Math.max(entry.startTime, active));
  }).observe({ type: "paint", buffered: true });
  addEventListener("click", (event) => {
    if (!event.isTrusted) return;
    tell("press", event.timeStamp);
    const from = location.pathname;
    const look = () => {
      if (location.pathname === from) requestAnimationFrame(look);
      else requestAnimationFrame((time) => tell("change", time));
    };
    requestAnimationFrame(look);
  }, { capture: true, once: true });
})()`;
/**
* This page function finds the first link that leads to a different page of the site, and that a visitor can press. It gives
* the middle of the link on the screen. It scrolls to a link below the first screen.
*/
const FIND_LINK = `async function (home) {
  for (const link of document.querySelectorAll("a[href]")) {
    const to = new URL(link.href, location.href);
    if (to.origin !== location.origin || !to.pathname.startsWith(home) || to.pathname === location.pathname) continue;
    if (link.hasAttribute("download") || (link.target !== "" && link.target !== "_self")) continue;
    if (/\\.[a-z0-9]+$/i.test(to.pathname) && !to.pathname.endsWith(".html")) continue;
    link.scrollIntoView({ block: "center", behavior: "instant" });
    await new Promise((done) => requestAnimationFrame(() => setTimeout(done, 0)));
    const box = link.getClientRects()[0];
    if (box === undefined) continue;
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    const top = document.elementFromPoint(x, y);
    if (top !== null && link.contains(top)) return { x, y };
  }
  scrollTo({ top: 0, behavior: "instant" });
  return null;
}`;
/** This page function waits for a performance mark, and gives its time from the start of the page, or null after `limitMs`. */
const WAIT_FOR_MARK = `async function (name, limitMs) {
  const end = performance.now() + limitMs;
  for (;;) {
    const mark = performance.getEntriesByName(name, "mark")[0];
    if (mark !== undefined) return mark.startTime;
    if (performance.now() > end) return null;
    await new Promise((done) => setTimeout(done, 50));
  }
}`;
/** The count of frames of the frame time, and the wait before them, so the start of the picture is not in the time. */
const FRAMES = 90;
const WARM_MS = 1e3;
/** This page function waits for a match of a CSS selector, and tells if it came before `limitMs`. With `focus`, the match gets the focus. */
const WAIT_FOR_MATCH = `async function (selector, focus, limitMs) {
  const end = performance.now() + limitMs;
  for (;;) {
    const match = document.querySelector(selector);
    if (match !== null) {
      if (focus) match.focus();
      return true;
    }
    if (performance.now() > end) return false;
    await new Promise((done) => setTimeout(done, 50));
  }
}`;
/** This page function waits for the load of its page, and tells if it came before `limitMs`. */
const WAIT_FOR_LOAD = `async function (limitMs) {
  const end = performance.now() + limitMs;
  while (document.readyState !== "complete") {
    if (performance.now() > end) return false;
    await new Promise((done) => setTimeout(done, 50));
  }
  return true;
}`;
/** This page function waits for a count of frames. */
const WAIT_FRAMES = `async function (count) {
  for (let left = count; left > 0; left -= 1) await new Promise((done) => requestAnimationFrame(done));
}`;
/** This function gives the fields of a key event of the DevTools protocol, or undefined for a key that the pass does not know. */
function keyOf(key) {
	if (key === "Enter") return {
		key,
		code: key,
		text: "\r",
		windowsVirtualKeyCode: 13
	};
	if (key === "Space") return {
		key: " ",
		code: key,
		text: " ",
		windowsVirtualKeyCode: 32
	};
	if (!/^[a-zA-Z0-9]$/.test(key)) return void 0;
	const upper = key.toUpperCase();
	return {
		key,
		code: `${/\d/.test(key) ? "Digit" : "Key"}${upper}`,
		text: key,
		windowsVirtualKeyCode: upper.charCodeAt(0)
	};
}
/**
* This function measures the page in each round and gives the times. A round with a fault keeps the reason in `problems`, and
* the next round starts. The function does not throw for a fault of a round.
*/
async function measureSlowPhone(input) {
	const server = "out" in input.site ? await serve(input.site.out, input.site.base, input.site.headers, { asHost: true }) : void 0;
	const home = new URL(server?.url ?? ("url" in input.site ? input.site.url : ""));
	if (!home.pathname.endsWith("/")) home.pathname += "/";
	const rounds = [];
	try {
		const arms = input.limits === void 0 ? 1 : 2;
		for (let index = 0; index < input.rounds * arms; index += 1) {
			const round = {
				marks: {},
				problems: []
			};
			if (arms === 2) round.arm = index % 2 === 0 === (Math.floor(index / 2) % 2 === 0) ? "a" : "b";
			rounds.push(round);
			try {
				const browser = await launch(input.browser, input.timeoutMs, input.callMs);
				try {
					await measureRound(browser.page, home, input, round);
				} finally {
					await browser.close();
				}
			} catch (error) {
				round.problems.push(error instanceof Error ? error.message : String(error));
			}
			input.log?.(roundLine(input.page, index + 1, round));
		}
	} finally {
		await server?.close();
	}
	const gate = input.limits === void 0 ? void 0 : slowPhoneGate(input.limits, rounds);
	for (const line of gate === void 0 ? [] : slowPhoneGateLines(gate)) input.log?.(line);
	return {
		page: input.page,
		rounds,
		middle: middleRound(rounds, input.marks),
		...gate === void 0 ? {} : { gate }
	};
}
/** This function gives the time of all tasks of the main thread of the page since its start, in milliseconds. */
async function taskMs(page) {
	const { metrics } = await page.send("Performance.getMetrics");
	const task = metrics.find(({ name }) => name === "TaskDuration");
	if (task === void 0) throw new Error("the browser gives no TaskDuration, so the frame has no time");
	return task.value * 1e3;
}
/** This function opens the page again, does the steps to its moving picture, and writes the time of one frame in `round`. */
async function measureFrame(page, url, frame, input, round) {
	const navigation = await page.send("Page.navigate", { url });
	if (navigation.errorText) throw new Error(`no frame time: the page did not open: ${navigation.errorText}`);
	if (!await page.call(WAIT_FOR_LOAD, input.timeoutMs)) {
		round.problems.push(`no frame time: no load in ${input.timeoutMs} ms`);
		return;
	}
	for (const mark of input.marks) {
		if (await page.call(WAIT_FOR_MARK, mark, input.timeoutMs) !== null) continue;
		round.problems.push(`no frame time: no mark ${mark} in ${input.timeoutMs} ms`);
		return;
	}
	if (frame.focus !== void 0 && !await page.call(WAIT_FOR_MATCH, frame.focus, true, input.timeoutMs)) {
		round.problems.push(`no frame time: no element ${frame.focus} in ${input.timeoutMs} ms`);
		return;
	}
	const key = frame.key === void 0 ? void 0 : keyOf(frame.key);
	if (key !== void 0) {
		await page.send("Input.dispatchKeyEvent", {
			...key,
			type: "keyDown"
		});
		await page.send("Input.dispatchKeyEvent", {
			key: key.key,
			code: key.code,
			windowsVirtualKeyCode: key.windowsVirtualKeyCode,
			type: "keyUp"
		});
	}
	if (frame.ready !== void 0 && !await page.call(WAIT_FOR_MATCH, frame.ready, false, input.timeoutMs)) {
		round.problems.push(`no frame time: no element ${frame.ready} in ${input.timeoutMs} ms`);
		return;
	}
	await new Promise((done) => setTimeout(done, WARM_MS));
	await page.send("Performance.enable");
	const before = await taskMs(page);
	await page.call(WAIT_FRAMES, FRAMES);
	round.frameMs = Math.round((await taskMs(page) - before) * 100 / FRAMES) / 100;
}
/** This function measures one round in a new browser, and writes each time in `round` when it sees it. */
async function measureRound(page, home, input, round) {
	const url = new URL(input.page.replace(/^\/+/, ""), home).href;
	await measureLoad(page, url, home, input, round);
	if (input.frame !== void 0) await measureFrame(page, url, input.frame, input, round);
}
/** This function measures the load of the page and the press on a link. */
async function measureLoad(page, url, home, input, round) {
	const told = [];
	/** This function gives the first event that `wanted` accepts, or undefined after the time limit. */
	const hear = async (wanted) => {
		const end = performance.now() + input.timeoutMs;
		for (;;) {
			const event = told.find(wanted);
			if (event !== void 0 || performance.now() > end) return event;
			await new Promise((done) => setTimeout(done, 20));
		}
	};
	page.on("Runtime.bindingCalled", (params) => {
		if (params["name"] === TELL) told.push(JSON.parse(String(params["payload"])));
	});
	await Promise.all([
		page.send("Page.enable"),
		page.send("Runtime.enable"),
		page.send("Network.enable")
	]);
	await page.send("Runtime.addBinding", { name: TELL });
	await page.send("Page.addScriptToEvaluateOnNewDocument", { source: WATCH });
	await page.send("Emulation.setDeviceMetricsOverride", {
		width: SLOW_PHONE.width,
		height: SLOW_PHONE.height,
		deviceScaleFactor: SLOW_PHONE.scale,
		mobile: true
	});
	await page.send("Network.emulateNetworkConditions", {
		offline: false,
		latency: SLOW_PHONE.latencyMs,
		downloadThroughput: SLOW_PHONE.down,
		uploadThroughput: SLOW_PHONE.up
	});
	await page.send("Emulation.setCPUThrottlingRate", { rate: SLOW_PHONE.cpu });
	const loaded = page.once("Page.loadEventFired", input.timeoutMs);
	const navigation = await page.send("Page.navigate", { url });
	if (navigation.errorText) throw new Error(`the page did not open: ${navigation.errorText}`);
	await loaded;
	const paint = await hear((event) => event.kind === "paint");
	if (paint === void 0) round.problems.push(`no first paint in ${input.timeoutMs} ms`);
	else round.firstPaintMs = Math.round(paint.since);
	for (const mark of input.marks) {
		const time = await page.call(WAIT_FOR_MARK, mark, input.timeoutMs);
		if (time === null) round.problems.push(`no mark ${mark} in ${input.timeoutMs} ms`);
		else round.marks[mark] = Math.round(time);
	}
	await new Promise((done) => setTimeout(done, input.settleMs));
	const link = await page.call(FIND_LINK, home.pathname);
	if (link === null) {
		round.problems.push("the page has no link to a different page of the site that a visitor can press");
		return;
	}
	const mouse = {
		...link,
		button: "left",
		clickCount: 1
	};
	await page.send("Input.dispatchMouseEvent", {
		...mouse,
		type: "mousePressed"
	});
	await page.send("Input.dispatchMouseEvent", {
		...mouse,
		type: "mouseReleased"
	});
	const press = await hear((event) => event.kind === "press");
	const next = press === void 0 ? void 0 : await hear((event) => event.kind !== "press" && event.at > press.at && event.path !== press.path);
	if (press === void 0 || next === void 0) {
		round.problems.push(`no paint of a next page in ${input.timeoutMs} ms after the press on a link`);
		return;
	}
	round.pressMs = Math.round(next.at - press.at);
	round.next = next.path;
}
/** This function gives a time as text, or `none`. */
const ms = (time) => time === void 0 ? "none" : `${time} ms`;
/** This function gives the log line of a round. */
function roundLine(page, index, round) {
	const marks = Object.entries(round.marks).map(([mark, time]) => ` ${mark}=${time} ms`);
	const next = round.next === void 0 ? "" : ` to ${round.next}`;
	const frame = round.frameMs === void 0 ? "" : `, frame ${ms(round.frameMs)}`;
	return `slow phone ${page} round ${index}${round.arm ?? ""}: first paint ${ms(round.firstPaintMs)}, press ${ms(round.pressMs)}${next}${frame}${marks.join("")}${round.problems.map((problem) => `\n  ~ ${problem}`).join("")}`;
}
/**
* This function gives the lines of the Markdown summary of the pass: a table with a row for each time, and each problem one
* time. `cell` makes a text safe for a cell.
*/
function slowPhoneLines(result, cell) {
	const row = (name, middle, times) => `| ${name} | ${ms(middle)} | ${times.map((time) => time ?? "none").join(", ")} |`;
	const next = result.rounds.find((round) => round.next !== void 0)?.next;
	const names = [...new Set(result.rounds.flatMap((round) => Object.keys(round.marks)))];
	return [
		`The times of \`${cell(result.page)}\` on a slow phone: ${SLOW_PHONE.latencyMs} ms for each request, 1.6 Mbit/s and a CPU slowdown of ${SLOW_PHONE.cpu}.${result.gate === void 0 ? " They do not fail the check." : ""}`,
		"",
		"| Time | Middle round | Each round (ms) |",
		"| --- | ---: | --- |",
		row("First paint", result.middle.firstPaintMs, result.rounds.map((round) => round.firstPaintMs)),
		row(`Press to the next page${next === void 0 ? "" : ` (\`${cell(next)}\`)`}`, result.middle.pressMs, result.rounds.map((round) => round.pressMs)),
		...result.rounds.some((round) => round.frameMs !== void 0) ? [row("Main thread for one frame", result.middle.frameMs, result.rounds.map((round) => round.frameMs))] : [],
		...names.map((name) => row(`Mark \`${cell(name)}\``, result.middle.marks[name], result.rounds.map((round) => round.marks[name]))),
		"",
		...[...new Set(result.rounds.flatMap((round) => round.problems))].map((problem) => `- ${cell(problem)}`),
		...result.rounds.some((round) => round.problems.length > 0) ? [""] : [],
		...result.gate === void 0 ? [] : slowPhoneGateTable(result.gate, cell)
	];
}

/**
* The first-screen budget of the site check. The first screen of a view is the part of the page that a visitor sees before a
* scroll. It has the width of the view and a height of 900 px, at the top of the page. The check counts four things in it:
*
* - `words`: the visible words, also the value or the placeholder of a field.
* - `controls`: the buttons, fields, summaries and other elements that a visitor operates, but not the links.
* - `links`: the links.
* - `labels`: the words that a screen reader reads but a visitor does not see. These are the words of `aria-label`, `title`
*   and `alt`, and the text of a box of 1 px or less, for example `.sr-only`.
*
* A budget gives the largest count of each kind for one page. A count over its limit at a width fails the check. With
* `exact`, a count under its limit also fails, so the budget goes down with each gain. The budgets come from the field
* `sitePages.screenBudget` of the package.json in the working folder, or from `--screen-budget`.
*/
/** The kinds of a count of a first screen, in the order of the log and the summary. */
const SCREEN_KINDS = [
	"words",
	"controls",
	"links",
	"labels"
];
/** The largest number of items of each kind that the page expression gives. */
const SCREEN_ITEM_LIMIT = 50;
/**
* The source of a page function that gives the words of a text, each as its index and its text. A word is a segment of
* `Intl.Segmenter` that is like a word. It is a run of letters or digits, with no space and no punctuation at its ends. Without
* `Intl.Segmenter`, a word is a part between spaces with a letter or a digit.
*/
const SCREEN_WORDS = `(text) => {
  const out = [];
  if (typeof Intl === "object" && typeof Intl.Segmenter === "function") {
    for (const part of new Intl.Segmenter(undefined, { granularity: "word" }).segment(text)) if (part.isWordLike) out.push([part.index, part.segment]);
    return out;
  }
  for (const match of text.matchAll(/\\S+/g)) if (/[\\p{L}\\p{N}]/u.test(match[0])) out.push([match.index, match[0]]);
  return out;
}`;
/** The elements that a visitor operates, apart from the links. */
const CONTROLS = "button,input:not([type=\"hidden\"]),select,textarea,summary,[contenteditable]:not([contenteditable=\"false\"]),[tabindex]:not([tabindex^=\"-\"]),[role=\"button\"],[role=\"checkbox\"],[role=\"radio\"],[role=\"switch\"],[role=\"tab\"],[role=\"menuitem\"],[role=\"menuitemcheckbox\"],[role=\"menuitemradio\"],[role=\"option\"],[role=\"slider\"],[role=\"spinbutton\"],[role=\"combobox\"],[role=\"textbox\"],[role=\"searchbox\"]";
/** The links. */
const LINKS = "a[href],area[href],[role=\"link\"]";
/**
* This page expression gives the `ScreenMeasure` of the first screen of the page, after the
* load. It walks the body and each open shadow root. The check evaluates it at the top of the page.
*
* - The visible box of a text or an element is the screen, cut by each box that clips it. The clips are the overflow of an
*   ancestor, `clip`, `clip-path: inset()` and `contain: paint`. An absolute box escapes the clips of its static ancestors. A fixed box
*   escapes all of them.
* - A hidden element does not count: `display: none`, `visibility: hidden`, `opacity: 0` or the content of a closed `details`.
* - A text node that is all in its visible box gives each word. A text node that crosses an edge gives each word whose center
*   is in the box.
* - A text whose clip is a box of 1 px or less gives label words, when the box is in the first screen.
*/
const SCREEN_COUNTS = `(() => {
  const words = ${SCREEN_WORDS};
  const counts = { words: 0, controls: 0, links: 0, labels: 0 };
  const items = { words: [], controls: [], links: [], labels: [] };
  const root = document.documentElement;
  const body = document.body;
  if (!body) return { counts, items };
  const view = { left: 0, top: 0, right: root.clientWidth || innerWidth, bottom: innerHeight };
  const add = (kind, item) => {
    counts[kind] += 1;
    if (items[kind].length < ${String(50)}) items[kind].push(item);
  };
  ${PAGE_CLIPS}
  // A box of 1 px or less, for example .sr-only. A box with a negative side is the cut of two clips that do not meet: no label.
  const thin = (box) => box.right >= box.left && box.bottom >= box.top && (box.right - box.left <= 1 || box.bottom - box.top <= 1);
  const touches = (box) => box.left <= view.right && box.right >= view.left && box.top <= view.bottom && box.bottom >= view.top;
  // The visible box of an element: its border box, cut by its own clips and by the content box of the ancestor that clips it.
  const boxOf = (element) => {
    const style = getComputedStyle(element);
    const r = element.getBoundingClientRect();
    let box = edge(r);
    const own = selfClip(style, r);
    if (own) box = cut(box, own);
    if (style.position === "fixed") return box;
    let parent = parentOf(element);
    if (style.position === "absolute") while (parent && parent !== body && parent !== root && getComputedStyle(parent).position === "static") parent = parentOf(parent);
    return parent && parent !== body && parent !== root ? cut(box, contentBox(parent)) : box;
  };
  const name = (e) => e.localName + (e.id ? "#" + e.id : "");
  const TEXT_FIELD = /^(text|search|email|url|tel|number|date|datetime-local|month|week|time)$/;
  const fieldText = (e) => {
    if (e.localName === "select") return [...e.selectedOptions].map((option) => option.text).join(" ");
    if (e.localName === "textarea") return e.value || e.placeholder || "";
    if (e.localName !== "input") return "";
    if (/^(button|submit|reset)$/.test(e.type)) return e.value;
    return TEXT_FIELD.test(e.type) ? e.value || e.placeholder || "" : "";
  };
  const element = (e) => {
    const link = e.matches(${JSON.stringify(LINKS)});
    const control = !link && e.matches(${JSON.stringify(CONTROLS)});
    const labelled = e.hasAttribute("aria-label") || e.hasAttribute("title") || e.hasAttribute("alt");
    if (!link && !control && !labelled) return;
    if (!visible(e)) return;
    const box = boxOf(e);
    const seen = shows(cut(box, view));
    if (seen) {
      if (link) add("links", e.getAttribute("href") ?? name(e));
      if (control) add("controls", name(e));
      for (const [, word] of words(fieldText(e))) add("words", word);
    }
    if (seen || (thin(box) && touches(box))) {
      for (const attribute of ["aria-label", "title", "alt"]) for (const [, word] of words(e.getAttribute(attribute) ?? "")) add("labels", word);
    }
  };
  const SKIP = new Set(["script", "style", "template", "noscript", "textarea", "option", "optgroup", "select", "title", "desc"]);
  const range = document.createRange();
  const centerIn = (r, box) => {
    const x = (r.left + r.right) / 2;
    const y = (r.top + r.bottom) / 2;
    return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
  };
  const text = (node) => {
    const parent = parentOf(node);
    if (!parent || SKIP.has(parent.localName) || !/\\S/.test(node.data)) return;
    const list = words(node.data);
    if (list.length === 0 || !visible(parent)) return;
    const chain = contentBox(parent);
    if (thin(chain)) {
      if (touches(chain)) for (const [, word] of list) add("labels", word);
      return;
    }
    const box = cut(chain, view);
    if (!shows(box)) return;
    range.selectNodeContents(node);
    const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
    const meets = (r) => r.right > box.left && r.left < box.right && r.bottom > box.top && r.top < box.bottom;
    if (!rects.some(meets)) return;
    const inside = (r) => r.left >= box.left - 0.5 && r.right <= box.right + 0.5 && r.top >= box.top - 0.5 && r.bottom <= box.bottom + 0.5;
    if (rects.every(inside)) {
      for (const [, word] of list) add("words", word);
      return;
    }
    for (const [index, word] of list) {
      range.setStart(node, index);
      range.setEnd(node, index + word.length);
      const first = [...range.getClientRects()].find((r) => r.width > 0 && r.height > 0);
      if (first && centerIn(first, box)) add("words", word);
    }
  };
  const walk = (start) => {
    const walker = document.createTreeWalker(start, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.nodeType === Node.TEXT_NODE) {
        text(node);
        continue;
      }
      element(node);
      if (node.shadowRoot) walk(node.shadowRoot);
    }
  };
  walk(body);
  return { counts, items };
})()`;
/** The noun of a kind, for one item and for more items. */
const NOUNS = {
	words: ["word", "words"],
	controls: ["control", "controls"],
	links: ["link", "links"],
	labels: ["label word", "label words"]
};
/** This function gives a count with the noun of its kind, for example `1 word` or `3 label words`. */
function screenCount(kind, count) {
	return `${count} ${NOUNS[kind][count === 1 ? 0 : 1]}`;
}
/** The kinds as the CLI and package.json write them, with the field `exact`. */
const FIELDS = /* @__PURE__ */ new Set([...SCREEN_KINDS, "exact"]);
/**
* This function makes a budget from a page and an object of limits. A limit is a whole number from 0. The field `exact` is a
* boolean. Another field, no limit or a bad value gives an Error. `where` names the source in the text of an Error.
*/
function screenBudget(page, value, where) {
	if (!page.startsWith("/") || page.includes(":") || page.includes("\\")) return /* @__PURE__ */ new Error(`${where}: a page is a path from the site home that starts with /, not ${JSON.stringify(page)}`);
	if (typeof value !== "object" || value === null || Array.isArray(value)) return /* @__PURE__ */ new Error(`${where}: the budget of ${page} must be an object of limits, not ${JSON.stringify(value)}`);
	const limits = {};
	let exact = false;
	for (const [key, limit] of Object.entries(value)) {
		if (!FIELDS.has(key)) return /* @__PURE__ */ new Error(`${where}: the budget of ${page} has the field ${JSON.stringify(key)}. The fields are ${[...FIELDS].join(", ")}`);
		if (key === "exact") {
			if (typeof limit !== "boolean") return /* @__PURE__ */ new Error(`${where}: the field exact of the budget of ${page} must be true or false, not ${JSON.stringify(limit)}`);
			exact = limit;
			continue;
		}
		if (typeof limit !== "number" || !Number.isSafeInteger(limit) || limit < 0) return /* @__PURE__ */ new Error(`${where}: the limit ${key} of the budget of ${page} must be a whole number from 0, not ${JSON.stringify(limit)}`);
		limits[key] = limit;
	}
	if (Object.keys(limits).length === 0) return /* @__PURE__ */ new Error(`${where}: the budget of ${page} has no limit. Give one or more of ${SCREEN_KINDS.join(", ")}`);
	return {
		page,
		limits,
		exact
	};
}
/**
* This function parses one value of `--screen-budget`: `<page>=<kind>:<count>,...`, with `exact` as an optional last part.
* An example is `/=words:1,controls:1,links:1,labels:15,exact`. A bad value gives an Error.
*/
function parseScreenBudget(entry) {
	const where = "--screen-budget";
	const split = entry.indexOf("=");
	if (split <= 0) return /* @__PURE__ */ new Error(`${where} must be <page>=<kind>:<count>,..., not ${JSON.stringify(entry)}`);
	const page = entry.slice(0, split).trim();
	const value = {};
	for (const part of entry.slice(split + 1).split(",").map((text) => text.trim())) {
		if (part === "exact") {
			value["exact"] = true;
			continue;
		}
		const match = /^([a-z]+):(\d+)$/.exec(part);
		if (match === null) return /* @__PURE__ */ new Error(`${where}: the part ${JSON.stringify(part)} of ${JSON.stringify(entry)} must be <kind>:<count> or exact`);
		const [, key = "", count = ""] = match;
		if (Object.hasOwn(value, key)) return /* @__PURE__ */ new Error(`${where}: ${JSON.stringify(entry)} gives the limit ${key} two times`);
		value[key] = Number(count);
	}
	return screenBudget(page, value, where);
}
/**
* This function reads the budgets from the field `sitePages.screenBudget` of the package.json in `cwd`: an object from a page to
* its limits, for example `{ "/": { "words": 1, "links": 1, "exact": true } }`. No file, no JSON or no field gives no budget.
* A bad field gives an Error.
*/
function readScreenBudgets(cwd) {
	let manifest;
	try {
		manifest = JSON.parse(readFileSync(join(cwd, "package.json"), "utf8"));
	} catch {
		return [];
	}
	const pages = typeof manifest === "object" && manifest !== null ? manifest.sitePages : void 0;
	const value = typeof pages === "object" && pages !== null ? pages.screenBudget : void 0;
	if (value === void 0) return [];
	const where = "the field sitePages.screenBudget of package.json";
	if (typeof value !== "object" || value === null || Array.isArray(value)) return /* @__PURE__ */ new Error(`${where} must be an object from a page to its limits, not ${JSON.stringify(value)}`);
	const budgets = [];
	for (const [page, limits] of Object.entries(value)) {
		const budget = screenBudget(page, limits, where);
		if (budget instanceof Error) return budget;
		budgets.push(budget);
	}
	return budgets;
}
/** This function gives the first items of a list as quoted text, with the count of the others. */
function quoted(items, count) {
	const shown = items.slice(0, 8).map((item) => JSON.stringify(item.length > 60 ? `${item.slice(0, 59)}…` : item));
	return count > shown.length ? `${shown.join(", ")} and ${count - shown.length} more` : shown.join(", ");
}
/**
* This function gives the result of each budget over the views of the check. The views of a page with a measure give the
* counts of each width. A count over its limit at a width is a problem of that width. With `exact`, a largest count under its
* limit is a problem too. A budget with no measured view of its page fails.
*/
function screenResults(budgets, views) {
	return budgets.map((budget) => {
		const measured = views.filter((view) => view.page === budget.page && view.screen !== void 0);
		const widths = measured.map((view) => ({
			width: view.width,
			counts: view.screen.counts
		}));
		const problems = [];
		if (measured.length === 0) {
			problems.push(`the check measured no first screen of ${budget.page}: each view of the page failed before the count`);
			return {
				page: budget.page,
				limits: budget.limits,
				exact: budget.exact,
				widths,
				ok: false,
				problems
			};
		}
		const largest = Object.fromEntries(SCREEN_KINDS.map((kind) => [kind, Math.max(...widths.map((entry) => entry.counts[kind]))]));
		for (const kind of SCREEN_KINDS) {
			const limit = budget.limits[kind];
			if (limit === void 0) continue;
			for (const view of measured) {
				const count = view.screen.counts[kind];
				if (count > limit) problems.push(`the first screen of ${budget.page} at ${view.width} px has ${screenCount(kind, count)}, over the budget of ${limit}: ${quoted(view.screen.items[kind], count)}`);
			}
			if (budget.exact && largest[kind] < limit) problems.push(`the first screen of ${budget.page} has at most ${screenCount(kind, largest[kind])}, under the budget of ${limit}: lower the budget to ${largest[kind]}, so the gain holds`);
		}
		return {
			page: budget.page,
			limits: budget.limits,
			exact: budget.exact,
			largest,
			widths,
			ok: problems.length === 0,
			problems
		};
	});
}
/** This function gives a count and its limit, for example `3/5`, or the count alone when the kind has no limit. */
function screenCell(result, kind) {
	const count = result.largest === void 0 ? "-" : String(result.largest[kind]);
	const limit = result.limits[kind];
	return limit === void 0 ? count : `${count}/${limit}`;
}
/** This function gives the log line of the result of one budget. */
function screenLine(result) {
	const counts = SCREEN_KINDS.map((kind) => `${kind} ${screenCell(result, kind)}`).join(", ");
	const problems = result.problems.length > 0 ? `\n  - ${result.problems.join("\n  - ")}` : "";
	return `${result.ok ? "PASS" : "FAIL"} first screen ${result.page}${result.exact ? " (exact)" : ""}: ${counts}${problems}`;
}

/** This function makes a text safe for a cell of a Markdown table. It escapes `\`, `|`, `<` and `>`. It changes each new line to a space. */
function cell(text) {
	return text.replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\r?\n/g, " ");
}

/**
* The `site-pages check` command. It opens the pages of a built site (or of a live URL) in a
* headless Chromium at phone and desktop widths, in the light and the dark scheme.
*
* A view fails when the page is wider than the screen or an element goes past the right edge. It
* also fails when a text area hides its text, a box cuts text (`cutProblems`) or the page shows no text. A console error, an
* exception and a failed request of the site also fail it. A script that does not load and a failed check of the probe
* fail it too. The command
* writes a screenshot of each view. A size budget of the built files (`budget.ts`) fails the check when a file is too large.
*
* The probe of the main element (`main-text.ts`) reports a page with no `main` element, or with one that shows no text.
* The text probe (`text-layout.ts`) reports text past the left edge of the screen, texts that overlap and cut placeholders.
* The contrast probe (`contrast.ts`) reports a text that is too near to the color of its background, in each scheme. The bar
* probe (`one-bar.ts`) reports a page with no bar at its top or with more than one. The null probe (`null-text.ts`) finds the word
* null or undefined on a page, when a site asks for it.
*
* The first view of each page also reads the HTML that the server sent, before any script changed it. The view reports, or fails,
* an HTML with no `h1` or with too little text for a reader with no script (`noscript.ts`).
*/
/** The width of a common phone in CSS pixels. The check measures each page at this width, also when `widths` does not have it. */
const COMMON_PHONE_WIDTH = 390;
/**
* This function gives the width of the phone view that also measures the page at `COMMON_PHONE_WIDTH`: the phone width that is
* the nearest to it. It gives undefined when `widths` has the common width, or has no phone.
*/
function nearPhoneWidth(widths) {
	if (widths.includes(390)) return void 0;
	const far = (width) => Math.abs(width - 390);
	return widths.filter((width) => width < 768).toSorted((a, b) => far(a) - far(b))[0];
}
/** The default time limit of the scroll and of the islands of a view, in milliseconds. */
const ISLAND_LIMIT_MS = 1e4;
/**
* This function gives a page expression that scrolls the page to its end, one screen at a time, and then back to the top.
* Thus each part that starts when it comes into view starts before the measure. Examples are an Astro island with
* `client:visible` and an image with `loading="lazy"`. Then the expression waits until no Astro island waits to start.
* An island that the page does not show and an island of a media query that does not match do not count.
* The expression gives the islands that did not start in `limitMs`.
*/
function revealExpression(limitMs) {
	return `(async () => {
  const end = performance.now() + ${String(limitMs)};
  const frame = () => new Promise((done) => requestAnimationFrame(() => setTimeout(done, 0)));
  const root = document.scrollingElement ?? document.documentElement;
  const step = Math.max(Math.round(innerHeight * 0.8), 100);
  for (let top = 0; top < root.scrollHeight && performance.now() < end; top += step) {
    scrollTo({ top, behavior: "instant" });
    await frame();
    await frame();
  }
  scrollTo({ top: root.scrollHeight, behavior: "instant" });
  await frame();
  const waiting = () => [...document.querySelectorAll("astro-island[ssr]")].filter((island) => {
    const client = island.getAttribute("client") ?? "";
    if (client === "media") {
      try {
        const query = JSON.parse(island.getAttribute("opts") ?? "{}").value;
        if (typeof query === "string" && !matchMedia(query).matches) return false;
      } catch {}
    }
    if (client === "visible" && ![...island.children].some((child) => child.getClientRects().length > 0)) return false;
    return true;
  });
  while (waiting().length > 0 && performance.now() < end) await new Promise((done) => setTimeout(done, 50));
  scrollTo({ top: 0, behavior: "instant" });
  await frame();
  await frame();
  return waiting().map((island) => (island.getAttribute("component-url") ?? "").split("/").pop() + " (client:" + (island.getAttribute("client") ?? "") + ")");
})()`;
}
/**
* This function gives the problems of the cuts of a view with the given width. A box that clips text is a problem at each width.
* A table or a code block in a box that scrolls is a problem only on a phone. A phone shows no scroll bar, but a desktop shows one.
* The summary and the log give the page of each problem.
*/
function cutProblems(cuts, width) {
	const widths = (cut) => `${cut.element} in ${cut.box}: content of ${cut.scrollWidth} px in a box of ${cut.clientWidth} px, "${cut.text}"`;
	return cuts.flatMap((cut) => {
		if (cut.kind === "clip") return [`a box cuts text at ${width} px: ${widths(cut)}. Make the content fit, or add data-overflow-ok to the box.`];
		const what = cut.kind === "code" ? "a code block" : "a table";
		if (cut.deadCue === true) return width < 768 ? [`${what} goes out of view at ${width} px: ${widths(cut)}. The box has the class scroll-cue, but its computed style has no animation and no shade. Read the served CSS.`] : [];
		if (width < 768) return [`${what} goes out of view at ${width} px: ${widths(cut)}. Make ${cut.kind === "code" ? "the lines" : "the table"} fit, give the box the class scroll-cue, or add data-overflow-ok to the box.`];
		return [];
	});
}
/**
* This function gives the width problems of a measure of a view with the given width. The problems are a page that is too
* wide, an element past the right edge, a text area that hides text, and cuts (`cutProblems`).
*/
function widthProblems(measure, width) {
	const problems = measure.scrollWidth > width ? [`the page is wider than the screen: ${measure.scrollWidth} > ${width}`] : [];
	for (const past of measure.past) problems.push(`past the right edge: ${past}`);
	for (const clipped of measure.clipped) problems.push(`a text area hides its text: ${clipped}`);
	problems.push(...cutProblems(measure.cut, width));
	return problems;
}
/** This function gives the file name part of a page: `/` is `home`, `/releases/` is `releases`. */
function pageSlug(page) {
	const slug = page.split("/").filter((part) => part !== "").join("/").replace(/[^A-Za-z0-9._-]+/g, "_");
	return slug === "" ? "home" : slug;
}
/**
* This function gives the code of the probe of each page of `pages`, in the same order. A page with no probe gives undefined.
* `probe` goes to the first page, and each entry of `probes` goes to its page.
*
* @throws Error when a key of `probes` is not a page, or when the first page has `probe` and an entry of `probes`
*/
function pageProbes(options) {
	const probes = options.probes ?? {};
	const unknown = Object.keys(probes).filter((page) => !options.pages.includes(page));
	if (unknown.length > 0) throw new Error(`a probe names a page that the check does not open: ${unknown.join(", ")}. The pages are ${options.pages.join(", ")}.`);
	const first = options.pages[0];
	if (options.probe !== void 0 && first !== void 0 && Object.hasOwn(probes, first)) throw new Error(`the first page ${first} has two probes: give it probe or an entry of probes, not both`);
	return options.pages.map((page, index) => Object.hasOwn(probes, page) ? probes[page] : index === 0 ? options.probe : void 0);
}
/**
* This function checks the site. It starts one browser and, for `out`, one server, and stops both at
* the end.
*
* @throws Error when there is no browser, or the browser does not start
*/
async function checkSite(options) {
	const log = options.log ?? (() => {});
	const executable = findBrowser(options.browser);
	if (executable === void 0) throw new Error("no Chromium browser was found: give --browser, set SITE_CHECK_BROWSER, or install the Chromium of Playwright");
	if (options.pages.length === 0) throw new Error("no page to check");
	const probes = pageProbes(options);
	if (options.out === void 0 && options.url === void 0) throw new Error("give out or url");
	if (options.offline === true && options.out === void 0) throw new Error("the offline check needs out: it stops the server of the folder to cut the network");
	const budgetList = options.budgets ?? [];
	if (budgetList.length > 0 && options.out === void 0) throw new Error("a size budget needs out: it reads the files of the folder");
	const budgets = options.out === void 0 || budgetList.length === 0 ? void 0 : checkBudgets(options.out, budgetList);
	const screenBudgets = options.screenBudgets ?? [];
	const unknownPage = screenBudgets.find((budget) => !options.pages.includes(budget.page));
	if (unknownPage !== void 0) throw new Error(`the first-screen budget of ${unknownPage.page} names a page that the check does not open: give it in pages`);
	for (const budget of budgets ?? []) log(budgetLine(budget));
	const notFound = options.out === void 0 ? void 0 : checkNotFound(options.out, options.notFound ?? "report");
	for (const problem of notFound?.problems ?? []) log(notFound?.mode === "fail" ? `FAIL ${problem}` : `~ report only: ${problem}`);
	if (options.headers !== void 0 && Object.keys(options.headers).length > 0 && options.out === void 0) throw new Error("headers need out: only the server of the folder sends them");
	const server = options.out !== void 0 ? await serve(options.out, options.base ?? "/", options.headers) : void 0;
	const views = [];
	let homeUrl;
	let browser;
	try {
		const home = server?.url ?? options.url ?? "";
		homeUrl = new URL(withEndSlash(home));
		const origin = homeUrl.origin;
		const start = async () => {
			browser = await launch(executable, void 0, options.callMs);
			const { page } = browser;
			const events = watch(page, origin);
			await Promise.all([
				page.send("Page.enable"),
				page.send("Runtime.enable"),
				page.send("Network.enable"),
				page.send("Log.enable")
			]);
			await page.send("Target.setAutoAttach", {
				autoAttach: true,
				waitForDebuggerOnStart: false,
				flatten: true
			});
			await page.send("Page.addScriptToEvaluateOnNewDocument", { source: LOAD_WATCH });
			await page.send("Page.addScriptToEvaluateOnNewDocument", { source: BARE_ERROR_WATCH });
			pointers.set(page, await enablePointerInput(page));
			return {
				page,
				events
			};
		};
		let { page, events } = await start();
		const restart = async () => {
			await browser?.close();
			browser = void 0;
			return start();
		};
		if (options.shots) mkdirSync(options.shots, { recursive: true });
		if (options.noScriptProblems === void 0 && options.noScriptChars !== false && options.noScript !== "off") log("the check does not read the HTML for a reader with no script: this start has no measure of the text");
		for (const [index, path] of options.pages.entries()) {
			const target = new URL(pathFromHome(path), homeUrl).href;
			for (const width of options.widths) for (const scheme of options.schemes) {
				const probe = scheme === options.schemes[0] ? probes[index] : void 0;
				const first = width === options.widths[0] && scheme === options.schemes[0];
				const floor = options.noScriptChars ?? 200;
				const input = {
					target,
					path,
					width,
					scheme,
					probe,
					noScriptChars: first && floor !== false && options.noScript !== "off" && options.noScriptProblems !== void 0 ? floor : void 0,
					options
				};
				let { view, hung } = await checkView(page, events, input);
				if (hung) {
					log(`the browser did not answer at ${path} ${width} ${scheme}: the check starts a new browser and tries the view again`);
					({page, events} = await restart());
					const first = view.problems;
					({view, hung} = await checkView(page, events, input));
					view.retried = first;
					if (hung) {
						log(`the browser did not answer again at ${path} ${width} ${scheme}: the check starts a new browser`);
						({page, events} = await restart());
					}
				}
				views.push(view);
				log(viewLine(view));
			}
		}
		if (options.offline === true && server !== void 0) {
			({page, events} = await restart());
			const notReady = await offlineReady(page, homeUrl.href, options.timeoutMs);
			await server.close();
			await page.send("Network.emulateNetworkConditions", {
				offline: true,
				latency: 0,
				downloadThroughput: -1,
				uploadThroughput: -1
			});
			const width = options.widths[0] ?? 1280;
			const scheme = options.schemes[0] ?? "light";
			for (const path of options.pages) {
				const target = new URL(pathFromHome(path), homeUrl).href;
				const view = notReady === void 0 ? (await checkView(page, events, {
					target,
					path,
					width,
					scheme,
					probe: void 0,
					noScriptChars: void 0,
					options,
					offline: true
				})).view : {
					page: path,
					width,
					scheme,
					ok: false,
					problems: [notReady],
					offline: true
				};
				views.push(view);
				log(viewLine(view));
			}
		}
	} finally {
		await browser?.close();
		await server?.close();
	}
	const screens = screenBudgets.length === 0 ? void 0 : screenResults(screenBudgets, views);
	for (const screen of screens ?? []) log(screenLine(screen));
	const site = options.out === void 0 ? { url: homeUrl.href } : {
		out: options.out,
		base: options.base ?? "/",
		headers: options.headers
	};
	const slowPhone = options.slowPhone === void 0 ? void 0 : await measureSlowPhone({
		...options.slowPhone,
		browser: executable,
		site,
		page: options.pages[0] ?? "/",
		settleMs: options.settleMs,
		timeoutMs: options.timeoutMs,
		callMs: options.callMs,
		log
	});
	const result = {
		ok: views.length > 0 && views.every((view) => view.ok) && (budgets ?? []).every((budget) => budget.ok) && (screens ?? []).every((screen) => screen.ok) && !(notFound?.mode === "fail" && notFound.problems.length > 0) && slowPhone?.gate?.ok !== false,
		url: homeUrl.href,
		browser: executable,
		views,
		...budgets === void 0 ? {} : { budgets },
		...screens === void 0 ? {} : { screens },
		...notFound === void 0 ? {} : { notFound },
		...slowPhone === void 0 ? {} : { slowPhone }
	};
	if (options.shots) {
		writeFileSync(join(options.shots, "report.json"), `${JSON.stringify(result, null, 2)}\n`);
		writeFileSync(join(options.shots, "summary.md"), summary(result));
	}
	return result;
}
/** This function gives the log line of a view. */
function viewLine(view) {
	const measure = view.measure ? ` scrollWidth=${view.measure.scrollWidth} innerWidth=${view.measure.innerWidth}` : "";
	const probe = view.probe ? ` probe ${view.probe.filter((c) => c.ok).length}/${view.probe.length}` : "";
	const screen = view.screen ? ` screen ${SCREEN_KINDS.map((kind) => `${kind}=${view.screen?.counts[kind] ?? 0}`).join(" ")}` : "";
	const problems = view.problems.length > 0 ? `\n  - ${view.problems.join("\n  - ")}` : "";
	const notes = [
		...reportedOnly(view).map(bareErrorProblem),
		...wideReportedOnly(view).map(wideFontProblem),
		...textReportedOnly(view),
		...mainReportedOnly(view),
		...noScriptReportedOnly(view),
		...labelsReportedOnly(view),
		...contrastReportedOnly(view),
		...barReportedOnly(view),
		...nullReportedOnly(view),
		...view.warnings ?? []
	].map((entry) => `\n  ~ report only: ${entry}`).join("");
	return `${view.ok ? "PASS" : "FAIL"}${view.retried ? " (retried)" : ""} ${view.page} ${view.width} ${view.scheme}${view.offline ? " offline" : ""}${measure}${screen}${probe}${problems}${notes}`;
}
/** The bare error texts of a view that are not problems of the view: the mode is report. */
function reportedOnly(view) {
	return (view.bareErrors ?? []).filter((entry) => !view.problems.includes(bareErrorProblem(entry)));
}
/** The width problems in a wide font of a view that are not problems of the view: the mode is report. */
function wideReportedOnly(view) {
	return (view.wideFont ?? []).filter((entry) => !view.problems.includes(wideFontProblem(entry)));
}
/** The problems of the text probe of a view that are not problems of the view: the mode is report. */
function textReportedOnly(view) {
	return (view.textLayout ?? []).filter((entry) => !view.problems.includes(entry));
}
/** The problem of the main element of a view that is not a problem of the view: the mode is report. */
function mainReportedOnly(view) {
	return (view.mainText ?? []).filter((entry) => !view.problems.includes(entry));
}
/** The problems of the HTML for a reader with no script that are not problems of the view: the mode is report. */
function noScriptReportedOnly(view) {
	return (view.noScript ?? []).filter((entry) => !view.problems.includes(entry));
}
/** The problems of the label probe of a view that are not problems of the view: the mode is report. */
function labelsReportedOnly(view) {
	return (view.labels ?? []).filter((entry) => !view.problems.includes(entry));
}
/** The problems of the contrast probe of a view that are not problems of the view: the mode is report. */
function contrastReportedOnly(view) {
	return (view.contrast ?? []).filter((entry) => !view.problems.includes(entry));
}
/** The problem of the bars of a view that is not a problem of the view: the mode is report. */
function barReportedOnly(view) {
	return (view.oneBar ?? []).filter((entry) => !view.problems.includes(entry));
}
/** The texts of a view with the word null or undefined that are not problems of the view: the mode is report. */
function nullReportedOnly(view) {
	return (view.nullText ?? []).filter((entry) => !view.problems.includes(entry));
}
/**
* This function gives a page expression that waits until a service worker of the site controls the page. The expression gives an
* empty text when a worker controls the page, else the problem.
*/
function offlineReadyExpression(limitMs) {
	return `(async () => {
  if (!("serviceWorker" in navigator)) return "the browser has no service worker API";
  const end = performance.now() + ${String(limitMs)};
  const later = new Promise((done) => setTimeout(() => done(false), ${String(limitMs)}));
  const ready = await Promise.race([navigator.serviceWorker.ready.then(() => true), later]);
  if (!ready) return "no service worker of the site became active in ${String(limitMs)} ms: the site has no offline copy";
  while (!navigator.serviceWorker.controller && performance.now() < end) await new Promise((done) => setTimeout(done, 50));
  return navigator.serviceWorker.controller ? "" : "the service worker of the site did not take control of the page in ${String(limitMs)} ms";
})()`;
}
/** This function opens the home page with the network on, and waits for its service worker. It gives the problem, or undefined. */
async function offlineReady(page, home, timeoutMs) {
	try {
		const loaded = page.once("Page.loadEventFired", timeoutMs);
		const navigation = await page.send("Page.navigate", { url: home });
		if (navigation.errorText) return `the home page did not open before the network went off: ${navigation.errorText}`;
		await loaded;
		const problem = await page.evaluate(offlineReadyExpression(timeoutMs));
		return problem === "" ? void 0 : problem;
	} catch (error) {
		return `the check did not see the service worker of the site: ${error instanceof Error ? error.message : String(error)}`;
	}
}
/**
* This function gives the HTML that the server sent for the document of a navigation, before any script changed it.
* The request of a navigation has the id of its loader. A page that the function cannot read gives an error, not a pass.
*/
async function documentHtml(page, loaderId) {
	if (loaderId === void 0) throw new Error("the navigation has no loader");
	const { body, base64Encoded } = await page.send("Network.getResponseBody", { requestId: loaderId });
	return base64Encoded ? Buffer.from(body, "base64").toString("utf8") : body;
}
/**
* A script that each page starts before its own scripts. A script or a style sheet that does not load fires `error` on its
* element. This script writes that event as a console error. Thus a module script whose imports do not load is a problem too.
* Such a script throws no exception. Its failed request can go to another origin, for example `node:perf_hooks` in a page bundle.
*/
const LOAD_WATCH = `addEventListener("error", (event) => {
  const element = event.target;
  if (!(element instanceof HTMLScriptElement || element instanceof HTMLLinkElement)) return;
  console.error("failed to load " + element.tagName.toLowerCase() + ": " + (element.getAttribute("src") ?? element.getAttribute("href") ?? "(inline)"));
}, true);`;
/** This expression reads the pattern of the paths that other sites of the origin serve. An empty text means no pattern. */
const OTHER_PATHS = `document.querySelector('meta[name="site-check-other-paths"]')?.content ?? ""`;
function watch(page, origin) {
	let problems = [];
	let refused = [];
	let documents = /* @__PURE__ */ new Map();
	const urls = /* @__PURE__ */ new Map();
	const own = (url) => {
		try {
			const parsed = new URL(url);
			return parsed.origin === origin && parsed.pathname !== "/favicon.ico";
		} catch {
			return false;
		}
	};
	page.on("Runtime.exceptionThrown", (params) => {
		const details = params["exceptionDetails"];
		problems.push({
			id: "exception",
			text: `exception: ${(details.exception?.description ?? details.text ?? "").split("\n")[0]}`
		});
	});
	page.on("Runtime.consoleAPICalled", (params) => {
		if (params["type"] !== "error" && params["type"] !== "assert") return;
		const args = params["args"] ?? [];
		problems.push({
			id: "console-error",
			text: `console.error: ${args.map((arg) => String(arg.value ?? arg.description ?? "")).join(" ").slice(0, 300)}`
		});
	});
	page.on("Target.attachedToTarget", (params) => {
		const sessionId = String(params["sessionId"]);
		if (!(params["targetInfo"]?.type ?? "").endsWith("worker")) return;
		Promise.all([page.send("Runtime.enable", {}, sessionId), page.send("Log.enable", {}, sessionId)]).catch(() => {});
	});
	page.on("Log.entryAdded", (params) => {
		const entry = params["entry"];
		if (entry.source === "security" && entry.level === "error") problems.push({
			id: "security",
			text: `security: ${(entry.text ?? "").slice(0, 300)}`
		});
	});
	page.on("Network.requestWillBeSent", (params) => {
		urls.set(String(params["requestId"]), String(params["request"].url));
	});
	page.on("Network.responseReceived", (params) => {
		const response = params["response"];
		if (response.status >= 400 && own(response.url)) refused.push(response);
		if (params["type"] === "Document") {
			const header = Object.entries(response.headers ?? {}).find(([name]) => name.toLowerCase() === FALLBACK_HEADER)?.[1];
			documents.set(urls.get(String(params["requestId"])) ?? response.url, {
				fromServiceWorker: response.fromServiceWorker === true,
				fallback: header === "fallback"
			});
		}
	});
	page.on("Network.loadingFailed", (params) => {
		const url = urls.get(String(params["requestId"])) ?? "";
		if ((own(url) || params["type"] === "Script") && params["canceled"] !== true) problems.push({
			id: "request-failed",
			text: `request failed (${String(params["errorText"])}): ${url}`
		});
	});
	return {
		reset: () => {
			problems = [];
			refused = [];
			documents = /* @__PURE__ */ new Map();
		},
		document: (url) => documents.get(url),
		problems: (other) => {
			const shown = refused.filter((response) => other?.test(new URL(response.url).pathname) !== true);
			return [...problems, ...shown.map((response) => ({
				id: "http-status",
				text: `HTTP ${response.status}: ${response.url}`
			}))];
		}
	};
}
/** The pointer input of each started page. A probe of a view uses it, and the end of the view resets it. */
const pointers = /* @__PURE__ */ new WeakMap();
async function checkView(page, events, input) {
	const { target, path, width, scheme, probe, options } = input;
	const view = {
		page: path,
		width,
		scheme,
		ok: false,
		problems: [],
		...input.offline === true ? { offline: true } : {}
	};
	const findings = [];
	const add = (id, ...texts) => {
		for (const text of texts) findings.push({
			id,
			text
		});
	};
	let other;
	let hung = false;
	try {
		await page.send("Emulation.setDeviceMetricsOverride", {
			width,
			height: 900,
			deviceScaleFactor: 1,
			mobile: width < 768
		});
		await page.send("Emulation.setEmulatedMedia", { features: [{
			name: "prefers-color-scheme",
			value: scheme
		}] });
		events.reset();
		const loaded = page.once("Page.loadEventFired", options.timeoutMs);
		const navigation = await page.send("Page.navigate", { url: target });
		if (navigation.errorText) throw new Error(`the page did not open: ${navigation.errorText}`);
		await loaded;
		if (input.noScriptChars !== void 0 && options.noScriptProblems !== void 0) {
			let found;
			try {
				found = options.noScriptProblems(await documentHtml(page, navigation.loaderId), input.noScriptChars);
			} catch (error) {
				if (error instanceof NoReplyError) throw error;
				found = [`with no script, the HTML of the page cannot be read: ${error instanceof Error ? error.message : String(error)}`];
			}
			if (found.length > 0) {
				view.noScript = found;
				if (options.noScript === "fail") add("no-script", ...found);
			}
		}
		await page.evaluate("document.fonts ? document.fonts.ready.then(() => true) : true");
		await new Promise((done) => setTimeout(done, options.settleMs));
		const islandMs = options.islandMs ?? 1e4;
		const stuck = await page.evaluate(revealExpression(islandMs));
		for (const island of stuck) add("island", `an island did not start in ${String(islandMs)} ms after a scroll to the end: ${island}`);
		const pattern = await page.evaluate(OTHER_PATHS);
		if (pattern !== "") other = new RegExp(pattern);
		const measure = await page.evaluate(MEASURE);
		view.measure = measure;
		const fits = widthProblems(measure, width);
		add("width", ...fits);
		if (measure.text === 0) add("text-shown", "the page shows no text");
		const textMode = options.textLayout ?? "report";
		if (textMode !== "off" && scheme === options.schemes[0] && input.offline !== true) {
			let found;
			try {
				found = textLayoutProblems(await page.evaluate(TEXT_LAYOUT));
			} catch (error) {
				if (error instanceof NoReplyError) throw error;
				found = [`the text probe failed: ${error instanceof Error ? error.message : String(error)}`];
			}
			if (found.length > 0) {
				view.textLayout = found;
				if (textMode === "fail") add("text-layout", ...found);
			}
		}
		const mainMode = options.mainText ?? "report";
		if (mainMode !== "off" && scheme === options.schemes[0] && input.offline !== true) {
			const found = mainTextProblems(await page.evaluate(MAIN_TEXT));
			if (found.length > 0) {
				view.mainText = found;
				if (mainMode === "fail") add("main-text", ...found);
			}
		}
		const labelMode = options.labels ?? "report";
		if (labelMode !== "off" && scheme === options.schemes[0] && input.offline !== true) {
			let found;
			try {
				found = (await page.evaluate(labelsExpression(options.labelsAccept))).map(labelProblem);
			} catch (error) {
				if (error instanceof NoReplyError) throw error;
				found = [`the label probe failed: ${error instanceof Error ? error.message : String(error)}`];
			}
			if (found.length > 0) {
				view.labels = found;
				if (labelMode === "fail") add("labels", ...found);
			}
		}
		const contrastMode = options.contrast ?? "report";
		if (contrastMode !== "off" && input.offline !== true) {
			let found;
			try {
				const reading = await page.evaluate(CONTRAST);
				found = contrastProblems(reading);
				if (reading.skipped > 0) view.contrastUnread = reading.skipped;
			} catch (error) {
				if (error instanceof NoReplyError) throw error;
				found = [`the contrast probe failed: ${error instanceof Error ? error.message : String(error)}`];
			}
			if (found.length > 0) {
				view.contrast = found;
				if (contrastMode === "fail") add("contrast", ...found);
			}
		}
		const barMode = options.oneBar ?? "report";
		if (barMode !== "off" && scheme === options.schemes[0] && input.offline !== true) {
			const found = oneBarProblems(await page.evaluate(BARS));
			if (found.length > 0) {
				view.oneBar = found;
				if (barMode === "fail") add("one-bar", ...found);
			}
		}
		if (scheme === options.schemes[0] && input.offline !== true) try {
			view.screen = await page.evaluate(SCREEN_COUNTS);
		} catch (error) {
			if (error instanceof NoReplyError) throw error;
			if ((options.screenBudgets ?? []).some((budget) => budget.page === path)) add("first-screen", `the count of the first screen failed: ${error instanceof Error ? error.message : String(error)}`);
		}
		if (options.shots) {
			const file = join(options.shots, `${pageSlug(path)}-${width}-${scheme}${input.offline === true ? "-offline" : ""}.png`);
			const height = Math.min(Math.max(measure.height, 1), 8e3);
			const shot = await page.send("Page.captureScreenshot", {
				format: "png",
				captureBeyondViewport: true,
				clip: {
					x: 0,
					y: 0,
					width,
					height,
					scale: 1
				}
			});
			writeFileSync(file, Buffer.from(shot.data, "base64"));
			view.shot = file;
		}
		if (width === nearPhoneWidth(options.widths) && scheme === options.schemes[0] && input.offline !== true && fits.length === 0) {
			const resize = async (to) => {
				await page.send("Emulation.setDeviceMetricsOverride", {
					width: to,
					height: 900,
					deviceScaleFactor: 1,
					mobile: true
				});
				await page.evaluate("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))");
			};
			await resize(390);
			add("width-390", ...widthProblems(await page.evaluate(MEASURE), 390));
			await resize(width);
		}
		if (probe !== void 0) {
			let checks;
			try {
				checks = await page.evaluate(probeExpression(probe)) ?? [];
			} finally {
				await pointers.get(page)?.reset().catch(() => void 0);
			}
			view.probe = checks;
			if (checks.length === 0) add("probe", "the probe made no check");
			for (const check of checks.filter((entry) => !entry.ok)) add("probe", `probe: ${check.name}${check.detail ? ` (${check.detail})` : ""}`);
		}
		const bare = await page.evaluate(BARE_ERRORS);
		if (bare.length > 0) {
			view.bareErrors = bare;
			if (options.bareErrors === "fail") add("bare-errors", ...bare.map(bareErrorProblem));
		}
		const nullMode = options.nullText ?? "off";
		if (nullMode !== "off" && scheme === options.schemes[0] && input.offline !== true) {
			let found;
			try {
				found = nullTextProblems(await page.evaluate(NULL_TEXT));
			} catch (error) {
				if (error instanceof NoReplyError) throw error;
				found = [`the null probe failed: ${error instanceof Error ? error.message : String(error)}`];
			}
			if (found.length > 0) {
				view.nullText = found;
				if (nullMode === "fail") add("null-text", ...found);
			}
		}
		const wideMode = options.wideFont ?? "report";
		if (wideMode !== "off" && scheme === options.schemes[0] && input.offline !== true && fits.length === 0) {
			await page.evaluate(WIDE_FONT);
			const wide = widthProblems(await page.evaluate(MEASURE), width);
			if (wide.length > 0) {
				view.wideFont = wide;
				if (wideMode === "fail") add("wide-font", ...wide.map(wideFontProblem));
			}
		}
	} catch (error) {
		hung = error instanceof NoReplyError;
		add("page-opens", error instanceof Error ? error.message : String(error));
	}
	if (input.offline === true && findings.length === 0) add("offline", ...offlineProblems(events.document(target)));
	findings.push(...events.problems(other));
	const { problems, warnings } = splitFindings(findings, options);
	view.problems = problems;
	if (warnings.length > 0) view.warnings = warnings;
	view.ok = problems.length === 0;
	return {
		view,
		hung
	};
}
/** This function gives the problems of the answer of a page with the network off. A page with no seen answer is a problem: the check cannot tell. */
function offlineProblems(answer) {
	if (answer === void 0) return ["the check saw no answer of the page, so it cannot tell if the service worker keeps the page"];
	if (!answer.fromServiceWorker) return ["the service worker did not answer the page"];
	if (answer.fallback) return ["the service worker does not keep the page: it gave the home page in its place"];
	return [];
}
/** This function gives the Markdown summary of a result, for the job summary of a workflow. */
function summary(result) {
	const failed = result.views.filter((view) => !view.ok);
	const retried = result.views.filter((view) => view.ok && view.retried !== void 0);
	const lines = [
		`### Site check: ${result.ok ? "passed" : "failed"}`,
		"",
		`${result.views.length - failed.length} of ${result.views.length} views passed, at ${result.url}.` + (retried.length > 0 ? ` ${retried.length} of them passed only on a second try, after the browser did not answer.` : ""),
		"",
		"| Page | Width | Scheme | Result | Problems |",
		"| --- | ---: | --- | --- | --- |",
		...result.views.map((view) => `| \`${view.page}\`${view.offline ? " (offline)" : ""} | ${view.width} | ${view.scheme} | ${view.ok ? "pass" : "**fail**"}${view.retried ? " (retried)" : ""}${view.probe ? ` (probe ${view.probe.filter((c) => c.ok).length}/${view.probe.length})` : ""} | ${view.problems.map(cell).join("<br>")} |`),
		""
	];
	const reported = result.views.filter((view) => reportedOnly(view).length > 0);
	if (reported.length > 0) lines.push(`${reported.length} of ${result.views.length} views show an error text with no error view. The check does not fail, because package.json has no field sitePages.bareErrors with the value fail.`, "", ...new Set(reported.flatMap((view) => reportedOnly(view).map((entry) => `- \`${view.page}\`: ${cell(entry)}`))), "");
	const nulls = result.views.filter((view) => nullReportedOnly(view).length > 0);
	if (nulls.length > 0) lines.push(`${nulls.length} of ${result.views.length} views show the word null or undefined. The check does not fail, because its mode for this word is report.`, "", ...new Set(nulls.flatMap((view) => nullReportedOnly(view).map((entry) => `- \`${view.page}\` at ${view.width} px: ${cell(entry)}`))), "");
	const wide = result.views.filter((view) => wideReportedOnly(view).length > 0);
	if (wide.length > 0) lines.push(`${wide.length} of ${result.views.length} views fit only by the width of their fonts: in a wide font, they do not fit. A computer with wider fonts shows these problems. The check does not fail for it. From ${WIDE_FONT_FAILS_FROM}, it fails a site that gives no mode for the wide font.`, "", ...new Set(wide.flatMap((view) => wideReportedOnly(view).map((entry) => `- \`${view.page}\` at ${view.width} px: ${cell(entry)}`))), "");
	const texts = result.views.filter((view) => textReportedOnly(view).length > 0);
	if (texts.length > 0) lines.push(`${texts.length} of ${result.views.length} views have a text past the left edge of the screen, a text on a text, or a cut placeholder. The check does not fail, because package.json has no field sitePages.textLayout with the value fail.`, "", ...new Set(texts.flatMap((view) => textReportedOnly(view).map((entry) => `- \`${view.page}\` at ${view.width} px: ${cell(entry)}`))), "");
	const mains = result.views.filter((view) => mainReportedOnly(view).length > 0);
	if (mains.length > 0) lines.push(`${mains.length} of ${result.views.length} views show no main element, or one with no text. The check does not fail, because package.json has no field sitePages.mainText with the value fail.`, "", ...new Set(mains.flatMap((view) => mainReportedOnly(view).map((entry) => `- \`${view.page}\` at ${view.width} px: ${cell(entry)}`))), "");
	const scriptOnly = result.views.filter((view) => noScriptReportedOnly(view).length > 0);
	if (scriptOnly.length > 0) lines.push(`The HTML of ${scriptOnly.length} page(s) has no h1 or too little text for a reader with no script. The check does not fail for it. From ${NO_SCRIPT_FAILS_FROM}, it fails a site with no field sitePages.noScript in its package.json.`, "", ...scriptOnly.flatMap((view) => noScriptReportedOnly(view).map((entry) => `- \`${view.page}\`: ${cell(entry)}`)), "");
	const labelled = result.views.filter((view) => labelsReportedOnly(view).length > 0);
	if (labelled.length > 0) lines.push(`${labelled.length} of ${result.views.length} views have a control whose label leaves out its visible text. The check does not fail for it. From ${LABELS_FAILS_FROM}, it fails a site with no field sitePages.labels in its package.json.`, "", ...new Set(labelled.flatMap((view) => labelsReportedOnly(view).map((entry) => `- \`${view.page}\`: ${cell(entry)}`))), "");
	const faint = result.views.filter((view) => contrastReportedOnly(view).length > 0);
	if (faint.length > 0) lines.push(`${faint.length} of ${result.views.length} views have a text with too little contrast. The check does not fail, because package.json has no field sitePages.contrast with the value fail.`, "", ...new Set(faint.flatMap((view) => contrastReportedOnly(view).map((entry) => `- \`${view.page}\` in ${view.scheme}: ${cell(entry)}`))), "");
	const unread = result.views.filter((view) => (view.contrastUnread ?? 0) > 0);
	if (unread.length > 0) lines.push(`${unread.length} of ${result.views.length} views have texts with no contrast reading, because an image, a gradient or an effect is behind them. Look at these texts yourself.`, "", ...unread.map((view) => `- \`${view.page}\` at ${view.width} px in ${view.scheme}: ${String(view.contrastUnread)}`), "");
	const barred = result.views.filter((view) => barReportedOnly(view).length > 0);
	if (barred.length > 0) lines.push(`${barred.length} of ${result.views.length} views have no bar at the top, or more than one. The check does not fail, because package.json has no field sitePages.oneBar with the value fail.`, "", ...new Set(barred.flatMap((view) => barReportedOnly(view).map((entry) => `- \`${view.page}\` at ${view.width} px: ${cell(entry)}`))), "");
	const warned = result.views.filter((view) => (view.warnings ?? []).length > 0);
	if (warned.length > 0) lines.push(`${warned.length} of ${result.views.length} views have a problem of a new check. The check does not fail before the day of each problem.`, "", ...new Set(warned.flatMap((view) => (view.warnings ?? []).map((entry) => `- \`${view.page}\` at ${view.width} px: ${cell(entry)}`))), "");
	if (result.notFound !== void 0 && result.notFound.problems.length > 0) {
		const effect = result.notFound.mode === "fail" ? "The check fails." : `The check does not fail for it. From ${NOT_FOUND_FAILS_FROM}, it fails a site with no field sitePages.notFound in its package.json.`;
		lines.push(`The page of an unknown path is not correct. ${effect}`, "", ...result.notFound.problems.map((problem) => `- ${cell(problem)}`), "");
	}
	if (result.screens !== void 0 && result.screens.length > 0) lines.push("| First screen | Words | Controls | Links | Labels | Result |", "| --- | ---: | ---: | ---: | ---: | --- |", ...result.screens.map((screen) => {
		const problems = screen.problems.length > 0 ? `<br>${screen.problems.map(cell).join("<br>")}` : "";
		return `| \`${cell(screen.page)}\`${screen.exact ? " (exact)" : ""} | ${SCREEN_KINDS.map((kind) => screenCell(screen, kind)).join(" | ")} | ${screen.ok ? "pass" : "**fail**"}${problems} |`;
	}), "");
	if (result.budgets !== void 0 && result.budgets.length > 0) lines.push("| Size budget | Largest file | Gzip | Limit | Result |", "| --- | --- | ---: | ---: | --- |", ...result.budgets.map((budget) => {
		const largest = budget.files[0];
		const file = largest === void 0 ? "none" : `\`${cell(largest.file)}\``;
		const problems = budget.problems.length > 0 ? `<br>${budget.problems.map(cell).join("<br>")}` : "";
		return `| \`${cell(budget.pattern)}\` | ${file} | ${largest === void 0 ? "" : kilobytes(largest.gzip)} | ${kilobytes(budget.limit)} | ${budget.ok ? "pass" : "**fail**"}${problems} |`;
	}), "");
	if (result.slowPhone !== void 0) lines.push(...slowPhoneLines(result.slowPhone, cell));
	return lines.join("\n");
}
const CHECK_HELP = `Usage: site-pages check (--out <dir> | --url <url>) [options]

Opens the pages of the site in a headless Chromium at phone and desktop widths, in the light and
the dark scheme, and fails when a page is wider than the screen, an element goes past the right
edge, a text area hides its text, a box cuts text, a table goes out of view on a phone, a page
shows no text, or on a console error, an exception, a failed request of the site, a script that
does not load or a failed check of the probe. It reports each text past the left edge of the screen,
each text on a text and each placeholder that its field cuts (see --text-layout). Add data-overflow-ok to a box that is meant to
scroll or to clip. It reports each text with the shape of an error, for example "TypeError: Failed
to fetch", that a page shows outside an error view (<otel-error> or [data-error-view]).

The check also reads the HTML that the server sent for each page, before any script started. It finds
a page whose HTML has no h1, or less than 200 characters of text outside the head, script, style,
template and noscript elements. A search robot or a reader app that starts no script reads only
that text. The check reports such a page, and it fails the page from ${NO_SCRIPT_FAILS_FROM} (see --no-script).

Options:
  --out <dir>          The built site folder. The check serves it at --base.
  --url <url>          The URL of a live site home, in place of --out
  --repo <owner/name>  The GitHub repository, for the default base (default: $GITHUB_REPOSITORY)
  --base </name/>      The path of the site home (default: "/<name>/", or "/" for <owner>.github.io)
  --pages <paths>      The pages, from the site home, separated by commas (default: /)
  --widths <px>        The widths, separated by commas (default: 360,400,1280). The check also
                       measures each page at 390 px, in the view of the phone width that is
                       the nearest to it
  --schemes <list>     light, dark or both (default: light,dark)
  --probe <file>       A JavaScript file: the body of an async function with check(name, ok, detail),
                       wait, until, $, $$, type and click, and with the trusted input mouse and
                       touchscreen. It runs on the first page, in the first scheme, at each width. A .ts, .mts or .cts file is TypeScript: the check
                       removes its types and its line export {}.
  --page-probe <page>=<file>
                       The probe of one page of --pages, for example /structures/=probe.ts. Give
                       the option one time for each page. A page with no probe has none. The
                       first page takes --probe or --page-probe, not both.
  --shots <dir>        The folder for the screenshots, report.json and summary.md
  --browser <file>     The Chromium executable (default: $SITE_CHECK_BROWSER, the Chromium of
                       Playwright, else Chrome or Edge)
  --settle <ms>        The wait after the load event (default: 1500)
  --timeout <ms>       The time limit of a page load (default: 30000)
  --call-limit <ms>    The time limit of one call of the browser, also of a probe (default: 60000).
                       Give a larger limit to a probe that waits for a long job of the page.
  --offline            Also opens each page with the network off, at the first width and scheme.
                       A new browser opens the home page and waits for the service worker of the
                       site. Then the check stops the server. A page fails when the worker does not
                       answer it. It needs --out.
  --budget <glob>=<size>
                       A size budget of the files of --out, for example assets/*.js=280kB. A
                       file of the glob fails the check when its gzip size is over the size. A
                       glob with no file fails too. The unit is B, kB or MB (default kB). Give
                       the option one time for each budget. It needs --out.
  --header <name: value>
                       A header that the server of --out adds to each file, for example
                       "content-security-policy: default-src 'self'". Give the policy of the
                       live host, so the check finds a page that the policy breaks. Give the
                       option one time for each header. It needs --out. The field
                       sitePages.headers of the package.json in the working folder gives
                       headers too, as an object of names and values. --header replaces a
                       header of the same name.
  --bare-errors <mode> fail: an error text outside an error view fails the view. report: the
                       check reports it only. Default: the field sitePages.bareErrors of the
                       package.json in the working folder, else report.
  --wide-font <mode>   fail: a view that fits in its own fonts but not in a wide font (Verdana or
                       DejaVu Sans) fails. report: the check reports it only. off: no such pass.
                       Default: the field sitePages.wideFont of the package.json in the working
                       folder, else report before ${WIDE_FONT_FAILS_FROM} and fail from that day.
  --text-layout <mode> fail: a text that starts past the left edge of the screen, two texts that overlap, or a
                       placeholder that its field cuts, fail the view. report: the check reports them only. off: no such probe. Add
                       data-overlap-ok to a box whose text is meant to overlap. Default: the field
                       sitePages.textLayout of the package.json in the working folder, else report.
  --main-text <mode>   fail: a page with no main element, or with a main element that shows no text, fails the view.
                       report: the check reports it only. off: no such probe. Default: the field
                       sitePages.mainText of the package.json in the working folder, else report.
  --labels <mode>      fail: a control whose aria-label or aria-labelledby leaves out its visible text fails the
                       view. report: the check reports it only. off: no such probe. Default: the
                       field sitePages.labels of the package.json in the working folder, else
                       report before ${LABELS_FAILS_FROM} and fail from that day. The field
                       sitePages.labelsAccept gives the accepted controls, each with a selector
                       and a reason.
  --contrast <mode>    fail: a text with a contrast below 4.5 to 1 to its background, or below 3 to 1 for a
                       large text, fails the view. The check reads each scheme. report: the check
                       reports it only. off: no such probe. Default: the field sitePages.contrast
                       of the package.json in the working folder, else report.
  --one-bar <mode>     fail: a page with no bar at its top, or with more than one, fails the view. A bar is
                       the site bar or a header element of the page. report: the check reports it
                       only. off: no such probe. Default: the field sitePages.oneBar of the
                       package.json in the working folder, else report.
  --null-text <mode>   fail: the word null or undefined in a visible text fails the view. report: the check
                       reports it only. off: no such probe. A text in code does not count, and
                       data-null-ok accepts an element. Default: the field sitePages.nullText
                       of the package.json in the working folder, else off.
  --not-found <mode>   fail: a 404.html of --out with no noindex rule, or with the title of the home page,
                       fails the check. report: the check reports it only. off: no such read.
                       Default: the field sitePages.notFound of the package.json in the working
                       folder, else report before ${NOT_FOUND_FAILS_FROM} and fail from that day.
  --screen-budget <page>=<counts>
                       The budget of the first screen of one page of --pages: the view at the
                       top of the page, before a scroll. For example
                       /=words:1,controls:1,links:1,labels:15. The kinds are words, controls,
                       links and labels (the words of aria-label, title, alt and text for
                       screen readers only). A count over its limit at a width fails the check.
                       Add ,exact to fail also under the limit, so the budget goes down with
                       each gain. Give the option one time for each page. The field
                       sitePages.screenBudget of the package.json in the working folder gives
                       budgets too. --screen-budget replaces the budget of the same page.
  --slow-phone <rounds>
                       Also measures the first page on a phone with a slow network and a slow CPU
                       (150 ms for each request, 1.6 Mbit/s, CPU slowdown 4): the first paint, and
                       the time from a press on a link to the next page. The rounds are an odd
                       number from 1 to 25, and 0 skips the pass. The times do not fail the check,
                       but a file of limits in the field can. Then each of two arms has the rounds.
                       Default: the field sitePages.slowPhone of the package.json in the working
                       folder, for example { "rounds": 5, "marks": ["ready"] }, else 0. The marks
                       are names of performance marks of the page.
  --no-script <mode>   fail: a page whose HTML has no h1 or too little text for a reader with no script fails its first
                       view. report: the check reports it only. off: the check does not read the HTML. Default: the
                       field sitePages.noScript of the package.json in the working folder, else report before
                       ${NO_SCRIPT_FAILS_FROM} and fail from that day.
  --no-script-chars <n|off>
                       The least characters of text in the HTML of each page (default: 200). With 0,
                       only the rule of the h1 stays. With off, the check does not read the HTML.
  --help               Shows this text

With $GITHUB_STEP_SUMMARY, the check adds its table to the job summary.
`;
/**
* This function reads the value of `--no-script-chars`. The result is the option `noScriptChars` of `checkSite`.
* The word `off` gives `false`. A whole number from 0 gives that number. No value gives undefined, the default floor.
* A different value gives an Error with the reason.
*/
function noScriptFloor(value) {
	if (value === void 0) return void 0;
	const word = value.trim();
	if (word === "off") return false;
	const chars = /^\d+$/.test(word) ? Number(word) : NaN;
	if (!Number.isSafeInteger(chars)) return /* @__PURE__ */ new Error(`--no-script-chars must be a whole number of characters or off, not "${value}"`);
	return chars;
}
/** This function runs the `check` command with its arguments, without the word `check`. */
async function runCheckCli(argv, io) {
	let values;
	try {
		({values} = parseArgs({
			args: [...argv],
			allowPositionals: false,
			options: {
				out: { type: "string" },
				url: { type: "string" },
				repo: { type: "string" },
				base: { type: "string" },
				pages: { type: "string" },
				widths: { type: "string" },
				schemes: { type: "string" },
				probe: { type: "string" },
				"page-probe": {
					type: "string",
					multiple: true
				},
				shots: { type: "string" },
				browser: { type: "string" },
				settle: { type: "string" },
				timeout: { type: "string" },
				"call-limit": { type: "string" },
				offline: { type: "boolean" },
				budget: {
					type: "string",
					multiple: true
				},
				header: {
					type: "string",
					multiple: true
				},
				"bare-errors": { type: "string" },
				"wide-font": { type: "string" },
				"text-layout": { type: "string" },
				"main-text": { type: "string" },
				labels: { type: "string" },
				contrast: { type: "string" },
				"one-bar": { type: "string" },
				"null-text": { type: "string" },
				"not-found": { type: "string" },
				"screen-budget": {
					type: "string",
					multiple: true
				},
				"slow-phone": { type: "string" },
				"no-script": { type: "string" },
				"no-script-chars": { type: "string" },
				help: { type: "boolean" }
			}
		}));
	} catch (error) {
		io.stderr(`site-pages check: ${error instanceof Error ? error.message : String(error)}\n\n${CHECK_HELP}`);
		return 2;
	}
	if (values["help"]) {
		io.stdout(CHECK_HELP);
		return 0;
	}
	const usage = (message) => {
		io.stderr(`site-pages check: ${message}\n\n${CHECK_HELP}`);
		return 2;
	};
	const text = (key) => typeof values[key] === "string" ? values[key] : void 0;
	const list = (key, fallback) => (text(key) ?? fallback).split(",").map((entry) => entry.trim()).filter(Boolean);
	const out = text("out");
	const url = text("url");
	if (out === void 0 === (url === void 0)) return usage("give --out or --url, not both");
	if (values["offline"] === true && out === void 0) return usage("--offline needs --out: the check stops the server of the folder to cut the network");
	const budgets = [];
	for (const entry of values["budget"] ?? []) {
		const budget = parseBudget(entry);
		if (budget instanceof Error) return usage(budget.message);
		budgets.push(budget);
	}
	if (budgets.length > 0 && out === void 0) return usage("--budget needs --out: the check reads the files of the folder");
	const given = {};
	for (const entry of values["header"] ?? []) {
		const header = parseHeader(entry);
		if (header instanceof Error) return usage(header.message);
		given[header[0]] = header[1];
	}
	if (Object.keys(given).length > 0 && out === void 0) return usage("--header needs --out: only the server of the folder sends it");
	const configured = out === void 0 ? {} : readHeaders(io.cwd);
	if (configured instanceof Error) return usage(configured.message);
	const headers = {
		...configured,
		...given
	};
	const widths = list("widths", "360,400,1280").map(Number);
	if (widths.length === 0 || widths.some((width) => !Number.isInteger(width) || width < 200 || width > 4e3)) return usage("--widths must be whole numbers from 200 to 4000");
	const schemes = list("schemes", "light,dark");
	if (schemes.length === 0 || schemes.some((scheme) => scheme !== "light" && scheme !== "dark")) return usage("--schemes must be light, dark or both");
	const pages = list("pages", "/");
	if (pages.length === 0) return usage("--pages has no page");
	const notPath = pages.find((entry) => entry.includes(":") || entry.includes("\\"));
	if (notPath !== void 0) return usage(`a page is a path from the site home, not "${notPath}" (in Git Bash, set MSYS_NO_PATHCONV=1)`);
	const settleMs = Number(text("settle") ?? 1500);
	const timeoutMs = Number(text("timeout") ?? 3e4);
	if (!(settleMs >= 0) || !(timeoutMs > 0)) return usage("--settle and --timeout must be numbers of milliseconds");
	const callMs = Number(text("call-limit") ?? 6e4);
	if (!Number.isSafeInteger(callMs) || callMs < 1) return usage("--call-limit must be a positive number of milliseconds");
	const floor = noScriptFloor(text("no-script-chars"));
	if (floor instanceof Error) return usage(floor.message);
	let base = text("base");
	if (out !== void 0 && base === void 0) {
		const name = (text("repo") ?? io.env["GITHUB_REPOSITORY"] ?? "").split("/")[1];
		if (!name) return usage("give --base, --repo or set GITHUB_REPOSITORY");
		base = /\.github\.io$/i.test(name) ? "/" : `/${name}/`;
	}
	if (base !== void 0) base = sitePathOf(base);
	const at = (file) => isAbsolute(file) ? file : resolve(io.cwd, file);
	/** This function reads a probe file. A TypeScript file loses its types. A file that cannot be read gives an Error. */
	const readProbe = (file) => {
		let code;
		try {
			code = readFileSync(at(file), "utf8");
		} catch (error) {
			return /* @__PURE__ */ new Error(`the probe file ${file} cannot be read: ${error instanceof Error ? error.message : String(error)}`);
		}
		if (!TYPESCRIPT_PROBE.test(file)) return code;
		try {
			return probeScript(code);
		} catch (error) {
			return /* @__PURE__ */ new Error(`the types of the probe file ${file} cannot be removed: ${error instanceof Error ? error.message : String(error)}`);
		}
	};
	const probeFile = text("probe");
	let probe;
	if (probeFile !== void 0) {
		const code = readProbe(probeFile);
		if (code instanceof Error) return usage(code.message);
		probe = code;
	}
	const probes = {};
	for (const entry of values["page-probe"] ?? []) {
		const split = entry.indexOf("=");
		const page = entry.slice(0, split).trim();
		const file = entry.slice(split + 1).trim();
		if (split <= 0 || file === "") return usage(`--page-probe must be <page>=<file>, not "${entry}"`);
		if (Object.hasOwn(probes, page)) return usage(`--page-probe gives two probes for the page ${page}`);
		const code = readProbe(file);
		if (code instanceof Error) return usage(code.message);
		probes[page] = code;
	}
	try {
		pageProbes({
			pages,
			probe,
			probes
		});
	} catch (error) {
		return usage(error instanceof Error ? error.message : String(error));
	}
	const bareErrors = text("bare-errors") ?? readBareErrorMode(io.cwd);
	if (bareErrors instanceof Error) return usage(bareErrors.message);
	if (!BARE_ERROR_MODES.includes(bareErrors)) return usage(`--bare-errors must be fail or report, not "${bareErrors}"`);
	const wideFont = text("wide-font") ?? readWideFontMode(io.cwd);
	if (wideFont instanceof Error) return usage(wideFont.message);
	if (!WIDE_FONT_MODES.includes(wideFont)) return usage(`--wide-font must be fail, report or off, not "${wideFont}"`);
	const textLayout = text("text-layout") ?? readTextLayoutMode(io.cwd);
	if (textLayout instanceof Error) return usage(textLayout.message);
	if (!TEXT_LAYOUT_MODES.includes(textLayout)) return usage(`--text-layout must be fail, report or off, not "${textLayout}"`);
	const mainText = text("main-text") ?? readMainTextMode(io.cwd);
	if (mainText instanceof Error) return usage(mainText.message);
	if (!MAIN_TEXT_MODES.includes(mainText)) return usage(`--main-text must be fail, report or off, not "${mainText}"`);
	const noScript = text("no-script") ?? readNoScriptMode(io.cwd);
	if (noScript instanceof Error) return usage(noScript.message);
	if (!NO_SCRIPT_MODES.includes(noScript)) return usage(`--no-script must be fail, report or off, not "${noScript}"`);
	if (text("no-script") === "fail" && io.noScriptProblems === void 0) return usage("--no-script fail needs the command site-pages: this start has no measure of the text");
	const labels = text("labels") ?? readLabelMode(io.cwd);
	if (labels instanceof Error) return usage(labels.message);
	if (!LABEL_MODES.includes(labels)) return usage(`--labels must be fail, report or off, not "${labels}"`);
	const labelsAccept = readAcceptedLabels(io.cwd);
	if (labelsAccept instanceof Error) return usage(labelsAccept.message);
	const contrast = text("contrast") ?? readContrastMode(io.cwd);
	if (contrast instanceof Error) return usage(contrast.message);
	if (!CONTRAST_MODES.includes(contrast)) return usage(`--contrast must be fail, report or off, not "${contrast}"`);
	const oneBar = text("one-bar") ?? readOneBarMode(io.cwd);
	if (oneBar instanceof Error) return usage(oneBar.message);
	if (!ONE_BAR_MODES.includes(oneBar)) return usage(`--one-bar must be fail, report or off, not "${oneBar}"`);
	const nullText = text("null-text") ?? readNullTextMode(io.cwd);
	if (nullText instanceof Error) return usage(nullText.message);
	if (!NULL_TEXT_MODES.includes(nullText)) return usage(`--null-text must be fail, report or off, not "${nullText}"`);
	const notFound = text("not-found") ?? readNotFoundMode(io.cwd);
	if (notFound instanceof Error) return usage(notFound.message);
	if (!NOT_FOUND_MODES.includes(notFound)) return usage(`--not-found must be fail, report or off, not "${notFound}"`);
	const configuredScreens = readScreenBudgets(io.cwd);
	if (configuredScreens instanceof Error) return usage(configuredScreens.message);
	const screenBudgets = new Map(configuredScreens.map((budget) => [budget.page, budget]));
	const givenScreens = /* @__PURE__ */ new Set();
	for (const entry of values["screen-budget"] ?? []) {
		const budget = parseScreenBudget(entry);
		if (budget instanceof Error) return usage(budget.message);
		if (givenScreens.has(budget.page)) return usage(`--screen-budget gives two budgets for the page ${budget.page}`);
		givenScreens.add(budget.page);
		screenBudgets.set(budget.page, budget);
	}
	const unknownScreen = [...screenBudgets.keys()].find((entry) => !pages.includes(entry));
	if (unknownScreen !== void 0) return usage(`the first-screen budget of ${unknownScreen} names a page that is not in --pages`);
	const configuredSlow = readSlowPhone(io.cwd);
	if (configuredSlow instanceof Error) return usage(configuredSlow.message);
	const givenRounds = text("slow-phone");
	const slowPhone = givenRounds === void 0 ? configuredSlow : givenRounds === "0" ? void 0 : withRounds(configuredSlow, /^\d+$/.test(givenRounds) ? Number(givenRounds) : givenRounds, "--slow-phone");
	if (slowPhone instanceof Error) return usage(slowPhone.message);
	const shots = text("shots");
	const result = await checkSite({
		out: out === void 0 ? void 0 : at(out),
		base,
		url,
		pages,
		widths,
		schemes,
		probe,
		probes,
		shots: shots === void 0 ? void 0 : at(shots),
		browser: text("browser"),
		settleMs,
		timeoutMs,
		callMs,
		offline: values["offline"] === true,
		budgets,
		headers,
		bareErrors,
		wideFont,
		textLayout,
		mainText,
		labels,
		labelsAccept,
		contrast,
		oneBar,
		nullText,
		notFound,
		screenBudgets: [...screenBudgets.values()],
		slowPhone,
		noScript,
		noScriptChars: floor,
		noScriptProblems: io.noScriptProblems,
		log: (line) => io.stdout(`${line}\n`)
	});
	const failed = result.views.filter((view) => !view.ok).length;
	const overBudget = (result.budgets ?? []).filter((budget) => !budget.ok).length;
	const overScreen = (result.screens ?? []).filter((screen) => !screen.ok).length;
	const budgetText = (overBudget > 0 ? ` ${overBudget} size budget(s) failed.` : "") + (overScreen > 0 ? ` ${overScreen} first-screen budget(s) failed.` : "") + (result.notFound?.mode === "fail" && result.notFound.problems.length > 0 ? " The page 404.html failed." : "") + (result.slowPhone?.gate?.ok === false ? " A limit of the slow phone failed." : "");
	io.stdout(`site-pages check: ${result.views.length - failed} of ${result.views.length} views passed (${result.browser}).${budgetText}\n`);
	const step = io.env["GITHUB_STEP_SUMMARY"];
	if (step) appendFileSync(step, summary(result));
	return result.ok ? 0 : 1;
}

/**
* The reader of the schedules of a workflow: each line `cron:`, and the largest gap between its starts.
* The freshness gate and the rules of conventions use it.
* This file imports nothing, so a change of the freshness gate does not change the build of a package that reads schedules.
*/
const DAY_MS$1 = 864e5;
/** This function gives the values of one field of a cron line, or undefined for a form that it cannot read. */
function cronValues(field, low, high) {
	const values = /* @__PURE__ */ new Set();
	for (const part of field.split(",")) {
		const match = /^(\*|\d+(?:-\d+)?)(?:\/(\d+))?$/.exec(part);
		if (match === null) return void 0;
		const [, range = "", step = "1"] = match;
		const [from = low, to = from] = range === "*" ? [low, high] : range.split("-").map(Number);
		const by = Number(step);
		if (by <= 0 || from < low || to > high || from > to) return void 0;
		for (let value = from; value <= to; value += by) values.add(value);
	}
	return values;
}
/** This function gives the start of each day of a cron line, in a span of two years. It gives undefined for a line that it cannot read. */
function cronDays(line, from, days) {
	const fields = line.trim().split(/\s+/);
	if (fields.length !== 5) return void 0;
	const [minute = "", hour = "", dayOfMonth = "", month = "", dayOfWeek = ""] = fields;
	const minutes = cronValues(minute, 0, 59);
	const hours = cronValues(hour, 0, 23);
	const monthDays = cronValues(dayOfMonth, 1, 31);
	const months = cronValues(month, 1, 12);
	const weekDays = cronValues(dayOfWeek, 0, 6);
	if (minutes === void 0 || hours === void 0 || monthDays === void 0 || months === void 0 || weekDays === void 0) return void 0;
	const firstTime = (Math.min(...hours) * 60 + Math.min(...minutes)) * 6e4;
	const starts = [];
	for (let day = 0; day < days; day += 1) {
		const time = from + day * DAY_MS$1;
		const date = new Date(time);
		if (!months.has(date.getUTCMonth() + 1)) continue;
		const onMonthDay = monthDays.has(date.getUTCDate());
		const onWeekDay = weekDays.has(date.getUTCDay());
		if (dayOfMonth !== "*" && dayOfWeek !== "*" ? onMonthDay || onWeekDay : onMonthDay && onWeekDay) starts.push(time + firstTime);
	}
	return starts;
}
/**
* This function gives each line `cron:` of a workflow. It is the one reader of these lines: the freshness gate and the rule `runner-budget` of conventions use it.
* It skips a comment line. It reads a quoted key, a list item, a quoted value and a comment at the end of the line.
*/
function cronLines(workflow) {
	return workflow.split(/\r?\n/).flatMap((raw, index) => {
		const text = raw.trim().replace(/^- */, "");
		const key = [
			"cron:",
			"\"cron\":",
			"'cron':"
		].find((form) => text.startsWith(form));
		if (key === void 0) return [];
		const rest = text.slice(key.length);
		const comment = rest.search(/\s#/);
		const value = (comment >= 0 ? rest.slice(0, comment) : rest).trim();
		const quote = value.charAt(0);
		const quoted = value.length >= 2 && (quote === "\"" || quote === "'") && value.endsWith(quote);
		return [{
			line: index + 1,
			cron: quoted ? value.slice(1, -1).trim() : value
		}];
	});
}
/**
* This function gives the largest gap between the scheduled starts of a workflow, in days. The gap counts from the first start of a day.
* It gives a text in place of the gap for a workflow with no schedule, and for a line that it cannot read. The text names the line, and the gate fails on it.
*/
function scheduleGapDays(workflow) {
	const lines = cronLines(workflow).map((item) => item.cron);
	if (lines.length === 0) return "the workflow has no line `cron:`";
	const from = Date.UTC(2027, 0, 1);
	const span = 731;
	const starts = [];
	for (const line of lines) {
		const days = cronDays(line, from, span);
		if (days === void 0) return `the gate cannot read the line \`cron: ${line}\``;
		starts.push(...days);
	}
	if (starts.length < 2) return `the lines \`cron: ${lines.join("`, `cron: ")}\` give fewer than two starts in two years`;
	starts.sort((a, b) => a - b);
	let largest = 0;
	for (let index = 1; index < starts.length; index += 1) largest = Math.max(largest, ((starts[index] ?? 0) - (starts[index - 1] ?? 0)) / DAY_MS$1);
	return largest;
}

/**
* The freshness gate of a measured page. A site keeps a file of data stamps.
* Each stamp names the page, its runs, their dates and their engine versions.
* The gate fails on a page with no versions or no run date, and on old data with no newer run in flight.
* The gate also fails on a run behind the engines on npm, or behind a package of the repository at the build commit.
*
* Old data before the start of its limit gives a warning, and the gate fails on it from that start.
* A page can hold a slow run in flight past the age limit while its jobs end, up to a cap. The gate reads the jobs from GitHub.
* A study has an age limit and a scheduled workflow, or it says why it needs no limit. A page with a longer limit names the reason and the workflow.
* This file imports only Node.js, the folder `data` and `schedule.ts`, so `reusable-pages.yml` starts it with no npm release of the package.
*/
/** The schema of a file of data stamps. */
const DATA_STAMP_SCHEMA = "data-stamp/1";
/** The largest age of the data of a page, in days, when no newer run is in flight. */
const MAX_DATA_AGE_DAYS = 3;
/** The most minor versions that an engine of a run can be behind npm at the start of the run. */
const MAX_MINORS_BEHIND = 1;
/** The longest limit of a page, in days, with no ruling for that site. */
const MAX_LIMIT_DAYS_WITHOUT_RULING = 14;
/** The longest limit of a study, in days, also with a ruling. A study over `MAX_LIMIT_DAYS_WITHOUT_RULING` also needs a ruling. */
const MAX_STUDY_LIMIT_DAYS = 30;
/** The last time at which a limit can start. A limit turns on at this time if its site did not turn it on before. */
const LAST_LIMIT_START = "2026-12-07T00:00:00Z";
/** The days after the commit that raised a package of the repository past the limit, before a fault. A rerun needs that time. */
const VERSION_GRACE_DAYS = 3;
/** The start of the version rule for an engine of the same repository. Before it, a break of that rule is a warning. */
const WORKSPACE_RULE_START = "2026-11-30T00:00:00Z";
/** The longest hold of a run in flight, in hours past the age limit of its page. With the default limit of 3 days, a hold ends at most 96 hours after the start of the run. */
const MAX_HOLD_HOURS = 24;
/** The largest gap with no end of a job, in hours, that a hold can permit. */
const MAX_STALL_HOURS = 24;
const DAY_MS = 864e5;
const HOUR_MS = 36e5;
/** The form of a full commit. */
const FULL_COMMIT = /^[0-9a-f]{40}$/;
const record = (value) => value !== null && typeof value === "object" && !Array.isArray(value) ? value : null;
/** The form of a two-part image tag, for example `7.4`. A fixed study can name it, because no check compares the versions of a study. */
const IMAGE_TAG = /^\d+\.\d+$/;
/** This function gives the faults of one run of a stamp. */
function runFaults(raw, at, study = false) {
	const run = record(raw);
	if (run === null) return [`${at}: a run is not an object.`];
	const faults = [];
	if (typeof run["id"] !== "string" || run["id"] === "") faults.push(`${at}: a run has no id.`);
	const label = `${at}, run ${String(run["id"])}`;
	if (typeof run["url"] !== "string" || !run["url"].startsWith("https://")) faults.push(`${label}: the run has no https link.`);
	if (typeof run["date"] !== "string" || !Number.isFinite(Date.parse(run["date"]))) faults.push(`${label}: the run has no date.`);
	if (run["method"] !== void 0 && (typeof run["method"] !== "string" || run["method"].trim() === "")) faults.push(`${label}: the method of the run is not text.`);
	if (run["commit"] !== void 0 && (typeof run["commit"] !== "string" || !FULL_COMMIT.test(run["commit"]))) faults.push(`${label}: the commit of the run is not a full commit.`);
	const engines = record(run["engines"]);
	if (engines === null || Object.keys(engines).length === 0) return [...faults, `${label}: the run names no engine versions.`];
	for (const [name, version] of Object.entries(engines)) if (!(typeof version === "string" && (parseVersion(version) !== null || study && IMAGE_TAG.test(version)))) faults.push(`${label}: the version of ${name} is not a version.`);
	return faults;
}
/** This function gives the faults of the age limit of one page. */
function limitFaults(raw, at, study) {
	const limit = record(raw);
	if (limit === null) return [`${at}: the limit is not an object.`];
	const faults = [];
	const days = limit["days"];
	if (typeof days !== "number" || !Number.isFinite(days) || days <= 0) faults.push(`${at}: the limit has no count of days.`);
	if (typeof limit["reason"] !== "string" || limit["reason"].trim() === "") faults.push(`${at}: the limit has no reason.`);
	if (typeof limit["workflow"] !== "string" || limit["workflow"] === "") faults.push(`${at}: the limit names no workflow.`);
	const ruling = limit["ruling"];
	if (ruling !== void 0 && (typeof ruling !== "string" || !ruling.startsWith("https://"))) faults.push(`${at}: the ruling of the limit has no https link.`);
	if (typeof days === "number" && days > 14 && ruling === void 0) faults.push(`${at}: a limit over ${14} days needs a ruling for this site.`);
	if (study && typeof days === "number" && days > 30) faults.push(`${at}: the limit of a study is at most ${30} days.`);
	const startsAt = limit["startsAt"];
	if (startsAt !== void 0) {
		if (typeof startsAt !== "string" || !Number.isFinite(Date.parse(startsAt))) faults.push(`${at}: the start of the limit has no date.`);
		else if (Date.parse(startsAt) > Date.parse("2026-12-07T00:00:00Z")) faults.push(`${at}: the start of the limit is after ${LAST_LIMIT_START.slice(0, 10)}.`);
	}
	return faults;
}
/** This function gives the faults of the statements of a study with no age limit. */
function noLimitFaults(raw, at) {
	const statements = record(raw);
	if (statements === null) return [`${at}: the field noLimit is not an object.`];
	const faults = [];
	const said = (value) => typeof value === "string" && value.trim() !== "";
	if (!said(statements["reproduce"])) faults.push(`${at}: the field noLimit does not say why no run of the current code can reproduce the numbers.`);
	if (!said(statements["today"])) faults.push(`${at}: the field noLimit does not say why the page claims nothing about today.`);
	return faults;
}
/** This function gives the faults of the hold of a run in flight. The hold starts at the age limit of the page, `days` after the start of the run. */
function holdFaults(raw, flight, days, at) {
	const hold = record(raw);
	if (hold === null) return [`${at}: the hold is not an object.`];
	const faults = [];
	const run = record(flight);
	if (run === null) faults.push(`${at}: a hold needs a run in flight.`);
	const until = hold["until"];
	const end = typeof until === "string" ? Date.parse(until) : NaN;
	if (!Number.isFinite(end)) faults.push(`${at}: the hold has no end time.`);
	const limit = (run !== null && typeof run["date"] === "string" ? Date.parse(run["date"]) : NaN) + days * DAY_MS;
	if (Number.isFinite(end) && Number.isFinite(limit) && end <= limit) faults.push(`${at}: the hold ends before the age limit of the run in flight, so it holds nothing.`);
	if (Number.isFinite(end) && Number.isFinite(limit) && end - limit > 24 * HOUR_MS) faults.push(`${at}: the hold ends more than ${24} hours past the age limit of the run in flight.`);
	const stall = hold["stallHours"];
	if (typeof stall !== "number" || !Number.isFinite(stall) || stall <= 0 || stall > 24) faults.push(`${at}: the hold needs a count of stall hours above 0 and at most ${24}.`);
	if (typeof hold["reason"] !== "string" || hold["reason"].trim() === "") faults.push(`${at}: the hold has no reason.`);
	return faults;
}
/** This function gives the faults of the fields of a page that change the age rule. */
function ageRuleFaults(page, at) {
	const faults = [];
	const study = page["study"];
	if (study !== void 0 && study !== true) faults.push(`${at}: the field study is not true.`);
	const limit = page["limit"];
	const noLimit = page["noLimit"];
	if (study === true && limit === void 0 && noLimit === void 0) faults.push(`${at}: a study needs a limit, or the field noLimit.`);
	if (limit !== void 0 && noLimit !== void 0) faults.push(`${at}: a page has a limit or the field noLimit, not both.`);
	if (study !== true && noLimit !== void 0) faults.push(`${at}: only a study has the field noLimit.`);
	if (study === true && page["inFlight"] !== void 0) faults.push(`${at}: a study has no run in flight.`);
	if (limit !== void 0) faults.push(...limitFaults(limit, at, study === true));
	if (noLimit !== void 0) faults.push(...noLimitFaults(noLimit, at));
	if (page["hold"] !== void 0) {
		const own = record(limit)?.["days"];
		faults.push(...holdFaults(page["hold"], page["inFlight"], typeof own === "number" ? own : 3, at));
	}
	return faults;
}
/**
* This function reads the content of a file of data stamps. It gives each fault of the content, so a page with no versions
* or no run date fails here.
*/
function parseDataStamps(raw) {
	const file = record(raw);
	if (file === null) return {
		ok: false,
		faults: ["The file is not an object."]
	};
	if (file["schema"] !== "data-stamp/1") return {
		ok: false,
		faults: [`The schema is not ${DATA_STAMP_SCHEMA}.`]
	};
	const pages = file["pages"];
	if (!Array.isArray(pages) || pages.length === 0) return {
		ok: false,
		faults: ["The file has no pages."]
	};
	const faults = [];
	for (const item of pages) {
		const page = record(item);
		if (page === null || typeof page["page"] !== "string" || page["page"] === "") {
			faults.push("A stamp has no page.");
			continue;
		}
		const at = page["page"];
		const runs = page["runs"];
		if (!Array.isArray(runs) || runs.length === 0) faults.push(`${at}: the page names no run.`);
		else for (const run of runs) faults.push(...runFaults(run, at, page["study"] === true));
		if (page["inFlight"] !== void 0) faults.push(...runFaults(page["inFlight"], `${at}, in flight`));
		faults.push(...ageRuleFaults(page, at));
	}
	return faults.length > 0 ? {
		ok: false,
		faults
	} : {
		ok: true,
		stamps: raw
	};
}
/** This function gives the count of minor versions from `used` to `latest`. A newer major version counts as no limit. */
function minorsBehind(used, latest) {
	const a = parseVersion(used);
	const b = parseVersion(latest);
	if (a === null || b === null) return Number.POSITIVE_INFINITY;
	if (a.major !== b.major) return b.major > a.major ? Number.POSITIVE_INFINITY : 0;
	return Math.max(0, b.minor - a.minor);
}
/** This function gives the newest stable version of a package on npm at a time, or undefined when npm has none. */
function latestAt(times, name, date) {
	const limit = Date.parse(date);
	return times.filter((t) => t.name === name && Date.parse(t.date) <= limit && parseVersion(t.version)?.prerelease.length === 0).map((t) => t.version).sort(compareVersions).at(-1);
}
const ageInDays = (date, now) => (now - Date.parse(date)) / DAY_MS;
/** This function tells if a run uses a newer version of an engine than another run. */
function hasNewerEngine(run, than) {
	return Object.entries(run.engines).some(([name, version]) => {
		const old = than.engines[name];
		return old !== void 0 && compareVersions(version, old) > 0;
	});
}
/** This function gives the newest run of a stamp: the run in flight, or else the run with the latest date. */
function newestRun(stamp) {
	return stamp.inFlight ?? [...stamp.runs].sort((a, b) => Date.parse(a.date) - Date.parse(b.date)).at(-1);
}
/**
* This function gives each engine of a run that is more than `maxMinorsBehind` behind its package in the repository. The
* gate fails on a break `graceDays` after the commit that raised the package past the limit, and not before `startsAt`.
*/
function ownBreaks(run, workspace, maxMinorsBehind, graceDays, startsAt) {
	const breaks = [];
	for (const [name, version] of Object.entries(run.engines)) {
		const history = Object.hasOwn(workspace, name) ? workspace[name] ?? [] : [];
		const own = history[0];
		if (own === void 0 || minorsBehind(version, own.version) <= maxMinorsBehind) continue;
		let raised;
		for (const entry of history) {
			if (minorsBehind(version, entry.version) <= maxMinorsBehind) break;
			raised = entry.since;
			if (raised === void 0) break;
		}
		const start = Date.parse(startsAt);
		const failsAt = raised === void 0 ? start : Math.max(start, Date.parse(raised) + graceDays * DAY_MS);
		breaks.push({
			name,
			version,
			own: own.version,
			failsAt,
			known: raised !== void 0
		});
	}
	return breaks;
}
/**
* This function gives the reason that a hold ends at a time, or undefined while the hold keeps the run in flight.
* A run with no progress that the gate can read does not keep its hold.
*/
function holdEnd(hold, flight, progress, now) {
	if (now > Date.parse(hold.until)) return `the hold ended at ${hold.until}`;
	if (progress === void 0) return "the gate has no read of the progress of the run";
	if (typeof progress === "string") return `the gate cannot read the progress of the run: ${progress}`;
	if (progress.status === "completed" && progress.conclusion !== "success") return `the run ended with the result ${progress.conclusion ?? "unknown"}`;
	const last = progress.lastJobEnd ?? flight.date;
	if ((now - Date.parse(last)) / HOUR_MS > hold.stallHours) return `no job of the run ended in the last ${hold.stallHours} hours${progress.lastJobEnd === null ? "" : `, and the last job ended at ${last}`}`;
}
/**
* This function applies the rules of the gate to the stamps.
*
* - The data of each page is at most `maxAgeDays` old, or a run on newer engines is in flight.
* - The engines of the newest run are at most `maxMinorsBehind` behind npm at the start of that run.
* - An engine that is a package of the repository is at most `maxMinorsBehind` behind its version at the build commit.
*   The gate fails on a break `versionGraceDays` after the commit that raised the version, and not before `workspaceStartsAt`.
*   Before that time, the break is a warning.
* - A run in flight has the same age limit, so an old stamp does not hold the gate open.
* - A page with its own limit uses that limit, and the schedule of its workflow meets the limit.
* - A study has no limit of the engines, because it tells about the versions that it names.
* - A study with a limit in force names the commit of each run. A study with no limit has no age rule.
* - A limit with `startsAt` applies the age rule and the commit rule from that time. Before it, each break is a warning.
*   The age is always the time of the check minus the date of the data. The schedule rule applies at once.
* - A limit with `startsAt` applies the age rule and the commit rule from that time. The schedule rule applies at once.
* - A hold keeps a slow run in flight past the age limit, to the end of the hold. A job of the run must end in each `stallHours`.
*/
function checkFreshness(stamps, options) {
	const { found, notRun, warnings } = examine(stamps, options);
	return {
		faults: found.map((fault) => fault.text),
		notRun,
		warnings
	};
}
/** This function is `checkFreshness` with the page and the rule of each fault. */
function examine(stamps, options) {
	const { times, maxAgeDays: defaultAge = 3, maxMinorsBehind = 1, schedules = {}, workspace = {} } = options;
	const { versionGraceDays = 3, workspaceStartsAt = WORKSPACE_RULE_START } = options;
	const now = Date.parse(options.now);
	const found = [];
	const notRun = [];
	const warnings = [];
	for (const stamp of stamps.pages) {
		const page = stamp.page;
		const fault = (rule, text, age) => {
			found.push(age === void 0 ? {
				text,
				page,
				rule
			} : {
				text,
				page,
				rule,
				age
			});
		};
		for (const run of [...stamp.runs, ...stamp.inFlight === void 0 ? [] : [stamp.inFlight]]) if (ageInDays(run.date, now) < 0) fault("date", `${page}: the run ${run.id} has a date after the check.`);
		if (stamp.study === true && stamp.limit === void 0) continue;
		const maxAgeDays = stamp.limit?.days ?? defaultAge;
		const startsAt = stamp.limit?.startsAt;
		const inForce = startsAt === void 0 || Date.parse(startsAt) <= now;
		const atStart = (rule, text, age) => {
			if (inForce) fault(rule, text, age);
			else warnings.push(`${text} The gate fails on it from ${String(startsAt)}.`);
		};
		if (stamp.limit !== void 0) {
			const gap = schedules[stamp.limit.workflow];
			if (gap === void 0 || typeof gap === "string") fault("schedule", `${page}: the limit of ${maxAgeDays} days has no schedule that the gate can read in ${stamp.limit.workflow}: ${gap ?? "the check has no read of this workflow"}.`);
			else if (gap > maxAgeDays) fault("schedule", `${page}: the schedule of ${stamp.limit.workflow} has a gap of ${gap.toFixed(1)} days, over the limit of ${maxAgeDays}.`);
		}
		const flight = stamp.inFlight;
		const young = flight !== void 0 && ageInDays(flight.date, now) <= maxAgeDays;
		const ended = flight === void 0 || stamp.hold === void 0 || young ? void 0 : holdEnd(stamp.hold, flight, options.progress?.[flight.id], now);
		const flying = young || flight !== void 0 && stamp.hold !== void 0 && ended === void 0;
		if (flight !== void 0 && !flying) fault("flight", `${page}: the run ${flight.id} is in flight for more than ${maxAgeDays} days${ended === void 0 ? "" : `, and its hold ends: ${ended}`}.`);
		for (const run of stamp.runs) {
			const age = ageInDays(run.date, now);
			if (age > maxAgeDays && !(flying && hasNewerEngine(flight, run))) atStart("age", `${page}: the run ${run.id} is ${age.toFixed(1)} days old, over the limit of ${maxAgeDays}, and no run on newer engines is in flight.`, age);
		}
		if (stamp.study === true) {
			for (const run of stamp.runs) if (run.commit === void 0) atStart("commit", `${page}: the run ${run.id} names no commit.`);
			continue;
		}
		const newest = newestRun(stamp);
		if (newest === void 0) continue;
		for (const own of ownBreaks(newest, workspace, maxMinorsBehind, versionGraceDays, workspaceStartsAt)) {
			const text = `${page}: the run ${newest.id} used ${own.name} ${own.version}, and the repository has ${own.own} at the build commit. The limit is ${maxMinorsBehind} minor version behind.`;
			if (now < own.failsAt) warnings.push(`${text} The gate fails on it from ${new Date(own.failsAt).toISOString()}.`);
			else if (own.known) fault("own", text);
			else fault("own", `${text} The clone has no commit that tells when the version passed the limit, so the page has no grace.`);
		}
		for (const [name, version] of Object.entries(newest.engines)) {
			if (Object.hasOwn(workspace, name)) continue;
			const latest = latestAt(times, name, newest.date);
			if (latest === void 0) notRun.push(`${page}: npm gives no version of ${name} at the start of the run ${newest.id}, and no package of the repository has that name.`);
			else if (minorsBehind(version, latest) > maxMinorsBehind) fault("npm", `${page}: the run ${newest.id} used ${name} ${version}, and npm had ${latest} at its start. The limit is ${maxMinorsBehind} minor version behind.`);
		}
	}
	return {
		found,
		notRun,
		warnings
	};
}
/**
* This function checks a change against its base, at the same time. The gate of the change fails only on a fault that the
* change causes. So a change that does not touch the data does not fail when the data of the base gets old. A change that
* makes a page older, or that drops the commit of a run, still fails. The rules:
* - A fault with the same words in the two checks is kept: the base has it.
* - An age fault is kept when the base has an age fault on the same page that is at least as old. The two lists of ages
*   go from the oldest, so each old run of the change pairs with one old run of the base.
* - A commit fault is kept when the base has at least as many runs with no commit on the same page.
* - Each other fault of the change fails the gate. A page that the base does not have keeps no fault.
* The two sides must use the same `now`, because the age is in the words of a fault.
*/
function checkAgainstBase(change, base) {
	if (change.options.now !== base.options.now) throw new Error(`checkAgainstBase: the change is at ${change.options.now} and the base at ${base.options.now}. The two sides need the same time.`);
	const mine = examine(change.stamps, change.options);
	const theirs = examine(base.stamps, base.options);
	const same = new Set(theirs.found.map((fault) => fault.text));
	const faults = [];
	const kept = [];
	const left = mine.found.filter((fault) => {
		if (!same.has(fault.text)) return true;
		kept.push(`${fault.text} The base has the same fault.`);
		return false;
	});
	const pages = new Set(left.map((fault) => fault.page));
	for (const page of pages) {
		const ofPage = (list, rule) => list.filter((fault) => fault.page === page && fault.rule === rule);
		const baseAges = ofPage(theirs.found, "age").filter((fault) => !mine.found.some((own) => own.text === fault.text)).map((fault) => fault.age ?? 0).sort((a, b) => b - a);
		ofPage(left, "age").sort((a, b) => (b.age ?? 0) - (a.age ?? 0)).forEach((fault, index) => {
			const older = baseAges[index];
			if (older !== void 0 && (fault.age ?? 0) <= older) kept.push(`${fault.text} The base has a run on this page that is ${older.toFixed(1)} days old.`);
			else faults.push(fault.text);
		});
		const theirCommits = ofPage(theirs.found, "commit").filter((fault) => !mine.found.some((own) => own.text === fault.text)).length;
		ofPage(left, "commit").forEach((fault, index) => {
			if (index < theirCommits) kept.push(`${fault.text} The base has as many runs with no commit on this page.`);
			else faults.push(fault.text);
		});
		for (const fault of left) if (fault.page === page && fault.rule !== "age" && fault.rule !== "commit") faults.push(fault.text);
	}
	return {
		faults,
		notRun: mine.notRun,
		warnings: mine.warnings,
		kept
	};
}
/**
* This function gives one failing case for each page, from the stamps of the site itself. The case is the first time at
* which the gate fails on the page. That time is one day after the limit of a run or of the run in flight. When the data is
* old at the start of the limit, the time is that start. The age always counts from the date of the data. For a version
* break of an engine of the same repository, the time is the end of its grace. With a hold, it is one hour after the end
* of the hold at the latest.
*
* A study with no limit must fail before the date of its run. Stamps that pass and give a case with no fault tell that the
* gate does not examine that page.
*/
function failingCases(stamps, options) {
	return stamps.pages.map((stamp) => {
		const only = {
			schema: stamps.schema,
			pages: [stamp]
		};
		const dates = [...stamp.runs, ...stamp.inFlight === void 0 ? [] : [stamp.inFlight]].map((run) => Date.parse(run.date));
		const days = stamp.limit?.days ?? options.maxAgeDays ?? 3;
		const from = Math.max(Date.parse(options.now), Date.parse(stamp.limit?.startsAt ?? options.now));
		const newest = newestRun(stamp);
		const graces = stamp.study === true || newest === void 0 ? [] : ownBreaks(newest, options.workspace ?? {}, options.maxMinorsBehind ?? 1, options.versionGraceDays ?? 3, options.workspaceStartsAt ?? "2026-11-30T00:00:00Z").map((one) => one.failsAt);
		const held = stamp.hold === void 0 ? [] : [Date.parse(stamp.hold.until) + HOUR_MS];
		const later = [
			...dates.map((date) => date + (days + 1) * DAY_MS),
			...graces,
			...held
		].filter((time) => time > from).sort((a, b) => a - b);
		const candidates = stamp.study === true && stamp.limit === void 0 ? [Math.min(...dates) - DAY_MS] : [from, ...later];
		let at = "";
		for (const time of candidates) {
			at = new Date(time).toISOString();
			const [fault] = checkFreshness(only, {
				...options,
				now: at
			}).faults;
			if (fault !== void 0) return {
				page: stamp.page,
				at,
				fault
			};
		}
		return {
			page: stamp.page,
			at
		};
	});
}
/** The help of the command `site-pages freshness`. */
const FRESHNESS_HELP = `Usage: site-pages freshness --stamps <file> [options]

Examine the data stamps of the measured pages of a site.

  --stamps <file>  The file of data stamps, schema ${DATA_STAMP_SCHEMA}. (necessary)
  --now <time>     The ISO time of the check. The default is the time of the call.
  --base <folder>  A checkout of the base of a change, with its file of stamps at the same path.
                   Then a fault fails the gate only when the base does not have it.
  --help           Show this text.

The exit code is 0 when the stamps pass, 1 for a fault, and 2 for an incorrect command line.
With --base, the gate checks the base at the same time, with the workflows and packages of the base.
A fault that the base has too is a warning, because the change does not cause it.
A base that the gate cannot read gives "Not run", and then each fault fails the gate.
A fault of the form of the file always fails the gate.
Stamps that pass also show one failing case for each page. A page with no failing case is a fault.
An engine that is a package of the repository has its version from its package.json at the build commit, not from npm.
A version break of such an engine warns until ${3} days after the commit that raised the version.
That rule starts at ${WORKSPACE_RULE_START}. Before it, each break of that rule is a warning.
Old data before the start of its limit gives a warning, and the gate fails on it from that start.
`;
/** This function gives the largest gap of the schedule in a workflow file. It gives a text for a file that it cannot read. */
function readSchedule(path) {
	try {
		return scheduleGapDays(readFileSync(path, "utf8"));
	} catch (error) {
		return `the file cannot be read: ${error instanceof Error ? error.message : String(error)}`;
	}
}
/** The form of the link of a GitHub Actions run. */
const ACTIONS_RUN = /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/actions\/runs\/(\d+)\/?$/;
/** This function reads the progress of a run in flight from GitHub. It gives a text when the link is not of a run, or when GitHub does not answer. */
async function readProgress(run, token, fetcher) {
	const match = ACTIONS_RUN.exec(run.url);
	if (match === null) return `the link ${run.url} is not a GitHub Actions run`;
	const [, owner = "", repo = "", runId = ""] = match;
	const read = await githubRunProgress({
		owner,
		repo,
		runId,
		token,
		...fetcher === void 0 ? {} : { fetch: fetcher }
	});
	return read.available ? {
		status: read.status,
		conclusion: read.conclusion,
		lastJobEnd: read.lastJobEnd
	} : read.reason;
}
/** This function reads a file of stamps. It gives the reason when it cannot read or parse the file. */
function readStamps(path) {
	let raw;
	try {
		raw = JSON.parse(readFileSync(path, "utf8"));
	} catch (error) {
		return {
			ok: false,
			read: error instanceof Error ? error.message : String(error),
			faults: []
		};
	}
	return parseDataStamps(raw);
}
/** This function gives the engines of the stamps that the gate asks npm for: each engine that is not a package of the repository. */
function npmEngines(stamps, workspace) {
	return stamps.pages.filter((p) => p.study !== true).flatMap((p) => [...p.runs, ...p.inFlight === void 0 ? [] : [p.inFlight]]).flatMap((r) => Object.keys(r.engines)).filter((name) => !Object.hasOwn(workspace, name));
}
/** This function reads the schedule of the workflow of each limit, from the workflow files under a root. */
function schedulesOf(stamps, root) {
	const schedules = {};
	for (const page of stamps.pages) if (page.limit !== void 0) schedules[page.limit.workflow] = readSchedule(join(root, page.limit.workflow));
	return schedules;
}
/**
* This function reads the base of a change in a folder: its file of stamps at the same path, its workflows and its
* packages. It gives a text when the gate cannot use the base. Then the gate checks the change with no base.
*/
function readBase(folder, root, stampsPath) {
	const read = readStamps(join(root, stampsPath));
	if (!read.ok) return `the base in ${folder} has no file of stamps that the gate can use at ${stampsPath}: ${read.read === void 0 ? `its form is not correct: ${read.faults.join(" ")}` : `it cannot be read: ${read.read}.`} So the gate checks the change with no base.`;
	return {
		stamps: read.stamps,
		workspace: workspaceVersions(root),
		schedules: schedulesOf(read.stamps, root)
	};
}
/** This function reads the progress of each run in flight with a hold, by the id of the run. */
async function progressOf(pages, token, fetcher) {
	const progress = {};
	for (const { hold, inFlight } of pages) if (hold !== void 0 && inFlight !== void 0) progress[inFlight.id] = await readProgress(inFlight, token, fetcher);
	return progress;
}
/** This function is the command `site-pages freshness`. The `fetch` option is for a test. */
async function runFreshnessCli(argv, io, fetcher) {
	let values;
	try {
		({values} = parseArgs({
			args: [...argv],
			allowPositionals: false,
			options: {
				stamps: { type: "string" },
				now: { type: "string" },
				base: { type: "string" },
				help: { type: "boolean" }
			}
		}));
	} catch (error) {
		io.stderr(`site-pages freshness: ${error instanceof Error ? error.message : String(error)}\n\n${FRESHNESS_HELP}`);
		return 2;
	}
	if (values.help === true) {
		io.stdout(FRESHNESS_HELP);
		return 0;
	}
	if (values.stamps === void 0) {
		io.stderr(`site-pages freshness: --stamps is necessary.\n\n${FRESHNESS_HELP}`);
		return 2;
	}
	const path = isAbsolute(values.stamps) ? values.stamps : join(io.cwd, values.stamps);
	const inRoot = relative(io.cwd, path);
	if (values.base !== void 0 && (inRoot.startsWith("..") || isAbsolute(inRoot))) {
		io.stderr(`site-pages freshness: with --base, the file ${values.stamps} must be in the folder of the check, so that the base has a path for it.\n`);
		return 2;
	}
	const read = readStamps(path);
	if (!read.ok) {
		if (read.read !== void 0) io.stderr(`site-pages freshness: the file ${values.stamps} cannot be read: ${read.read}\n`);
		for (const fault of read.faults) io.stderr(`${fault}\n`);
		return 1;
	}
	const change = {
		stamps: read.stamps,
		workspace: workspaceVersions(io.cwd),
		schedules: schedulesOf(read.stamps, io.cwd)
	};
	const problems = [];
	let base;
	if (values.base !== void 0) {
		const found = readBase(values.base, isAbsolute(values.base) ? values.base : join(io.cwd, values.base), inRoot);
		if (typeof found === "string") problems.push(found);
		else base = found;
	}
	const engines = [...npmEngines(change.stamps, change.workspace), ...base === void 0 ? [] : npmEngines(base.stamps, base.workspace)];
	const npm = await npmPublishTimes({
		packages: [...new Set(engines)],
		...fetcher === void 0 ? {} : { fetch: fetcher }
	});
	const token = io.env["GITHUB_TOKEN"];
	const progress = await progressOf(change.stamps.pages, token, fetcher);
	for (const { hold, inFlight } of change.stamps.pages) {
		if (hold === void 0 || inFlight === void 0) continue;
		const read = progress[inFlight.id] ?? "no read";
		io.stdout(`Hold of the run ${inFlight.id} to ${hold.until}: ${typeof read === "string" ? `not read, ${read}` : `${read.status}, the last job ended at ${read.lastJobEnd ?? "no time"}`}.\n`);
	}
	const now = values.now ?? (/* @__PURE__ */ new Date()).toISOString();
	const options = {
		now,
		times: npm.times,
		schedules: change.schedules,
		workspace: change.workspace,
		progress
	};
	const result = base === void 0 ? {
		...checkFreshness(change.stamps, options),
		kept: []
	} : checkAgainstBase({
		stamps: change.stamps,
		options
	}, {
		stamps: base.stamps,
		options: {
			now,
			times: npm.times,
			schedules: base.schedules,
			workspace: base.workspace,
			progress: await progressOf(base.stamps.pages, token, fetcher)
		}
	});
	for (const problem of [
		...npm.problems,
		...problems,
		...result.notRun
	]) io.stdout(`Not run: ${problem}\n`);
	const warning = io.env["GITHUB_ACTIONS"] === "true" ? "::warning::" : "Warning: ";
	for (const text of [...result.warnings, ...result.kept]) io.stdout(`${warning}${text}\n`);
	for (const fault of result.faults) io.stderr(`${fault}\n`);
	if (result.faults.length > 0) return 1;
	const count = change.stamps.pages.length;
	const kept = result.kept.length === 0 ? "" : ` The change causes no new fault. The base has the ${result.kept.length} ${result.kept.length === 1 ? "fault" : "faults"} of the warnings above.`;
	io.stdout(`The data stamps of ${count} ${count === 1 ? "page" : "pages"} pass.${kept}\n`);
	let held = true;
	for (const { page, at, fault } of failingCases(change.stamps, options)) if (fault === void 0) {
		io.stderr(`${page}: the gate does not fail at ${at}, so it does not hold this page.\n`);
		held = false;
	} else io.stdout(`Failing case at ${at}: ${fault}\n`);
	return held ? 0 : 1;
}

/**
* This module has the named character references of HTML. The script `scripts/html-references.ts` made it. Do not
* edit it. Start the script again to make it.
*
* The source is the table of the HTML Living Standard, `https://html.spec.whatwg.org/entities.json`. Copyright WHATWG
* (Apple, Google, Mozilla, Microsoft). The table has the license CC BY 4.0,
* `https://creativecommons.org/licenses/by/4.0/`. The SHA-256 of the source file is
* `d741d877ac77c4194c4ad526b5b4a19aef8dfe411ab840a466891cdbb9f362e6`.
*
* The script changed the format of the table, not its content. The source has 2231 names. 106 of them are
* legacy names, which are in the source with a semicolon and with no semicolon.
*/
/**
* The names and the values of the named character references. The names with one value make one group. A comma or a
* line end comes between two groups. Each group has these parts:
*
* - the first code point of the value, as the difference from the first code point of the group before it,
* - a plus sign and the second code point, only for a value with two code points,
* - an equals sign and the names of the group, with a space between two names.
*
* Each number is in base 36. A name has no ampersand and no semicolon. A star after a name tells that the name is also
* correct with no semicolon. The groups are in the order of their values. The longest name has 31 characters, and the
* longest legacy name has 6 characters.
*/
const NAMED_REFERENCES = `9=Tab,1=NewLine,n=excl,1=QUOT* quot*,1=num,1=dollar,1=percnt,1=AMP* amp*,1=apos,1=lpar,1=rpar,1=ast midast,1=plus
1=comma,2=period,1=sol,b=colon,1=semi,1=LT* lt*,0+6he=nvlt,1=equals,0+6hx=bne,1=GT* gt*,0+6he=nvgt,1=quest,1=commat
r=lbrack lsqb,1=bsol,1=rbrack rsqb,1=Hat,1=UnderBar lowbar,1=DiacriticalGrave grave,6+2y=fjlig,l=lbrace lcub
1=VerticalLine verbar vert,1=rbrace rcub,z=NonBreakingSpace nbsp*,1=iexcl*,1=cent*,1=pound*,1=curren*,1=yen*
1=brvbar*,1=sect*,1=Dot DoubleDot die uml*,1=COPY* copy*,1=ordf*,1=laquo*,1=not*,1=shy*,1=REG* circledR reg*
1=macr* strns,1=deg*,1=PlusMinus plusmn* pm,1=sup2*,1=sup3*,1=DiacriticalAcute acute*,1=micro*,1=para*
1=CenterDot centerdot middot*,1=Cedilla cedil*,1=sup1*,1=ordm*,1=raquo*,1=frac14*,1=frac12* half,1=frac34*,1=iquest*
1=Agrave*,1=Aacute*,1=Acirc*,1=Atilde*,1=Auml*,1=Aring* angst,1=AElig*,1=Ccedil*,1=Egrave*,1=Eacute*,1=Ecirc*
1=Euml*,1=Igrave*,1=Iacute*,1=Icirc*,1=Iuml*,1=ETH*,1=Ntilde*,1=Ograve*,1=Oacute*,1=Ocirc*,1=Otilde*,1=Ouml*
1=times*,1=Oslash*,1=Ugrave*,1=Uacute*,1=Ucirc*,1=Uuml*,1=Yacute*,1=THORN*,1=szlig*,1=agrave*,1=aacute*,1=acirc*
1=atilde*,1=auml*,1=aring*,1=aelig*,1=ccedil*,1=egrave*,1=eacute*,1=ecirc*,1=euml*,1=igrave*,1=iacute*,1=icirc*
1=iuml*,1=eth*,1=ntilde*,1=ograve*,1=oacute*,1=ocirc*,1=otilde*,1=ouml*,1=div divide*,1=oslash*,1=ugrave*,1=uacute*
1=ucirc*,1=uuml*,1=yacute*,1=thorn*,1=yuml*,1=Amacr,1=amacr,1=Abreve,1=abreve,1=Aogon,1=aogon,1=Cacute,1=cacute
1=Ccirc,1=ccirc,1=Cdot,1=cdot,1=Ccaron,1=ccaron,1=Dcaron,1=dcaron,1=Dstrok,1=dstrok,1=Emacr,1=emacr,3=Edot,1=edot
1=Eogon,1=eogon,1=Ecaron,1=ecaron,1=Gcirc,1=gcirc,1=Gbreve,1=gbreve,1=Gdot,1=gdot,1=Gcedil,2=Hcirc,1=hcirc,1=Hstrok
1=hstrok,1=Itilde,1=itilde,1=Imacr,1=imacr,3=Iogon,1=iogon,1=Idot,1=imath inodot,1=IJlig,1=ijlig,1=Jcirc,1=jcirc
1=Kcedil,1=kcedil,1=kgreen,1=Lacute,1=lacute,1=Lcedil,1=lcedil,1=Lcaron,1=lcaron,1=Lmidot,1=lmidot,1=Lstrok,1=lstrok
1=Nacute,1=nacute,1=Ncedil,1=ncedil,1=Ncaron,1=ncaron,1=napos,1=ENG,1=eng,1=Omacr,1=omacr,3=Odblac,1=odblac,1=OElig
1=oelig,1=Racute,1=racute,1=Rcedil,1=rcedil,1=Rcaron,1=rcaron,1=Sacute,1=sacute,1=Scirc,1=scirc,1=Scedil,1=scedil
1=Scaron,1=scaron,1=Tcedil,1=tcedil,1=Tcaron,1=tcaron,1=Tstrok,1=tstrok,1=Utilde,1=utilde,1=Umacr,1=umacr,1=Ubreve
1=ubreve,1=Uring,1=uring,1=Udblac,1=udblac,1=Uogon,1=uogon,1=Wcirc,1=wcirc,1=Ycirc,1=ycirc,1=Yuml,1=Zacute,1=zacute
1=Zdot,1=zdot,1=Zcaron,1=zcaron,k=fnof,z=imped,1s=gacute,1u=jmath,3z=circ,1=Hacek caron,h=Breve breve
1=DiacriticalDot dot,1=ring,1=ogon,1=DiacriticalTilde tilde,1=DiacriticalDoubleAcute dblac,1g=DownBreve,3k=Alpha
1=Beta,1=Gamma,1=Delta,1=Epsilon,1=Zeta,1=Eta,1=Theta,1=Iota,1=Kappa,1=Lambda,1=Mu,1=Nu,1=Xi,1=Omicron,1=Pi,1=Rho
2=Sigma,1=Tau,1=Upsilon,1=Phi,1=Chi,1=Psi,1=Omega ohm,8=alpha,1=beta,1=gamma,1=delta,1=epsi epsilon,1=zeta,1=eta
1=theta,1=iota,1=kappa,1=lambda,1=mu,1=nu,1=xi,1=omicron,1=pi,1=rho,1=sigmaf sigmav varsigma,1=sigma,1=tau
1=upsi upsilon,1=phi,1=chi,1=psi,1=omega,8=thetasym thetav vartheta,1=Upsi upsih,3=phiv straightphi varphi
1=piv varpi,6=Gammad,1=digamma gammad,j=kappav varkappa,1=rhov varrho,4=epsiv straightepsilon varepsilon
1=backepsilon bepsi,b=IOcy,1=DJcy,1=GJcy,1=Jukcy,1=DScy,1=Iukcy,1=YIcy,1=Jsercy,1=LJcy,1=NJcy,1=TSHcy,1=KJcy,2=Ubrcy
1=DZcy,1=Acy,1=Bcy,1=Vcy,1=Gcy,1=Dcy,1=IEcy,1=ZHcy,1=Zcy,1=Icy,1=Jcy,1=Kcy,1=Lcy,1=Mcy,1=Ncy,1=Ocy,1=Pcy,1=Rcy,1=Scy
1=Tcy,1=Ucy,1=Fcy,1=KHcy,1=TScy,1=CHcy,1=SHcy,1=SHCHcy,1=HARDcy,1=Ycy,1=SOFTcy,1=Ecy,1=YUcy,1=YAcy,1=acy,1=bcy,1=vcy
1=gcy,1=dcy,1=iecy,1=zhcy,1=zcy,1=icy,1=jcy,1=kcy,1=lcy,1=mcy,1=ncy,1=ocy,1=pcy,1=rcy,1=scy,1=tcy,1=ucy,1=fcy,1=khcy
1=tscy,1=chcy,1=shcy,1=shchcy,1=hardcy,1=ycy,1=softcy,1=ecy,1=yucy,1=yacy,2=iocy,1=djcy,1=gjcy,1=jukcy,1=dscy
1=iukcy,1=yicy,1=jsercy,1=ljcy,1=njcy,1=tshcy,1=kjcy,2=ubrcy,1=dzcy,5gj=ensp,1=emsp,1=emsp13,1=emsp14,2=numsp
1=puncsp,1=ThinSpace thinsp,1=VeryThinSpace hairsp
1=NegativeMediumSpace NegativeThickSpace NegativeThinSpace NegativeVeryThinSpace ZeroWidthSpace,1=zwnj,1=zwj,1=lrm
1=rlm,1=dash hyphen,3=ndash,1=mdash,1=horbar,1=Verbar Vert,2=OpenCurlyQuote lsquo,1=CloseCurlyQuote rsquo rsquor
1=lsquor sbquo,2=OpenCurlyDoubleQuote ldquo,1=CloseCurlyDoubleQuote rdquo rdquor,1=bdquo ldquor,2=dagger
1=Dagger ddagger,1=bull bullet,3=nldr,1=hellip mldr,a=permil,1=pertenk,1=prime,1=Prime,1=tprime,1=backprime bprime
4=lsaquo,1=rsaquo,4=OverBar oline,3=caret,2=hybull,1=frasl,b=bsemi,8=qprime,8=MediumSpace,0+6bu=ThickSpace,1=NoBreak
1=ApplyFunction af,1=InvisibleTimes it,1=InvisibleComma ic,21=euro,1b=TripleDot tdot,1=DotDot,12=Copf complexes
3=incare,5=gscr,1=HilbertSpace Hscr hamilt,1=Hfr Poincareplane,1=Hopf quaternions,1=planckh
1=hbar hslash planck plankv,1=Iscr imagline,1=Ifr Im image imagpart,1=Laplacetrf Lscr lagran,1=ell,2=Nopf naturals
1=numero,1=copysr,1=weierp wp,1=Popf primes,1=Qopf rationals,1=Rscr realine,1=Re Rfr real realpart,1=Ropf reals,1=rx
4=TRADE trade,2=Zopf integers,3=mho,1=Zfr zeetrf,1=iiota,3=Bernoullis Bscr bernou,1=Cayleys Cfr,2=escr
1=Escr expectation,1=Fouriertrf Fscr,2=Mellintrf Mscr phmmat,1=order orderof oscr,1=alefsym aleph,1=beth,1=gimel
1=daleth,d=CapitalDifferentialD DD,1=DifferentialD dd,1=ExponentialE ee exponentiale,1=ImaginaryI ii,b=frac13
1=frac23,1=frac15,1=frac25,1=frac35,1=frac45,1=frac16,1=frac56,1=frac18,1=frac38,1=frac58,1=frac78
1e=LeftArrow ShortLeftArrow larr leftarrow slarr,1=ShortUpArrow UpArrow uarr uparrow
1=RightArrow ShortRightArrow rarr rightarrow srarr,1=DownArrow ShortDownArrow darr downarrow
1=LeftRightArrow harr leftrightarrow,1=UpDownArrow updownarrow varr,1=UpperLeftArrow nwarr nwarrow
1=UpperRightArrow nearr nearrow,1=LowerRightArrow searr searrow,1=LowerLeftArrow swarr swarrow,1=nlarr nleftarrow
1=nrarr nrightarrow,2=rarrw rightsquigarrow,0+mw=nrarrw,1=Larr twoheadleftarrow,1=Uarr,1=Rarr twoheadrightarrow
1=Darr,1=larrtl leftarrowtail,1=rarrtl rightarrowtail,1=LeftTeeArrow mapstoleft,1=UpTeeArrow mapstoup
1=RightTeeArrow map mapsto,1=DownTeeArrow mapstodown,2=hookleftarrow larrhk,1=hookrightarrow rarrhk
1=larrlp looparrowleft,1=looparrowright rarrlp,1=harrw leftrightsquigarrow,1=nharr nleftrightarrow,2=Lsh lsh
1=Rsh rsh,1=ldsh,1=rdsh,2=crarr,1=cularr curvearrowleft,1=curarr curvearrowright,3=circlearrowleft olarr
1=circlearrowright orarr,1=LeftVector leftharpoonup lharu,1=DownLeftVector leftharpoondown lhard
1=RightUpVector uharr upharpoonright,1=LeftUpVector uharl upharpoonleft,1=RightVector rharu rightharpoonup
1=DownRightVector rhard rightharpoondown,1=RightDownVector dharr downharpoonright
1=LeftDownVector dharl downharpoonleft,1=RightArrowLeftArrow rightleftarrows rlarr,1=UpArrowDownArrow udarr
1=LeftArrowRightArrow leftrightarrows lrarr,1=leftleftarrows llarr,1=upuparrows uuarr,1=rightrightarrows rrarr
1=ddarr downdownarrows,1=ReverseEquilibrium leftrightharpoons lrhar,1=Equilibrium rightleftharpoons rlhar
1=nLeftarrow nlArr,1=nLeftrightarrow nhArr,1=nRightarrow nrArr,1=DoubleLeftArrow Leftarrow lArr
1=DoubleUpArrow Uparrow uArr,1=DoubleRightArrow Implies Rightarrow rArr,1=DoubleDownArrow Downarrow dArr
1=DoubleLeftRightArrow Leftrightarrow hArr iff,1=DoubleUpDownArrow Updownarrow vArr,1=nwArr,1=neArr,1=seArr,1=swArr
1=Lleftarrow lAarr,1=Rrightarrow rAarr,2=zigrarr,7=LeftArrowBar larrb,1=RightArrowBar rarrb,g=DownArrowUpArrow duarr
8=loarr,1=roarr,1=hoarr,1=ForAll forall,1=comp complement,1=PartialD part,0+mw=npart,1=Exists exist
1=NotExists nexist nexists,1=empty emptyset emptyv varnothing,2=Del nabla,1=Element in isin isinv
1=NotElement notin notinva,2=ReverseElement SuchThat ni niv,1=NotReverseElement notni notniva,3=Product prod
1=Coproduct coprod,1=Sum sum,1=minus,1=MinusPlus mnplus mp,1=dotplus plusdo
2=Backslash setminus setmn smallsetminus ssetmn,1=lowast,1=SmallCircle compfn,2=Sqrt radic
3=Proportional prop propto varpropto vprop,1=infin,1=angrt,1=ang angle,0+6he=nang,1=angmsd measuredangle,1=angsph
1=VerticalBar mid shortmid smid,1=NotVerticalBar nmid nshortmid nsmid
1=DoubleVerticalBar par parallel shortparallel spar,1=NotDoubleVerticalBar npar nparallel nshortparallel nspar
1=and wedge,1=or vee,1=cap,0+1e68=caps,1=cup,0+1e68=cups,1=Integral int,1=Int,1=iiint tint
1=ContourIntegral conint oint,1=Conint DoubleContourIntegral,1=Cconint,1=cwint,1=ClockwiseContourIntegral cwconint
1=CounterClockwiseContourIntegral awconint,1=Therefore there4 therefore,1=Because becaus because,1=ratio
1=Colon Proportion,1=dotminus minusd,2=mDDot,1=homtht,1=Tilde sim thicksim thksim,0+6he=nvsim,1=backsim bsim
0+mp=race,1=ac mstpos,0+mr=acE,1=acd,1=VerticalTilde wr wreath,1=NotTilde nsim,1=EqualTilde eqsim esim
0+mw=NotEqualTilde nesim,1=TildeEqual sime simeq,1=NotTildeEqual nsime nsimeq,1=TildeFullEqual cong,1=simne
1=NotTildeFullEqual ncong,1=TildeTilde ap approx asymp thickapprox thkap,1=NotTildeTilde nap napprox,1=ape approxeq
1=apid,0+mw=napid,1=backcong bcong,1=CupCap asympeq,0+6he=nvap,1=Bumpeq HumpDownHump bump,0+mw=NotHumpDownHump nbump
1=HumpEqual bumpe bumpeq,0+mw=NotHumpEqual nbumpe,1=DotEqual doteq esdot,0+mw=nedot,1=doteqdot eDot
1=efDot fallingdotseq,1=erDot risingdotseq,1=Assign colone coloneq,1=ecolon eqcolon,1=ecir eqcirc,1=circeq cire
2=wedgeq,1=veeeq,2=triangleq trie,3=equest questeq,1=NotEqual ne,1=Congruent equiv,0+6hx=bnequiv
1=NotCongruent nequiv,2=le leq,0+6he=nvle,1=GreaterEqual ge geq,0+6he=nvge,1=LessFullEqual lE leqq,0+mw=nlE nleqq
1=GreaterFullEqual gE geqq,0+mw=NotGreaterFullEqual ngE ngeqq,1=lnE lneqq,0+1e68=lvertneqq lvnE,1=gnE gneqq
0+1e68=gvertneqq gvnE,1=Lt NestedLessLess ll,0+mw=NotLessLess nLtv,0+6he=nLt,1=Gt NestedGreaterGreater gg
0+mw=NotGreaterGreater nGtv,0+6he=nGt,1=between twixt,1=NotCupCap,1=NotLess nless nlt,1=NotGreater ngt ngtr
1=NotLessEqual nle nleq,1=NotGreaterEqual nge ngeq,1=LessTilde lesssim lsim,1=GreaterTilde gsim gtrsim
1=NotLessTilde nlsim,1=NotGreaterTilde ngsim,1=LessGreater lessgtr lg,1=GreaterLess gl gtrless,1=NotLessGreater ntlg
1=NotGreaterLess ntgl,1=Precedes pr prec,1=Succeeds sc succ,1=PrecedesSlantEqual prcue preccurlyeq
1=SucceedsSlantEqual sccue succcurlyeq,1=PrecedesTilde precsim prsim,1=SucceedsTilde scsim succsim
0+mw=NotSucceedsTilde,1=NotPrecedes npr nprec,1=NotSucceeds nsc nsucc,1=sub subset,0+6he=NotSubset nsubset vnsub
1=Superset sup supset,0+6he=NotSuperset nsupset vnsup,1=nsub,1=nsup,1=SubsetEqual sube subseteq
1=SupersetEqual supe supseteq,1=NotSubsetEqual nsube nsubseteq,1=NotSupersetEqual nsupe nsupseteq,1=subne subsetneq
0+1e68=varsubsetneq vsubne,1=supne supsetneq,0+1e68=varsupsetneq vsupne,2=cupdot,1=UnionPlus uplus
1=SquareSubset sqsub sqsubset,0+mw=NotSquareSubset,1=SquareSuperset sqsup sqsupset,0+mw=NotSquareSuperset
1=SquareSubsetEqual sqsube sqsubseteq,1=SquareSupersetEqual sqsupe sqsupseteq,1=SquareIntersection sqcap
0+1e68=sqcaps,1=SquareUnion sqcup,0+1e68=sqcups,1=CirclePlus oplus,1=CircleMinus ominus,1=CircleTimes otimes,1=osol
1=CircleDot odot,1=circledcirc ocir,1=circledast oast,2=circleddash odash,1=boxplus plusb,1=boxminus minusb
1=boxtimes timesb,1=dotsquare sdotb,1=RightTee vdash,1=LeftTee dashv,1=DownTee top,1=UpTee bot bottom perp,2=models
1=DoubleRightTee vDash,1=Vdash,1=Vvdash,1=VDash,1=nvdash,1=nvDash,1=nVdash,1=nVDash,1=prurel
2=LeftTriangle vartriangleleft vltri,1=RightTriangle vartriangleright vrtri,1=LeftTriangleEqual ltrie trianglelefteq
0+6he=nvltrie,1=RightTriangleEqual rtrie trianglerighteq,0+6he=nvrtrie,1=origof,1=imof,1=multimap mumap,1=hercon
1=intcal intercal,1=veebar,2=barvee,1=angrtvb,1=lrtri,1=Wedge bigwedge xwedge,1=Vee bigvee xvee
1=Intersection bigcap xcap,1=Union bigcup xcup,1=Diamond diam diamond,1=sdot,1=Star sstarf,1=divideontimes divonx
1=bowtie,1=ltimes,1=rtimes,1=leftthreetimes lthree,1=rightthreetimes rthree,1=backsimeq bsime,1=curlyvee cuvee
1=curlywedge cuwed,1=Sub Subset,1=Sup Supset,1=Cap,1=Cup,1=fork pitchfork,1=epar,1=lessdot ltdot,1=gtdot gtrdot,1=Ll
0+mw=nLl,1=Gg ggg,0+mw=nGg,1=LessEqualGreater leg lesseqgtr,0+1e68=lesg,1=GreaterEqualLess gel gtreqless,0+1e68=gesl
3=cuepr curlyeqprec,1=cuesc curlyeqsucc,1=NotPrecedesSlantEqual nprcue,1=NotSucceedsSlantEqual nsccue
1=NotSquareSubsetEqual nsqsube,1=NotSquareSupersetEqual nsqsupe,3=lnsim,1=gnsim,1=precnsim prnsim,1=scnsim succnsim
1=NotLeftTriangle nltri ntriangleleft,1=NotRightTriangle nrtri ntriangleright
1=NotLeftTriangleEqual nltrie ntrianglelefteq,1=NotRightTriangleEqual nrtrie ntrianglerighteq,1=vellip,1=ctdot
1=utdot,1=dtdot,1=disin,1=isinsv,1=isins,1=isindot,0+mw=notindot,1=notinvc,1=notinvb,2=isinE,0+mw=notinE,1=nisd
1=xnis,1=nis,1=notnivc,1=notnivb,7=barwed barwedge,1=Barwed doublebarwedge,2=LeftCeiling lceil,1=RightCeiling rceil
1=LeftFloor lfloor,1=RightFloor rfloor,1=drcrop,1=dlcrop,1=urcrop,1=ulcrop,1=bnot,2=profline,1=profsurf,2=telrec
1=target,6=ulcorn ulcorner,1=urcorn urcorner,1=dlcorn llcorner,1=drcorn lrcorner,3=frown sfrown,1=smile ssmile
a=cylcty,1=profalar,8=topbot,7=ovbar,2=solbar,1p=angzarr,1g=lmoust lmoustache,1=rmoust rmoustache,3=OverBracket tbrk
1=UnderBracket bbrk,1=bbrktbrk,12=OverParenthesis,1=UnderParenthesis,1=OverBrace,1=UnderBrace,3=trpezium,5=elinters
1o=blank,4l=circledS oS,1k=HorizontalLine boxh,2=boxv,a=boxdr,4=boxdl,4=boxur,4=boxul,4=boxvr,8=boxvl,8=boxhd
8=boxhu,8=boxvh,k=boxH,1=boxV,1=boxdR,1=boxDr,1=boxDR,1=boxdL,1=boxDl,1=boxDL,1=boxuR,1=boxUr,1=boxUR,1=boxuL
1=boxUl,1=boxUL,1=boxvR,1=boxVr,1=boxVR,1=boxvL,1=boxVl,1=boxVL,1=boxHd,1=boxhD,1=boxHD,1=boxHu,1=boxhU,1=boxHU
1=boxvH,1=boxVh,1=boxVH,k=uhblk,4=lhblk,4=block,9=blk14,1=blk12,1=blk34,e=Square squ square
9=FilledVerySmallSquare blacksquare squarf squf,1=EmptyVerySmallSquare,2=rect,1=marker,3=fltns,2=bigtriangleup xutri
1=blacktriangle utrif,1=triangle utri,3=blacktriangleright rtrif,1=rtri triangleright,4=bigtriangledown xdtri
1=blacktriangledown dtrif,1=dtri triangledown,3=blacktriangleleft ltrif,1=ltri triangleleft,7=loz lozenge,1=cir
x=tridot,3=bigcirc xcirc,9=ultri,1=urtri,1=lltri,1=EmptySmallSquare,1=FilledSmallSquare,9=bigstar starf,1=star
8=phone,1e=female,2=male,u=spades spadesuit,3=clubs clubsuit,2=hearts heartsuit,1=diamondsuit diams,4=sung,3=flat
1=natur natural,1=sharp,4k=check checkmark,4=cross,9=malt maltese,m=sext,y=VerticalSeparator,q=lbbrk,1=rbbrk
2d=bsolhsub,1=suphsol,t=LeftDoubleBracket lobrk,1=RightDoubleBracket robrk,1=LeftAngleBracket lang langle
1=RightAngleBracket rang rangle,1=Lang,1=Rang,1=loang,1=roang,8=LongLeftArrow longleftarrow xlarr
1=LongRightArrow longrightarrow xrarr,1=LongLeftRightArrow longleftrightarrow xharr
1=DoubleLongLeftArrow Longleftarrow xlArr,1=DoubleLongRightArrow Longrightarrow xrArr
1=DoubleLongLeftRightArrow Longleftrightarrow xhArr,2=longmapsto xmap,3=dzigrarr,77=nvlArr,1=nvrArr,1=nvHarr,1=Map
7=lbarr,1=bkarow rbarr,1=lBarr,1=dbkarow rBarr,1=RBarr drbkarow,1=DDotrahd,1=UpArrowBar,1=DownArrowBar,3=Rarrtl
3=latail,1=ratail,1=lAtail,1=rAtail,1=larrfs,1=rarrfs,1=larrbfs,1=rarrbfs,3=nwarhk,1=nearhk,1=hksearow searhk
1=hkswarow swarhk,1=nwnear,1=nesear toea,1=seswar tosa,1=swnwar,9=rarrc,0+mw=nrarrc,2=cudarrr,1=ldca,1=rdca
1=cudarrl,1=larrpl,3=curarrm,1=cularrp,8=rarrpl,3=harrcir,1=Uarrocir,1=lurdshar,1=ldrushar,3=LeftRightVector
1=RightUpDownVector,1=DownLeftRightVector,1=LeftUpDownVector,1=LeftVectorBar,1=RightVectorBar,1=RightUpVectorBar
1=RightDownVectorBar,1=DownLeftVectorBar,1=DownRightVectorBar,1=LeftUpVectorBar,1=LeftDownVectorBar,1=LeftTeeVector
1=RightTeeVector,1=RightUpTeeVector,1=RightDownTeeVector,1=DownLeftTeeVector,1=DownRightTeeVector,1=LeftUpTeeVector
1=LeftDownTeeVector,1=lHar,1=uHar,1=rHar,1=dHar,1=luruhar,1=ldrdhar,1=ruluhar,1=rdldhar,1=lharul,1=llhard,1=rharul
1=lrhard,1=UpEquilibrium udhar,1=ReverseUpEquilibrium duhar,1=RoundImplies,1=erarr,1=simrarr,1=larrsim,1=rarrsim
1=rarrap,1=ltlarr,2=gtrarr,1=subrarr,2=suplarr,1=lfisht,1=rfisht,1=ufisht,1=dfisht,6=lopar,1=ropar,5=lbrke,1=rbrke
1=lbrkslu,1=rbrksld,1=lbrksld,1=rbrkslu,1=langd,1=rangd,1=lparlt,1=rpargt,1=gtlPar,1=ltrPar,4=vzigzag,2=vangrt
1=angrtvbd,7=ange,1=range,1=dwangle,1=uwangle,1=angmsdaa,1=angmsdab,1=angmsdac,1=angmsdad,1=angmsdae,1=angmsdaf
1=angmsdag,1=angmsdah,1=bemptyv,1=demptyv,1=cemptyv,1=raemptyv,1=laemptyv,1=ohbar,1=omid,1=opar,2=operp,2=olcross
1=odsold,2=olcir,1=ofcir,1=olt,1=ogt,1=cirscir,1=cirE,1=solb,1=bsolb,4=boxbox,4=trisb,1=rtriltri,1=LeftTriangleBar
0+mw=NotLeftTriangleBar,1=RightTriangleBar,0+mw=NotRightTriangleBar,c=iinfin,1=infintie,1=nvinfin,5=eparsl
1=smeparsl,1=eqvparsl,6=blacklozenge lozf,9=RuleDelayed,2=dsol,a=bigodot xodot,1=bigoplus xoplus,1=bigotimes xotime
2=biguplus xuplus,2=bigsqcup xsqcup,6=iiiint qint,1=fpartint,3=cirfnint,1=awint,1=rppolint,1=scpolint,1=npolint
1=pointint,1=quatint,1=intlarhk,b=pluscir,1=plusacir,1=simplus,1=plusdu,1=plussim,1=plustwo,2=mcomma,1=minusdu
3=loplus,1=roplus,1=Cross,1=timesd,1=timesbar,2=smashp,1=lotimes,1=rotimes,1=otimesas,1=Otimes,1=odiv,1=triplus
1=triminus,1=tritime,1=intprod iprod,3=amalg,1=capdot,2=ncup,1=ncap,1=capand,1=cupor,1=cupcap,1=capcup,1=cupbrcap
1=capbrcup,1=cupcup,1=capcap,1=ccups,1=ccaps,3=ccupssm,3=And,1=Or,1=andand,1=oror,1=orslope,1=andslope,2=andv,1=orv
1=andd,1=ord,2=wedbar,7=sdote,4=simdot,3=congdot,0+mw=ncongdot,1=easter,1=apacir,1=apE,0+mw=napE,1=eplus,1=pluse
1=Esim,1=Colone,1=Equal,2=ddotseq eDDot,1=equivDD,1=ltcir,1=gtcir,1=ltquest,1=gtquest,1=LessSlantEqual leqslant les
0+mw=NotLessSlantEqual nleqslant nles,1=GreaterSlantEqual geqslant ges,0+mw=NotGreaterSlantEqual ngeqslant nges
1=lesdot,1=gesdot,1=lesdoto,1=gesdoto,1=lesdotor,1=gesdotol,1=lap lessapprox,1=gap gtrapprox,1=lne lneq,1=gne gneq
1=lnap lnapprox,1=gnap gnapprox,1=lEg lesseqqgtr,1=gEl gtreqqless,1=lsime,1=gsime,1=lsimg,1=gsiml,1=lgE,1=glE
1=lesges,1=gesles,1=els eqslantless,1=egs eqslantgtr,1=elsdot,1=egsdot,1=el,1=eg,3=siml,1=simg,1=simlE,1=simgE
1=LessLess,0+mw=NotNestedLessLess,1=GreaterGreater,0+mw=NotNestedGreaterGreater,2=glj,1=gla,1=ltcc,1=gtcc,1=lescc
1=gescc,1=smt,1=lat,1=smte,0+1e68=smtes,1=late,0+1e68=lates,1=bumpE,1=PrecedesEqual pre preceq
0+mw=NotPrecedesEqual npre npreceq,1=SucceedsEqual sce succeq,0+mw=NotSucceedsEqual nsce nsucceq,3=prE,1=scE
1=precneqq prnE,1=scnE succneqq,1=prap precapprox,1=scap succapprox,1=precnapprox prnap,1=scnap succnapprox,1=Pr
1=Sc,1=subdot,1=supdot,1=subplus,1=supplus,1=submult,1=supmult,1=subedot,1=supedot,1=subE subseteqq
0+mw=nsubE nsubseteqq,1=supE supseteqq,0+mw=nsupE nsupseteqq,1=subsim,1=supsim,3=subnE subsetneqq
0+1e68=varsubsetneqq vsubnE,1=supnE supsetneqq,0+1e68=varsupsetneqq vsupnE,3=csub,1=csup,1=csube,1=csupe,1=subsup
1=supsub,1=subsub,1=supsup,1=suphsub,1=supdsub,1=forkv,1=topfork,1=mlcp,9=Dashv DoubleLeftTee,2=Vdashl,1=Barv,1=vBar
1=vBarv,2=Vbar,1=Not,1=bNot,1=rnmid,1=cirmid,1=midcir,1=topcir,1=nhpar,1=parsim,a=parsl,0+6hx=nparsl,1537=fflig
1=filig,1=fllig,1=ffilig,1=ffllig,16zc=Ascr,2=Cscr,1=Dscr,3=Gscr,3=Jscr,1=Kscr,3=Nscr,1=Oscr,1=Pscr,1=Qscr,2=Sscr
1=Tscr,1=Uscr,1=Vscr,1=Wscr,1=Xscr,1=Yscr,1=Zscr,1=ascr,1=bscr,1=cscr,1=dscr,2=fscr,2=hscr,1=iscr,1=jscr,1=kscr
1=lscr,1=mscr,1=nscr,2=pscr,1=qscr,1=rscr,1=sscr,1=tscr,1=uscr,1=vscr,1=wscr,1=xscr,1=yscr,1=zscr,1h=Afr,1=Bfr,2=Dfr
1=Efr,1=Ffr,1=Gfr,3=Jfr,1=Kfr,1=Lfr,1=Mfr,1=Nfr,1=Ofr,1=Pfr,1=Qfr,2=Sfr,1=Tfr,1=Ufr,1=Vfr,1=Wfr,1=Xfr,1=Yfr,2=afr
1=bfr,1=cfr,1=dfr,1=efr,1=ffr,1=gfr,1=hfr,1=ifr,1=jfr,1=kfr,1=lfr,1=mfr,1=nfr,1=ofr,1=pfr,1=qfr,1=rfr,1=sfr,1=tfr
1=ufr,1=vfr,1=wfr,1=xfr,1=yfr,1=zfr,1=Aopf,1=Bopf,2=Dopf,1=Eopf,1=Fopf,1=Gopf,2=Iopf,1=Jopf,1=Kopf,1=Lopf,1=Mopf
2=Oopf,4=Sopf,1=Topf,1=Uopf,1=Vopf,1=Wopf,1=Xopf,1=Yopf,2=aopf,1=bopf,1=copf,1=dopf,1=eopf,1=fopf,1=gopf,1=hopf
1=iopf,1=jopf,1=kopf,1=lopf,1=mopf,1=nopf,1=oopf,1=popf,1=qopf,1=ropf,1=sopf,1=topf,1=uopf,1=vopf,1=wopf,1=xopf
1=yopf,1=zopf`;
/**
* This module decodes the character references of HTML content, with no DOM. The table of the named references has
* 2231 names. It is in a separate entry, so a bundle that only scans HTML does not get the table.
*/
/**
* The values of the code points 0x80 to 0x9F in a numeric character reference, from the table of the standard. They are
* the characters of windows-1252. The five code points that windows-1252 does not have stay as they are.
*/
const C1_VALUES = "€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ";
/** The value of each named character reference. A name with `;` is a key, and a legacy name is also a key with no `;`. */
let named$1;
/** The length of the longest name, with no `;`. */
let longestName = 0;
/** The length of the longest legacy name. */
let longestLegacy = 0;
/** This function reads the table of the named character references one time, when the decoder first needs it. */
function namedReferences() {
	if (named$1 !== void 0) return named$1;
	const table = /* @__PURE__ */ new Map();
	let point = 0;
	for (const group of NAMED_REFERENCES.split(/[,\n]/)) {
		const equals = group.indexOf("=");
		const [first = "", second] = group.slice(0, equals).split("+");
		point += parseInt(first, 36);
		const value = second === void 0 ? String.fromCodePoint(point) : String.fromCodePoint(point, parseInt(second, 36));
		for (const entry of group.slice(equals + 1).split(" ")) {
			const legacy = entry.endsWith("*");
			const name = legacy ? entry.slice(0, -1) : entry;
			table.set(`${name};`, value);
			longestName = Math.max(longestName, name.length);
			if (legacy) {
				table.set(name, value);
				longestLegacy = Math.max(longestLegacy, name.length);
			}
		}
	}
	named$1 = table;
	return table;
}
/** This function tells if a code unit is an ASCII letter or an ASCII digit. */
const isAlphanumeric = (code) => code >= 48 && code <= 57 || (code | 32) >= 97 && (code | 32) <= 122;
/** This function gives the value of a code unit as a decimal or a hexadecimal digit, or -1 for a different code unit. */
function digitOf(code, hex) {
	if (code >= 48 && code <= 57) return code - 48;
	const lower = code | 32;
	return hex && lower >= 97 && lower <= 102 ? lower - 97 + 10 : -1;
}
/**
* This function reads the numeric character reference at the "&" at `amp`, with the fixes of the standard. It gives
* undefined when no digit follows "&#" or "&#x".
*/
function readNumeric(text, amp) {
	let at = amp + 2;
	const hex = (text.charCodeAt(at) | 32) === 120;
	if (hex) at += 1;
	const start = at;
	let point = 0;
	for (let digit = digitOf(text.charCodeAt(at), hex); digit !== -1; digit = digitOf(text.charCodeAt(at), hex)) {
		point = Math.min(point * (hex ? 16 : 10) + digit, 1114112);
		at += 1;
	}
	if (at === start) return void 0;
	if (text.charCodeAt(at) === 59) at += 1;
	if (point === 0 || point > 1114111 || point >= 55296 && point <= 57343) return {
		value: "�",
		end: at
	};
	if (point >= 128 && point <= 159) return {
		value: C1_VALUES.charAt(point - 128),
		end: at
	};
	return {
		value: String.fromCodePoint(point),
		end: at
	};
}
/**
* This function reads the named character reference at the "&" at `amp`. The longest name wins. It gives undefined when
* no name of the table follows the "&".
*/
function readNamed(text, amp) {
	const from = amp + 1;
	if (!isAlphanumeric(text.charCodeAt(from))) return void 0;
	const table = namedReferences();
	let at = from;
	while (at - from <= longestName && isAlphanumeric(text.charCodeAt(at))) at += 1;
	if (text.charCodeAt(at) === 59) {
		const value = table.get(text.slice(from, at + 1));
		if (value !== void 0) return {
			value,
			end: at + 1
		};
	}
	for (let end = Math.min(at, from + longestLegacy); end > from; end -= 1) {
		const value = table.get(text.slice(from, end));
		if (value !== void 0) return {
			value,
			end
		};
	}
}
/**
* This function decodes the character references of a text, as the tokenizer of the HTML Living Standard does in the
* content of an element. Use it on the `text` of a scan of `scanHtml`.
*
* - A named reference gets its value from the table of the standard. The longest name wins.
* - A legacy name, for example `&amp` or `&not`, is also correct with no semicolon. Thus `&notit;` gives `¬it;`.
* - A decimal or hexadecimal reference, for example `&#8217;` or `&#x2019;`, gives its code point. The semicolon is optional.
* - The value 0, a surrogate and a value above `0x10FFFF` give U+FFFD.
* - The values `0x80` to `0x9F` give the characters of windows-1252, from the table of the standard.
* - An ampersand with no reference after it stays as text. The function changes no other character.
*
* The function does not throw, and it is linear in the length of the text. The result is not longer than the text.
*
* @param text - The text of HTML content, with its character references.
* @returns The text with the value of each character reference in place of the reference.
*/
function decodeReferences(text) {
	let amp = text.indexOf("&");
	if (amp === -1) return text;
	const parts = [];
	let at = 0;
	while (amp !== -1) {
		const reference = text.charCodeAt(amp + 1) === 35 ? readNumeric(text, amp) : readNamed(text, amp);
		if (reference === void 0) amp = text.indexOf("&", amp + 1);
		else {
			parts.push(text.slice(at, amp), reference.value);
			at = reference.end;
			amp = text.indexOf("&", at);
		}
	}
	parts.push(text.slice(at));
	return parts.join("");
}

/**
* The navigation crawl of a site with too many pages for a browser. A browser needs approximately 2 seconds for one page
* at the two widths, so a site with 4000 pages needs more than 2 hours. This module reads the built HTML of each page with no browser. The
* browser then opens a part of the pages.
*
* - The HTML gives the links of a page and its site bar. Thus the crawl finds each page with no bar and each link to a missing
*   page. It also finds a page that no link reaches and a page too far from home.
* - The browser opens at least one page of each kind (`kindsOf`), then pages at equal steps of the list. Only a browser shows a hidden
*   link, a bar that is too wide, and a header that shows a link of the bar again.
* - A kind with no page in the browser is a no-read, and it fails the crawl.
*
* The HTML does not have the links that a script makes. A page that only such a link reaches is found only from a page that
* the browser opened.
*/
/** This function reads the links and the bar of a page from its HTML. `url` is the address of the page, for its relative links. */
function readHtmlPage(html, url) {
	const { elements } = scanHtml(html);
	const links = [];
	for (const { name, attributes } of elements) {
		const raw = name === "a" ? attributes["href"] : void 0;
		if (raw === void 0) continue;
		const address = decodeReferences(raw).trim();
		if (!URL.canParse(address, url)) continue;
		const target = new URL(address, url);
		target.hash = "";
		const text = decodeReferences(attributes["aria-label"] ?? attributes["title"] ?? raw);
		links.push({
			href: target.href,
			text,
			target: attributes["target"] ?? "",
			visible: !("hidden" in attributes)
		});
	}
	return {
		bar: elements.some((element) => BAR_ATTRIBUTE in element.attributes),
		links
	};
}
/** The part of a path that names its kind: its first folder and its depth, or only its depth. */
const kindOf = (path, coarse) => {
	const parts = path.split("/").filter(Boolean);
	return coarse ? String(parts.length) : `${parts[0] ?? ""} ${String(parts.length)}`;
};
/**
* This function puts the paths of a site in groups of one kind. The pages of one folder at one depth are one kind, for example
* each `docs/<name>/`. A page at the first level is a kind of its own. With more than `most` such kinds, the depth alone makes the kind.
*/
function kindsOf(paths, most) {
	const all = [...paths];
	const group = (coarse) => [...Map.groupBy(all, (path) => kindOf(path, coarse)).values()];
	const fine = group(false);
	return fine.length <= most ? fine : group(true);
}
/** This function gives `count` paths at equal steps of the sorted list. With fewer paths, it gives each of them. */
function spreadOf(paths, count) {
	const sorted = [...paths].sort();
	if (sorted.length <= count) return sorted;
	return Array.from({ length: Math.max(0, count) }, (_, index) => sorted[Math.floor((index + .5) * sorted.length / count)]);
}
/** This function crawls a large site. It reads the HTML of each page, and the browser opens a part of them. */
async function crawlLarge(site) {
	const html = /* @__PURE__ */ new Map();
	const opened = /* @__PURE__ */ new Map();
	const htmlPage = (path) => {
		const known = html.get(path);
		if (known !== void 0) return known;
		const file = site.read(path);
		const { bar, links: all } = file === void 0 ? {
			bar: false,
			links: []
		} : readHtmlPage(file.html, file.url);
		const links = site.mark(all);
		const opens = site.own(links.map((link) => link.href));
		const back = links.find((link) => link.visible && site.own([link.href])[0] === "");
		const kept = links.filter((link) => link === back || link.target !== "" && link.target !== "_self");
		const page = {
			path,
			clicks: 0,
			status: file === void 0 ? 404 : 200,
			from: void 0,
			links: kept,
			homeAtPhone: back !== void 0,
			bar,
			opens: {
				desktop: opens,
				phone: opens
			},
			barPast: {
				desktop: 0,
				phone: 0
			},
			read: "html"
		};
		html.set(path, page);
		return page;
	};
	const nextOf = (path) => {
		const page = opened.get(path);
		if (page !== void 0 && page.status >= 400) return [];
		return page === void 0 ? htmlPage(path).opens.desktop : [
			...site.own(page.links.map((link) => link.href)),
			...page.opens.desktop,
			...page.opens.phone
		];
	};
	const reach = () => {
		const graph = /* @__PURE__ */ new Map([["", {
			clicks: 0,
			from: void 0
		}]]);
		for (const [path, { clicks }] of graph) for (const next of nextOf(path)) if (!graph.has(next)) graph.set(next, {
			clicks: clicks + 1,
			from: path
		});
		return graph;
	};
	let graph = reach();
	const open = async (path) => {
		const at = graph.get(path);
		opened.set(path, await site.open(path, at?.clicks ?? 0, at?.from));
		if (nextOf(path).some((next) => !graph.has(next))) graph = reach();
	};
	const closedKinds = () => kindsOf(graph.keys(), Math.floor(site.browserPages / 2)).filter((kind) => !kind.some((path) => opened.has(path))).map((kind) => kind[0]);
	const openKinds = async () => {
		for (let [path] = closedKinds(); path !== void 0 && opened.size < 2 * site.browserPages; [path] = closedKinds()) await open(path);
	};
	await openKinds();
	const kinds = [...opened.keys()];
	for (const share of [2, 1]) {
		const closed = [...graph.keys()].filter((path) => !opened.has(path));
		for (const path of spreadOf(closed, Math.floor((site.browserPages - opened.size) / share))) await open(path);
		await openKinds();
	}
	graph = reach();
	return {
		pages: [...graph].map(([path, at]) => ({
			...opened.get(path) ?? htmlPage(path),
			...at
		})),
		kinds,
		unread: closedKinds()
	};
}

/**
* The navigation check of a site (`site-pages nav`). It opens the home page in a headless Chromium.
* It follows the links that the browser shows, and counts the clicks from home to each page.
* The check fails when a page of the sitemap is more than `maxClicks` clicks from home.
* It also fails when a page has no visible link back to home, or when a link of the site opens a new tab.
* A link to a missing page fails too.
*
* The crawl reads each page at `NAV_DESKTOP_WIDTH` and at `NAV_PHONE_WIDTH`. It counts the clicks at each of the two widths.
* The count uses the links that a reader can open: a link that the page shows, or a link in a menu.
* Each page of the crawl has the limit `maxClicks` at the two widths, also a page that the sitemap does not have.
* The site bar of each page must fit in the screen at the two widths, and it must not cover a control of the page.
*
* The check clicks each link to the Releases page and the Status page.
* A single-page application can catch such a click and show its own page in place of the page of site-pages.
* A page with the site bar fails when its own header shows a link of the bar again.
*
* The site of an owner links to the other sites of its host. The home page names their paths in the meta tag
* `site-check-other-paths`. The crawl gives these sites in `others`, and it does not open them.
* The rules are functions with no I/O, so the tests call them with no browser.
*/
/**
* This function gives the no-reads of a crawl: the paths left in its queue, and each path of the sitemap that it did not
* open. A crawl with an empty queue read each page that a link reaches, so it has no no-read.
*/
function navUnread(queue, pages, sitemap) {
	if (queue.length === 0) return [];
	const opened = new Set(pages.map((page) => page.path));
	return [.../* @__PURE__ */ new Set([...queue, ...sitemap.filter((path) => !opened.has(path))])];
}
/** The phone width of the check of the way back. */
const NAV_PHONE_WIDTH = 360;
/** The desktop width of the crawl. */
const NAV_DESKTOP_WIDTH = 1280;
/**
* This function gives the path of a URL from the site home, or undefined when the URL is not a page
* of the site. A file with an extension other than `.html` is not a page. `index.html` is its folder.
*/
function sitePath(href, home) {
	let url;
	try {
		url = new URL(href, home);
	} catch {
		return;
	}
	if (url.origin !== home.origin) return void 0;
	if (`${url.pathname}/` === home.pathname) return "";
	if (!url.pathname.startsWith(home.pathname)) return void 0;
	const path = url.pathname.slice(home.pathname.length).replace(/(^|\/)index\.html$/, "$1");
	const last = path.split("/").at(-1) ?? "";
	if (last.includes(".") && !last.endsWith(".html")) return void 0;
	return path;
}
/** This function gives the paths of the `<loc>` entries of a sitemap that are pages of the site. */
function sitemapPaths(xml, home) {
	const paths = [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((match) => sitePath(match[1] ?? "", home));
	return [...new Set(paths.filter((path) => path !== void 0))];
}
/** This function gives the paths of the URLs that are pages of the site, one time each. A page of another site of the host is not one. */
function ownPaths(hrefs, home, other) {
	const paths = hrefs.map((href) => sitePath(href, home));
	return [...new Set(paths.filter((path) => path !== void 0 && other(path) === void 0))];
}
/** This function gives the links of a page, each with the other site of the host that it goes to. */
function markSites(links, home, other) {
	return links.map((link) => {
		const path = sitePath(link.href, home);
		const site = path === void 0 ? void 0 : other(path);
		return site === void 0 ? link : {
			...link,
			site
		};
	});
}
/** The name of a page in a message: its path, or "the home page". */
const named = (path) => path === "" ? "the home page" : `/${path}`;
/**
* This function gives the visible links of the header of a page that go to the same page as a link of the site bar.
* Thus `/name`, `/name/` and `/name/index.html` are one page. A URL with a query is a page of its own.
* A link to a part of a page is not a repeat, because no link of the bar goes there. A page with no bar has no repeat.
*/
function barRepeats(page, home) {
	if (!page.bar) return [];
	const target = (href) => {
		const path = href.includes("?") ? void 0 : sitePath(href, home);
		return path === void 0 ? href : new URL(path, home).href;
	};
	const bar = new Set(page.links.filter((link) => link.place === "bar" && link.inPage !== true).map((link) => target(link.href)));
	return page.links.filter((link) => link.place === "header" && link.visible && link.inPage !== true && link.part !== true && bar.has(target(link.href)));
}
/**
* This function gives the smallest number of clicks from home to each page at one width. It follows only the links that a
* reader can open at that width (`opens`). A page that no such link reaches is not in the result.
*/
function clicksFromHome(pages, width) {
	const opens = new Map(pages.map((page) => [page.path, page.opens[width]]));
	const clicks = /* @__PURE__ */ new Map([["", 0]]);
	for (const [path, count] of clicks) for (const next of opens.get(path) ?? []) if (!clicks.has(next)) clicks.set(next, count + 1);
	return clicks;
}
/** The two widths of the crawl, with their number of CSS pixels. */
const WIDTHS = [["desktop", NAV_DESKTOP_WIDTH], ["phone", 360]];
/** This function gives the problems of a crawl, each with the id of its check. */
function navFindings(result, home, options) {
	const problems = [];
	const add = (id, text) => void problems.push({
		id,
		text
	});
	const byPath = new Map(result.pages.map((page) => [page.path, page]));
	const unread = new Set(result.unread ?? []);
	for (const path of result.sitemap) {
		const page = byPath.get(path);
		if (page === void 0 && unread.has(path)) continue;
		if (page === void 0) add("nav-reach", `${named(path)} is in the sitemap, and no chain of links from home reaches it`);
		else if (page.clicks > options.maxClicks) add("nav-clicks", `${named(path)} is ${page.clicks} clicks from home, over the limit of ${options.maxClicks}`);
	}
	if (unread.size === 0) {
		const far = new Set(result.sitemap.filter((path) => (byPath.get(path)?.clicks ?? 0) > options.maxClicks));
		const counts = WIDTHS.map(([width, pixels]) => {
			const left = result.pages.filter((page) => page.menusLeft?.includes(pixels)).map((page) => named(page.path));
			const closed = `${left.slice(0, 3).join(", ")}${left.length > 3 ? ` and ${left.length - 3} more` : ""}`;
			return {
				pixels,
				clicks: clicksFromHome(result.pages, width),
				closed
			};
		});
		for (const page of result.pages) {
			if (page.path === "" || page.status >= 400 || far.has(page.path)) continue;
			for (const { pixels, clicks, closed } of counts) {
				const count = clicks.get(page.path);
				if (count !== void 0 && count <= options.maxClicks) continue;
				if (closed !== "") add("nav-depth", `no read of the clicks from home to ${named(page.path)} at ${pixels} px: the crawl did not open each menu of ${closed}, and it found ${count === void 0 ? "no way" : `a way of ${count} clicks`}. The limit is ${options.maxClicks}`);
				else if (count === void 0) add("nav-depth", `no chain of links that a reader can open reaches ${named(page.path)} from home at ${pixels} px`);
				else add("nav-depth", `${named(page.path)} is ${count} clicks from home at ${pixels} px, over the limit of ${options.maxClicks}`);
			}
		}
	}
	for (const page of result.pages) {
		if (page.status >= 400) {
			add("nav-status", `a link of ${named(page.from ?? "")} goes to ${named(page.path)}, which gives HTTP ${page.status}`);
			continue;
		}
		if (page.path !== "") {
			if (!page.links.some((link) => link.visible && sitePath(link.href, home) === "")) add("nav-home", `${named(page.path)} shows no link back to home at ${NAV_DESKTOP_WIDTH} px`);
			else if (!page.homeAtPhone) add("nav-home", `${named(page.path)} shows no link back to home at ${360} px`);
		}
		if (options.requireBar && !page.bar) add("nav-bar", `${named(page.path)} has no site bar`);
		for (const [width, pixels] of WIDTHS) if (page.barPast[width] > 0) add("nav-bar-width", `the site bar of ${named(page.path)} goes ${page.barPast[width]} px past the right edge of the screen at ${pixels} px`);
		for (const [width, pixels] of WIDTHS) {
			const { under, over } = page.barCover?.[width] ?? {
				under: [],
				over: []
			};
			const texts = (names) => `${names.slice(0, 4).map((name) => `"${name}"`).join(", ")}${names.length > 4 ? ` and ${names.length - 4} more` : ""}`;
			if (under.length > 0) add("nav-bar-cover", `the site bar covers ${under.length === 1 ? "a control" : `${under.length} controls`} of ${named(page.path)} at ${pixels} px: ${texts(under)}. Give the bar a place below the fixed header (${BAR_PLACE_ATTRIBUTE})`);
			if (over.length > 0) add("nav-bar-cover", `${named(page.path)} covers ${over.length === 1 ? "a link" : `${over.length} links`} of the site bar at ${pixels} px: ${texts(over)}`);
		}
		const repeats = barRepeats(page, home);
		if (repeats.length > 0) {
			const texts = repeats.map((link) => `"${link.text}"`).join(", ");
			add("nav-bar-repeat", `the header of ${named(page.path)} shows ${repeats.length === 1 ? "a link" : `${repeats.length} links`} of the site bar again: ${texts}. Remove ${repeats.length === 1 ? "it" : "them"} from the header of the site`);
		}
		for (const link of page.links) if (link.site === void 0 && link.target !== "" && link.target !== "_self" && sitePath(link.href, home) !== void 0) add("nav-new-tab", `the link "${link.text}" of ${named(page.path)} opens ${named(sitePath(link.href, home) ?? "")} in a new tab, so the back button of the browser does not go back`);
	}
	for (const click of result.clicks) if (click.landed !== click.to) add("nav-click", `a click on the link to ${named(click.to)} of ${named(click.from)} shows ${named(click.landed)}`);
	else if (!click.shown) add("nav-click", `a click on the link to ${named(click.to)} of ${named(click.from)} does not show that page: the site shows its own page at that path`);
	return problems;
}
/**
* The function that clicks the first link of the page to the path in its argument, in the same tab. It gives true when
* the page has such a link. The path is an argument of the call, so it is not a part of the code.
*/
const CLICK_LINK = `function (pathname) {
  const a = [...document.querySelectorAll("a[href]")].find((el) => new URL(el.getAttribute("href"), location.href).pathname === pathname);
  if (a) { a.removeAttribute("target"); a.click(); }
  return Boolean(a);
}`;
/**
* The function that gives the links of the page and the marks of its header. Its argument is the width of the screen. The
* script does not read that width from the page, because a phone makes `innerWidth` larger for a page that is too wide.
*/
const NAV_SCAN = `function (width) {
  const shown = (el) => {
    const box = el.getBoundingClientRect();
    if (box.width < 1 || box.height < 1) return false;
    for (let node = el; node; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.visibility === "hidden" || style.display === "none" || Number(style.opacity) === 0) return false;
    }
    return box.right > 0 && box.left < innerWidth;
  };
  const here = new URL(location.href);
  here.hash = "";
  const place = (a) => a.closest("[data-site-bar]") ? "bar" : !a.closest("footer, [role=contentinfo]") && a.closest("header, nav, [role=banner], [role=navigation]") ? "header" : undefined;
  const links = [...document.querySelectorAll("a[href]")].map((a) => {
    const url = new URL(a.getAttribute("href"), location.href);
    const full = url.href;
    url.hash = "";
    // A link with a fragment (also an empty one, "#") to the current page goes to a part of the page
    const inPage = full !== url.href && url.href === here.href;
    const part = !inPage && new URL(full).hash !== "";
    const text = (a.textContent || a.getAttribute("aria-label") || a.getAttribute("title") || "").replace(/\\s+/g, " ").trim().slice(0, 80);
    return { href: url.href, text, target: a.getAttribute("target") || "", visible: shown(a), place: place(a), inPage, part };
  });
  const bar = document.querySelector("[data-site-bar]");
  // A phone shows a page with no meta viewport at a larger width, and makes it smaller to fit in the screen
  const room = Math.max(width, document.documentElement.clientWidth);
  let barPast = 0;
  for (const el of bar ? [bar, ...bar.querySelectorAll("*:not(svg *)")] : []) {
    const box = el.getBoundingClientRect();
    if (box.width >= 1 && box.height >= 1 && getComputedStyle(el).visibility !== "hidden") barPast = Math.max(barPast, Math.round(box.right - room));
  }
  return { links, bar: bar !== null, barPast, spHeader: document.querySelector(".sp-header") !== null, path: location.pathname };
}`;
/**
* The function that gives the controls under the site bar, and the links of the bar under the page. It asks the browser for the
* top element at the center of each control. It reads the page at its top. Then it scrolls until the bar is in the middle of
* the space above it, where a fixed header is. That header can correctly be over the bar, so only the controls under the bar
* count there.
*
* A control with a clip is a skip link for the keyboard, so it does not count. A control in a closed `details` has a box, but the
* browser does not draw it, so it does not count. A control also does not count when a parent with an `overflow` cuts its center away.
*/
const NAV_COVER = `function () {
  const bar = document.querySelector("[data-site-bar]");
  const under = new Map();
  const over = new Map();
  const name = (el) => [el.getAttribute("aria-label"), el.textContent, el.getAttribute("title"), el.getAttribute("placeholder"), el.localName].map((text) => (text ?? "").replace(/\\s+/g, " ").trim()).find((text) => text !== "").slice(0, 40);
  const seen = (el, x, y) => {
    if (!el.checkVisibility()) return false;
    let position = "static";
    for (let node = el; node; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.visibility !== "visible" || style.display === "none" || Number(style.opacity) === 0 || style.clip !== "auto" || style.clipPath !== "none") return false;
      if (node === document.body || node === document.documentElement || position === "fixed") continue;
      // An absolute box goes out of a parent with no position
      if (position === "absolute" && style.position === "static" && style.transform === "none") continue;
      const own = node.getBoundingClientRect();
      if (node !== el && style.overflowX !== "visible" && (x < own.left || x > own.right)) return false;
      if (node !== el && style.overflowY !== "visible" && (y < own.top || y > own.bottom)) return false;
      position = style.position;
    }
    return true;
  };
  const read = (all) => {
    for (const el of document.querySelectorAll("a[href], button, input, select, textarea, summary, [role=button]")) {
      const box = el.getBoundingClientRect();
      if (box.width < 2 || box.height < 2) continue;
      const x = box.x + box.width / 2;
      const y = box.y + box.height / 2;
      const top = document.elementFromPoint(x, y);
      if (top === null || el.contains(top) || !seen(el, x, y)) continue;
      if (!bar.contains(el) && bar.contains(top)) under.set(el, name(el));
      if (all && bar.contains(el) && !bar.contains(top)) over.set(el, name(el));
    }
  };
  if (bar !== null) {
    const { scrollX: x, scrollY: y } = window;
    scrollTo({ left: x, top: 0, behavior: "instant" });
    read(true);
    scrollTo({ left: x, top: bar.getBoundingClientRect().bottom / 2, behavior: "instant" });
    read(false);
    scrollTo({ left: x, top: y, behavior: "instant" });
  }
  return { under: [...under.values()], over: [...over.values()] };
}`;
/**
* The function that gives the URLs of the links that a reader can open, with no fragment. A link counts when it has a box
* on the page and no `visibility: hidden`. A box that an `overflow: hidden` cuts away does not count, and a box in an
* area that scrolls counts. The opacity does not count, because a page can show a part only after a scroll.
*
* The function also opens each closed `details`. It clicks each shown control with `aria-expanded="false"`, one after the
* other. Then it clicks each shown button of a closed popover that has a link or is empty.
* A popover with a text and no link is a tip, so it stays closed. After each click it waits for the end of the transitions and adds the
* links that then show. A control in a link stays closed, because its click leaves the page. The clicks stop at the time
* `limit`, and `left` gives the controls that the function did not click.
*/
const NAV_OPENS = `async function (width, limit, most) {
  const has = (el) => {
    const box = el.getBoundingClientRect();
    if (box.width < 1 || box.height < 1) return false;
    let style = getComputedStyle(el);
    if (style.visibility === "hidden") return false;
    let { left, right, top, bottom } = box;
    let position = style.position;
    for (let node = el.parentElement; node && node !== document.body && node !== document.documentElement && position !== "fixed"; node = node.parentElement) {
      style = getComputedStyle(node);
      // An absolute box goes out of a parent with no position
      if (position === "absolute" && style.position === "static" && style.transform === "none") continue;
      position = style.position;
      const own = node.getBoundingClientRect();
      const cut = (value) => value === "hidden" || value === "clip";
      const scrolls = (value) => value === "auto" || value === "scroll";
      if (cut(style.overflowX)) { left = Math.max(left, own.left); right = Math.min(right, own.right); }
      if (cut(style.overflowY)) { top = Math.max(top, own.top); bottom = Math.min(bottom, own.bottom); }
      if (scrolls(style.overflowX)) { left = own.left; right = own.right; }
      if (scrolls(style.overflowY)) { top = own.top; bottom = own.bottom; }
      if (right - left < 1 || bottom - top < 1) return false;
    }
    // A fixed box does not move with a scroll, and no scroll shows a box over the top of the page
    if (position === "fixed" ? top >= innerHeight || bottom <= 0 : bottom + scrollY <= 0) return false;
    return right > 0 && left < Math.max(width, document.documentElement.clientWidth);
  };
  const wait = (ms) => new Promise((done) => setTimeout(done, ms));
  const found = new Set();
  const read = () => {
    for (const a of document.querySelectorAll("a[href]")) {
      if (!has(a) || !URL.canParse(a.getAttribute("href"), location.href)) continue;
      const url = new URL(a.getAttribute("href"), location.href);
      url.hash = "";
      found.add(url.href);
    }
  };
  const used = new Set();
  const closed = (what) => [...document.querySelectorAll(what)].filter((el) => !used.has(el) && has(el) && !el.closest("a[href]"));
  const parts = () => {
    for (let [el] = closed("details:not([open]) > summary"); el && used.size < most; [el] = closed("details:not([open]) > summary")) {
      used.add(el);
      el.parentElement.open = true;
      read();
    }
  };
  // The browser opens a popover, so its button has no aria-expanded
  const popover = (el) => {
    const menu = document.getElementById(el.getAttribute("popovertarget"));
    // An empty popover can get its links when it opens
    return menu !== null && menu.matches("[popover]:not(:popover-open)") && (menu.querySelector("a[href]") !== null || menu.textContent.trim() === "");
  };
  const menus = () => [...new Set([...closed("[aria-expanded=false]"), ...closed("[popovertarget]:not([popovertargetaction=hide])").filter(popover)])];
  read();
  parts();
  const start = performance.now();
  const end = start + limit;
  let [el] = menus();
  for (; el && used.size < most && performance.now() < end; [el] = menus()) {
    used.add(el);
    el.click();
    const last = performance.now() + 500;
    do await wait(50);
    while (performance.now() < last && document.getAnimations().some((one) => one.playState === "running" && one.effect?.getComputedTiming().endTime !== Infinity));
    read();
    parts();
  }
  return { hrefs: [...found], left: menus().length, spent: performance.now() - start };
}`;
/** The most menus that the crawl opens on one page. A page that makes a new control for each click thus has an end. */
const MENU_LIMIT = 100;
/** The most time in milliseconds for the clicks on the menus of one page at one width. A site with many menus thus stays in the time of its crawl. */
const MENU_TIME_MS = 2e3;
/**
* The most time in milliseconds for the clicks on the menus of one crawl. A site has 12 minutes for its two crawls. In the
* runs of `site-audit.yml` of 2026-12-23, the longest site took 6.6 minutes. So two crawls with this time stay in the limit.
*/
const MENU_CRAWL_MS = 12e4;
async function open(page, target, width, options) {
	await page.send("Emulation.setDeviceMetricsOverride", {
		width,
		height: 900,
		deviceScaleFactor: 1,
		mobile: width < 768
	});
	const loaded = page.once("Page.loadEventFired", options.timeoutMs);
	if ((await page.send("Page.navigate", { url: target })).errorText) return {
		status: 0,
		scan: {
			links: [],
			bar: false,
			barPast: 0,
			spHeader: false,
			path: ""
		}
	};
	await loaded;
	await new Promise((done) => setTimeout(done, options.settleMs));
	return {
		status: await documentStatus(target),
		scan: await page.call(NAV_SCAN, width)
	};
}
/**
* This function gives the paths of the pages of the site that a reader can open from the page of the browser. `all` is false
* when a menu stayed closed. The scan of the page comes first, because this function opens the menus of the page.
*/
async function openedPaths(page, scan, home, other, width, time, log) {
	let hrefs;
	let all = false;
	const name = named(sitePath(new URL(scan.path, home).href, home) ?? scan.path);
	try {
		const opened = await page.call(NAV_OPENS, width, Math.min(MENU_TIME_MS, time.leftMs), MENU_LIMIT);
		hrefs = opened.hrefs;
		all = opened.left === 0;
		time.leftMs = Math.max(0, time.leftMs - opened.spent);
		if (opened.left > 0) log(`the crawl did not open ${opened.left} menus of ${name} at ${width} px: the time or the count has a limit`);
	} catch (error) {
		hrefs = scan.links.filter((link) => link.visible).map((link) => link.href);
		log(`the crawl could not open the menus of ${name} at ${width} px, so only the links that the page showed count: ${error instanceof Error ? error.message : String(error)}`);
	}
	return {
		paths: ownPaths(hrefs, home, other),
		all
	};
}
/**
* This function gives the HTML of the home page. A home that it cannot read is an error. The home names the other sites of
* the host, so a crawl with no home takes them as pages of the site.
*/
async function homeText(home) {
	let cause;
	try {
		const response = await fetch(home);
		if (response.ok) return await response.text();
		await response.body?.cancel();
		cause = `HTTP ${response.status}`;
	} catch (error) {
		cause = error instanceof Error ? error.message : String(error);
	}
	throw new Error(`no read of the home page ${home.href}: ${cause}`);
}
/** This function gives the HTTP status of the document at the URL, or 0 when the request fails. */
async function documentStatus(target) {
	try {
		const response = await fetch(target, { redirect: "follow" });
		await response.body?.cancel();
		return response.status;
	} catch {
		return 0;
	}
}
async function shot(page, file, width) {
	const height = Math.min(Math.max(await page.evaluate("document.documentElement.scrollHeight"), 1), 3e3);
	const data = await page.send("Page.captureScreenshot", {
		format: "png",
		captureBeyondViewport: true,
		clip: {
			x: 0,
			y: 0,
			width,
			height,
			scale: 1
		}
	});
	writeFileSync(file, Buffer.from(data.data, "base64"));
}
/**
* This function makes the browser write the bar into each HTML document of the site, at the response stage of the
* request. A response that is not HTML, or a redirect, goes on with no change.
*/
async function previewBar(page, home, options, other) {
	const bar = splitSites(options, other);
	const fulfill = async (paused) => {
		const status = paused.responseStatusCode ?? 200;
		const headers = paused.responseHeaders ?? [];
		if (!(headers.find((header) => header.name.toLowerCase() === "content-type")?.value ?? "").includes("text/html") || status >= 300 && status < 400) {
			await page.send("Fetch.continueRequest", { requestId: paused.requestId });
			return;
		}
		const body = await page.send("Fetch.getResponseBody", { requestId: paused.requestId });
		const html = body.base64Encoded ? Buffer.from(body.body, "base64").toString("utf8") : body.body;
		const next = injectBar(html, barHtml(bar, sitePath(paused.request.url, home) ?? ""));
		await page.send("Fetch.fulfillRequest", {
			requestId: paused.requestId,
			responseCode: status,
			responseHeaders: headers.filter((header) => !/^(content-length|content-encoding)$/i.test(header.name)),
			body: Buffer.from(next, "utf8").toString("base64")
		});
	};
	page.on("Fetch.requestPaused", (params) => {
		const paused = params;
		fulfill(paused).catch(() => page.send("Fetch.continueRequest", { requestId: paused.requestId }).catch(() => {}));
	});
	await page.send("Fetch.enable", { patterns: [{
		urlPattern: `${home.origin}${home.pathname}*`,
		resourceType: "Document",
		requestStage: "Response"
	}] });
}
/**
* This function gives the repository of a site of GitHub Pages from the URL of its home, for example `owner/name`
* for `https://owner.github.io/name/`. It gives undefined for a URL of another host.
*/
function repositoryOfUrl(url) {
	let parsed;
	try {
		parsed = new URL(url);
	} catch {
		return;
	}
	const owner = /^([a-z0-9-]+)\.github\.io$/i.exec(parsed.hostname)?.[1];
	if (owner === void 0) return void 0;
	return `${owner}/${parsed.pathname.split("/").filter(Boolean)[0] ?? `${owner}.github.io`}`;
}
/**
* This function gives the input of the crawl of a large site, or undefined for a site that the browser can read in full. The
* number of the built HTML files makes a site large.
*/
function largeSite(options, home, other, mark, open) {
	const { out, browserPages, previewBar } = options;
	if (out === void 0 || browserPages === void 0 || previewBar !== void 0) return void 0;
	const most = Math.min(browserPages, options.maxPages);
	if (htmlFiles(out).length <= browserPages) return void 0;
	const read = (path) => {
		const url = new URL(path, home);
		const file = resolveFile(out, home.pathname, url.pathname);
		return file === void 0 ? void 0 : {
			html: readFileSync(file, "utf8"),
			url
		};
	};
	return {
		browserPages: most,
		read,
		open,
		mark,
		own: (hrefs) => ownPaths(hrefs, home, other)
	};
}
/** This function crawls the site, clicks the links to the pages of site-pages, and gives the result. */
async function crawlSite(options) {
	const log = options.log ?? (() => {});
	const executable = findBrowser(options.browser);
	if (executable === void 0) throw new Error("no Chromium browser was found: give --browser, set SITE_CHECK_BROWSER, or install the Chromium of Playwright");
	const server = options.out !== void 0 ? await serve(options.out, options.base ?? "/") : void 0;
	const start = server?.url ?? options.url;
	if (start === void 0) throw new Error("give out or url");
	const home = new URL(withEndSlash(start));
	let browser;
	const pages = [];
	const clicks = [];
	let sitemap = [];
	let unread = [];
	let clickFrom;
	const others = /* @__PURE__ */ new Set();
	try {
		const { out } = options;
		const pattern = otherPaths(await homeText(home));
		const other = otherSites(home.pathname, pattern, out === void 0 ? void 0 : (path) => existsSync(join(out, path)));
		browser = await launch(executable);
		const { page } = browser;
		await Promise.all([page.send("Page.enable"), page.send("Runtime.enable")]);
		if (options.previewBar !== void 0) await previewBar(page, home, options.previewBar, other);
		try {
			const response = await fetch(new URL("sitemap.xml", home));
			if (response.ok) sitemap = sitemapPaths(await response.text(), home);
		} catch {
			sitemap = [];
		}
		for (const site of sitemap.map(other)) if (site !== void 0) others.add(site);
		sitemap = sitemap.filter((path) => other(path) === void 0);
		if (options.shots) mkdirSync(options.shots, { recursive: true });
		const time = { leftMs: MENU_CRAWL_MS };
		const mark = (found) => {
			const links = markSites(found, home, other);
			for (const { site } of links) if (site !== void 0) others.add(site);
			return links;
		};
		const visit = async (path, count, from) => {
			const target = new URL(path, home).href;
			const desktop = await open(page, target, NAV_DESKTOP_WIDTH, options);
			const desktopCover = await page.call(NAV_COVER);
			const desktopOpens = await openedPaths(page, desktop.scan, home, other, NAV_DESKTOP_WIDTH, time, log);
			const phone = await open(page, target, 360, options);
			const phoneCover = await page.call(NAV_COVER);
			const phoneOpens = await openedPaths(page, phone.scan, home, other, 360, time, log);
			const links = mark(desktop.scan.links);
			const homeAtPhone = phone.scan.links.some((link) => link.visible && sitePath(link.href, home) === "");
			const menusLeft = [...desktopOpens.all ? [] : [NAV_DESKTOP_WIDTH], ...phoneOpens.all ? [] : [360]];
			log(`${count} ${named(path)} HTTP ${desktop.status}, ${desktop.scan.links.length} links${homeAtPhone ? "" : ", no home link at 360 px"}`);
			return {
				path,
				clicks: count,
				status: desktop.status,
				from,
				links,
				homeAtPhone,
				bar: desktop.scan.bar,
				opens: {
					desktop: desktopOpens.paths,
					phone: phoneOpens.paths
				},
				barPast: {
					desktop: desktop.scan.barPast,
					phone: phone.scan.barPast
				},
				...desktop.scan.bar ? { barCover: {
					desktop: desktopCover,
					phone: phoneCover
				} } : {},
				...menusLeft.length > 0 ? { menusLeft } : {}
			};
		};
		const large = largeSite(options, home, other, mark, visit);
		if (large === void 0) {
			const queue = [{
				path: "",
				clicks: 0,
				from: void 0
			}];
			const seen = /* @__PURE__ */ new Set([""]);
			while (queue.length > 0 && pages.length < options.maxPages) {
				const next = queue.shift();
				if (next === void 0) break;
				const entry = await visit(next.path, next.clicks, next.from);
				pages.push(entry);
				if (entry.status >= 400) continue;
				for (const path of [
					...ownPaths(entry.links.map((link) => link.href), home, other),
					...entry.opens.desktop,
					...entry.opens.phone
				]) {
					if (seen.has(path)) continue;
					seen.add(path);
					queue.push({
						path,
						clicks: next.clicks + 1,
						from: next.path
					});
				}
			}
			unread = navUnread(queue.map((entry) => entry.path), pages, sitemap);
		} else {
			const crawl = await crawlLarge(large);
			for (const entry of crawl.pages) pages.push(entry);
			unread = [...crawl.unread];
			clickFrom = new Set(crawl.kinds);
			const count = pages.filter((entry) => entry.read === void 0).length;
			log(`a large site: the crawl read ${pages.length} pages, ${count} of them in the browser`);
		}
		for (const from of pages.filter((entry) => entry.clicks <= 1 && entry.status < 400 && (clickFrom?.has(entry.path) ?? true))) {
			const targets = [...new Set(from.links.map((link) => sitePath(link.href, home)).filter((path) => path === "releases/" || path === "status/"))];
			for (const to of targets) {
				if (to === from.path) continue;
				await open(page, new URL(from.path, home).href, NAV_DESKTOP_WIDTH, options);
				const landed = page.once("Page.loadEventFired", options.timeoutMs).catch(() => void 0);
				await page.call(CLICK_LINK, new URL(to, home).pathname);
				await Promise.race([landed, new Promise((done) => setTimeout(done, 3e3))]);
				await new Promise((done) => setTimeout(done, options.settleMs));
				const scan = await page.call(NAV_SCAN, NAV_DESKTOP_WIDTH);
				const click = {
					from: from.path,
					to,
					landed: sitePath(new URL(scan.path, home).href, home) ?? scan.path,
					shown: scan.spHeader || scan.bar
				};
				clicks.push(click);
				log(`click ${named(from.path)} -> ${named(to)}: ${named(click.landed)}${click.shown ? "" : ", not the page of site-pages"}`);
			}
		}
		if (options.shots) for (const path of options.shotPages) for (const width of [NAV_DESKTOP_WIDTH, 360]) {
			await open(page, new URL(pathFromHome(path), home).href, width, options);
			await shot(page, join(options.shots, `${pageSlug(path)}-${width}.png`), width);
		}
	} finally {
		await browser?.close();
		await server?.close();
	}
	const { problems, warnings } = splitFindings(navFindings({
		pages,
		sitemap,
		clicks,
		unread
	}, home, options), options);
	const result = {
		ok: problems.length === 0 && unread.length === 0,
		home: home.href,
		pages,
		sitemap,
		...others.size > 0 ? { others: [...others].sort() } : {},
		clicks,
		problems,
		...warnings.length > 0 ? { warnings } : {},
		unread
	};
	if (options.shots) {
		const shown = {
			...result,
			pages: pages.filter((entry) => entry.read === void 0),
			pagesRead: pages.length
		};
		writeFileSync(join(options.shots, "report.json"), `${JSON.stringify(shown, null, 2)}\n`);
		writeFileSync(join(options.shots, "summary.md"), navSummary(result));
	}
	return result;
}
/** This function gives the text of the no-reads of a crawl, with their count and the first 10 paths. */
function navUnreadText(result) {
	const first = result.unread.slice(0, 10).map(named).join(", ");
	const more = result.unread.length > 10 ? `, and ${String(result.unread.length - 10)} more` : "";
	const opened = result.pages.filter((page) => page.read === void 0).length;
	return `the crawl stopped at the limit of ${opened} ${opened === 1 ? "page" : "pages"}, so it did not read ${result.unread.length} ${result.unread.length === 1 ? "page" : "pages"}: ${first}${more}.`;
}
/** The most lines of one list in an output. One fault of a template can be on each of 4000 pages. */
const LINES = 200;
/** This function gives the first lines of a list, with one more line for the count of the other lines. */
function firstLines(list) {
	return list.length <= LINES ? list : [...list.slice(0, LINES), `and ${list.length - LINES} more. With --shots, report.json has each one`];
}
/** This function gives the summary of a crawl as Markdown. */
function navSummary(result) {
	const opened = result.pages.filter((page) => page.read === void 0);
	const fromHtml = result.pages.length - opened.length;
	const lines = [
		`### Navigation of ${result.home}`,
		"",
		`${opened.length} ${opened.length === 1 ? "page" : "pages"} opened, ${fromHtml > 0 ? `${fromHtml} more read from the HTML, ` : ""}${result.sitemap.length} in the sitemap, ${result.problems.length} ${result.problems.length === 1 ? "problem" : "problems"}.`,
		""
	];
	if (result.unread.length > 0) lines.push(`**No read:** ${navUnreadText(result)}`, "");
	if (result.others !== void 0 && result.others.length > 0) lines.push(`Other sites of the host, not opened: ${result.others.map(named).join(", ")}.`, "");
	for (const problem of firstLines(result.problems)) lines.push(`- ${cell(problem)}`);
	for (const warning of firstLines(result.warnings ?? [])) lines.push(`- ${cell(warning)}`);
	const counts = WIDTHS.map(([width]) => clicksFromHome(result.pages, width));
	lines.push("", "| Clicks | Page | HTTP | Home link at 360 px | Site bar | Clicks at 1280 px | Clicks at 360 px |", "|---|---|---|---|---|---|---|");
	for (const page of opened) lines.push(`| ${page.clicks} | ${named(page.path)} | ${page.status} | ${page.homeAtPhone ? "yes" : "no"} | ${page.bar ? "yes" : "no"} | ${counts.map((clicks) => clicks.get(page.path) ?? "no way").join(" | ")} |`);
	return `${lines.join("\n")}\n`;
}
const NAV_HELP = `Usage: site-pages nav (--out <dir> | --url <url>) [options]

Opens the home page of the site in a headless Chromium and follows the links that the page shows,
page by page. It fails when a page of sitemap.xml is more than --max-clicks clicks from home, when
a page shows no link back to home at 1280 px or at 360 px, when a link of the site opens a new tab,
or when a link goes to a missing page. It clicks each link to releases/ and status/, and fails when
the page after the click does not have the header of site-pages.

It counts the clicks at 1280 px and at 360 px through the links that a reader can open, also in a menu.
From 2027-01-18, it fails when a page of the crawl is over --max-clicks at one of the two widths, or when
the site bar goes past the right edge of the screen. Before that day, these two are warnings.
From 2027-01-25, it fails when the site bar covers a control of the page, or when the page covers a link
of the bar. Before that day, this is a warning. On a site with a fixed header, the attribute
data-site-bar-place marks the element below the header that gets the bar.

The home page can name the paths of the other sites of its host in the meta tag site-check-other-paths.
The crawl names these sites, and it does not open them. A folder of --out is always a part of the site.

Options:
  --out <dir>          The built site folder. The crawl serves it at --base.
  --url <url>          The URL of a live site home, in place of --out
  --repo <owner/name>  The GitHub repository, for the default base (default: $GITHUB_REPOSITORY)
  --base </name/>      The path of the site home (default: "/<name>/", or "/" for <owner>.github.io)
  --max-clicks <n>     The largest number of clicks from home to a page (default: 2)
  --max-pages <n>      The largest number of pages to open (default: 60). On a large site, this limit counts
                       only the pages of the browser.
  --browser-pages <n>  The largest number of pages that the browser opens on a large site (default: 100).
                       When --out has more HTML files, the crawl reads the HTML of each page for its
                       links and its bar. The browser opens a page of each kind and a part of the others.
  --require-bar        Each page must have the shared site bar ([data-site-bar])
  --preview-bar        The browser writes the shared site bar into each page of the site as it
                       loads, with Releases and Status. Thus a live site shows the bar before its
                       Pages workflow adds it. The repository comes from a github.io URL, or --repo.
  --bar-pages <list>   The pages of the preview bar, as label=path pairs separated by commas
  --bar-npm <name>     The npm name of the package, for the npm link of the preview bar
  --shots <dir>        The folder for the screenshots, report.json and summary.md
  --shot-pages <list>  The pages to take screenshots of, separated by commas (default: /,releases/,status/)
  --browser <file>     The Chromium executable (default: $SITE_CHECK_BROWSER, the Chromium of
                       Playwright, else Chrome or Edge)
  --settle <ms>        The wait after the load event (default: 800)
  --timeout <ms>       The time limit of a page load (default: 30000)
  --help               Shows this text

With $GITHUB_STEP_SUMMARY, the crawl adds its table to the job summary.
`;
/** This function starts the `nav` command with its arguments, without the word `nav`. */
async function runNavCli(argv, io) {
	let values;
	try {
		({values} = parseArgs({
			args: [...argv],
			allowPositionals: false,
			options: {
				out: { type: "string" },
				url: { type: "string" },
				repo: { type: "string" },
				base: { type: "string" },
				"max-clicks": { type: "string" },
				"max-pages": { type: "string" },
				"browser-pages": { type: "string" },
				"require-bar": { type: "boolean" },
				"preview-bar": { type: "boolean" },
				"bar-pages": { type: "string" },
				"bar-npm": { type: "string" },
				shots: { type: "string" },
				"shot-pages": { type: "string" },
				browser: { type: "string" },
				settle: { type: "string" },
				timeout: { type: "string" },
				help: { type: "boolean" }
			}
		}));
	} catch (error) {
		io.stderr(`site-pages nav: ${error instanceof Error ? error.message : String(error)}\n\n${NAV_HELP}`);
		return 2;
	}
	if (values["help"]) {
		io.stdout(NAV_HELP);
		return 0;
	}
	const usage = (message) => {
		io.stderr(`site-pages nav: ${message}\n\n${NAV_HELP}`);
		return 2;
	};
	const text = (key) => typeof values[key] === "string" ? values[key] : void 0;
	const out = text("out");
	const url = text("url");
	if (out === void 0 === (url === void 0)) return usage("give --out or --url, not both");
	const maxClicks = Number(text("max-clicks") ?? 2);
	const maxPages = Number(text("max-pages") ?? 60);
	if (!Number.isInteger(maxClicks) || maxClicks < 1 || !Number.isInteger(maxPages) || maxPages < 1) return usage("--max-clicks and --max-pages must be whole numbers of 1 or more");
	const browserPages = Number(text("browser-pages") ?? 100);
	if (!Number.isInteger(browserPages) || browserPages < 4) return usage("--browser-pages must be a whole number of 4 or more");
	const settleMs = Number(text("settle") ?? 800);
	const timeoutMs = Number(text("timeout") ?? 3e4);
	if (!(settleMs >= 0) || !(timeoutMs > 0)) return usage("--settle and --timeout must be numbers of milliseconds");
	const shotPages = (text("shot-pages") ?? "/,releases/,status/").split(",").map((entry) => entry.trim()).filter(Boolean);
	const notPath = shotPages.find((entry) => entry.includes(":") || entry.includes("\\"));
	if (notPath !== void 0) return usage(`a page is a path from the site home, not "${notPath}" (in Git Bash, set MSYS_NO_PATHCONV=1)`);
	let base = text("base");
	if (out !== void 0 && base === void 0) {
		const name = (text("repo") ?? io.env["GITHUB_REPOSITORY"] ?? "").split("/")[1];
		if (!name) return usage("give --base, --repo or set GITHUB_REPOSITORY");
		base = /\.github\.io$/i.test(name) ? "/" : `/${name}/`;
	}
	if (base !== void 0) base = sitePathOf(base);
	let preview;
	if (values["preview-bar"] === true) {
		const repository = text("repo") ?? (url === void 0 ? io.env["GITHUB_REPOSITORY"] : repositoryOfUrl(url));
		if (repository === void 0 || !repository.includes("/")) return usage("--preview-bar needs --repo for a site that is not on github.io");
		const pages = parsePages(text("bar-pages") ?? "");
		if (pages instanceof Error) return usage(pages.message);
		const previewBase = base ?? (url === void 0 ? "/" : new URL(withEndSlash(url)).pathname);
		const [owner = ""] = repository.split("/");
		const ownerSite = repository.toLowerCase() === `${owner.toLowerCase()}/${owner.toLowerCase()}.github.io`;
		preview = {
			repository,
			base: previewBase,
			pages,
			sitePages: true,
			npm: text("bar-npm"),
			portfolio: ownerSite ? void 0 : `https://${owner.toLowerCase()}.github.io/`
		};
	}
	const shots = text("shots");
	const result = await crawlSite({
		out: out === void 0 ? void 0 : isAbsolute(out) ? out : resolve(io.cwd, out),
		url,
		base,
		maxClicks,
		maxPages,
		browserPages,
		requireBar: values["require-bar"] === true,
		previewBar: preview,
		shots: shots === void 0 ? void 0 : isAbsolute(shots) ? shots : resolve(io.cwd, shots),
		shotPages,
		browser: text("browser"),
		settleMs,
		timeoutMs,
		log: (line) => io.stdout(`${line}\n`)
	});
	for (const problem of firstLines(result.problems)) io.stdout(`FAIL ${problem}\n`);
	for (const warning of firstLines(result.warnings ?? [])) io.stdout(`WARN ${warning}\n`);
	if (result.unread.length > 0) io.stdout(`NO READ ${navUnreadText(result)}\n`);
	io.stdout(`site-pages nav: ${result.pages.length} ${result.pages.length === 1 ? "page" : "pages"}, ${result.problems.length} ${result.problems.length === 1 ? "problem" : "problems"}, ${result.unread.length} ${result.unread.length === 1 ? "page" : "pages"} not read.\n`);
	const step = io.env["GITHUB_STEP_SUMMARY"];
	if (step) appendFileSync(step, navSummary(result));
	return result.ok ? 0 : 1;
}

/**
* The floor of text for a reader with no script. A search robot, a link preview and a reader app read the HTML of a page,
* and many of them start no script. An app that writes all its text with a script gives them an empty page.
*
* The site check reads the HTML of each page and finds a page with no `h1` or with less than `NO_SCRIPT_MIN_CHARS` characters of text.
*
* The functions of the measure have no I/O, so the tests call them with no browser. The scan of the HTML is `scanHtml` of `@mark1russell7/text`.
* The modes are in `noscript-mode.ts`, with no npm import.
* The scan is linear in the length of the HTML. Thus a page with many starts of a comment and no end does not stop the check.
*/
/**
* The elements whose content does not count. The head is not on the page. A script and a template show no text. The text in
* `noscript` is often only "Turn on JavaScript", so it does not count either.
*/
const NOT_TEXT = [
	"head",
	"script",
	"style",
	"template",
	"noscript"
];
/**
* This function gives the `h1` and the number of characters of text of an HTML document, with no script. The scan of the
* HTML is `scanHtml` of `@mark1russell7/text`, with the elements of `NOT_TEXT` skipped. Thus a ">" in a quoted value of
* an attribute does not end its tag.
*/
function noScriptText(html) {
	const { text, elements } = scanHtml(html, { skip: NOT_TEXT });
	const plain = text.replace(/&(?:#\d+|#x[\da-f]+|[a-z][a-z\d]*);/gi, "x").replace(/\s+/g, " ").trim();
	return {
		h1: elements.some((element) => element.name === "h1"),
		chars: [...plain].length
	};
}
/** This function gives the problems of the floor of text of an HTML document. An empty list means that the document passes. */
function noScriptProblems(html, minChars = 200) {
	const { h1, chars } = noScriptText(html);
	const problems = [];
	if (!h1) problems.push("with no script, the HTML of the page has no h1. Put the title of the page in an h1 of the HTML.");
	if (chars < minChars) problems.push(`with no script, the HTML of the page has ${String(chars)} characters of text, less than ${String(minChars)}. Put the main text of the page in its HTML.`);
	return problems;
}

/**
* The site config of a repository: the one home of the inputs of its site build (CI.md, "The site config").
*
* The file `.github/site.json` of the repository holds them. `reusable-pages.yml` (build and deploy) and
* `reusable-pages-check.yml` (the check of a pull request) read it with `main.ts` of this folder. Thus the two
* workflows build the same site, and each value has one home. The rules of `@mark1russell7/conventions` read it too.
*
* A repository with no file gives the old inputs of `reusable-pages.yml`, and the resolver takes them. Thus an old
* caller keeps its site. A repository that has the file and also gives a site input gets an error.
*
* In each string value, `{owner}` is the owner of the repository and `{repo}` is its name. This file imports nothing,
* so the workflow starts it from the template commit with no install.
*/
/** The path of the site config in a repository. */
const SITE_CONFIG_PATH = ".github/site.json";
/** The keys of the site config, with their types and their defaults. */
const SITE_CONFIG_KEYS = {
	build: {
		kind: "string",
		default: ""
	},
	out: {
		kind: "string",
		default: ""
	},
	env: {
		kind: "env",
		default: {}
	},
	"github-token": {
		kind: "boolean",
		default: false
	},
	"node-version": {
		kind: "string",
		default: "26"
	},
	"node-version-file": {
		kind: "string",
		default: ""
	},
	"site-pages": {
		kind: "boolean",
		default: true
	},
	"site-pages-version": {
		kind: "string",
		default: ""
	},
	roadmap: {
		kind: "string",
		default: ""
	},
	base: {
		kind: "string",
		default: ""
	},
	packages: {
		kind: "string",
		default: ""
	},
	changesets: {
		kind: "string",
		default: ""
	},
	group: {
		kind: "string",
		default: ""
	},
	css: {
		kind: "string",
		default: ""
	},
	"site-name": {
		kind: "string",
		default: ""
	},
	"data-only": {
		kind: "boolean",
		default: false
	},
	"data-stamps": {
		kind: "string",
		default: ""
	},
	"site-check": {
		kind: "boolean",
		default: false
	},
	"site-check-pages": {
		kind: "string",
		default: ""
	},
	"site-check-widths": {
		kind: "string",
		default: ""
	},
	"site-check-probe": {
		kind: "string",
		default: ""
	},
	"site-check-bare-errors": {
		kind: "string",
		default: ""
	},
	"site-check-wide-font": {
		kind: "string",
		default: ""
	},
	"site-check-main": {
		kind: "string",
		default: "",
		fileOnly: true
	},
	"site-check-playwright": {
		kind: "string",
		default: "1.64.1"
	},
	"playwright-browsers": {
		kind: "string",
		default: ""
	},
	"playwright-command": {
		kind: "string",
		default: "npx --no-install playwright"
	},
	artifacts: {
		kind: "string",
		default: "",
		fileOnly: true
	},
	"artifacts-path": {
		kind: "string",
		default: "artifacts",
		fileOnly: true
	},
	"site-bar": {
		kind: "boolean",
		default: false
	},
	"site-bar-pages": {
		kind: "string",
		default: ""
	},
	"site-bar-npm": {
		kind: "string",
		default: ""
	},
	"scroll-cue": {
		kind: "boolean",
		default: true
	},
	"indexnow-key": {
		kind: "string",
		default: ""
	}
};
const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
/** This function puts the owner and the name of the repository in for {owner} and {repo}. */
function fillRepository(value, repository) {
	const [owner = "", repo = ""] = repository.split("/");
	return value.replaceAll("{owner}", () => owner).replaceAll("{repo}", () => repo);
}
/** This function checks one value against the type of its key, and gives the value or an error. */
function check(key, value, where, repository) {
	const kind = SITE_CONFIG_KEYS[key].kind;
	if (kind === "boolean") return typeof value === "boolean" ? { value } : { error: `${where}: "${key}" must be true or false.` };
	if (kind === "string") return typeof value === "string" ? { value: fillRepository(value, repository) } : { error: `${where}: "${key}" must be a string.` };
	if (value === null || typeof value !== "object" || Array.isArray(value)) return { error: `${where}: "env" must be an object of strings.` };
	const env = {};
	for (const [name, text] of Object.entries(value)) {
		if (!NAME.test(name)) return { error: `${where}: "${name}" of "env" is not a name of an environment variable.` };
		if (typeof text !== "string") return { error: `${where}: the value of "${name}" of "env" must be a string.` };
		env[name] = fillRepository(text, repository);
	}
	return { value: env };
}
/**
* This function gives the keys of the site config that the inputs of a workflow give with a value other than the default.
* The input `env` of `reusable-pages.yml` is a JSON string, and `"{}"` or an empty string is its default.
*/
function inputsGiven(inputs) {
	return Object.keys(SITE_CONFIG_KEYS).filter((key) => {
		const value = inputs[key];
		if (value === void 0) return false;
		if (key === "env") return !(value === "" || typeof value === "string" && value.replace(/\s/g, "") === "{}");
		return value !== SITE_CONFIG_KEYS[key].default;
	});
}
/**
* This function gives the site config of a repository from its file, or from the old inputs when it has no file. The
* workflow uses only the file. Thus a repository with the file gets an error for a site input that is not its default.
*/
function resolveSiteConfig(input) {
	const config = Object.fromEntries(Object.entries(SITE_CONFIG_KEYS).map(([key, spec]) => [key, spec.default]));
	let source;
	if (input.file !== void 0) {
		const given = input.inputs === void 0 ? [] : inputsGiven(input.inputs);
		if (given.length > 0) return { error: `The repository has ${input.path} and the workflow also gives the inputs ${given.join(", ")}. Give the site values only in ${input.path}.` };
		let data;
		try {
			data = JSON.parse(input.file);
		} catch (error) {
			return { error: `${input.path} is not JSON: ${error.message}` };
		}
		if (data === null || typeof data !== "object" || Array.isArray(data)) return { error: `${input.path} must be a JSON object.` };
		for (const [key, value] of Object.entries(data)) {
			if (key === "$schema" || key === "$comment") continue;
			if (!Object.hasOwn(SITE_CONFIG_KEYS, key)) return { error: `${input.path}: "${key}" is not a key of the site config. CI.md tells the keys.` };
			const checked = check(key, value, input.path, input.repository);
			if ("error" in checked) return checked;
			config[key] = checked.value;
		}
		source = "file";
	} else if (input.inputs !== void 0) {
		for (const key of Object.keys(SITE_CONFIG_KEYS)) {
			let value = input.inputs[key];
			if (value === void 0) continue;
			if (key === "env") {
				if (value === "") continue;
				try {
					value = JSON.parse(String(value));
				} catch (error) {
					return { error: `The input env is not JSON: ${error.message}` };
				}
			}
			const checked = check(key, value, "the inputs", input.repository);
			if ("error" in checked) return checked;
			config[key] = checked.value;
		}
		source = "inputs";
	} else return { error: `The repository has no ${input.path}. The check of the site needs the file (CI.md, "The site config").` };
	for (const key of ["build", "out"]) if (config[key] === "") return { error: `${source === "file" ? input.path : "the inputs of the workflow"} gives no "${key}". The site config needs "build" and "out".` };
	return {
		config,
		source
	};
}

/** The help text of the command `site-pages config`. */
const CONFIG_HELP = `Usage: site-pages config

Reads the site config of a repository, or the inputs of a workflow when the repository has no
such file. The step of the shared action site-config starts it. It has no options and reads the
environment:
  CONFIG_ROOT        The folder of the checkout (default: this folder)
  CONFIG_PATH        The path of the file in it (default: ${SITE_CONFIG_PATH})
  INPUTS             The inputs of the workflow as JSON
  GITHUB_REPOSITORY  The repository as owner/name
  GITHUB_OUTPUT      The file that gets the outputs config and source (necessary)
`;
/** This function starts the command `config` with its arguments, without the word `config`. It gives the exit code. */
function runConfigCli(argv, io) {
	if (argv.length === 1 && (argv[0] === "--help" || argv[0] === "-h")) {
		io.stdout(CONFIG_HELP);
		return 0;
	}
	if (argv.length > 0) {
		io.stderr(`site-pages config: the command has no options, not "${argv.join(" ")}"\n\n${CONFIG_HELP}`);
		return 2;
	}
	if (!io.env["GITHUB_OUTPUT"]) {
		io.stderr(`site-pages config: GITHUB_OUTPUT must name the file that gets the outputs\n\n${CONFIG_HELP}`);
		return 2;
	}
	return runSiteConfigStep(io.env, (line) => io.stdout(`${line}\n`));
}
/** This function starts the step, and gives its exit code. */
function runSiteConfigStep(env, log) {
	const path = env["CONFIG_PATH"] || ".github/site.json";
	const full = join(env["CONFIG_ROOT"] || ".", path);
	let inputs;
	if (env["INPUTS"] !== void 0 && env["INPUTS"] !== "") try {
		inputs = JSON.parse(env["INPUTS"]);
	} catch (error) {
		log(`::error::The inputs are not JSON: ${error.message}`);
		return 1;
	}
	const result = resolveSiteConfig({
		file: existsSync(full) ? readFileSync(full, "utf8") : void 0,
		path,
		inputs,
		repository: env["GITHUB_REPOSITORY"] ?? ""
	});
	if ("error" in result) {
		log(`::error::${result.error}`);
		return 1;
	}
	log(result.source === "file" ? `The site config is ${path}.` : `The repository has no ${path}, so the site config is the inputs of the workflow.`);
	appendFileSync(env["GITHUB_OUTPUT"] ?? "", `config=${JSON.stringify(result.config)}\nsource=${result.source}\n`);
	return 0;
}

const argv = process.argv.slice(2);
const io = {
	cwd: process.cwd(),
	env: process.env,
	stdout: (text) => process.stdout.write(text),
	stderr: (text) => process.stderr.write(text),
	noScriptProblems
};
(argv[0] === "check" ? runCheckCli(argv.slice(1), io) : argv[0] === "freshness" ? runFreshnessCli(argv.slice(1), io) : argv[0] === "nav" ? runNavCli(argv.slice(1), io) : argv[0] === "bar" ? Promise.resolve(runBarCli(argv.slice(1), io)) : argv[0] === "cue" ? Promise.resolve(runCueCli(argv.slice(1), io)) : argv[0] === "config" ? Promise.resolve(runConfigCli(argv.slice(1), io)) : runCli(argv, io)).then((code) => {
	process.exitCode = code;
}, (error) => {
	process.stderr.write(`site-pages: ${error instanceof Error ? error.stack ?? error.message : String(error)}\n`);
	process.exitCode = 1;
});

export {  };