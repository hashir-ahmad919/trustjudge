import { defineConfig } from "@playwright/test";

// Most specs exercise the matchers on plain strings and launch no browser.
// tests/locator.spec.ts drives Chromium, so run `playwright install chromium`
// once before the full suite.
export default defineConfig({
  testDir: "./tests",
  reporter: "list",
  forbidOnly: !!process.env.CI,
  // CI machines start Chromium cold, which can be slow, so each test gets
  // 60s there instead of Playwright's default 30s. No retries: a flaky test
  // should show up, not be hidden.
  timeout: process.env.CI ? 60_000 : 30_000,
});
