// A user of the procedures installs `@procedures/client` and `zod`, the optional peers. The fix imports the packages of the
// telemetry when the module loads, so an install of this package must bring them: they are dependencies, not peers.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

interface Manifest {
  readonly dependencies: Readonly<Record<string, string>>;
  readonly peerDependencies: Readonly<Record<string, string>>;
}

it("the packages that the telemetry of the fix imports are dependencies, and not peers", () => {
  const manifest = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as Manifest;
  const source = readFileSync(new URL("./fix-telemetry.ts", import.meta.url), "utf8");
  const names = [...source.matchAll(/from "((?:@[^/"]+\/)?[^/".]+)/g)].map((match) => match[1] ?? "");
  expect(names).toEqual(["@opentelemetry/api", "@mark1russell7/otel-ts"]);
  for (const name of names) {
    expect(Object.keys(manifest.dependencies)).toContain(name);
    expect(Object.keys(manifest.peerDependencies)).not.toContain(name);
  }
});
