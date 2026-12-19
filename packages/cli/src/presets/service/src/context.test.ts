import { createServer } from "node:net";
import type { AddressInfo } from "node:net";
import { contextOwner, contextValue, withContext, withInternalCall } from "@mark1russell7/otel-ts/context";
import { startNodeContext } from "@mark1russell7/otel-ts/node/context";
import { exportLoggerProvider, exportMeterProvider, exportSpanProcessors } from "@mark1russell7/otel-ts/node/export";
import { captureTelemetry } from "@mark1russell7/rigor-testkit/otel";
import { formatPropagationReport, propagationGate } from "@mark1russell7/rigor-testkit/propagation";
import type { PropagationCapture, PropagationReport, PropagationTransport } from "@mark1russell7/rigor-testkit/propagation";
import { embeddedProcess, localDev } from "@mark1russell7/service";
import { context, propagation } from "@opentelemetry/api";
import { AggregationTemporality, InMemoryMetricExporter, type MeterProvider } from "@opentelemetry/sdk-metrics";
import { afterEach, describe, expect, it } from "vitest";
import { declare, type ApiOptions } from "./index.ts";

/** This function gives a free TCP port of the loopback interface. */
const freePort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => resolve(port));
    });
  });

/** This function starts the service, gives the address of its API to `use`, and stops the service. */
async function withService(options: Omit<ApiOptions, "port">, use: (url: string) => Promise<void>): Promise<void> {
  const port = await freePort();
  const life = await declare({ ...options, port, probePort: await freePort(), profile: localDev }).run({ process: embeddedProcess(), telemetry: { env: {} } });
  try {
    await use(`http://127.0.0.1:${port}`);
  } finally {
    await life.shutdown("the test ended");
    await life.done;
  }
}

/** This function sends a request with the trace and the context keys of the active context. */
const send = (url: string): Promise<Response> => {
  const headers: Record<string, string> = {};
  withInternalCall(() => propagation.inject(context.active(), headers));
  return fetch(url, { headers });
};

describe("the context start of the service", () => {
  it("is in the run: the run starts the context of otel-ts, and the shutdown stops it", async () => {
    expect(contextOwner()).toBeUndefined();
    await withService({}, async () => {
      expect(contextOwner()).toBe("startNodeContext()");
    });
    expect(contextOwner()).toBeUndefined();
  });
});

describe("the context of a request", () => {
  let stop: (() => Promise<void>) | undefined;
  afterEach(async () => {
    await stop?.();
    stop = undefined;
  });

  /**
   * The test starts the context of otel-ts with the processors and the views of a service that exports, and with
   * exporters in memory. The run of the service then uses this context.
   */
  const captured = (): PropagationCapture => {
    const env = {};
    const { spanExporter, logExporter, spans, logRecords, reset } = captureTelemetry({ sdk: "external" });
    const metricExporter = new InMemoryMetricExporter(AggregationTemporality.DELTA);
    const loggerProvider = exportLoggerProvider({ env, exporter: logExporter });
    const meterProvider = exportMeterProvider({ env, exporter: metricExporter });
    if (loggerProvider === undefined || meterProvider === undefined) throw new Error("otel-ts gave no provider for an exporter.");
    let meters: MeterProvider | undefined;
    const started = startNodeContext({
      serviceName: "{{name}}",
      env,
      spanProcessors: exportSpanProcessors({ env, exporter: spanExporter }),
      loggerProvider,
      meterProvider: (resource) => (meters = meterProvider(resource) as MeterProvider),
    });
    stop = () => started.shutdown();
    return {
      spans,
      logRecords,
      reset,
      metricPoints: async () => {
        await meters?.forceFlush();
        const found = metricExporter.getMetrics().flatMap(({ scopeMetrics }) => scopeMetrics.flatMap((scope) => scope.metrics));
        return found.flatMap((metric) => metric.dataPoints.map((point) => ({ name: metric.descriptor.name, attributes: point.attributes })));
      },
    };
  };

  it("passes the propagation gate: the request.id of a trusted caller is on the spans and the logs, and on no metric", async () => {
    const capture = captured();
    let work = async (): Promise<void> => {};
    const answer = async () => (await work(), {});
    // The service starts outside the context of the client. Thus only the headers can give the context to the handler.
    const routes = [{ name: "GET /gate", idempotent: true, answer }];
    let report: PropagationReport | undefined;
    await withService({ routes, trustCaller: () => true }, async (url) => {
      const http: PropagationTransport = {
        name: "http",
        call: async (handler) => {
          work = handler;
          expect((await send(`${url}/gate`)).status).toBe(200);
        },
      };
      report = await propagationGate({
        key: "request.id",
        capture,
        transports: [http],
        withValue: (key, value, fn) => withContext({ [key]: value }, fn),
        readValue: (key) => contextValue(key),
      });
    });
    if (report === undefined) throw new Error("The gate did not operate.");
    expect(report.ok, formatPropagationReport(report)).toBe(true);
    expect(report.lines.map((line) => line.verdict)).toEqual(["pass"]);
  });

  it("gives a new request.id to each request of a caller with no trust", async () => {
    captured();
    const seen: (string | undefined)[] = [];
    const answer = () => ({ seen: seen.push(contextValue("request.id")) });
    await withService({ routes: [{ name: "GET /id", idempotent: true, answer }] }, async (url) => {
      await withContext({ "request.id": "of-the-caller" }, () => send(`${url}/id`));
      await send(`${url}/id`);
    });
    expect(seen).toHaveLength(2);
    expect(new Set(seen).size).toBe(2);
    for (const id of seen) expect(id).toMatch(/^[0-9a-f-]{36}$/);
  });
});
