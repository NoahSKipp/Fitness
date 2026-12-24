import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: false,
    environment: "node",
    testTimeout: 20000,
    hookTimeout: 20000,
    fileParallelism: false,
    // Everything here comes from one address; security.test.ts turns the limits on for itself
    env: { RATE_LIMIT: "false" },
  },
});
