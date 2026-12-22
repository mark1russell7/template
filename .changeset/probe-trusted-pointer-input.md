---
"@mark1russell7/site-pages": minor
---

The probe of `site-pages check` has trusted pointer input: `mouse.move`, `mouse.down`, `mouse.up`, `mouse.click` and `touchscreen.tap`. The browser gets the events as the mouse or the finger of a person. Thus a click moves the focus, and a press on an element that another element covers fails. The page also has the focus emulation, so a bug of the focus fails the check.
