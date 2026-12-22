/**
 * The content of a docs site as data: the pages of each section and their order. It also gives the
 * groups of the sidebar and the previous and next pages. It has no React and does no I/O, so a test gives it
 * any entries. The module of a page is a type parameter: an MDX site gives its compiled modules.
 */
import { isRecord } from "@mark1russell7/optional/read";
import type { TocEntry } from "../mdx/toc.ts";

export type { TocEntry } from "../mdx/toc.ts";

/** The states of a page. A page with a problem in its frontmatter is a draft. */
export type PageStatus = "draft" | "final";

/** The frontmatter fields of a page. */
export interface PageMeta {
  /** The full title of the page. The heading, the document title and the search results show it. */
  title: string;
  /** A short name for the sidebar and for the links to the previous and the next pages. The default is the title. */
  nav?: string;
  /** One or two sentences. The page header, the meta description and the search results show it. */
  description: string;
  /** The position of the page in its section. A lower number comes first. A folder shows at its lowest number. */
  order: number;
  status?: PageStatus;
  /** The value `wide` gives the article the width of the table of contents too. */
  layout?: "wide";
}

/** One content file, as the content source of a site gives it to the registry. */
export interface ContentEntry<M> {
  /** The path of the file from the glob, for example `../../content/docs/concepts/marks.mdx`. */
  readonly key: string;
  readonly frontmatter: unknown;
  readonly load: () => Promise<M>;
}

/** One page of a section. */
export interface ContentPage<M> {
  readonly section: string;
  /** The path in the section: `concepts/marks`, or an empty text for the index of the section. */
  readonly slug: string;
  /** The path on the site: `/docs/concepts/marks`. */
  readonly path: string;
  /** The file to edit, from the root of the repository. */
  readonly sourcePath: string;
  /** The first folder in the section, for example `concepts`. A page at the top of the section has no group. */
  readonly group: string | undefined;
  readonly meta: PageMeta;
  /** This function loads the module of the page. It gives the same promise each time, so `use()` can read it. */
  readonly load: () => Promise<M>;
}

/** A link to one page in the sidebar. */
export interface SidebarPageItem<M> {
  readonly kind: "page";
  readonly page: ContentPage<M>;
}

/** The pages of one folder in the sidebar. */
export interface SidebarGroupItem<M> {
  readonly kind: "group";
  readonly id: string;
  readonly label: string;
  readonly pages: readonly ContentPage<M>[];
}

/** One item of the sidebar: a page or a group of pages. */
export type SidebarItem<M> = SidebarPageItem<M> | SidebarGroupItem<M>;

/** A problem of one content file. The site still shows the page. */
export interface ContentProblem {
  readonly sourcePath: string;
  readonly message: string;
}

/** The previous and the next pages of a page, in the order of the sidebar. */
export interface PageNeighbors<M> {
  previous?: ContentPage<M>;
  next?: ContentPage<M>;
}

/** The read access to the pages. The components use this type, not the content source. */
export interface ContentRegistry<M> {
  sections(): readonly string[];
  /** This function gives the pages of a section in the order of the sidebar. */
  pages(section: string): readonly ContentPage<M>[];
  page(section: string, slug: string): ContentPage<M> | undefined;
  sidebar(section: string): readonly SidebarItem<M>[];
  neighbors(page: ContentPage<M>): PageNeighbors<M>;
  /** This function gives each page with a problem in its frontmatter, and each page with the path of another page. */
  problems(): readonly ContentProblem[];
}

/** The options of the registry. */
export interface RegistryOptions {
  /** The content folder, from the root of the repository. The path of each file to edit starts with it. */
  readonly sourceRoot: string;
}

/** The result of the check of the frontmatter of one page. */
export interface FrontmatterResult {
  readonly meta: PageMeta;
  /** The list is empty when the frontmatter is correct. */
  readonly errors: readonly string[];
}

const STATUSES: readonly PageStatus[] = ["draft", "final"];

