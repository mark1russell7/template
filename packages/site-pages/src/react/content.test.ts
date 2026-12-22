import { describe, expect, it, vi } from "vitest";
import { createContentRegistry, fallbackTitle, folderLabel, parseContentKey, parsePageMeta, slugOf, type ContentEntry } from "./content.ts";

/** The module of a page in these tests. The registry does not read it. */
const MODULE = { name: "page" } as const;

function entry(key: string, title: string, order: number, extra: Readonly<Record<string, unknown>> = {}): ContentEntry<typeof MODULE> {
  return { key: `../../content/${key}`, frontmatter: { title, description: `${title}.`, order, ...extra }, load: () => Promise.resolve(MODULE) };
}

const ENTRIES = [
  entry("docs/index.mdx", "Overview", 1),
  entry("docs/getting-started.mdx", "Getting started", 2),
  entry("docs/concepts/event-loop.mdx", "The event loop", 10, { nav: "Event loop" }),
  entry("docs/concepts/page-lifecycle.mdx", "Page lifecycle", 11),
  entry("docs/monitors/index.mdx", "All monitors", 20),
  entry("docs/monitors/drift-lag.mdx", "DriftLag", 21),
  entry("docs/architecture.mdx", "Architecture", 40, { layout: "wide" }),
  entry("docs/operations/grafana-stack.mdx", "Grafana stack", 50),
  entry("thesis/index.mdx", "Thesis", 1),
];

describe("parseContentKey", () => {
  it("splits a glob key into the section and the file", () => {
    expect(parseContentKey("../../content/docs/concepts/event-loop.mdx")).toEqual({ section: "docs", file: "concepts/event-loop" });
    expect(parseContentKey("/content/thesis/index.mdx")).toEqual({ section: "thesis", file: "index" });
    expect(parseContentKey("..\\..\\content\\docs\\a.mdx")).toEqual({ section: "docs", file: "a" });
  });

  it("refuses a file that is not in a section folder", () => {
    expect(parseContentKey("../../content/loose.mdx")).toBeUndefined();
    expect(parseContentKey("../../content/docs/a.md")).toBeUndefined();
  });
});

describe("slugOf and folderLabel", () => {
  it("removes index from the path", () => {
    expect(slugOf("index")).toBe("");
    expect(slugOf("monitors/index")).toBe("monitors");
    expect(slugOf("concepts/event-loop")).toBe("concepts/event-loop");
  });

  it("makes a label from the name of a folder", () => {
    expect(folderLabel("getting-started")).toBe("Getting started");
    expect(folderLabel("concepts")).toBe("Concepts");
  });

  it("makes the title of a page with no title from its file, and the title of an index page from its folder", () => {
    expect(fallbackTitle("concepts/event-loop")).toBe("Event loop");
    expect(fallbackTitle("monitors/index")).toBe("Monitors");
    expect(fallbackTitle("index")).toBe("Index");
  });

  it("gives the title that the registry gives to a page with no title", () => {
    const registry = createContentRegistry([{ key: "content/docs/event-loop.mdx", frontmatter: undefined, load: () => Promise.resolve(null) }], { sourceRoot: "content" });
    expect(registry.page("docs", "event-loop")?.meta.title).toBe(fallbackTitle("docs/event-loop"));
  });
});

describe("parsePageMeta", () => {
  it("keeps the optional fields nav, layout and status", () => {
    const { meta, errors } = parsePageMeta({ title: " A ", description: "B.", order: 3, nav: " Short ", layout: "wide", status: "final" }, "file");
    expect(errors).toEqual([]);
    expect(meta).toEqual({ title: "A", nav: "Short", description: "B.", order: 3, layout: "wide", status: "final" });
  });

  it("gives safe values and a draft for each incorrect field", () => {
    const { meta, errors } = parsePageMeta({ title: "", order: Number.NaN, nav: "", layout: "narrow", status: "done" }, "file");
    expect(meta).toEqual({ title: "file", description: "", order: Number.MAX_SAFE_INTEGER, status: "draft" });
    expect(errors).toEqual([
      "Add a `title` (text).",
      "Add a `description` (text).",
      "Add an `order` (a number).",
      'Set `status` to "draft" or "final", or remove it.',
      'Set `layout` to "wide", or remove it.',
      "Set `nav` to a short text, or remove it.",
    ]);
  });

  it("tells when the page has no frontmatter", () => {
    expect(parsePageMeta(undefined, "file").errors[0]).toBe("The page has no frontmatter.");
    expect(parsePageMeta(["a"], "file").errors[0]).toBe("The page has no frontmatter.");
  });
});

