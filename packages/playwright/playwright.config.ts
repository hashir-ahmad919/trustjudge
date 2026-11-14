import { defineConfig } from "@playwright/test";

// These specs exercise the matchers on plain strings, so no browser is launched
// and `npx playwright install` is not needed to run them.
export default defineConfig({
  testDir: "./tests",
  reporter: "list",
  forbidOnly: !!process.env.CI,
});
