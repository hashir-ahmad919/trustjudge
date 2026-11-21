import { defineConfig } from "@playwright/test";

const PORT = 4173;

export default defineConfig({
  testDir: "./tests",
  reporter: "list",
  forbidOnly: !!process.env.CI,
  // CI machines start Chromium cold, which can be slow, so each test gets
  // 60s there instead of Playwright's default 30s. No retries: a flaky test
  // should show up, not be hidden.
  timeout: process.env.CI ? 60_000 : 30_000,
  use: { baseURL: `http://127.0.0.1:${PORT}` },
  // Starts the demo page and its canned backend for the run.
  webServer: {
    command: "node server.ts",
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: false,
    env: { PORT: String(PORT) },
  },
});
