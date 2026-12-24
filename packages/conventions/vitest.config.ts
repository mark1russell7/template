import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
    // The tests read no variable of the CI runner. The git start budget fails a test file that starts more git processes
    // than its budget in git-starts.json.
    setupFiles: ["./test/runner-env.setup.ts", "./test/git-starts.setup.ts"],
  },
});
