import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { findBrowser } from "../check/browser.ts";
import { checkSite } from "../check/check.ts";
import { barHtml, injectBar } from "./bar.ts";
import { cspHash, permitInline, permitInlineInPage } from "./csp.ts";
import { CUE_SCRIPT, cueCss, injectCue } from "./cue.ts";

const css = cueCss();
const STYLE = cspHash("s");
const SCRIPT = cspHash("j");
const both = { styles: ["s"], scripts: ["j"] };
const meta = (policy: string) => `<meta http-equiv="Content-Security-Policy" content="${policy}">`;
const page = (policy: string, body: string, head = "") =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8">${meta(policy)}<meta name="viewport" content="width=device-width, initial-scale=1"><title>t</title>${head}</head><body>${body}</body></html>`;
const policyOf = (html: string) => /http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(html)?.[1];

const folders: string[] = [];
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

describe("cspHash", () => {
  it("gives the hash of the text as the browser reads it", () => {
    expect(cspHash("a\nb")).toBe(`'sha256-${createHash("sha256").update("a\nb").digest("base64")}'`);
    expect(cspHash("a\r\nb")).toBe(cspHash("a\nb"));
  });
});

describe("permitInline", () => {
  it.each([
    ["adds each hash to its own directive", "script-src 'self'; style-src 'self'", `script-src 'self' ${SCRIPT}; style-src 'self' ${STYLE}`],
    ["prefers the directive of the elements", "style-src 'self'; style-src-elem 'self'; script-src-elem 'self'", `style-src 'self'; style-src-elem 'self' ${STYLE}; script-src-elem 'self' ${SCRIPT}`],
    ["takes the place of 'none'", "script-src 'none'; style-src 'none'", `script-src ${SCRIPT}; style-src ${STYLE}`],
    ["copies default-src to a new directive", "default-src 'self'; img-src data:", `default-src 'self'; img-src data:; style-src 'self' ${STYLE}; script-src 'self' ${SCRIPT}`],
    ["adds the hash when a nonce makes 'unsafe-inline' inactive", "script-src 'unsafe-inline' 'nonce-a'", `script-src 'unsafe-inline' 'nonce-a' ${SCRIPT}`],
  ])("%s", (_, policy, expected) => {
    expect(permitInline(policy, both)).toBe(expected);
    expect(permitInline(expected, both)).toBe(expected);
  });

  it.each([["an active 'unsafe-inline'", "script-src 'self' 'unsafe-inline' ;  style-src 'unsafe-inline'"], ["no directive for inline content", "img-src 'self'"]])(
    "keeps a policy with %s",
    (_, policy) => {
      expect(permitInline(policy, both)).toBe(policy);
    },
  );
});

describe("permitInlineInPage", () => {
  it("reads each form of the meta, and changes each policy of the page", () => {
    const html = `<META content='default-src "x"; script-src &#39;self&#39;' HTTP-EQUIV=content-security-policy>${meta("script-src 'self'")}`;
    const out = permitInlineInPage(html, { scripts: ["j"] });
    expect(out.split(SCRIPT)).toHaveLength(3);
    expect(out).toContain(`content="default-src &quot;x&quot;; script-src 'self' ${SCRIPT}"`);
  });

  it("does not change a comment, a script, a report-only policy or a page with no policy", () => {
    const html =
      `<!-- ${meta("script-src 'self'")} --><script>const a = \`${meta("script-src 'self'")}\`;</script>` +
      `<meta http-equiv="Content-Security-Policy-Report-Only" content="script-src 'self'"><meta name="description" content="script-src 'self'">`;
    expect(permitInlineInPage(html, both)).toBe(html);
  });
});

describe("the steps on a page with a policy of hashes", () => {
  const policy = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:";

  it("adds the hashes of the scroll cue, one time", () => {
    const once = injectCue(page(policy, "<pre>a</pre>"), css).html;
    expect(policyOf(once)).toBe(`default-src 'none'; script-src 'self' ${cspHash(CUE_SCRIPT)}; style-src 'self' ${cspHash(css)}; img-src 'self' data:`);
    expect(injectCue(once, css).html).toBe(once);
  });

  it("keeps the policy of a page with no code block and no script", () => {
    const html = page(policy, "<p>a</p>");
    expect(injectCue(html, css).html).toBe(html);
  });

  it("adds the hash of the style of the site bar, and no script", () => {
    const bar = barHtml({ repository: "o/n", base: "/n/", pages: [], sitePages: false }, "");
    const once = injectBar(page(policy, "<p>a</p>"), bar);
    const style = /<style id="site-bar-css">([\s\S]*?)<\/style>/.exec(once)?.[1] ?? "";
    expect(policyOf(once)).toBe(`default-src 'none'; script-src 'self'; style-src 'self' ${cspHash(style)}; img-src 'self' data:`);
    expect(injectBar(once, bar)).toBe(once);
  });
});

const executable = findBrowser();
if (executable === undefined && process.env["CI"]) throw new Error("CI has no Chromium browser for the tests of the policy of a page");

describe.skipIf(executable === undefined)("a page with a policy of hashes in a browser", () => {
  it("passes the site check with the cue and the bar, and the same page with no hashes fails it", async () => {
    const out = mkdtempSync(join(tmpdir(), "csp-check-"));
    folders.push(out);
    const own = "pre{overflow-x:auto}";
    const policy = `default-src 'none'; script-src 'self'; style-src ${cspHash(own)}; img-src 'self' data:`;
    const source = page(policy, `<h1>Schema</h1><pre><code>${"SELECT version FROM _migrations ORDER BY version; ".repeat(4)}</code></pre>`, `<style>${own}</style>`);
    const html = injectBar(injectCue(source, css).html, barHtml({ repository: "o/n", base: "/", pages: [], sitePages: false }, ""));
    writeFileSync(join(out, "index.html"), html);
    writeFileSync(join(out, "strict.html"), html.replace(/(http-equiv="Content-Security-Policy" content=")[^"]*"/, (_, start: string) => `${start}${policy}"`));
    const result = await checkSite({ out, pages: ["/", "/strict.html"], widths: [360], schemes: ["light"], settleMs: 100, timeoutMs: 30_000 });
    const at = (path: string) => result.views.find((view) => view.page === path)?.problems ?? [];
    expect(at("/")).toEqual([]);
    expect(at("/strict.html").join(" ")).toMatch(/content security policy/i);
  }, 120_000);
});
