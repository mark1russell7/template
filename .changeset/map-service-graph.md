---
"@mark1russell7/conventions": patch
---

The row of services and servers has the service as a graph. A service is a graph of typed nodes: clients, servers, routes, consumers and schedules. The edges give the start and stop order, the dependencies that each handler gets and the readiness of each node. One schedule source gives a loop, a fixed rate or cron, with an overlap rule. The words service graph, dependency injection, readiness, liveness, start order, fixed rate and schedule source find this row. The row of state machines plans the entry /cron of algebra: the parse of a cron expression and its fire times. The schedule source of service and @procedures/schedule use it, so that one parser serves all.
