import { describe, expect, it } from "vitest";
import { INPUT_BINDING, enablePointerInput, inputCalls, readCommand } from "./input.ts";
import type { Page } from "./browser.ts";

describe("inputCalls", () => {
  it("makes a click from a move, a press and a release of the left button at one point", () => {
    const calls = inputCalls({ id: 1, kind: "click", x: 10, y: 20 });
    expect(calls.map((call) => call.method)).toEqual(["Input.dispatchMouseEvent", "Input.dispatchMouseEvent", "Input.dispatchMouseEvent"]);
    expect(calls.map((call) => call.params["type"])).toEqual(["mouseMoved", "mousePressed", "mouseReleased"]);
    expect(calls.every((call) => call.params["x"] === 10 && call.params["y"] === 20)).toBe(true);
    expect(calls[1]?.params).toMatchObject({ button: "left", buttons: 1, clickCount: 1 });
    expect(calls[2]?.params).toMatchObject({ button: "left", buttons: 0, clickCount: 1 });
  });

  it("makes a tap from the start and the end of one touch", () => {
    const calls = inputCalls({ id: 1, kind: "tap", x: 5, y: 6 });
    expect(calls.map((call) => [call.method, call.params["type"]])).toEqual([
      ["Input.dispatchTouchEvent", "touchStart"],
      ["Input.dispatchTouchEvent", "touchEnd"],
    ]);
    expect(calls[0]?.params["touchPoints"]).toEqual([{ x: 5, y: 6, id: 0 }]);
    expect(calls[1]?.params["touchPoints"]).toEqual([]);
  });

  it("makes one event for a move, a press and a release", () => {
    expect(inputCalls({ id: 1, kind: "move", x: 1, y: 2 }).map((call) => call.params["type"])).toEqual(["mouseMoved"]);
    expect(inputCalls({ id: 1, kind: "down", x: 1, y: 2 }).map((call) => call.params["type"])).toEqual(["mousePressed"]);
    expect(inputCalls({ id: 1, kind: "up", x: 1, y: 2 }).map((call) => call.params["type"])).toEqual(["mouseReleased"]);
  });
});

describe("readCommand", () => {
  it("reads a command", () => {
    expect(readCommand(JSON.stringify({ id: 3, kind: "tap", x: 1.5, y: 2 }))).toEqual({ id: 3, kind: "tap", x: 1.5, y: 2 });
  });

  it("refuses a payload that is not a command", () => {
    for (const payload of [undefined, 3, "", "{", "null", "[]", JSON.stringify({ id: 1, kind: "drag", x: 1, y: 1 }), JSON.stringify({ id: 1, kind: "tap", x: "1", y: 1 }), JSON.stringify({ kind: "tap", x: 1, y: 1 }), '{"id":1,"kind":"tap","x":1,"y":1e999}']) {
      expect(readCommand(payload)).toBeUndefined();
    }
  });
});

describe("enablePointerInput", () => {
  /** A page that records its commands and gives the listener of an event to the test. */
  const fake = () => {
    const sent: { method: string; params: Record<string, unknown> }[] = [];
    const listeners = new Map<string, (params: Record<string, unknown>) => void>();
    const page = {
      send: async (method: string, params: Record<string, unknown> = {}) => {
        sent.push({ method, params });
        return {};
      },
      on: (method: string, listener: (params: Record<string, unknown>) => void) => listeners.set(method, listener),
    } as unknown as Page;
    return { page, sent, listeners };
  };
  const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

  it("adds the binding, turns on the focus emulation, and answers a click with its events and a reply to the same context", async () => {
    const { page, sent, listeners } = fake();
    await enablePointerInput(page);
    expect(sent.map((call) => call.method)).toEqual(["Runtime.addBinding", "Emulation.setFocusEmulationEnabled"]);
    expect(sent[0]?.params).toEqual({ name: INPUT_BINDING });
    listeners.get("Runtime.bindingCalled")?.({ name: INPUT_BINDING, payload: JSON.stringify({ id: 7, kind: "click", x: 1, y: 2 }), executionContextId: 4 });
    await settle();
    expect(sent.slice(2).map((call) => call.method)).toEqual(["Input.dispatchMouseEvent", "Input.dispatchMouseEvent", "Input.dispatchMouseEvent", "Runtime.evaluate"]);
    expect(sent.at(-1)?.params).toEqual({ expression: "globalThis.__siteCheckInputDone && globalThis.__siteCheckInputDone(7, null)", contextId: 4 });
  });

  it("ignores another binding and a bad payload, and tells the probe when the browser refuses an input", async () => {
    const { page, sent, listeners } = fake();
    await enablePointerInput(page);
    listeners.get("Runtime.bindingCalled")?.({ name: "other", payload: "{}" });
    listeners.get("Runtime.bindingCalled")?.({ name: INPUT_BINDING, payload: "nope" });
    await settle();
    expect(sent).toHaveLength(2);
    const refusing = fake();
    refusing.page.send = async (method: string) => {
      if (method === "Input.dispatchMouseEvent") throw new Error("no mouse");
      return {};
    };
    await enablePointerInput(refusing.page);
    const calls: string[] = [];
    const send = refusing.page.send;
    refusing.page.send = async (method: string, params?: Record<string, unknown>) => {
      if (method === "Runtime.evaluate") calls.push(String(params?.["expression"]));
      return send(method, params);
    };
    refusing.listeners.get("Runtime.bindingCalled")?.({ name: INPUT_BINDING, payload: JSON.stringify({ id: 2, kind: "move", x: 1, y: 1 }) });
    await settle();
    expect(calls).toEqual(['globalThis.__siteCheckInputDone && globalThis.__siteCheckInputDone(2, "no mouse")']);
  });

  it("turns on the touch emulation for the first tap only, and reset turns it off", async () => {
    const { page, sent, listeners } = fake();
    const input = await enablePointerInput(page);
    const tap = (id: number) => listeners.get("Runtime.bindingCalled")?.({ name: INPUT_BINDING, payload: JSON.stringify({ id, kind: "tap", x: 1, y: 1 }) });
    tap(1);
    tap(2);
    await settle();
    expect(sent.filter((call) => call.method === "Emulation.setTouchEmulationEnabled").map((call) => call.params["enabled"])).toEqual([true]);
    await input.reset();
    await input.reset();
    expect(sent.filter((call) => call.method === "Emulation.setTouchEmulationEnabled").map((call) => call.params["enabled"])).toEqual([true, false]);
  });
});
