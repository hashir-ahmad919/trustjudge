import { defineConfig } from "@playwright/test";

const PORT = 4173;

export default defineConfig({
  testDir: "./tests",
  reporter: "list",
  forbidOnly: !!process.env.CI,
  use: { baseURL: `http://127.0.0.1:${PORT}` },
  // Starts the demo page and its canned backend for the run.
  webServer: {
    command: "node server.ts",
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: false,
    env: { PORT: String(PORT) },
  },
});
