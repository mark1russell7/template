/**
 * A node of a Markdown tree (mdast) or an HTML tree (hast), with the nodes of MDX. The type has only the fields that this
 * entry reads, so the package needs no type of unified. A `Root` of `mdast` or `hast` is assignable to it.
 */
export interface TreeNode {
  type: string;
  /** The name of an HTML element, for example `h2`. */
  tagName?: string | undefined;
  /** The name of a JSX element, for example `Callout`. */
  name?: string | null | undefined;
  /** The text of a text node or of a code block. */
  value?: unknown;
  /** The language of a code block. */
  lang?: string | null | undefined;
  /** The text after the language of a code block. */
  meta?: string | null | undefined;
  /** The attributes of an HTML element. */
  properties?: Record<string, unknown> | undefined;
  /** The attributes of a JSX element. */
  attributes?: { type: string; name?: string | undefined; value?: unknown }[] | undefined;
  children?: TreeNode[] | undefined;
  data?: unknown;
}

/** The parts of the estree of an MDX expression that `expressionText` reads. */
interface ExpressionData {
  readonly estree?: {
    readonly body?: readonly {
      readonly type: string;
      readonly expression?: {
        readonly type: string;
        readonly value?: unknown;
        readonly expressions?: readonly unknown[];
        readonly quasis?: readonly { readonly value: { readonly cooked?: string | null } }[];
      };
    }[];
  } | null;
}

/**
 * This function gives the text of an MDX expression, for example `{"text"}`. A build cannot know the value of most
 * expressions. Thus only a text literal, or a template with no expression in it, gives a text. Other expressions give an empty text.
 */
export function expressionText(node: TreeNode): string {
  if (node.type !== "mdxTextExpression" && node.type !== "mdxFlowExpression") return "";
  const body = (node.data as ExpressionData | undefined)?.estree?.body ?? [];
  const expression = body.length === 1 && body[0]?.type === "ExpressionStatement" ? body[0].expression : undefined;
  if (expression?.type === "Literal" && typeof expression.value === "string") return expression.value;
  if (expression?.type === "TemplateLiteral" && expression.expressions?.length === 0) {
    return expression.quasis?.map((quasi) => quasi.value.cooked ?? "").join("") ?? "";
  }
  return "";
}

/** This function gives the text of a node, as a table of contents shows it. An element gives the text of its children. */
export function nodeText(node: TreeNode): string {
  if (node.type === "text") return String(node.value ?? "");
  if (node.children !== undefined) return node.children.map(nodeText).join("");
  return expressionText(node);
}

/** This function makes each run of white space one space, and removes the space at the two ends. */
export function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}
