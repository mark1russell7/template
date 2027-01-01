/**
 * The themes of the code blocks of a docs site: one for the light theme and one for the dark theme. Give them to Shiki with
 * `defaultColor: false`, so each token has its two colors as CSS variables.
 */
export const CODE_THEMES = { light: "github-light-default", dark: "github-dark-default" } as const;

/** The languages of the code blocks of a docs site, as Shiki names them. A site can add its own languages to the list. */
export const CODE_LANGUAGES = ["javascript", "typescript", "jsx", "tsx", "json", "bash", "shellscript", "html", "css", "yaml", "diff"] as const;

/** One token of highlighted code: the text, the light color, the dark color, and `1` for italic text. */
export type CodeToken = readonly [text: string, light: string, dark: string, italic?: 1];

/** The part of a token of Shiki that `codeTokenLines` reads. */
export interface ThemedToken {
  readonly content: string;
  readonly variants: Readonly<Record<string, { readonly color?: string | undefined; readonly fontStyle?: number | undefined }>>;
}

/** The bit of `fontStyle` for italic text, as Shiki defines it. */
const ITALIC = 1;

/**
 * This function makes the tokens of Shiki small, so a page can show highlighted code with no Shiki in the browser. Give it the
 * result of `codeToTokensWithThemes` with the themes `light` and `dark`, for example `CODE_THEMES`.
 */
export function codeTokenLines(lines: readonly (readonly ThemedToken[])[]): CodeToken[][] {
  return lines.map((line) =>
    line.map(({ content, variants: { light, dark } }): CodeToken => {
      const colors = [content, light?.color ?? "", dark?.color ?? ""] as const;
      return ((light?.fontStyle ?? 0) & ITALIC) === ITALIC ? [...colors, 1] : colors;
    }),
  );
}
