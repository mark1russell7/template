import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
    // The git start budget: it fails a test file that starts more git processes than its budget in git-starts.json.
    setupFiles: ["./test/git-starts.setup.ts"],
  },
});
