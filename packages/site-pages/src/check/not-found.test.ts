import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { notFoundHtml } from "../site/routes.ts";
import { staticSitePlugin } from "../site/static-site-plugin.ts";
import { runCheckCli, summary } from "./check.ts";
import { NOT_FOUND_FAILS_FROM, checkNotFound, hasNoindex, notFoundProblems, readNotFoundMode } from "./not-found.ts";

const HOME = '<!doctype html>\n<html lang="en">\n  <head>\n    <title>lib: a library</title>\n    <meta name="description" content="A library." />\n  </head>\n  <body><div id="root"></div></body>\n</html>\n';

describe("the noindex rule", () => {
  it("reads the attributes in each order and with each form of quotes", () => {
    for (const tag of ['<meta name="robots" content="noindex" />', "<META content='follow, NOINDEX' name='robots'>", "<meta name=robots content=none>"]) expect(hasNoindex(`<head>${tag}</head>`), tag).toBe(true);
    for (const tag of ['<meta name="robots" content="index" />', '<meta name="description" content="noindex" />', '<meta name="robots" />', "<p>robots noindex</p>"]) expect(hasNoindex(`<head>${tag}</head>`), tag).toBe(false);
  });
});

describe("the time of the check", () => {
  it("does not grow with the square of the tags that have no end", () => {
    // With a search from each tag to the end of the page, these two texts take many seconds.
    const start = performance.now();
    expect(hasNoindex("<meta ".repeat(60_000))).toBe(false);
    expect(notFoundProblems("<title ".repeat(60_000), undefined)).toContain("404.html has no title.");
    expect(performance.now() - start).toBeLessThan(2000);
  });
});

describe("the problems of 404.html", () => {
  it("finds the home page as 404.html, and accepts the page of notFoundHtml", () => {
    expect(notFoundProblems(HOME, HOME)).toEqual([expect.stringContaining("noindex"), expect.stringContaining('the title of the home page: "lib: a library"')]);
    expect(notFoundProblems(notFoundHtml(HOME, "Page not found"), HOME)).toEqual([]);
    expect(notFoundProblems(notFoundHtml(HOME, "Page not found"), undefined)).toEqual([]);
    expect(notFoundProblems('<meta name="robots" content="noindex">', HOME)).toEqual(["404.html has no title."]);
  });
});

describe("the read of the folder", () => {
  let dir = "";
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "site-pages-404-"));
  });
  afterEach(() => {
    vi.useRealTimers();
    rmSync(dir, { recursive: true, force: true });
  });

  it("gives undefined with no file and in the mode off", () => {
    expect(checkNotFound(dir, "fail")).toBeUndefined();
    writeFileSync(join(dir, "404.html"), HOME);
    expect(checkNotFound(dir, "off")).toBeUndefined();
    // With no home page, the file still needs its rule.
    expect(checkNotFound(dir, "report")).toEqual({ mode: "report", problems: [expect.stringContaining("noindex")] });
  });

  it("reads the mode from package.json, and refuses another word", async () => {
    writeFileSync(join(dir, "package.json"), JSON.stringify({ sitePages: { notFound: "fail" } }));
    expect(readNotFoundMode(dir)).toBe("fail");
    writeFileSync(join(dir, "package.json"), JSON.stringify({ sitePages: { notFound: "yes" } }));
    const errors: string[] = [];
    const io = { cwd: dir, env: {}, stdout: () => {}, stderr: (text: string) => void errors.push(text) };
    expect(await runCheckCli(["--out", dir, "--base", "/"], io)).toBe(2);
    expect(await runCheckCli(["--out", dir, "--base", "/", "--not-found", "no"], io)).toBe(2);
    expect(errors[0]).toContain("sitePages.notFound of package.json must be fail, report or off");
    expect(errors[1]).toContain('--not-found must be fail, report or off, not "no"');
  });

  it("reports before the day NOT_FOUND_FAILS_FROM and fails from that day, and the field of the site wins", () => {
    const from = new Date(`${NOT_FOUND_FAILS_FROM}T00:00:00Z`);
    const before = new Date(from.getTime() - 1);
    expect(readNotFoundMode(dir, before)).toBe("report");
    expect(readNotFoundMode(dir, from)).toBe("fail");
    writeFileSync(join(dir, "package.json"), JSON.stringify({ sitePages: { notFound: "report" } }));
    expect(readNotFoundMode(dir, from)).toBe("report");
    writeFileSync(join(dir, "package.json"), JSON.stringify({ sitePages: { notFound: "fail" } }));
    expect(readNotFoundMode(dir, before)).toBe("fail");
  });

  it("gives the command the mode of the day, which the clock of the computer tells", async () => {
    writeFileSync(join(dir, "404.html"), HOME);
    const from = Date.parse(`${NOT_FOUND_FAILS_FROM}T00:00:00Z`);
    // The check reads 404.html before the browser starts. Node.js is not a browser and stops at once, so the test needs none.
    const lines = async (now: number): Promise<string> => {
      vi.useFakeTimers({ toFake: ["Date"], now });
      let text = "";
      const write = (part: string) => void (text += part);
      await expect(runCheckCli(["--out", dir, "--base", "/", "--browser", process.execPath], { cwd: dir, env: {}, stdout: write, stderr: write })).rejects.toThrow("the browser stopped");
      return text;
    };
    expect(await lines(from - 1)).toContain("~ report only: 404.html has no");
    expect(await lines(from)).toContain("FAIL 404.html has no");
  }, 60_000);

  it("passes the default page of the static site plugin on that day, and fails a copy of the home page", async () => {
    const mode = readNotFoundMode(dir, new Date(`${NOT_FOUND_FAILS_FROM}T00:00:00Z`));
    if (mode instanceof Error) throw mode;
    writeFileSync(join(dir, "index.html"), HOME);
    const plugin = staticSitePlugin({
      env: { SITE_PRERENDER: "off" },
      launch: () => Promise.reject(new Error("The test needs no browser.")),
      pages: () => ({ site: { name: "lib", url: "https://owner.github.io/lib/", softwareDescription: "A library.", repository: "https://github.com/owner/lib", license: "https://github.com/owner/lib/blob/main/LICENSE" }, routes: [{ path: "/", heading: "lib", title: "lib: a library", description: "A library." }], head: () => "" }),
    });
    plugin.configResolved({ root: dir, base: "/lib/", build: { outDir: "." }, logger: { info: () => {}, warn: () => {} } });
    await plugin.writeBundle();
    expect(readFileSync(join(dir, "404.html"), "utf8")).toContain("<title>Page not found – lib</title>");
    expect(checkNotFound(dir, mode)).toEqual({ mode: "fail", problems: [] });
    writeFileSync(join(dir, "404.html"), HOME);
    expect(checkNotFound(dir, mode)).toEqual({ mode: "fail", problems: [expect.stringContaining("noindex"), expect.stringContaining("the title of the home page")] });
  });

  it("shows the problems and the effect of the mode in the summary", () => {
    const result = { ok: true, url: "https://owner.github.io/repo/", browser: "", views: [] };
    expect(summary({ ...result, notFound: { mode: "report", problems: ["a problem"] } })).toContain(`The check does not fail for it. From ${NOT_FOUND_FAILS_FROM}, it fails a site with no field sitePages.notFound in its package.json.\n\n- a problem\n`);
    expect(summary({ ...result, notFound: { mode: "fail", problems: ["a problem"] } })).toContain("The check fails.\n\n- a problem\n");
    expect(summary({ ...result, notFound: { mode: "fail", problems: [] } })).not.toContain("unknown path");
  });
});
