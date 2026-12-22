import { Script, createContext } from "node:vm";
import { captureTelemetry } from "@mark1russell7/rigor-testkit/otel";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  OFFLINE_ATTRIBUTE,
  OFFLINE_FORGET_EVENT,
  OFFLINE_FORGET_METRIC,
  offlineForgetOf,
  offlineForgetTelemetry,
  watchOfflineForget,
  type OfflineForgetRecord,
} from "../chrome.ts";
import { registerScript } from "./shell.ts";

const capture = captureTelemetry();

afterEach(async () => {
  vi.unstubAllGlobals();
  await capture.reset();
});

/** This function makes the listener of a page, with the logger and the meter of the capture. */
const listener = () => offlineForgetTelemetry({ logger: capture.loggerProvider.getLogger("site-pages-test"), meter: capture.meterProvider.getMeter("site-pages-test") });

const forgot: OfflineForgetRecord = { type: OFFLINE_FORGET_EVENT, action: "forget", scope: "/site/", status: 404, caches: 2 };
const retired: OfflineForgetRecord = { type: OFFLINE_FORGET_EVENT, action: "retire", scope: "/site/", caches: 1 };
const held: OfflineForgetRecord = { type: OFFLINE_FORGET_EVENT, action: "hold", scope: "/site/", status: 404, caches: 0 };

describe("offlineForgetTelemetry", () => {
  it("writes a warning log record and counts one removal for a forget", async () => {
    listener()(forgot);
    const logs = await capture.logRecords();
    expect(logs).toHaveLength(1);
    expect(logs[0]!.severityText).toBe("WARN");
    expect(logs[0]!.body).toContain("removed 2 caches");
    expect(logs[0]!.body).toContain("status 404");
    expect(logs[0]!.attributes).toMatchObject({ "site.offline.action": "forget", "site.offline.scope": "/site/", "site.offline.caches": 2, "http.response.status_code": 404 });
    expect(await capture.metricPoints()).toEqual([{ name: OFFLINE_FORGET_METRIC, attributes: { "site.offline.action": "forget", "http.response.status_code": 404 } }]);
  });

  it("writes a warning for a retire, with no status, and an info record for a hold", async () => {
    const tell = listener();
    tell(retired);
    tell(held);
    const logs = await capture.logRecords();
    expect(logs.map((log) => log.severityText)).toEqual(["WARN", "INFO"]);
    expect(logs[0]!.attributes).not.toHaveProperty("http.response.status_code");
    expect(logs[1]!.body).toContain("keeps the offline copy");
    const points = await capture.metricPoints();
    expect(points.map((point) => point.attributes["site.offline.action"]).sort()).toEqual(["hold", "retire"]);
  });

  it("puts the scope on the log record only, so a metric has a few attribute values", async () => {
    listener()({ ...forgot, scope: "/a-very-long-scope-of-one-site/" });
    await capture.logRecords();
    const [point] = await capture.metricPoints();
    expect(Object.keys(point!.attributes).sort()).toEqual(["http.response.status_code", "site.offline.action"]);
  });
});

describe("offlineForgetOf", () => {
  it("reads a record of the worker, and gives undefined for each other value", () => {
    expect(offlineForgetOf(forgot)).toEqual(forgot);
    expect(offlineForgetOf({ ...retired, extra: true })).toEqual(retired);
    for (const value of [undefined, null, 3, "forget", {}, { ...forgot, action: "delete" }, { ...forgot, type: "other" }, { ...forgot, scope: 1 }, { ...forgot, caches: "2" }]) {
      expect(offlineForgetOf(value)).toBeUndefined();
    }
    expect(offlineForgetOf({ ...forgot, status: "404" })).toEqual({ type: OFFLINE_FORGET_EVENT, action: "forget", scope: "/site/", caches: 2 });
  });
});

describe("from the message of the worker to the telemetry of the page", () => {
  /** This function runs the register script in a fake page, and gives the service worker container of that page. */
  function page() {
    const container = new EventTarget() as EventTarget & { register: () => Promise<object>; controller: object };
    container.register = async () => ({ active: {} });
    container.controller = {};
    const attributes = new Map<string, string>();
    const window = new EventTarget();
    const context = {
      navigator: { serviceWorker: container },
      console: { warn: () => {} },
      location: { pathname: "/site/" },
      document: { documentElement: { setAttribute: (name: string, value: string) => attributes.set(name, value) } },
      CustomEvent,
      dispatchEvent: (event: Event) => window.dispatchEvent(event),
    };
    new Script(registerScript("/site/")).runInContext(createContext(context));
    vi.stubGlobal("addEventListener", window.addEventListener.bind(window));
    vi.stubGlobal("removeEventListener", window.removeEventListener.bind(window));
    return { container, attributes };
  }

  it("logs and counts the record that the worker posts, and sets the state gone", async () => {
    const { container, attributes } = page();
    const seen: OfflineForgetRecord[] = [];
    const tell = listener();
    const stop = watchOfflineForget((record) => (seen.push(record), tell(record)));
    container.dispatchEvent(new MessageEvent("message", { data: forgot }));
    expect(seen).toEqual([forgot]);
    expect(attributes.get(OFFLINE_ATTRIBUTE)).toBe("gone");
    expect((await capture.logRecords()).map((log) => log.severityText)).toEqual(["WARN"]);
    expect(await capture.metricPoints()).toHaveLength(1);
    stop();
    container.dispatchEvent(new MessageEvent("message", { data: retired }));
    expect(seen).toHaveLength(1);
  });

  it("keeps the state for a hold, and ignores a message that is not a record of the worker", async () => {
    const { container, attributes } = page();
    const seen: OfflineForgetRecord[] = [];
    watchOfflineForget((record) => seen.push(record));
    container.dispatchEvent(new MessageEvent("message", { data: held }));
    container.dispatchEvent(new MessageEvent("message", { data: { type: "other" } }));
    container.dispatchEvent(new MessageEvent("message", { data: null }));
    expect(seen).toEqual([held]);
    expect(attributes.get(OFFLINE_ATTRIBUTE)).toBe("ready");
  });
});
