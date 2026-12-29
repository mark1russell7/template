// A user of the procedures of the generated files installed `@procedures/client` and `zod` only. The import of the subpath
// must not need the peer of the telemetry.
import { expect, it, vi } from "vitest";

vi.mock("@opentelemetry/api", () => {
  throw new Error("Cannot find package '@opentelemetry/api'");
});

it("the import of the procedures does not load @opentelemetry/api, and only the compare of the linked blocks needs it", async () => {
  const { compareLinkedBlocks, generatedFilesRegistry } = await import("./procedures.ts");
  expect(generatedFilesRegistry).toBeTypeOf("function");
  await expect(compareLinkedBlocks({ blocks: [] })).rejects.toThrow();
});
