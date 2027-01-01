/**
 * The two names that the build of a site and its live app share. The build writes the HTML of a page, and the app takes
 * that page over. This module imports nothing, so the browser entries can use it.
 */

/** The attribute of the root element of a prerendered page. Its value is the route path, so the app can find the HTML of another route. */
export const PRERENDERED_ATTRIBUTE = "data-prerendered";

/** The selector of an element that still loads, when the site gives no other: `[data-loading]`. */
export const DEFAULT_LOADING_SELECTOR = "[data-loading]";