describe("createContentRegistry", () => {
  const registry = createContentRegistry(ENTRIES, { sourceRoot: "packages/site/content/" });

  it("finds the pages by section and slug", () => {
    const page = registry.page("docs", "concepts/event-loop");
    expect(page?.path).toBe("/docs/concepts/event-loop");
    expect(page?.sourcePath).toBe("packages/site/content/docs/concepts/event-loop.mdx");
    expect(page?.group).toBe("concepts");
    expect(page?.meta.nav).toBe("Event loop");
    expect(registry.page("docs", "")?.meta.title).toBe("Overview");
    expect(registry.page("docs", "/monitors/")?.meta.title).toBe("All monitors");
    expect(registry.page("docs", "//concepts//event-loop///")).toBe(registry.page("docs", "concepts/event-loop"));
    expect(registry.page("docs", `${"/".repeat(50_000)}x`)).toBeUndefined();
    expect(registry.page("docs", "missing")).toBeUndefined();
    expect(registry.page("missing", "")).toBeUndefined();
  });

  it("gives the sections in order", () => {
    expect(registry.sections()).toEqual(["docs", "thesis"]);
  });

  it("orders the sidebar by order, with each folder as one group", () => {
    const sidebar = registry.sidebar("docs").map((item) => (item.kind === "page" ? item.page.meta.title : `[${item.label}]`));
    expect(sidebar).toEqual(["Overview", "Getting started", "[Concepts]", "[Monitors]", "Architecture", "[Operations]"]);
  });

  it("gives the pages in the order of the sidebar", () => {
    expect(registry.pages("docs").map((page) => page.slug)).toEqual([
      "",
      "getting-started",
      "concepts/event-loop",
      "concepts/page-lifecycle",
      "monitors",
      "monitors/drift-lag",
      "architecture",
      "operations/grafana-stack",
    ]);
  });

  it("gives the previous and the next pages", () => {
    const page = registry.page("docs", "monitors");
    if (!page) throw new Error("The page monitors is missing.");
    expect(registry.neighbors(page).previous?.slug).toBe("concepts/page-lifecycle");
    expect(registry.neighbors(page).next?.slug).toBe("monitors/drift-lag");
    const first = registry.page("docs", "");
    if (!first) throw new Error("The index of docs is missing.");
    expect(registry.neighbors(first).previous).toBeUndefined();
  });

  it("has no problem for correct entries", () => {
    expect(registry.problems()).toEqual([]);
  });

  it("loads the module of a page one time, and again after a rejection", async () => {
    const load = vi.fn<() => Promise<typeof MODULE>>().mockRejectedValueOnce(new Error("offline")).mockResolvedValue(MODULE);
    const single = createContentRegistry([{ ...entry("docs/a.mdx", "A", 1), load }], { sourceRoot: "content" });
    const page = single.page("docs", "a");
    if (!page) throw new Error("The page a is missing.");
    await expect(page.load()).rejects.toThrow("offline");
    expect(page.load()).toBe(page.load());
    await expect(page.load()).resolves.toBe(MODULE);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("tells each incorrect frontmatter, each path of two files and each file outside a section", () => {
    const broken = createContentRegistry(
      [
        { key: "../../content/docs/a.mdx", frontmatter: { title: "A" }, load: () => Promise.resolve(MODULE) },
        entry("docs/b.mdx", "B", 1),
        entry("docs/b/index.mdx", "B again", 2),
        entry("loose.mdx", "Loose", 1),
      ],
      { sourceRoot: "content" },
    );
    const messages = broken.problems().map((problem) => `${problem.sourcePath}: ${problem.message}`);
    expect(messages).toContain("content/docs/a.mdx: Add a `description` (text).");
    expect(messages).toContain("content/docs/a.mdx: Add an `order` (a number).");
    expect(messages).toContain("content/docs/b/index.mdx: The path /docs/b is also the path of content/docs/b.mdx.");
    expect(messages).toContain("../../content/loose.mdx: The file is not in a section folder.");
    expect(broken.page("docs", "a")?.meta.status).toBe("draft");
  });
});