/**
 * This function examines the frontmatter of a page. For an incorrect field, the result uses a safe
 * value (the file name as the title, the end of the section as the order) and marks the page as a
 * draft, so the page still shows.
 */
export function parsePageMeta(data: unknown, fallbackTitle: string): FrontmatterResult {
  const errors: string[] = [];
  const record = isRecord(data) ? data : {};
  if (Object.keys(record).length === 0) errors.push("The page has no frontmatter.");

  const title = record["title"];
  const validTitle = typeof title === "string" && title.trim() !== "";
  if (!validTitle) errors.push("Add a `title` (text).");

  const description = record["description"];
  const validDescription = typeof description === "string";
  if (!validDescription) errors.push("Add a `description` (text).");

  const order = record["order"];
  const validOrder = typeof order === "number" && Number.isFinite(order);
  if (!validOrder) errors.push("Add an `order` (a number).");

  const status = record["status"];
  const validStatus = status === undefined || STATUSES.includes(status as PageStatus);
  if (!validStatus) errors.push('Set `status` to "draft" or "final", or remove it.');

  const layout = record["layout"];
  if (!(layout === undefined || layout === "wide")) errors.push('Set `layout` to "wide", or remove it.');

  const nav = record["nav"];
  const validNav = typeof nav === "string" && nav.trim() !== "";
  if (!(nav === undefined || validNav)) errors.push("Set `nav` to a short text, or remove it.");

  const meta: PageMeta = {
    title: validTitle ? title.trim() : fallbackTitle,
    description: validDescription ? description : "",
    order: validOrder ? order : Number.MAX_SAFE_INTEGER,
  };
  if (validNav) meta.nav = nav.trim();
  if (layout === "wide") meta.layout = "wide";
  if (errors.length > 0) meta.status = "draft";
  else if (status !== undefined) meta.status = status as PageStatus;
  return { meta, errors };
}

/** This function gives the section and the file of a glob key: `../../content/docs/a/b.mdx` gives `docs` and `a/b`. */
export function parseContentKey(key: string): { readonly section: string; readonly file: string } | undefined {
  const normalized = key.replace(/\\/g, "/").replace(/^(?:\.{1,2}\/|\/)+/, "");
  const relative = normalized.startsWith("content/") ? normalized.slice("content/".length) : normalized;
  const match = /^([^/]+)\/(.+)\.mdx$/.exec(relative);
  if (!match?.[1] || !match[2]) return undefined;
  return { section: match[1], file: match[2] };
}

/** This function gives the slug of a content file: `index` gives an empty text, and `monitors/index` gives `monitors`. */
export function slugOf(file: string): string {
  if (file === "index") return "";
  return file.endsWith("/index") ? file.slice(0, -"/index".length) : file;
}

