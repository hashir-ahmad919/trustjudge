import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Registers the trustjudge matchers once, before every test file.
    setupFiles: ["./tests/setup.ts"],
  },
});
