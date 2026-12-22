---
"@mark1russell7/site-pages": patch
---

The entry `/react` has `mountApp()`: the change from the prerendered HTML of a page to the live app, with no flash. The app renders into a hidden element, and that element shows when the page is ready. The page keeps its scroll position and its focus. New exports: `mountApp`, `routePathOf`, `whenReady`, `getHandoffState`, `subscribeHandoff`, `findCounterpart`, `HANDOFF_ID_PREFIX` and `HANDOFF_MEASURE`.
