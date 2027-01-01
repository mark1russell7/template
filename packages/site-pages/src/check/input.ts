/**
 * Trusted pointer input for the probe of `site-pages check`. The page code of a probe cannot make a trusted event.
 * An event that a script makes has `isTrusted` false, and it does not move the focus.
 * The probe calls the binding `__siteCheckInput`. The check receives the call and sends the events to the browser
 * with the `Input` domain of the DevTools protocol. It then tells the probe when the browser has handled them.
 * Thus a click of the probe is a click of a person, and a focus fault shows.
 */

import type { Page } from "./browser.ts";

/** The name of the binding that the check adds to the page. */
export const INPUT_BINDING = "__siteCheckInput";

/** A pointer command that the probe sends to the check. The point is in CSS pixels of the viewport. */
export interface PointerCommand {
  /** The number of the call. The reply of the check names it. */
  id: number;
  kind: "move" | "down" | "up" | "click" | "tap";
  x: number;
  y: number;
}

/** One command of the DevTools protocol. */
export interface InputCall {
  method: string;
  params: Record<string, unknown>;
}

/**
 * This function gives the commands of the DevTools protocol for a pointer command, in order. A mouse click is a move, a press
 * and a release of the left button. A tap is a start and an end of one touch, and the browser then makes the click.
 */
export function inputCalls(command: PointerCommand): InputCall[] {
  const { x, y } = command;
  const mouse = (type: string, extra: Record<string, unknown> = {}): InputCall => ({ method: "Input.dispatchMouseEvent", params: { type, x, y, ...extra } });
  switch (command.kind) {
    case "move":
      return [mouse("mouseMoved")];
    case "down":
      return [mouse("mousePressed", { button: "left", buttons: 1, clickCount: 1 })];
    case "up":
      return [mouse("mouseReleased", { button: "left", buttons: 0, clickCount: 1 })];
    case "click":
      return [mouse("mouseMoved"), mouse("mousePressed", { button: "left", buttons: 1, clickCount: 1 }), mouse("mouseReleased", { button: "left", buttons: 0, clickCount: 1 })];
    case "tap":
      return [
        { method: "Input.dispatchTouchEvent", params: { type: "touchStart", touchPoints: [{ x, y, id: 0 }] } },
        { method: "Input.dispatchTouchEvent", params: { type: "touchEnd", touchPoints: [] } },
      ];
  }
}

/** This function reads the payload of the binding. It gives undefined for a payload that is not a pointer command. */
export function readCommand(payload: unknown): PointerCommand | undefined {
  if (typeof payload !== "string") return undefined;
  let value: unknown;
  try {
    value = JSON.parse(payload);
  } catch {
    return undefined;
  }
  if (typeof value !== "object" || value === null) return undefined;
  const { id, kind, x, y } = value as Record<string, unknown>;
  if (typeof id !== "number" || typeof x !== "number" || typeof y !== "number" || !Number.isFinite(x) || !Number.isFinite(y)) return undefined;
  if (kind !== "move" && kind !== "down" && kind !== "up" && kind !== "click" && kind !== "tap") return undefined;
  return { id, kind, x, y };
}

/** The handle of the pointer input of a page. */
export interface PointerInput {
  /** This function ends the touch emulation that a tap started, so the next view starts as a view with a mouse. */
  reset(): Promise<void>;
}

/**
 * This function adds the binding to the page, and sends each pointer command of a probe to the browser.
 * It also turns on the focus emulation. Thus the page acts as the page of a window with the focus.
 * A click moves the focus, and the events of the focus fire. Call it once for each page, after `Runtime.enable`.
 */
export async function enablePointerInput(page: Page): Promise<PointerInput> {
  let touch = false;
  await page.send("Runtime.addBinding", { name: INPUT_BINDING });
  await page.send("Emulation.setFocusEmulationEnabled", { enabled: true });
  page.on("Runtime.bindingCalled", (params) => {
    if (params["name"] !== INPUT_BINDING) return;
    const command = readCommand(params["payload"]);
    if (command === undefined) return;
    const contextId = typeof params["executionContextId"] === "number" ? params["executionContextId"] : undefined;
    void (async () => {
      let error: string | null = null;
      try {
        if (command.kind === "tap" && !touch) {
          touch = true;
          await page.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
        }
        for (const call of inputCalls(command)) await page.send(call.method, call.params);
      } catch (cause) {
        error = cause instanceof Error ? cause.message : String(cause);
      }
      const expression = `globalThis.__siteCheckInputDone && globalThis.__siteCheckInputDone(${String(command.id)}, ${JSON.stringify(error)})`;
      await page.send("Runtime.evaluate", { expression, ...(contextId === undefined ? {} : { contextId }) }).catch(() => undefined);
    })();
  });
  return {
    reset: async () => {
      if (!touch) return;
      touch = false;
      await page.send("Emulation.setTouchEmulationEnabled", { enabled: false });
    },
  };
}

/**
 * The code of the probe wrapper for the pointer: the objects `mouse` and `touchscreen`.
 * A target is a selector, an element or a point `{ x, y }` in CSS pixels. The code scrolls an element to the middle of the screen.
 * It fails when another element covers the middle of the element, because then a person cannot press it.
 */
export const POINTER_API: string = `
  const __waits = new Map();
  let __sequence = 0;
  globalThis.__siteCheckInputDone = (id, error) => { const wait = __waits.get(id); __waits.delete(id); if (wait) { if (error) wait.reject(new Error(error)); else wait.resolve(); } };
  const __send = (kind, x, y) => {
    if (typeof globalThis.${INPUT_BINDING} !== "function") return Promise.reject(new Error("this page has no trusted pointer input"));
    return new Promise((resolve, reject) => {
      const id = ++__sequence;
      __waits.set(id, { resolve, reject });
      globalThis.${INPUT_BINDING}(JSON.stringify({ id, kind, x, y }));
    });
  };
  const __deepHit = (x, y) => { let hit = document.elementFromPoint(x, y); while (hit && hit.shadowRoot) { const inner = hit.shadowRoot.elementFromPoint(x, y); if (!inner || inner === hit) break; hit = inner; } return hit; };
  const __name = (e) => e ? e.tagName.toLowerCase() + (e.id ? "#" + e.id : "") + (typeof e.className === "string" && e.className.trim() ? "." + e.className.trim().split(/\\s+/).slice(0, 3).join(".") : "") : "nothing";
  const __point = (target) => {
    if (target && typeof target === "object" && !(target instanceof Element)) {
      if (typeof target.x !== "number" || typeof target.y !== "number") throw new Error("a point needs the numbers x and y");
      return { x: target.x, y: target.y };
    }
    const el = __el(target);
    el.scrollIntoView({ block: "center", inline: "center" });
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) throw new Error("the element has no size: " + __name(el));
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    const hit = __deepHit(x, y);
    if (hit !== el && !el.contains(hit)) throw new Error("a person cannot press " + __name(el) + ": " + __name(hit) + " covers its middle");
    return { x, y };
  };
  const mouse = {
    move: (target) => { const p = __point(target); return __send("move", p.x, p.y); },
    down: (target) => { const p = __point(target); return __send("down", p.x, p.y); },
    up: (target) => { const p = __point(target); return __send("up", p.x, p.y); },
    click: (target) => { const p = __point(target); return __send("click", p.x, p.y); },
  };
  const touchscreen = {
    tap: (target) => { const p = __point(target); return __send("tap", p.x, p.y); },
  };`;
