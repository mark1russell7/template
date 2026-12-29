---
"@mark1russell7/template-cli": patch
---

The tests of the preset `service` do not pick a free port and give it to the service. Before the change, another process was able to take the port before the service started. In the new form, the service listens on port 0 itself. The new function `assemble` in `src/service.ts` gives the ports that the service has. Each test also shows the cause of a start that failed.
