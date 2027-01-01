import { nodeText, oneLine, type TreeNode } from "./tree.ts";

/** One heading in the table of contents of a page. */
export interface TocEntry {
  /** The `id` that `rehype-slug` gives the heading. */
  readonly id: string;
  readonly depth: 2 | 3;
  readonly text: string;
}

const DEPTHS: Readonly<Record<string, 2 | 3>> = { h2: 2, h3: 3 };

/** This function collects the `h2` and `h3` headings that have an `id`, in the order of the page. */
export function collectToc(tree: TreeNode): TocEntry[] {
  const entries: TocEntry[] = [];
  const visit = (node: TreeNode): void => {
    const depth = node.type === "element" ? DEPTHS[node.tagName ?? ""] : undefined;
    if (depth !== undefined) {
      const id = node.properties?.["id"];
      if (typeof id === "string" && id !== "") entries.push({ id, depth, text: oneLine(nodeText(node)) });
      return;
    }
    for (const child of node.children ?? []) visit(child);
  };
  visit(tree);
  return entries;
}

/** This function gives the JavaScript tree (estree) of a table of contents entry. */
function entryExpression(entry: TocEntry): unknown {
  return {
    type: "ObjectExpression",
    properties: Object.entries(entry).map(([key, value]) => ({
      type: "Property",
      kind: "init",
      method: false,
      shorthand: false,
      computed: false,
      key: { type: "Identifier", name: key },
      value: { type: "Literal", value },
    })),
  };
}

/** This function makes the MDX node of `export const <name> = [...]`. */
export function tocExportNode(name: string, entries: readonly TocEntry[]): TreeNode {
  const declarator = {
    type: "VariableDeclarator",
    id: { type: "Identifier", name },
    init: { type: "ArrayExpression", elements: entries.map(entryExpression) },
  };
  const declaration = { type: "VariableDeclaration", kind: "const", declarations: [declarator] };
  const body = [{ type: "ExportNamedDeclaration", specifiers: [], source: null, attributes: [], declaration }];
  return { type: "mdxjsEsm", value: "", data: { estree: { type: "Program", sourceType: "module", comments: [], body } } };
}

/**
 * This function gives a rehype plugin for MDX. The plugin exports the headings of the page as `toc`. Put it after
 * `rehype-slug`, because it reads the `id` of each heading. Put it before `rehype-autolink-headings`, because that
 * plugin adds links to the headings.
 */
export function rehypeExportToc(): (tree: TreeNode) => void {
  return (tree) => {
    tree.children = [tocExportNode("toc", collectToc(tree)), ...(tree.children ?? [])];
  };
}
