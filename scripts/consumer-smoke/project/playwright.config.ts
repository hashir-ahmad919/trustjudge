import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./playwright",
  reporter: "list",
});
