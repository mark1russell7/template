// The race of the port in the tests of the preset service. The old tests picked a free port, closed its server and gave
// the number to the service. Here a second process takes the number in that time. The service is a small one on the real
// runner of @mark1russell7/service, with its probe server, because the template does not install @procedures/peer. The
// job for the presets starts the tests of the whole preset. The rule test-ports refuses the old form in each preset.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer, type AddressInfo } from "node:net";
import { embeddedProcess, localDev, service, type Lifecycle } from "@mark1russell7/service";
import { probeServer } from "@mark1russell7/service/http";
import { afterEach, describe, expect, it } from "vitest";

const s = (value: number) => ({ value, unit: "s" });

const ends: (() => unknown)[] = [];
afterEach(async () => {
  for (const end of ends.splice(0).reverse()) await end();
});

/** The helper of the old tests: the port of a server that is closed. */
const freePort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as AddressInfo;
      // test-ports: this test shows the fault of the pick, and a second process takes the port on purpose
      probe.close(() => resolve(port));
    });
  });

/** This function starts a second process that listens on a port and ends each connection. It gives the port when the process has it. */
async function taken(port: number): Promise<number> {
  const code = `require("node:net").createServer((socket) => socket.destroy()).listen(${port}, "127.0.0.1", () => process.stdout.write("held"));`;
  const thief = spawn(process.execPath, ["-e", code], { stdio: ["ignore", "pipe", "inherit"] });
  const exit = once(thief, "exit");
  ends.push(() => (thief.kill(), exit));
  await Promise.race([once(thief.stdout, "data"), exit.then(() => Promise.reject(new Error(`The second process did not get the port ${port}`)))]);
  return port;
}

/** This function starts a service with its probes on a port. It gives the lifecycle and the port that the service has. */
async function start(port: number): Promise<{ life: Lifecycle; port: () => number | undefined }> {
  const probes = probeServer({ port, host: "127.0.0.1", server_retry_after: s(1) });
  const life = await service("ports")
    .healthServer(probes)
    .readiness({ type: "debounce", interval: s(5), failAfter: 3, recoverAfter: 1 })
    .liveness({ type: "window", failAfter: s(45) })
    .startup(s(30))
    .profile(localDev)
    .run({ process: embeddedProcess(), telemetry: false });
  ends.push(() => life.shutdown("the test ended"));
  return { life, port: () => (probes.server.address() as AddressInfo | null)?.port };
}

const readiness = (port: number | undefined): Promise<Response> => fetch(`http://127.0.0.1:${port}/readiness`);

describe("the port of a service in a test", () => {
  it("is lost in the old form when a second process takes it between the close and the start", async () => {
    const port = await taken(await freePort());
    const { life } = await start(port);
    // The run gives a lifecycle all the same, so the old tests failed later, at their first call, with no cause
    await expect(readiness(port)).rejects.toThrow("fetch failed");
    expect(life.errors.map(String).join("\n")).toContain("EADDRINUSE");
  });

  it("is not lost in the new form: the service listens on port 0 itself, and the test reads its port", async () => {
    const other = await taken(await freePort());
    const { life, port } = await start(0);
    expect(life.errors).toEqual([]);
    expect(port()).toBeGreaterThan(0);
    expect(port()).not.toBe(other);
    expect((await readiness(port())).status).toBe(200);
  });
});
