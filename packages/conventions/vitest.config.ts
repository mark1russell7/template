import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
    // The clock-forward probe: it sets the time of Date only when CONVENTIONS_FAKE_NOW is set.
    // The git start budget: it fails a test file that starts more git processes than its budget in git-starts.json.
    setupFiles: ["./test/clock-forward.setup.ts", "./test/git-starts.setup.ts"],
  },
});
