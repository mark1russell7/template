import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { IncomingMessage } from "node:http";
import { contextValue, withContext } from "@mark1russell7/otel-ts/context";
import type { ServiceBuilder } from "@mark1russell7/service";
import { handle, httpTransport } from "@mark1russell7/service/http";
import { callContext } from "@mark1russell7/service/otel";

/** This is one route of the API, as data. */
export interface Route {
  /** This text is the method and the path, for example `GET /hello`. */
  readonly name: string;
  /** This value tells if a client can send the request again. */
  readonly idempotent: boolean;
  /** This function gives the body of the answer. It operates in the context of its request. */
  readonly answer: () => unknown;
}

/** These are the routes of the service. Add a route to this list. */
export const ROUTES: readonly Route[] = [{ name: "GET /hello", idempotent: true, answer: () => ({ hello: "world" }) }];

/** These are the options of the API of the service. */
export interface ApiOptions {
  /** This number is the port of the API. */
  readonly port: number;
  /** These are the routes of the API. The default is `ROUTES`. */
  readonly routes?: readonly Route[] | undefined;
  /**
   * This function tells if the service trusts the context keys of a caller, for example after a token check. The
   * default trusts no caller: a request joins the trace of its caller, and its keys are dropped.
   */
  readonly trustCaller?: ((req: IncomingMessage) => boolean) | undefined;
}

const s = (value: number) => ({ value, unit: "s" });

/**
 * This function does the work of one request in its context. `request.id` is the id of a trusted caller, or else a new
 * id. otel-ts copies it to each span and each log record of the work. At this edge, also set `enduser.id`,
 * `session.id` and `record.id` when the service knows them.
 */
const inRequest = <T>(work: () => T): T => withContext({ "request.id": contextValue("request.id") ?? randomUUID() }, work);

/**
 * This function gives the API to the service of the entry: an HTTP server, its controller and its
 * routes. The API is a component. It does not start the server, and it does not use `run()`.
 */
export const attachApi = (svc: ServiceBuilder, { port, routes = ROUTES, trustCaller }: ApiOptions): ServiceBuilder => {
  // The transport has no defaults: the idle close, the sweep of idle connections and the Retry-After of each 503.
  const http = httpTransport(
    createServer(),
    { server_idle_close: s(65), server_idle_sweep_interval: s(1), server_retry_after: s(1) },
    // The call context gives each handler the trace of its request, from the header `traceparent`.
    { listen: { port }, callContext, trustBaggage: trustCaller },
  );
  const controller = svc.controller("api");
  for (const { name, idempotent, answer } of routes) {
    // Each request of a route goes through the service. Thus the drain waits for it, and the shutdown can cut it.
    http.mount(handle("api", name, () => inRequest(answer)));
    // Each route declares if a client can send it again.
    controller.route(name, { idempotent });
  }
  return svc.server("http", http.knobs, http);
};
