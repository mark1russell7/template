/**
 * The design tokens that the stylesheet `react.css` reads, with the value that it uses when a
 * site does not set the token. The values are the light theme. A site sets each token for its
 * light and dark themes, or it imports `tokens.css`, which has all of them. A test holds this list, `react.css` and
 * `tokens.css` in step.
 */
export const REACT_TOKENS: Readonly<Record<`--${string}`, string>> = {
  "--color-surface": "#ffffff",
  "--color-surface-sunken": "#eef1f6",
  "--color-ink": "#151c2e",
  "--color-ink-secondary": "#454f67",
  "--color-ink-muted": "#5f6880",
  "--color-rule": "#d6dbe5",
  "--color-rule-strong": "#aeb6c7",
  "--color-control-border": "#7a8399",
  "--color-accent": "#2346c4",
  "--color-accent-strong": "#172f8f",
  "--color-accent-wash": "#e7ecfd",
  "--color-mark": "#c2301f",
  "--status-good-ink": "#006300",
  "--status-warning": "#fab219",
  "--status-warning-ink": "#7a5200",
  "--text-xs": "0.8125rem",
  "--text-sm": "0.9375rem",
  "--text-base": "1.0625rem",
  "--text-lg": "1.25rem",
  "--text-2xl": "2rem",
  "--space-1": "0.25rem",
  "--space-2": "0.5rem",
  "--space-3": "0.75rem",
  "--space-4": "1rem",
  "--space-5": "1.5rem",
  "--space-6": "2rem",
  "--space-8": "3rem",
  "--space-10": "4rem",
  "--radius": "6px",
  "--radius-small": "3px",
  "--measure": "68ch",
  "--page-width": "82rem",
  "--header-height": "3.5rem",
  "--gutter": "clamp(1rem, 3vw, 2rem)",
};
