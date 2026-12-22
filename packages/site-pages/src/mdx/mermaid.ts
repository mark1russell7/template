import type { TreeNode } from "./tree.ts";

/** This function reads the `key="value"` pairs of the text after the language of a code fence. */
export function parseFenceMeta(meta: string | null | undefined): Record<string, string> {
  return Object.fromEntries([...(meta ?? "").matchAll(/(?:^|[^\w-])([\w-]+)="([^"]*)"/g)].map((match) => [match[1] ?? "", match[2] ?? ""]));
}

/** This function gives the JSX element `<Mermaid chart title caption>` of a code fence. */
function mermaidElement(node: TreeNode): TreeNode {
  const meta = parseFenceMeta(node.meta);
  const attributes = [{ type: "mdxJsxAttribute", name: "chart", value: node.value ?? "" }];
  for (const name of ["title", "caption"]) {
    const value = meta[name];
    if (value !== undefined) attributes.push({ type: "mdxJsxAttribute", name, value });
  }
  return { type: "mdxJsxFlowElement", name: "Mermaid", attributes, children: [] };
}

/** This function changes each code fence with the language `mermaid` of a Markdown tree. It changes the tree in place. */
export function replaceMermaidFences(tree: TreeNode): void {
  if (tree.children === undefined) return;
  for (const [index, child] of tree.children.entries()) {
    if (child.type === "code" && child.lang === "mermaid") tree.children[index] = mermaidElement(child);
    else replaceMermaidFences(child);
  }
}

/**
 * This function gives a remark plugin. It changes each code fence with the language `mermaid` into the component
 * `Mermaid` of the site. The attributes `title="…"` and `caption="…"` of the fence are optional.
 */
export function remarkMermaid(): (tree: TreeNode) => void {
  return replaceMermaidFences;
}