/** This function gives the label of a folder: `getting-started` gives `Getting started`. */
export function folderLabel(folder: string): string {
  const words = folder.replace(/[-_]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * This function gives the title of a page with no valid title, from its file: `concepts/event-loop` gives `Event loop`, and
 * `monitors/index` gives `Monitors`. The registry uses it. A build that reads the pages with no registry uses it too.
 */
export function fallbackTitle(file: string): string {
  const segments = file.split("/");
  const last = segments.at(-1) ?? file;
  return folderLabel(last === "index" ? (segments.at(-2) ?? last) : last);
}

/** This function starts `load` one time and then gives the same promise. After a rejection, the next call tries again. */
function once<T>(load: () => Promise<T>): () => Promise<T> {
  let pending: Promise<T> | undefined;
  return () => {
    if (!pending) {
      const attempt = load();
      pending = attempt;
      attempt.catch(() => {
        if (pending === attempt) pending = undefined;
      });
    }
    return pending;
  };
}

function comparePages<M>(a: ContentPage<M>, b: ContentPage<M>): number {
  return a.meta.order - b.meta.order || a.meta.title.localeCompare(b.meta.title) || a.path.localeCompare(b.path);
}

function buildSidebar<M>(pages: readonly ContentPage<M>[]): SidebarItem<M>[] {
  const positioned: { order: number; label: string; item: SidebarItem<M> }[] = [];
  const groups = new Map<string, ContentPage<M>[]>();
  for (const page of pages) {
    if (page.group === undefined) {
      positioned.push({ order: page.meta.order, label: page.meta.title, item: { kind: "page", page } });
    } else {
      const members = groups.get(page.group) ?? [];
      members.push(page);
      groups.set(page.group, members);
    }
  }
  for (const [id, members] of groups) {
    members.sort(comparePages);
    const label = folderLabel(id);
    positioned.push({ order: Math.min(...members.map((page) => page.meta.order)), label, item: { kind: "group", id, label, pages: members } });
  }
  positioned.sort((a, b) => a.order - b.order || a.label.localeCompare(b.label));
  return positioned.map((entry) => entry.item);
}

interface SectionIndex<M> {
  readonly sidebar: readonly SidebarItem<M>[];
  readonly pages: readonly ContentPage<M>[];
  readonly bySlug: ReadonlyMap<string, ContentPage<M>>;
}

/** This function makes the registry from the content entries. It does no I/O. */
export function createContentRegistry<M>(entries: readonly ContentEntry<M>[], options: RegistryOptions): ContentRegistry<M> {
  const problems: ContentProblem[] = [];
  const bySection = new Map<string, ContentPage<M>[]>();
  const sourceRoot = options.sourceRoot.replace(/\/$/, "");

  for (const entry of entries) {
    const parsed = parseContentKey(entry.key);
    if (!parsed) {
      problems.push({ sourcePath: entry.key, message: "The file is not in a section folder." });
      continue;
    }
    const sourcePath = `${sourceRoot}/${parsed.section}/${parsed.file}.mdx`;
    const { meta, errors } = parsePageMeta(entry.frontmatter, fallbackTitle(parsed.file));
    for (const message of errors) problems.push({ sourcePath, message });
    const slug = slugOf(parsed.file);
    const page: ContentPage<M> = {
      section: parsed.section,
      slug,
      path: slug === "" ? `/${parsed.section}` : `/${parsed.section}/${slug}`,
      sourcePath,
      group: parsed.file.includes("/") ? parsed.file.split("/")[0] : undefined,
      meta,
      load: once(entry.load),
    };
    const pages = bySection.get(parsed.section) ?? [];
    pages.push(page);
    bySection.set(parsed.section, pages);
  }

  const sections = new Map<string, SectionIndex<M>>();
  for (const [section, pages] of bySection) {
    const bySlug = new Map<string, ContentPage<M>>();
    const unique: ContentPage<M>[] = [];
    for (const page of [...pages].sort((a, b) => a.sourcePath.localeCompare(b.sourcePath))) {
      const existing = bySlug.get(page.slug);
      if (existing) {
        problems.push({ sourcePath: page.sourcePath, message: `The path ${page.path} is also the path of ${existing.sourcePath}.` });
        continue;
      }
      bySlug.set(page.slug, page);
      unique.push(page);
    }
    const sidebar = buildSidebar(unique);
    sections.set(section, { sidebar, pages: sidebar.flatMap((item) => (item.kind === "page" ? [item.page] : item.pages)), bySlug });
  }

  return {
    sections: () => [...sections.keys()].sort(),
    pages: (section) => sections.get(section)?.pages ?? [],
    // The split keeps the time linear. A regular expression such as `/\/+$/` takes quadratic time on many slashes.
    page: (section, slug) => sections.get(section)?.bySlug.get(slug.split("/").filter((part) => part !== "").join("/")),
    sidebar: (section) => sections.get(section)?.sidebar ?? [],
    neighbors(page) {
      const pages = sections.get(page.section)?.pages ?? [];
      const index = pages.findIndex((candidate) => candidate.path === page.path);
      if (index < 0) return {};
      const result: PageNeighbors<M> = {};
      const previous = pages[index - 1];
      const next = pages[index + 1];
      if (previous) result.previous = previous;
      if (next) result.next = next;
      return result;
    },
    problems: () => problems,
  };
}
