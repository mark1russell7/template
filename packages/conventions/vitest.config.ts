import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
    // The clock-forward probe: it sets the time of Date only when CONVENTIONS_FAKE_NOW is set.
    setupFiles: ["./test/clock-forward.setup.ts"],
  },
});
