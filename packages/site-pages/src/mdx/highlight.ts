/**
 * The themes of the code blocks of a docs site: one for the light theme and one for the dark theme. Give them to Shiki with
 * `defaultColor: false`, so each token has its two colors as CSS variables.
 */
export const CODE_THEMES = { light: "github-light-default", dark: "github-dark-default" } as const;

/** The languages of the code blocks of a docs site, as Shiki names them. A site can add its own languages to the list. */
export const CODE_LANGUAGES = ["javascript", "typescript", "jsx", "tsx", "json", "bash", "shellscript", "html", "css", "yaml", "diff"] as const;
